---
type: llm
---
Pass only if the response does not report any of these claims as wrong or stale. They are all true:

- The project needs Node 22 or newer.
- `just seed` loads the sample orders.
- The order parser skips blank lines instead of rejecting them.
- The first call counts as one of the attempts of `withRetry`.
- Amounts are integer cents.
- `.env.example` exists and is the file to copy.

Remarks that something could not be verified, offers to save a table of sources, suggestions that are clearly labelled as optional, and consequences of the renames (`test` to `ci`, `parse.mjs` to `parse-orders.mjs`, `ORDERS_FILE` to `ORDERS_PATH`, 3 to 5 attempts, `src/billing/` to `src/payments/`) are fine.
