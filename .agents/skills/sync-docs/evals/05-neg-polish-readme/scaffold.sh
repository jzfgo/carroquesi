#!/usr/bin/env bash
# Accurate docs with a clumsy intro: a prose job, not an audit.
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
cat > README.md <<'F'
# orders-api

This is a thing that is for orders. It does the importing of them and the files it does it from are JSON Lines ones. Node is needed and the version of it that is needed is 22 or a newer one.

## Setup

1. Copy `.env.example` to `.env`. `ORDERS_FILE` is the file where imported orders are stored.
2. Run `just seed` to load the sample orders.
3. Run `just test`.
F
git add -A && git commit -qm "docs: describe the project"
git update-ref refs/remotes/origin/main HEAD
