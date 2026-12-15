// A porta do assistente do WhatsApp (Sirius CRM, 15/12/2026): o Jean manda o print das contas no WhatsApp, o assistente
// lê a imagem e grava as contas aqui, sem passar pela tela. Rota POST /api/assistente/contas nas duas apps, que só
// repassam para `receberContas`.
//
// A chave mora em ASSISTENTE_CHAVE (Vercel, Production) e só CRIA contas: não lê, não muda e não apaga nada. Ela não é
// sessão — a rota fica fora do guarda de sessão do middleware e confere a chave aqui. O dono das contas é o usuário
// ASSISTENTE_USUARIO (username) ou, sem ela, o único usuário do banco.
import { createHash, timingSafeEqual } from "node:crypto";
import { CATEGORIES, classify, RULES_FALLBACK, type Guess } from "@meridian/core/categorize";
import { getCategoryModel, sql } from "./db.ts";

/** Um print traz poucas contas; um erro de loop do outro lado não enche o mês. */
export const MAX_CONTAS = 20;
/** R$ 1 milhão: valor acima disso é leitura errada do print. */
const MAX_CENTS = 100_000_000;
/** Chave curta demais é configuração errada: a rota fica fechada. */
const CHAVE_MINIMA = 32;

// Mesmo jeito do db.ts: Vite em dev/build, process.env no Vercel e no node puro.
function env(nome: string): string | undefined {
  const vite = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return vite?.[nome] ?? process.env[nome];
}

const resumo = (s: string) => createHash("sha256").update(s).digest();

/** «Authorization: Bearer <chave>» confere com a chave configurada. Sem chave configurada, nada confere. */
export function chaveConfere(cabecalho: string | null | undefined, chave: string | undefined): boolean {
  if (!chave || chave.length < CHAVE_MINIMA || !cabecalho) return false;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(cabecalho.trim());
  if (!m) return false;
  return timingSafeEqual(resumo(m[1]), resumo(chave));
}

export interface ContaNova {
  month: string;
  name: string;
  planned_cents: number;
  due_day: number | null;
  installment_current: number | null;
  installment_total: number | null;
  /** a categoria que o assistente sugeriu (uma de CATEGORIES), ou null */
  category: string | null;
  paid: boolean;
  recurring: boolean;
}

const inteiro = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Valida o corpo `{ bills: [...] }`. Qualquer conta inválida recusa o pedido inteiro, com o motivo. */
export function lerContas(corpo: unknown): { ok: true; contas: ContaNova[] } | { ok: false; erro: string } {
  const lista = (corpo as { bills?: unknown } | null)?.bills;
  if (!Array.isArray(lista) || lista.length === 0) return { ok: false, erro: "bills: lista de contas obrigatória" };
  if (lista.length > MAX_CONTAS) return { ok: false, erro: `no máximo ${MAX_CONTAS} contas por pedido` };
  const contas: ContaNova[] = [];
  for (const [i, x] of lista.entries()) {
    const b = (x ?? {}) as Record<string, unknown>;
    const onde = `conta ${i + 1}`;
    if (typeof b.month !== "string" || !MES.test(b.month)) return { ok: false, erro: `${onde}: month AAAA-MM` };
    const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim() : "";
    if (!name || name.length > 120) return { ok: false, erro: `${onde}: name de 1 a 120 caracteres` };
    if (!inteiro(b.planned_cents) || b.planned_cents <= 0 || b.planned_cents > MAX_CENTS) {
      return { ok: false, erro: `${onde}: planned_cents inteiro e positivo` };
    }
    const due_day = b.due_day ?? null;
    if (due_day !== null && (!inteiro(due_day) || due_day < 1 || due_day > 31)) return { ok: false, erro: `${onde}: due_day de 1 a 31` };
    const cur = b.installment_current ?? null;
    const tot = b.installment_total ?? null;
    if ((cur === null) !== (tot === null)) return { ok: false, erro: `${onde}: parcela atual e total vão juntas` };
    if (tot !== null && (!inteiro(cur) || !inteiro(tot) || tot < 1 || tot > 360 || cur < 0 || cur > tot)) {
      return { ok: false, erro: `${onde}: parcela de 0/N a N/N, N até 360` };
    }
    const category = b.category ?? null;
    if (category !== null && !(CATEGORIES as readonly unknown[]).includes(category)) {
      return { ok: false, erro: `${onde}: category fora da lista (${CATEGORIES.join(", ")})` };
    }
    if (b.paid != null && typeof b.paid !== "boolean") return { ok: false, erro: `${onde}: paid é true ou false` };
    if (b.recurring != null && typeof b.recurring !== "boolean") return { ok: false, erro: `${onde}: recurring é true ou false` };
    contas.push({
      month: b.month,
      name,
      planned_cents: b.planned_cents,
      due_day: due_day as number | null,
      installment_current: cur as number | null,
      installment_total: tot as number | null,
      category: category as string | null,
      paid: b.paid === true,
      // o mesmo padrão de POST /api/bills: a conta segue para o mês seguinte
      recurring: b.recurring !== false,
    });
  }
  return { ok: true, contas };
}

