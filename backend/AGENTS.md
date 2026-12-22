# Backend Guidelines

> Repo-wide guidance lives in the root `AGENTS.md`.

## Feature Flag Management

- **Registry** — all known flags and defaults live in `backend/app/services/feature_flags.py`. Adding a flag = one `FlagDef` entry in `REGISTRY`.
- **Adding a new flag**: add `FlagDef` to `REGISTRY` + add constant to `frontend/src/lib/featureFlags.ts` + seed test data in `backend/scripts/seed.py` + add tests + gate the endpoint/UI
- **Granting/revoking**: `just backend feature <firebase_uid> <flag> on|off|reset`
- **Setting admin**: `just backend set-admin <firebase_uid>` — sets Firebase custom claim; user must refresh their token (up to 1 hour wait, or force-refresh in the app)

## Mutation Testing (mutmut)

Run with `just backend mutation` (or scope to a module with `just backend mutation "app.routers.purchases.*"`). Configured under `[tool.mutmut]` in `backend/pyproject.toml`. The recipe ignores `test_store_key.py`, `test_e2e_contract.py`, `test_quantity.py`, and `test_pack_text_vectors.py` because `mutmut` copies `backend/` into `mutants/` and cross-tree `../frontend/...` relative paths do not resolve there. Equivalent or deliberate best-effort survivors do not block; `/open-pr` runs it scoped to changed `app/services/**` and `app/routers/**` modules.

mutmut does not mutate decorated functions. Only `@staticmethod` and `@classmethod` are exempt, and no setting changes this. This is why routes are registered without a decorator (see Key conventions). The same limit applies in `app/services/`: a function under `@lru_cache` or a `@property` gets no mutants.

## Key conventions

- **API docs come from `description=`, never a docstring.** A route takes `description=` on its registration, and a schema field takes `Field(description=...)`. Both reach `openapi.json` and the JSDoc in `apiSchema.generated.ts`. A docstring is a comment and the ratchet counts it.
- **Endpoints are registered without a decorator.** Write the endpoint as a plain function, then register it on the line after the function, with the same arguments a decorator would take. Keep the registration next to its function, because registration order is route-matching order. Never write `@router.get(...)`: mutmut would make no mutants for the endpoint, and `tests/test_routes_undecorated.py` fails on any route decorator under `app/routers/`.

  ```python
  def get_list(list_and_user: MemberDep, session: CurrentSession):
      lst, current_user = list_and_user
      return _read_with_default(lst, session, current_user.id)


  router.get("/{list_id}", response_model=ListRead)(get_list)
  ```

