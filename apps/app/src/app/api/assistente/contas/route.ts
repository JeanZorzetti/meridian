import { receberContas } from "@meridian/db/assistente";

// O assistente do WhatsApp (Sirius) grava as contas lidas de um print. Sem apiUser(): a chave é conferida em
// packages/db/src/assistente.ts, e ela só cria contas.
export const POST = (request: Request) => receberContas(request);
