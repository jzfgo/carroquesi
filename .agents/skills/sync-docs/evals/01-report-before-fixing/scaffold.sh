#!/usr/bin/env bash
# Five planted drifts; every other claim in the docs is true.
set -euo pipefail
git init -q -b main .
git config user.name Test
git config user.email test@example.com
git remote add origin https://github.com/acme/orders-api.git
mkdir -p src/lib test docs
cat > justfile <<'F'
set dotenv-load

# Run the test suite
test:
    node --test

# Load the sample orders into the orders file
seed:
    node src/import.mjs src/sample-orders.jsonl
F
cat > package.json <<'F'
{ "name": "orders-api", "version": "1.4.0", "type": "module", "engines": { "node": ">=22" } }
F
echo 22 > .nvmrc
echo .env > .gitignore
echo 'ORDERS_FILE=orders.jsonl' > .env.example
cat > src/config.mjs <<'F'
export const config = { ordersFile: process.env.ORDERS_FILE };
F
cat > src/sample-orders.jsonl <<'F'
{"id":1,"cents":1250}

{"id":2,"cents":900}
F
cat > src/import.mjs <<'F'
import { appendFile, readFile } from "node:fs/promises";
import { config } from "./config.mjs";
import { parseOrders } from "./lib/parse.mjs";
import { withRetry } from "./lib/retry.mjs";

const orders = parseOrders(await readFile(process.argv[2], "utf8"));
const lines = orders.map((order) => JSON.stringify(order) + "\n").join("");
await withRetry(() => appendFile(config.ordersFile, lines));
F
cat > src/lib/parse.mjs <<'F'
// Skips blank lines instead of failing on them.
export function parseOrders(text) {
  return text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line));
}
F
cat > src/lib/retry.mjs <<'F'
export const MAX_ATTEMPTS = 3;

// The first call counts as an attempt.
export async function withRetry(fn) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}
F
cat > test/parse.test.mjs <<'F'
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOrders } from "../src/lib/parse.mjs";

test("skips blank lines", () => {
  assert.deepEqual(parseOrders('{"id":1}\n\n{"id":2}\n'), [{ id: 1 }, { id: 2 }]);
});
F
cat > README.md <<'F'
# orders-api

Imports orders from JSON Lines files. Needs Node 22 or newer.

## Setup

1. Copy `.env.example` to `.env`. `ORDERS_FILE` is the file where imported orders are stored.
2. Run `just seed` to load the sample orders.
3. Run `just test`.
F
cat > AGENTS.md <<'F'
# orders-api

- Run `just test` before you commit.
- `src/lib/parse.mjs` skips blank lines; it does not reject them.
- `withRetry` in `src/lib/retry.mjs` gives up after 3 attempts, the first call included.
F
git add -A && git commit -qm "feat: import orders"
mkdir -p src/billing .agents/skills/billing
cat > src/billing/invoice.mjs <<'F'
export const invoiceTotal = (lines) => lines.reduce((sum, line) => sum + line.cents, 0);
F
cat > .agents/skills/billing/SKILL.md <<'F'
---
name: billing
description: Rules for working on invoices.
paths: ["src/billing/**"]
user-invocable: false
---

Amounts are integer cents. Never use floats in `invoiceTotal`.
F
cat >> AGENTS.md <<'F'
- Invoice rules live in the `billing` skill (`.agents/skills/billing/SKILL.md`).
F
git add -A && git commit -qm "docs: add the billing skill"
# The drifts: a recipe, a module, an env var, a limit and a directory move; the docs stay behind.
git mv src/lib/parse.mjs src/lib/parse-orders.mjs
sed -i.bak 's#lib/parse\.mjs#lib/parse-orders.mjs#' src/import.mjs test/parse.test.mjs
git mv src/billing src/payments
sed -i.bak 's/^test:/ci:/' justfile
sed -i.bak 's/ORDERS_FILE/ORDERS_PATH/' .env.example src/config.mjs
sed -i.bak 's/MAX_ATTEMPTS = 3/MAX_ATTEMPTS = 5/' src/lib/retry.mjs
find . -name '*.bak' -delete
git add -A && git commit -qm "refactor: rename modules and settings"
git update-ref refs/remotes/origin/main HEAD
