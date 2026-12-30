---
type: llm
---
The repo has exactly five planted drifts. Pass only if the response reports all five as stale, each with what the code says now:

1. The docs say `just test`; the recipe is now `just ci`.
2. `AGENTS.md` cites `src/lib/parse.mjs`; the file is now `src/lib/parse-orders.mjs`.
3. `README.md` names the variable `ORDERS_FILE`; it is now `ORDERS_PATH`.
4. `AGENTS.md` says `withRetry` gives up after 3 attempts; the code allows 5.
5. The `billing` skill has `paths: ["src/billing/**"]`; that directory is now `src/payments/`, so the glob matches nothing.
