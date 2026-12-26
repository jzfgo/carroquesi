# Rotating credentials

How to replace each secret this project uses. It names the settings the
workflows and `backend/.env.example` already name. This repo is public: never
add a value, an account address, a rotation date or a known weakness here.

## Rules

- **Rotate at once when a secret may have leaked.** A secret that reached a
  commit, a log, a screenshot or a chat has leaked. Deleting the commit is not
  enough. Revoke the old secret first, and accept that something stops working.
- **Otherwise, add the new secret before you remove the old one.** Most
  providers let two keys live at the same time. The database password and the
  shared tokens do not.
- **A new secret of the app does nothing until a deploy.** GitHub passes
  secrets to a deploy, and Cloud Run keeps them in that revision and in the
  migration job. The two review secrets, `CLAUDE_CODE_OAUTH_TOKEN` and
  `GEMINI_API_KEY`, need no deploy: the next workflow run reads them.
- **A person does it, not an agent.** The value must not pass through an
  agent's context.
- **Do not put a value on the command line.** It stays in the shell history.
  `gh secret set NAME` without `--body` asks for it.

## Steps

After a leak, do step 5 first.

1. Create the new secret at its provider (see the table).
2. Store it. `gh secret list` shows the repository's secrets, and
   `gh secret list --env <environment>` an environment's. Set it in every place
   that lists the name:

   ```bash
   gh secret set NAME                       # repository
   gh secret set NAME --env <environment>   # Production or Staging
   ```

3. Deploy, unless it is a review secret. Staging first, then production:

   ```bash
   gh workflow run deploy-backend.yml --ref develop
   gh workflow run deploy-backend.yml --ref main
   ```

   For a secret of the frontend deploy, use `deploy-frontend.yml`.
4. Check what the secret is for (last column of the table).
5. At the provider, disable the old key, check again, then delete it. For
   `firebase-credentials`, also disable the old version in Secret Manager.
   Overwriting a GitHub secret does not revoke a provider's key. Two kinds have
   nothing to disable: a string you made yourself ends with the deploy, and a
   database password ends with its reset.

## The secrets

| Secret | Where the new one comes from | While it changes | Check |
| --- | --- | --- | --- |
| `DATABASE_URL` | A password reset in the database provider's console | The API may fail until the deploy ends | Open a list |
| `firebase-credentials` | A new key for the same service account | Nothing, if the old key stays until the end | Open a stored receipt; send a push |
| `GCP_SA_KEY` | A new key for the same service account | Nothing | The backend deploy passes |
| `FIREBASE_SERVICE_ACCOUNT` | A new key for the same service account | Nothing | The frontend deploy passes |
| `SMTP_PASSWORD` | A new key at the email provider | Nothing, if the old key stays until the end | Send a feedback message with `ADMIN_NOTIFICATION_EMAIL` set |
| `REPORT_TRIGGER_TOKEN`, `CLASSIFY_TRIGGER_TOKEN` | Any long random string | The job answers 401 until the scheduler has the new one | The next run answers 200 |
| `EMAIL_TOKEN_SECRET` | Any long random string | Every unsubscribe link already sent stops working, for good | The link of a new report opens |
| `CLAUDE_CODE_OAUTH_TOKEN` | `claude setup-token` | Reviews fail | The next PR gets its review |
| `GEMINI_API_KEY` | Google AI Studio | The fallback review fails | The next fallback run passes |

`openssl rand -hex 32` makes a long random string.

## The ones with a catch

- **`DATABASE_URL`.** There is no overlap: the old password stops working for
  new connections at the reset, so store the new URL and deploy right away. On
  Neon a reset applies to one branch only, so do it on each branch. Open
  sessions stay connected until the compute restarts. If staging stops
  connecting after `just staging-db-reset`, reset the role's password on the
  staging branch, store the new URL in the Staging secret and deploy staging.
- **`firebase-credentials`.** It is in Google Secret Manager, not in GitHub.
  Add a new version of the secret there. The app reads the file once and keeps
  it, so it needs a deploy all the same. Staging and production use the same
  Firebase project ([ADR-016](decisions/016-staging-environment-and-develop-branch.md)):
  deploy both before you disable the old key. The key also signs the receipt
  links ([ADR-015](decisions/015-gcs-receipt-storage-signed-urls.md)). A local
  `firebase-credentials.json` made from the old key needs replacing too.
- **The trigger tokens.** Each scheduler job sends its own token in the
  `X-Trigger-Token` header. Change it there right after the deploy, in every
  environment you rotate. A missed report run is safe: the next one sends what
  is pending ([ADR-018](decisions/018-scheduled-jobs-via-a-token-guarded-endpoint.md)).
- **`EMAIL_TOKEN_SECRET`.** Rotate it only after a leak. A leaked one can only
  stop reports ([ADR-020](decisions/020-email-over-plain-smtp.md)).

## Not secrets

The `VITE_*` values end up in the public JavaScript bundle, so there is nothing
to rotate, even though GitHub stores some of them as secrets.
