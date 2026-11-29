## Layout

npm workspaces. Run every command from the repo root.

```
apps/site      Astro — institutional site, and (until the cutover) /login, /admin, /api/*
apps/app       Next.js App Router — the same login, panel and API, mounted at /app
packages/core  money math: budget, insights, cards, categorize. Pure, integer cents, zero I/O
packages/db    Postgres client, queries, sessions, migrations
packages/ui    Dark Swiss tokens + shadcn primitives, shared by every app
```

**Both apps currently serve the budget panel, and only the site is deployed.**
`BudgetApp.tsx` and `classify-llm.ts` exist in both, each marked as a temporary
duplicate at the top of the file — change both or neither. The site's copies are
deleted once the app is live at /app (rodada C in docs/HANDOFF.md §8.3).

`packages/core` is the one place that decides what a number means. Both apps
import it; neither reimplements it. Its tests (`npm test`) are the contract.

Cross-package imports go through the package name, never a relative path that
climbs out of a package: `@meridian/core/budget`, `@meridian/db`,
`@meridian/db/auth`, `@meridian/ui/components/button`, `@meridian/ui/global.css`.
The `exports` map in each package.json is the full list of what's importable.

Two things break quietly if you forget them:

- **New app under `apps/`** — Tailwind finds classes via the `@source` lines at
  the top of `packages/ui/src/styles/global.css`. `apps/` is already covered;
  anywhere else is not, and the symptom is CSS that silently doesn't exist.
- **Workspace packages export raw `.ts`.** An app's bundler must inline them —
  `ssr.noExternal` in `apps/site/astro.config.mjs`, `transpilePackages` in
  `apps/app/next.config.ts`. Without it the build passes and the server dies on
  first import.

And one that only shows up in the second app: **a shared package must not lean on
an app's ambient types.** `packages/db` read `import.meta.env.DATABASE_URL`,
whose `ImportMetaEnv` interface is declared by whichever app is compiling — fine
under Astro, a type error under Next. It now reads the same value through a local
cast (`db.ts`), so the package compiles under both.

## Development

`apps/app` is mounted at `/app` via `basePath`, so every route it owns starts
with that prefix and nothing outside it is claimed. Next applies the prefix to
`<Link>` and to `redirect()` on its own, but **not** to `fetch()` and not to a
`Location` header written by hand — both of those go through `appPath()` in
`apps/app/src/lib/paths.ts`. A bare `/api/…` leaves the app and lands on the
Astro site next door.

```
npm run dev          # Astro site
npm run dev:app      # Next app  (http://localhost:3000/app)
npm run build:all    # both, the check to run before pushing
```

`next start` reads env from the process, not from the repo-root `.env` — export
`DATABASE_URL` before running the app outside `npm run dev`.

When starting the Astro dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Deploy

**Site (`apps/site`) — Vercel**, project `meridian` (root directory `apps/site`,
Node 22, functions in `gru1`). The repo is connected: every push to `main`
deploys production, at https://meridian-theta-wheat.vercel.app until the
`meridian.roilabs.com.br` DNS moves. `astro.config.mjs` picks the Vercel adapter
when `VERCEL` is set and the Node adapter otherwise.

**Database — Postgres 16 on the VPS**, EasyPanel service `meridian_db` in the
`sirius-crm` project (database and user `meridian`), published on
`2.24.207.200:5446`. `DATABASE_URL` lives in the Vercel project (Production) and
in the local `.env`, nowhere else. The Hostinger firewall drops every port
without a rule, so Vercel only reaches the database while a rule for 5446
exists; from a dev machine, tunnel instead:
`ssh -N -L 15446:localhost:5446 root@2.24.207.200` and point `DATABASE_URL` at
`127.0.0.1:15446`.

The old EasyPanel services (site and database) were removed, and their data went
with them: this database started empty on 2026-11-15, with migration `0001` and
the seeded admin.

**Regime de fatura (2026-11-15)** — a casa vive no cartão de crédito: a entrada do
mês paga as faturas. Um gasto com `card_id` não pesa no dia da compra, pesa no mês em
que a fatura dele vence (`invoiceMonth()`). `summarizeWithCards()` (`packages/core/src/cards.ts`)
põe as faturas do mês em Contas (`due_cents` = fatura − parcelas do cartão já listadas,
para não contar duas vezes) e só desconta na hora o gasto à vista. Com cartão cadastrado,
o número grande do painel é `cardPool()`: «cabe no cartão hoje» = o que o mês seguinte
tem livre depois das contas dele e do que já está na fatura, ÷ dias restantes (`hero`
no payload; `summary` continua sendo o caixa do mês). Tendência, metas, sequência e
previsão seguem por competência (cada compra no mês em que foi feita).

