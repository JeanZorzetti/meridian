// Budget math — the single source of truth for the "mesada diária dinâmica"
// method. Money is integer cents everywhere; never a float in the money path.

export interface Income {
  amount_cents: number;
}

export interface Bill {
  planned_cents: number;
  actual_cents: number | null;
  paid: boolean;
  installment_current?: number | null;
}

/** O que uma conta pesa no mês dela. Parcela 0/N é compra feita agora cuja 1ª
 *  parcela vence no mês seguinte: aparece na lista, mas pesa zero até o rollover
 *  a transformar em 1/N (2026-12-14). */
export function billCost(b: { planned_cents: number; actual_cents: number | null; installment_current?: number | null }): number {
  if (b.installment_current === 0) return 0;
  return b.actual_cents ?? b.planned_cents;
}

export interface Spend {
  amount_cents: number;
  spent_on: string; // 'YYYY-MM-DD'
  category?: string;
}

export interface Summary {
  income_cents: number;
  committed_cents: number;
  sobra_cents: number;
  spent_cents: number;
  remaining_cents: number;
  days_in_month: number;
  days_remaining: number;
  per_day_cents: number; // remaining ÷ days left — the live "pode gastar hoje"
  per_day_start_cents: number; // sobra ÷ days-in-month — the month's baseline
  unpaid_cents: number;
  paid_cents: number;
  burndown: { day: number; spent_cents: number; remaining_cents: number }[];
  by_category: { category: string; cents: number }[]; // daily spends grouped, desc
  // Credit layer (src/lib/cards.ts). Defaults below mean "no cards": identical
  // to committed_cents / zero, so a user who never touches cards sees no change.
  cash_out_cents: number; // liquidity view — committed_cents with card bills swapped for their invoice's real/expected total
  interest_cents: number; // juros/tarifas embutidos nas parcelas financiadas deste mês
  card_spent_cents: number; // compras no cartão feitas no mês (pesam na fatura, não aqui) — 0 sem cartão
}

/** "R$ 6.328,18" | " R$  -   " | "-R$ 852,39" -> integer cents. */
export function brlToCents(raw: string | number | null | undefined): number {
  if (raw == null) return 0;
  const s = String(raw).trim();
  if (s === "") return 0;
  const negative = s.includes("-");
  const cleaned = s.replace(/[^\d.,]/g, ""); // keep digits, dots, commas
  if (!/\d/.test(cleaned)) return 0;
  const normalized = cleaned.replace(/\./g, "").replace(",", "."); // '.' thousands, ',' decimal
  const value = parseFloat(normalized);
  if (Number.isNaN(value)) return 0;
  const cents = Math.round(value * 100);
  return negative ? -cents : cents;
}

function groupThousands(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** 632818 -> "R$ 6.328,18". */
export function centsToBRL(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const reais = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, "0");
  return `${neg ? "-" : ""}R$ ${groupThousands(reais)},${dec}`;
}

// ---- o mês financeiro ------------------------------------------------------
// A casa não vive do dia 1 ao 30: o mês vira no dia CYCLE_START_DAY, junto com
// a entrada e a virada dos cartões. O mês '2026-11' vai de 05/11 a 04/12, e
// 05/12 já é '2026-12'. Todo lugar que pergunta "que dia do mês é hoje", "quantos
// dias faltam" ou "a que mês esta compra pertence" passa pelas funções abaixo.
// (As faturas não: invoiceMonth() em cards.ts segue o calendário do banco.)
export const CYCLE_START_DAY = 5;

const DAY_MS = 86400000;
type DateLike = string | Date; // 'YYYY-MM-DD' ou um Date lido no fuso local

