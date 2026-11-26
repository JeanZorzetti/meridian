import { getMonthView } from "@meridian/db";
import { cycleMonthOf } from "@meridian/core/budget";
import { requireUser } from "@/lib/auth";
import BudgetApp from "@/components/BudgetApp";

// Reads cookies through requireUser(), so it is dynamic by construction — there
// is no build-time render of this page to get wrong.
export default async function Page() {
  const user = await requireUser();
  const now = new Date();
  const month = cycleMonthOf(now); // o mês financeiro vira no dia 5
  const initial = await getMonthView(user.id, month, now);

  return (
    <main className="min-h-screen">
      <BudgetApp initial={initial} username={user.username} />
    </main>
  );
}