/**
 * A categoria da conta: o que o Jean já confirmou para este nome vence; depois a sugestão do assistente (marcada
 * 'llm', não treina o modelo); depois o palpite do corpus e das regras; por fim o padrão das regras.
 */
export function categoriaDa(conta: Pick<ContaNova, "name" | "category">, palpite: Guess | null): Guess {
  if (palpite?.source === "user") return palpite;
  if (conta.category) return { category: conta.category, source: "llm" };
  return palpite ?? { category: RULES_FALLBACK, source: "auto" };
}

async function usuarioDoAssistente(): Promise<number | null> {
  const nome = env("ASSISTENTE_USUARIO")?.trim();
  if (nome) {
    const [u] = await sql`select id from users where username = ${nome}`;
    return u ? (u.id as number) : null;
  }
  const us = await sql`select id from users order by id limit 2`;
  return us.length === 1 ? (us[0].id as number) : null;
}

export type ContaGravada = { id: number; month: string; name: string; planned_cents: number };

/** Grava as contas do usuário. A que já existe no mês (mesmo nome e valor) não duplica: volta em `repetidas`. */
export async function criarContas(userId: number, contas: ContaNova[]) {
  const modelo = await getCategoryModel(userId);
  const criadas: ContaGravada[] = [];
  const repetidas: ContaGravada[] = [];
  for (const c of contas) {
    const [ja] = await sql`select id from bills
      where user_id = ${userId} and month = ${c.month} and lower(name) = lower(${c.name}) and planned_cents = ${c.planned_cents}
      limit 1`;
    if (ja) {
      repetidas.push({ id: ja.id, month: c.month, name: c.name, planned_cents: c.planned_cents });
      continue;
    }
    const { category, source } = categoriaDa(c, classify(c.name, modelo));
    const [row] = await sql`insert into bills ${sql({
      user_id: userId,
      month: c.month,
      name: c.name,
      category,
      category_source: source,
      planned_cents: c.planned_cents,
      actual_cents: null,
      paid: c.paid,
      pay_method: null,
      installment_current: c.installment_current,
      installment_total: c.installment_total,
      due_day: c.due_day,
      recurring: c.recurring,
      sort_order: 0,
      card_id: null,
      principal_cents: null,
    })} returning id`;
    criadas.push({ id: row.id, month: c.month, name: c.name, planned_cents: c.planned_cents });
  }
  return { criadas, repetidas };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

/** O handler inteiro de POST /api/assistente/contas (as duas apps só chamam isto). */
export async function receberContas(request: Request): Promise<Response> {
  if (!chaveConfere(request.headers.get("authorization"), env("ASSISTENTE_CHAVE"))) {
    return json({ error: "unauthorized" }, 401);
  }
  const lido = lerContas(await request.json().catch(() => null));
  if (!lido.ok) return json({ error: lido.erro }, 400);
  const userId = await usuarioDoAssistente();
  if (!userId) return json({ error: "usuário do assistente não configurado" }, 503);
  const r = await criarContas(userId, lido.contas);
  return json(r, r.criadas.length ? 201 : 200);
}
