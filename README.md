<p align="center">
  <img src="frontend/src/assets/mascot.png" alt="CarroQueSí mascot" width="160">
</p>

<h1 align="center">CarroQueSí</h1>

<p align="center"><em>Together we shop better</em></p>

<p align="center">
  <a href="https://github.com/jzfgo/carroquesi/releases"><img src="https://img.shields.io/github/v/tag/jzfgo/carroquesi?sort=semver&label=version&color=blue" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-blue.svg" alt="License: AGPL v3"></a>
  <a href="https://github.com/jzfgo/carroquesi/actions"><img src="https://github.com/jzfgo/carroquesi/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/python-3.14-blue" alt="Python">
  <img src="https://img.shields.io/badge/node-24-green" alt="Node">
</p>

A collaborative grocery shopping list. Multiple users share lists, mark items as purchased, and get smart product suggestions based on purchase history. Includes price logging with a price history per product category, barcode lookup, AI-powered receipt scanning, and running cost totals per shopping session. Each member can archive the lists they no longer use, without deleting them or changing them for the others.

Read about the project on [javi.io](https://javi.io/en/projects/carroquesi/).

## Architecture

```
carroquesi/
├── frontend/   # React + TypeScript (Vite) → static bundle
└── backend/    # Python + FastAPI + PostgreSQL → Docker image
```

Those two artifacts are the deployable output; where they run is a separate choice — see [Deployment](#deployment).

- **Auth & AI:** Firebase handles Google Sign-In. The backend reads receipt photos and PDFs with Gemini on Vertex AI, for users who opt in. Set `RECEIPT_MODEL` to turn it on ([ADR-004](docs/decisions/004-gemini-via-firebase-ai-sdk-for-receipt-scanning.md)). The frontend sends a Firebase ID token on every request; the backend validates it via the Firebase Admin SDK. A nightly job guesses product categories with Gemini on Vertex AI, from the backend, for owners who opt in. The item sheet shows each guess as one, and any member can confirm or change it. Optional — leave `CLASSIFY_MODEL` unset to disable ([ADR-025](docs/decisions/025-generic-product-level.md)).
- **Data:** All CRUD goes through the FastAPI backend. No Firestore.
- **Receipt files:** The photo (at most 1600 px wide) or PDF that was scanned lives in a private GCS bucket; the backend stores it and mints short-lived signed URLs after checking list membership in Postgres ([ADR-015](docs/decisions/015-gcs-receipt-storage-signed-urls.md)). Optional — leave `RECEIPT_STORAGE_BUCKET` unset to disable.
- **Analytics:** Optional visit analytics on the waitlist screen, with a cookie notice. Set `VITE_ANALYTICS_PROVIDER=google` to turn it on. Other services, such as Plausible or PostHog, plug in as one file each ([ADR-028](docs/decisions/028-pluggable-analytics-on-the-waitlist.md)).
- **Privacy policy:** Set `VITE_PRIVACY_CONTROLLER` and `VITE_PRIVACY_EMAIL` to publish the page at `/privacy`. Its text describes the canonical deployment, so edit `frontend/src/components/PrivacyScreen.tsx` if yours uses other services.
- **Real-time sync:** Short-polling — the frontend asks `GET /lists/{id}/changes` every 5s for what changed since its last read, and applies it to the copy of the list it keeps on the device.

## Architecture Decisions

Significant tradeoffs are documented in [`docs/decisions/`](docs/decisions/) (e.g. sync strategy, auth model, ORM choice, AI integration, feature flags, etc.).

## Prerequisites

| Tool                                                                         | Purpose                                                              | Install                                                     |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| [direnv](https://direnv.net/)                                                | Environment variable auto-loader for shells                          | `brew install direnv`                                       |
| [just](https://just.systems)                                                 | Task runner (replaces Make)                                          | `brew install just`                                         |
| [lefthook](https://lefthook.dev/)                                            | Git hooks (lint, format, secrets on commit; e2e on push)             | `brew install lefthook`                                     |
| [Docker](https://www.docker.com/)                                            | Runs the e2e suite; Podman works through its `docker` shim           | see the Docker or Podman docs                               |
| [gitleaks](https://github.com/gitleaks/gitleaks)                             | Secret scanning in the pre-commit hook                               | `brew install gitleaks`                                     |
| [overmind](https://github.com/DarthSim/overmind)                             | Process manager (runs frontend + backend together)                   | `brew install overmind`                                     |
| [nvm](https://github.com/nvm-sh/nvm) or [fnm](https://github.com/Schniz/fnm) | Node version manager — project pins Node via `.nvmrc`                | `brew install fnm`                                          |
| pnpm                                                                         | Frontend package manager — pinned in `frontend/package.json`         | none: Corepack (bundled with Node 24) fetches the pinned version |
| [uv](https://docs.astral.sh/uv/)                                             | Python package manager                                               | `brew install uv`                                           |
| Python 3.14                                                                  | Backend                                                              | managed by `uv` automatically                               |
| [git-cliff](https://git-cliff.org)                                           | Changelog generation (`just changelog`)                              | `brew install git-cliff`                                    |
| Firebase project                                                             | Auth                                                                 | see [Firebase console](https://console.firebase.google.com) |

## Setup

### 1. Environment files

**Global** — customize local servers (protocol, hostname, and port)
**Backend** — copy and fill in `backend/.env` (check `backend/.env.example` for reference):
**Frontend** — copy and fill in `frontend/.env` (check `frontend/.env.example` for reference):

### 2. Install dependencies

```bash
just install
```

### 3. Database

SQLite works for local development — no Docker required. Set `DATABASE_URL` in `backend/.env` to:

```
DATABASE_URL=sqlite:///./carroquesi.db
```

Use Postgres in production (or locally if you prefer):

```bash
docker run -d --name carroquesi-db \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=carroquesi \
  -p 5432:5432 postgres:16
# DATABASE_URL=postgresql://postgres:postgres@localhost:5432/carroquesi
```

### 4. Run migrations

```bash
just backend migrate
```

### 5. Seed test data (optional)

Populate the local database with realistic test data (3 users, 4 lists, 128 items with price history across 6 stores). Seeding needs the SQLite `DATABASE_URL` from step 3: the script refuses any Postgres URL, local ones included, so it can never write fake accounts into staging or production.

```bash
just backend seed
```

To log in as a seed user without a real Google account, set in `backend/.env`:

```
DEV_AUTH_BYPASS=true
```

And in `frontend/.env`:

```
VITE_DEV_USER_ID=seed-alice   # or seed-bob / seed-carol
```

The frontend skips Firebase and sends `X-Dev-User-Id` instead of a real token. **Never enable `DEV_AUTH_BYPASS` in production.**

### 6. Start dev servers

```bash
just dev
```

This runs both servers via overmind (URLs are customizable in `.envrc`):

| Process  | URL                        |
| -------- | -------------------------- |
| Frontend | http://localhost:5173      |
| Backend  | http://localhost:8000      |
| API docs | http://localhost:8000/docs |

#### One server per worktree: `devctl` and `/dev`

`just devctl up` starts the servers of the worktree you are in, on the first free port pair from 5173/8000. Each service runs in its own process group, listed in a registry under `$XDG_RUNTIME_DIR/carroquesi-dev/` (on macOS, `$TMPDIR`). `just devctl down` stops it, `status` lists every server and the dev ports something else holds, and `logs --id <id>` tails one. When Tailscale has an address, it binds to `0.0.0.0` and sets `VITE_BACKEND_URL` and `ALLOWED_ORIGINS` for it, so a phone on the tailnet can open it with no `.env` change. Without one it binds to `127.0.0.1`. Binding to `0.0.0.0` also exposes the servers to the local network: with `DEV_AUTH_BYPASS=true`, anyone on the same Wi-Fi can act as a seed user. Outside Claude Code each worktree gets its own server, and `just devctl down` stops the one of the worktree you are in. It only ever stops servers in its registry.

In Claude Code, the `devserver` mod (`.agents/skills/devserver/`) puts this behind `/dev`, a pane, and a row in the desktop and mobile apps. A session's server follows it across worktrees and stops when the session ends.

## Commands

Run `just` (no arguments) to list all available recipes.

## Deployment

The app builds to two portable artifacts — a static frontend bundle and a Docker image for the backend. Neither is tied to a particular host; deploy them wherever you like.

For reference, the **canonical deployment** (the one the maintainer runs) uses:

| Layer    | Canonical deployment      | Swappable?                                                                                              |
| -------- | ------------------------- | ------------------------------------------------------------------------------------------------------- |
| Frontend | Firebase Hosting          | Yes — any static host serves the Vite build                                                             |
| Backend  | Google Cloud Run (Docker) | Yes — any container runtime                                                                             |
| Database | Neon (managed Postgres)   | Yes — any Postgres instance; `DATABASE_URL` is the backend's entire contract with it                    |

**Firebase Auth is the one genuine exception.** It is a dependency, not a deployment choice: the backend validates Firebase ID tokens via the Admin SDK ([ADR-002](docs/decisions/002-firebase-auth-only-postgres-for-data.md)), so a Firebase project is required no matter where you host. Firebase *Hosting* is not required — the two are independent despite the shared name.

The backend image does not migrate the database when it starts. Before each new version, run its migrations once with the same image, and `DATABASE_URL` set in your shell:

```bash
docker run --rm -e DATABASE_URL <image> alembic upgrade head
```

If the database runs on the same machine, add `--network host`. On Docker Desktop, use `host.docker.internal` as the host in `DATABASE_URL` instead.

The canonical deployment does this in `.github/workflows/deploy-backend.yml`, as a Cloud Run job.

Whatever you deploy on, the backup policy for it is yours to own. [ADR-008](docs/decisions/008-database-backup-policy.md) documents the canonical deployment's; the Neon commands won't apply elsewhere, but the decision structure does.

To replace a leaked or old secret, follow [docs/credential-rotation.md](docs/credential-rotation.md).
