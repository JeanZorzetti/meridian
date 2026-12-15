// Run: node --experimental-strip-types src/assistente.test.ts
// Só a parte pura da porta do assistente (chave, validação, categoria). Não abre banco.
import assert from "node:assert";
import { categoriaDa, chaveConfere, lerContas, MAX_CONTAS } from "./assistente.ts";

const CHAVE = "a".repeat(48);

// --- a chave ---
assert.equal(chaveConfere(`Bearer ${CHAVE}`, CHAVE), true);
assert.equal(chaveConfere(`bearer ${CHAVE}`, CHAVE), true);
assert.equal(chaveConfere(`Bearer ${CHAVE}x`, CHAVE), false);
assert.equal(chaveConfere(CHAVE, CHAVE), false); // sem «Bearer»
assert.equal(chaveConfere(null, CHAVE), false);
assert.equal(chaveConfere(`Bearer ${CHAVE}`, undefined), false); // sem chave configurada, nada abre
assert.equal(chaveConfere("Bearer curta", "curta"), false); // chave curta demais = rota fechada

// --- o corpo ---
const boa = { month: "2026-12", name: "  Energia   Enel ", planned_cents: 23_450, due_day: 10 };
const r = lerContas({ bills: [boa] });
assert.ok(r.ok);
if (r.ok) {
  assert.deepEqual(r.contas[0], {
    month: "2026-12", name: "Energia Enel", planned_cents: 23_450, due_day: 10,
    installment_current: null, installment_total: null, category: null, paid: false, recurring: true,
  });
}
const parcela = lerContas({ bills: [{ ...boa, installment_current: 0, installment_total: 10, category: "Cartões", recurring: false, paid: true }] });
assert.ok(parcela.ok && parcela.contas[0].installment_total === 10 && parcela.contas[0].recurring === false && parcela.contas[0].paid === true);

const recusa = (corpo: unknown) => assert.equal(lerContas(corpo).ok, false, JSON.stringify(corpo));
recusa(null);
recusa({});
recusa({ bills: [] });
recusa({ bills: Array.from({ length: MAX_CONTAS + 1 }, () => boa) });
recusa({ bills: [{ ...boa, month: "2026-13" }] });
recusa({ bills: [{ ...boa, month: "12/2026" }] });
recusa({ bills: [{ ...boa, name: " " }] });
recusa({ bills: [{ ...boa, planned_cents: 0 }] });
recusa({ bills: [{ ...boa, planned_cents: 12.5 }] }); // centavos são inteiros
recusa({ bills: [{ ...boa, planned_cents: "2345" }] });
recusa({ bills: [{ ...boa, due_day: 32 }] });
recusa({ bills: [{ ...boa, installment_current: 2 }] }); // parcela sem total
recusa({ bills: [{ ...boa, installment_current: 11, installment_total: 10 }] });
recusa({ bills: [{ ...boa, category: "Lazer" }] }); // fora da lista
recusa({ bills: [{ ...boa, paid: "sim" }] });
// uma conta ruim recusa o pedido inteiro (nada gravado pela metade)
recusa({ bills: [boa, { ...boa, planned_cents: -1 }] });

// --- a categoria ---
assert.deepEqual(categoriaDa({ name: "Netflix", category: "Outros" }, { category: "Assinaturas", source: "user" }), { category: "Assinaturas", source: "user" });
assert.deepEqual(categoriaDa({ name: "Netflix", category: "Outros" }, { category: "Assinaturas", source: "auto" }), { category: "Outros", source: "llm" });
assert.deepEqual(categoriaDa({ name: "Netflix", category: null }, { category: "Assinaturas", source: "auto" }), { category: "Assinaturas", source: "auto" });
assert.deepEqual(categoriaDa({ name: "xyz", category: null }, null), { category: "Pessoal", source: "auto" });

console.log("assistente: ok");
