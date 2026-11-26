-- O mês financeiro da casa vira no dia 5 (CYCLE_START_DAY em
-- packages/core/src/budget.ts): '2026-11' vai de 05/11 a 04/12.
-- Até aqui a coluna `month` dos gastos era o mês do calendário da data. Uma
-- compra feita entre os dias 1 e 4 passa a pertencer ao mês anterior.
-- spent_on − 4 dias cai no mês certo: 04/11 → 31/10 ('2026-10'), 05/11 → 01/11.
-- Contas, entradas, faturas e metas já são guardadas por mês e não mudam.

update daily_spends
set month = to_char(spent_on - 4, 'YYYY-MM')
where month <> to_char(spent_on - 4, 'YYYY-MM');

update meat_purchases
set month = to_char(spent_on - 4, 'YYYY-MM')
where month <> to_char(spent_on - 4, 'YYYY-MM');