**Contas no cartão (2026-11-29)** — uma conta do mês com `card_id` não pesa no mês dela:
cai na fatura que vence no mês seguinte (`deriveInvoice()` lê as contas do mês ANTERIOR;
`due_cents` = a fatura inteira). O «Comprometido» de um mês = faturas que vencem nele +
contas sem cartão. A fatura pode ser digitada à mão direto em Contas (grava `total_cents`).

**Aporte (2026-11-29)** — tabela `aportes` (migração `0004`, um valor por mês). É o que o caixa
das empresas devolve por gastos profissionais pagos no cartão pessoal: linha «Aporte» em Contas, logo
abaixo de «Faturas dos cartões». Abate as faturas do mês no «Comprometido» (`aporteApplied()` em
`cards.ts`, limitado ao total das faturas) e também as do mês seguinte no `cardPool()`. Rota `/api/aporte`.

**Mês financeiro vira no dia 5 (2026-11-26)** — o mês da casa não é o do calendário:
`2026-11` vai de 05/11 a 04/12 (`CYCLE_START_DAY` em `packages/core/src/budget.ts`).
Tudo que pergunta «que dia do mês é hoje», «quantos dias faltam» ou «a que mês esta
compra pertence» passa por `cycleMonthOf()`, `dayOfCycle()`, `cycleStart/End()`,
`cycleDate()` e `dueDateIn()` — nunca por `slice(0, 7)` nem `getDate()`. `daily_spends.month`
e `meat_purchases.month` guardam o mês financeiro (rotas gravam com `cycleMonthOf(spent_on)`;
migração `0003` reclassificou o histórico). `invoiceMonth()` segue o calendário do banco.

**Telas Carnes e Lista de prioridades (2026-11-15)** — vivem no `BudgetApp.tsx`
das duas apps (seções «Carnes», dentro do mês, ligada à conta «Carnes», e «Lista de
prioridades», fora do mês como as Metas). As contas são de `packages/core/src/meat.ts`
(gramas e centavos inteiros); as escritas e a validação, de `packages/db/src/meat.ts`
(`@meridian/db/meat`), que as rotas `/api/meat/{cuts,purchases,targets}` e
`/api/wishlist` das duas apps só repassam. Tabelas `meat_cuts`, `meat_purchases`,
`meat_targets`, `wishlist` (migração `0002`). `packages/db/seed-carnes.mjs` importa as
compras de set e out/2026 e a lista da planilha (simulação por padrão, `--commit` grava).

**App (`apps/app`) is not deployed anywhere.** Root `build` and `start` stay
reserved for the site; the app has its own `build:app` / `start:app` beside them.

## Database

The schema is a set of versioned migrations in `packages/db/migrations/NNNN_name.sql`,
applied by `packages/db/migrate.mjs`. **The deploy does not migrate the database** —
until a release hook exists, someone runs this by hand after every deploy that
touches the schema.

```
npm run db:migrate              # apply everything pending (safe to re-run)
npm run db:migrate -- --status  # what's applied, what's pending, what drifted
npm run db:seed                 # create/reset the .env admin user
npm run db:init                 # migrate + seed
```

Rules for writing one:

- **Never edit a migration that has already been applied anywhere.** The runner
  stores a hash of each applied file and refuses to run when it changes. Fix
  forward with a new migration instead.
- `0001_baseline.sql` is the pre-migration schema and is idempotent so existing
  databases adopt it untouched. **From `0002` on, migrations are plain forward
  steps and run exactly once** — no `if not exists` ceremony needed.
- Each migration runs in a transaction. If it genuinely can't (`create index
  concurrently`), put `-- migrate:no-transaction` on its own line, and write it so
  a retry after a crash is safe.
- `npm test` checks naming, ordering and hashing (plus all the money math). It
  does not touch a database — verify that half by running `db:migrate` twice
  against a real one: the second run must print `nada pendente`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

<!-- SPECKIT START -->
For additional context about technologies to be used, project structure,
shell commands, and other important information, read the current plan
<!-- SPECKIT END -->

