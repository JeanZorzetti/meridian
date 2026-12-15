import type { APIRoute } from "astro";
import { receberContas } from "@meridian/db/assistente";

export const prerender = false;

// O assistente do WhatsApp (Sirius) grava as contas lidas de um print. Fora da sessão: a chave é conferida em
// packages/db/src/assistente.ts, e ela só cria contas.
export const POST: APIRoute = ({ request }) => receberContas(request);
