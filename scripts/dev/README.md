# Dev Scripts — API access for Claude Code

`get_token.py` mints an ID token for your account, so Claude Code can call the
production API without an interactive browser. Local runs need none of this: use the
dev auth bypass (`VITE_DEV_USER_ID`).

## Setup (one-time)

1. Copy the environment template:

   ```
   cp .env.dev-scripts.example .env.dev-scripts
   ```

2. Fill in the values in `.env.dev-scripts` (see comments in the file).

3. Download the service account JSON from Firebase Console:
   - IAM & Admin → Service Accounts → your project → Generate new key
   - Save it to a path **outside the repo**, e.g. `~/.secrets/cqs-firebase-admin.json`
   - Set `FIREBASE_ADMIN_KEY_PATH` to that path

4. Install Python dependencies (run from `backend/`):

   ```
   uv sync --group scripts
   ```

   Or install directly into the active virtualenv:

   ```
   uv pip install firebase-admin requests python-dotenv
   ```

## Usage

### Get an ID token (for direct API calls)

```bash
TOKEN=$(python scripts/dev/get_token.py)
curl -H "Authorization: Bearer $TOKEN" $API_BASE_URL/dashboard
```

## Security notes

- `.env.dev-scripts` is in `.gitignore` — never commit it
- The service account JSON must live outside the repo directory
- Generated tokens expire after 1 hour (Firebase limit)