function parts(d: DateLike): [number, number, number] {
  if (typeof d === "string") {
    const [y, m, dd] = d.slice(0, 10).split("-").map(Number);
    return [y, m, dd];
  }
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
}
/** Dias desde a época, sem fuso nem horário de verão no caminho. */
function dayNumber(d: DateLike): number {
  const [y, m, dd] = parts(d);
  return Math.round(Date.UTC(y, m - 1, dd) / DAY_MS);
}
function fromDayNumber(n: number): string {
  const d = new Date(n * DAY_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** O mês financeiro ('YYYY-MM') a que um dia pertence: antes do dia da virada,
 *  ainda é o mês anterior. */
export function cycleMonthOf(d: DateLike): string {
  let [y, m, dd] = parts(d);
  if (dd < CYCLE_START_DAY) {
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** Primeiro dia do mês financeiro: '2026-11' → '2026-11-05'. */
export function cycleStart(month: string): string {
  return `${month}-${String(CYCLE_START_DAY).padStart(2, "0")}`;
}

/** Último dia do mês financeiro: '2026-11' → '2026-12-04'. */
export function cycleEnd(month: string): string {
  return fromDayNumber(dayNumber(cycleStart(month)) + daysInMonth(month) - 1);
}

/** A posição de um dia dentro do mês financeiro, 1-based: '2026-11-05' é o dia
 *  1 de '2026-11', '2026-12-04' é o 30. Fora do mês dá < 1 ou > daysInMonth(). */
export function dayOfCycle(month: string, d: DateLike): number {
  return dayNumber(d) - dayNumber(cycleStart(month)) + 1;
}

/** O dia `day` (1-based) do mês financeiro, como 'YYYY-MM-DD'. */
export function cycleDate(month: string, day: number): string {
  return fromDayNumber(dayNumber(cycleStart(month)) + day - 1);
}

/** Quando cai, dentro do mês financeiro, uma conta que vence no dia `dueDay`:
 *  dia 10 de '2026-11' é 10/11; dia 3 é 03/12 (depois da virada do dia 5). */
export function dueDateIn(month: string, dueDay: number): string {
  const [y, m] = month.split("-").map(Number);
  const inNext = dueDay < CYCLE_START_DAY;
  const d = new Date(Date.UTC(y, m - 1 + (inNext ? 1 : 0), 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(dueDay, last)).padStart(2, "0")}`;
}

/** Dias do mês financeiro 'YYYY-MM'. Do dia 5 ao dia 5 seguinte cabem
 *  exatamente os dias do mês do calendário de mesmo nome (05/11–04/12 = 30). */
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate(); // day 0 of next month = last day of this
}

/** Dias de `today` até o fim do mês financeiro, contando hoje. Clamped to ≥1. */
export function daysRemaining(month: string, today: Date): number {
  const total = daysInMonth(month);
  const current = cycleMonthOf(today);
  if (current < month) return total; // month still ahead → whole month
  if (current > month) return 1; // month already past → clamp
  return Math.max(1, total - dayOfCycle(month, today) + 1); // current month
}

export interface MonthLedger {
  month: string; // 'YYYY-MM'
  sobra_cents: number; // income − committed: the month's discretionary pool
  spends: Spend[];
}

export interface Streak {
  days: number;
  since: string | null; // 'YYYY-MM-DD' — oldest day of the run
  through: string | null; // newest day of the run (yesterday, while it's alive)
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Consecutive days, up to yesterday, whose spend stayed within that day's
 *  allowance — the same number the hero showed that morning, rebuilt with the
 *  formula summarize() uses: floor(remaining before the day / days still to go).
 *
 *  Crosses months on purpose: a streak resetting on the 1st would wipe 20 days
 *  the user never blew. Only months carrying an income/bill row take part — no
 *  sobra means no allowance, and "no rows" isn't "was disciplined" (the line
 *  db.ts draws for spend history). Today never counts: it's still open and an
 *  11pm spend can still blow it — today's status is the hero number itself.
 *
 *  ponytail: a day with no rows counts as inside. In the rows, "spent nothing"
 *  and "forgot to log" are the same record — none — so this rewards silence.
 *  daily_spends.created_at (added without UI for exactly this) is the signal
 *  that separates them: with it the rule becomes "logged that day AND stayed
 *  within". Switch once enough created_at history exists that the stricter rule
 *  won't retroactively zero a real streak. */
export function streak(ledgers: MonthLedger[], today: Date): Streak {
  const days = new Map<string, { spent: number; allowance: number }>();
  for (const l of ledgers) {
    const n = daysInMonth(l.month);
    const byDay = new Array(n + 1).fill(0);
    for (const s of l.spends) {
      const d = dayOfCycle(l.month, s.spent_on);
      if (d >= 1 && d <= n) byDay[d] += s.amount_cents;
    }
    let remaining = l.sobra_cents;
    for (let d = 1; d <= n; d++) {
      days.set(cycleDate(l.month, d), {
        spent: byDay[d],
        allowance: Math.floor(remaining / (n - d + 1)),
      });
      remaining -= byDay[d];
    }
  }

  let count = 0;
  let since: string | null = null;
  let through: string | null = null;
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  for (;;) {
    const day = days.get(isoDate(cursor));
    // A missing day stops the run: either a month with no rows or one outside
    // the ledger window — neither is evidence of anything.
    // max(0, ·) keeps a month whose sobra went negative from being a dead zone
    // where even a zero-spend day breaks the run.
    if (!day || day.spent > Math.max(0, day.allowance)) break;
    count++;
    through ??= isoDate(cursor);
    since = isoDate(cursor);
    cursor.setDate(cursor.getDate() - 1);
  }
  return { days: count, since, through };
}

export function summarize(
  incomes: Income[],
  bills: Bill[],
  spends: Spend[],
  month: string,
  today: Date,
): Summary {
  const income_cents = incomes.reduce((a, i) => a + i.amount_cents, 0);
  const committed_cents = bills.reduce((a, b) => a + billCost(b), 0);
  const sobra_cents = income_cents - committed_cents;
  const spent_cents = spends.reduce((a, s) => a + s.amount_cents, 0);
  const remaining_cents = sobra_cents - spent_cents;

  const days_in_month = daysInMonth(month);
  const days_remaining = daysRemaining(month, today);
  const per_day_cents = Math.floor(remaining_cents / days_remaining);
  const per_day_start_cents = Math.floor(sobra_cents / days_in_month);

  const unpaid_cents = bills.reduce((a, b) => a + (b.paid ? 0 : billCost(b)), 0);
  const paid_cents = committed_cents - unpaid_cents;

  const byDay = new Array(days_in_month + 1).fill(0);
  for (const s of spends) {
    const d = dayOfCycle(month, s.spent_on);
    if (d >= 1 && d <= days_in_month) byDay[d] += s.amount_cents;
  }
  const burndown: Summary["burndown"] = [];
  let cum = 0;
  for (let day = 1; day <= days_in_month; day++) {
    cum += byDay[day];
    burndown.push({ day, spent_cents: byDay[day], remaining_cents: sobra_cents - cum });
  }

  const catMap = new Map<string, number>();
  for (const s of spends) {
    const cat = s.category?.trim() || "Outros";
    catMap.set(cat, (catMap.get(cat) ?? 0) + s.amount_cents);
  }
  const by_category = [...catMap.entries()]
    .map(([category, cents]) => ({ category, cents }))
    .sort((a, b) => b.cents - a.cents);

  return {
    income_cents,
    committed_cents,
    sobra_cents,
    spent_cents,
    remaining_cents,
    days_in_month,
    days_remaining,
    per_day_cents,
    per_day_start_cents,
    unpaid_cents,
    paid_cents,
    burndown,
    by_category,
    cash_out_cents: committed_cents,
    interest_cents: 0,
    card_spent_cents: 0,
  };
}
