-- Aporte: dinheiro que o caixa das empresas devolve à casa por gastos
-- profissionais pagos no cartão pessoal. Um valor por mês (mês financeiro);
-- abate as faturas que vencem nele no «Comprometido».
create table aportes (
  user_id int not null references users(id) on delete cascade,
  month text not null,
  amount_cents int not null check (amount_cents >= 0),
  primary key (user_id, month)
);
