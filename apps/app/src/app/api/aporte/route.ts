import { sql } from "@meridian/db";
import { apiUser } from "@/lib/auth";
import { json, isMonth } from "@/lib/api";

// Upsert por mês: o aporte é um valor só por mês. Zero apaga a linha.
export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return json({ error: "unauthorized" }, 401);
  const b = await request.json().catch(() => null);
  const cents = Math.trunc(Number(b?.amount_cents));
  if (!b || !isMonth(b.month) || !Number.isFinite(cents) || cents < 0) {
    return json({ error: "month (YYYY-MM) e amount_cents ≥ 0 obrigatórios" }, 400);
  }
  if (cents === 0) {
    await sql`delete from aportes where user_id = ${user.id} and month = ${b.month}`;
  } else {
    await sql`
      insert into aportes (user_id, month, amount_cents) values (${user.id}, ${b.month}, ${cents})
      on conflict (user_id, month) do update set amount_cents = excluded.amount_cents`;
  }
  return json({ ok: true });
}