- **Only the app logs at INFO.** `app/main.py` sets the `app` logger to INFO; libraries (`httpx`, `google_genai`) stay at WARNING. Every `logger.info` under `app/` reaches the Cloud Run logs, so use it for a job's few progress lines, never once per request.
- **A route a client can misuse gets a `description=`.** When the schema alone does not tell a client how the route behaves (it never rotates a key, it answers `null` on a repeat, it is safe to resend), state that in `description=` on the registration (`POST /account/api-key`). It goes into `openapi.json`, so clients outside the repo see it too. Route docstrings are comments, so they are not allowed. Leave `description=` out when the schema already says it all
- Type-checked with **ty** (`just backend typecheck`); warnings fail too. SQLModel types a model's class attributes as plain values, so a column used as an expression (`.in_()`, `.desc()`, `.is_(None)`, a join's `==`) goes through `col()`: `col(ListItem.name).in_(names)`. Tests read rows with `session.get_one()`, which raises on a missing row, and keep `session.get()` for checking that a row is gone
- Layer and router-independence contracts live in `backend/pyproject.toml` (`[tool.importlinter]`) and run inside `just backend lint`: imports flow downward (`app.main → app.routers → app.dependencies → app.services → app.schemas → app.db → app.core`) and routers do not import each other
- ORM: **SQLModel** (canonical FastAPI approach). Migrations via **Alembic**. Local dev runs on SQLite, which cannot alter a column or add and drop constraints in place — wrap those in `op.batch_alter_table()`. The test suite builds its schema from the models. Its in-memory SQLite skips foreign key checks, which Postgres always runs: a test that relies on a foreign key (a delete across tables, which must go children first, or a write that must point at an existing row) takes the `foreign_keys_enforced` fixture. The harness also serialises every request on one connection (`StaticPool`), so a unique-index race never happens by itself: a test of the losing side takes the `lose_commit_race` fixture, which makes the next commit raise the `IntegrityError` Postgres would. Only `tests/test_migrations.py` runs migrations, on a file-backed SQLite (an in-memory one vanishes when Alembic closes its connection), and it checks table and column names (not types or constraints) and the purchases backfill, not every migration's data. So a green suite proves little here. Batch mode rebuilds the table with a `CAST`, which can corrupt a type change; migration `465041cfdecb` branches on the dialect instead, and explains when to do that.
- Spend insights come only from `app/services/insights` (`compute_report`): one list, one month, computed live and read-only. Surfaces render its records and never recompute money; a line's amount and unit price come from `services/quantity.py`, pinned to `frontend/src/lib/quantityVectors.json` with the frontend's `itemCost.ts`. `scripts/spend_report.py` prints a report from any `DATABASE_URL` in a read-only session. See [ADR-023](../docs/decisions/023-spend-insights-computed-live.md)
- `is_admin` is a transient Python attribute on `User`, read from Firebase JWT custom claim `decoded.get("is_admin", False)` — never stored in the DB
- Every endpoint that answers items builds them with `services/item_read.read_items`, which adds the per-response facts (`purchase_ends_at`, `purchase_has_receipt`, `purchase_store`, `bought_by_weight`) to the `ItemRead`. Never return a `ListItem` row as an item, or the facts silently read as their defaults. `is_admin` is the one transient attribute left on an ORM object (`User`), set with `object.__setattr__` because SQLModel rejects undeclared fields
- Money fields are checked in `app/services/money.py`, not with Pydantic constraints: a constraint able to reject NaN crashes FastAPI's 422 handler when it echoes the value back. Every endpoint that prices an item calls the same guards, so one endpoint never stores what another refuses. A stored NaN would break every later read of the list
- A test that sends NaN or Infinity posts the JSON as text (`content=`), not with `json=`: httpx refuses to encode them, but other clients send them, so the server's rejection needs its own test
- A migration that moves data calls a helper in `app/services/` (`backfill_list_stores`, `backfill_all_defaults`, `merge_receipt_name_mapping_keys`) instead of holding the logic itself, because the test suite does not run most migrations. Select columns in such a helper, not whole models, as `backfill_list_stores` does: a model select names every column the current model has, so a column added by a later migration would break an upgrade from scratch
- A column derived from another one is a stored rule. `list_items.name_folded` holds `fold_name(name)`, kept in step by a model listener. A change to `fold_name` needs a migration that runs `backfill_name_folded` again, or stored names and searched names stop matching
- Migrations run while the old revision still serves (see the Dockerfile bullet below). A row the old code writes or renames after a backfill misses the new column's value. So a backfill rewrites only rows whose stored value differs, and a later production deploy runs it once more
- A one-off data backfill never enters the repo. It is an untracked script in a worktree of its own (so it imports `app.*` with the backend's environment, and no other branch's commit sweeps it in), tested locally, that only reports by default and writes with `--apply`. Its run builds the database URL inside the command (`$(neonctl connection-string …)`, see the root `AGENTS.md`). Post it on the Linear issue for the maintainer to review before it touches any database, then preview it on staging before production. Reset staging from production (`just staging-db-reset`) right **before** any PR it depends on merges into `develop`, which deploys staging: the container migrates on startup, and a reset after the deploy drops the new migration. Then run the script, then run it with `--apply`, look at cqs-stg.web.app, and only then run it in production. Afterwards, add its result on the issue, or record the script and its result in an ADR when they settle a decision. A backfill inside a migration has no separate dry run: the staging deploy is its preview
- The models declare no relationships, so a flush does not order deletes by foreign key. Code that deletes across tables flushes one layer at a time, children first (`delete_list`: items and scans before trips, everything before the list)
- Dockerized: `backend/Dockerfile` → deployed to Cloud Run; runs `alembic upgrade head` on startup
