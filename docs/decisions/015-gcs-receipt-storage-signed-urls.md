# ADR-015: Receipt images in Google Cloud Storage, stored by the backend and read via signed URLs

**Status:** Accepted, allowed types amended 2026-08-02, thumbnails amended 2026-10-12, uploads moved to the backend 2026-12-24, thumbnails kept on the device 2026-12-30  
**Date:** 2026-08-02

## Context

Nothing is stored today: the receipt image goes from the camera to Gemini and
is discarded once the parse lands in `receipt_scans`. The redesign's receipt
features need the originals — showing the receipt alongside a trip, re-checking
a disputed price against the photo, re-parsing with a better prompt.

Images are binary blobs. Postgres holds all application data (ADR-002) but is
a poor home for photos: they bloat backups, inflate row sizes, and buy none of
the relational machinery that justified Postgres in the first place. The
natural store is Google Cloud Storage — the project's Firebase default bucket
(`carroquesi.firebasestorage.app`) already exists, and the deploy workflow
already passes `RECEIPT_STORAGE_BUCKET` into Cloud Run from an earlier
experiment that stored uploads server-side.

Two honest ways to let the app read and write that bucket:

| Approach | Notes |
|---|---|
| **Firebase Storage client SDK + security rules** | Client talks to the bucket directly; authorization re-implemented in `storage.rules`, which cannot see Postgres |
| **Backend-mediated signed URLs** | Bucket stays private; the backend checks membership (and, later, consent) in Postgres and mints short-lived V4 signed URLs |

## Decision

**The backend stores the file, and clients read it through V4 signed URLs.** The bucket stays private, `storage.rules`
stays fully locked (`allow read: if false; allow write: if false`), and the
Firebase client SDK is never used for Storage. The backend enforces list
membership before minting any URL, and consent too before it stores a file.

- **The scan request stores the file it read.** *(Amended 2026-12-24.)*
  `POST /lists/{list_id}/receipt-scans` reads the file (ADR-004), saves the
  scan, then writes the same bytes to the bucket. A failed read stores nothing.
  The write is retried for 10 s, with 5 s per attempt, so it adds about 15 s at
  worst. A failed write never fails the scan: the answer carries
  `photo_stored: false` and the app says no copy was kept. With storage turned
  off (`photo_storage_enabled: false`) the review opens without that warning.
  The database connection is released during the write. Before this, the browser
  uploaded the original with a signed PUT after the scan, so each scan sent two
  files, and a lost upload went unnoticed.
- **The kept photo is the copy that was read,** at most 1600 px wide, not the
  original. A PDF is kept as it is.
- **Object layout:** `receipts/{list_id}/{scan_id}.<ext>`. Keyed by list, not
  by user, so access and retention follow the list the receipt belongs to.
- **The scan row records the path once the bucket has the file.** Rows from
  before 2026-12-24 recorded it when an upload URL was issued, so an old
  `file_path` may name a file that never arrived. `file_pages` is the page count
  the client reports, NULL for images: display metadata the server does not
  check, so the backend needs no PDF library.
- **Limits:** 10 MB per file; `image/jpeg`, `image/png`, `image/webp`, or
  `application/pdf`. The scan endpoint answers 413 to a bigger file. HEIC can
  be read but not stored: the browser converts it to JPEG when it can, and
  otherwise the scan keeps no file. *(Amended 2026-08-02:
  `application/pdf` joined the original image-only list — supermarket apps
  export multi-page receipts as PDF, and a page count carried as scan
  metadata covers the multi-page display need. Same 10 MB cap; a PDF receipt
  is no heavier than a photo.)*
- **Thumbnails are made by the backend, on first view.** *(Amended
  2026-10-12.)* The trip header shows a small box per stored receipt. Pointing
  that box at the original made every list view download multi-megabyte
  photos, again on each visit, since each mint signs a new URL. `GET
  …/receipts/{scan_id}/thumb-url` (membership only, like `file-url`) checks
  for `receipts/{list_id}/{scan_id}.thumb.jpg`; if it is missing, the backend
  downloads the original once, renders a small JPEG with Pillow, stores it, and
  signs it. The miniature records the GCS generation of the
  original it was made from, and a request whose original has a newer
  generation renders it again. The list-delete purge covers it through the shared prefix. Making it on the
  client at upload time was the alternative; it would leave every receipt
  stored before the change without a miniature. The app asks for a miniature
  only when its card gets near the screen, and the backend releases its
  database connection before it contacts the bucket.
- **The app keeps the thumbnails it has shown.** *(Amended 2026-12-30.)* They
  go in IndexedDB with the copy of the list, so they show at once and offline.
  The key is the list and the scan, because the signed URL changes each time.
  All lists together have a cap of 10 MB, and the ones used longest ago go
  first. The cap comes from a measure: 8 real thumbnails were 9 to 19 KB
  (median 10 KB), and noise in the largest box gives 20 KB. So 10 MB holds
  about 500 of the largest or 900 typical ones. They are deleted with
  the list copy, and when their purchase no longer has that receipt. Full-size
  receipts are never kept: they are downloaded when opened.
- **Retention: list-lifetime, no age cap.** Receipts live as long as their
  list. Deleting a list deletes its `receipts/{list_id}/` prefix, best
  effort. **Recorded obligation:** when an account-deletion endpoint exists,
  it must also delete the receipt objects of every list it removes.
- **Config:** `RECEIPT_STORAGE_BUCKET` (the env var already in the deploy
  workflow). Empty means storage is disabled and the app behaves as today.

## Rationale

**Authorization truth lives in Postgres.** Who may see a receipt is a question
about `list_members` (and later about consent rows). Security rules cannot
join Postgres, so the client-SDK approach would re-encode membership in a
second language that drifts from the real one. Keeping the rules at `false`
leaves exactly one authorization system.

**A locked bucket removes a whole bug class.** No rules expression can be
subtly wrong if every rule is `false`. The only paths to an object are
backend-minted URLs that expire in minutes.

**The existing service-account key signs V4 URLs locally.** Cloud Run already
mounts the Firebase Admin SDK key file at `/secrets/firebase-credentials`;
that JSON contains a private key, so signing needs no extra credential and no
IAM round-trip.

**One upload, through Cloud Run.** *(Amended 2026-12-24.)* A signed PUT kept
10 MB bodies out of the backend, so a slow phone never held a request. That
stopped paying once the backend read the receipt: the scan already sends the
file, and a second upload makes the slowest connections send it twice. A photo
at 1600 px is well under 1 MB in most cases; a PDF may still reach 10 MB. The
write to the bucket adds a short wait to a read that takes 10 to 20 s.

**Reusing the Firebase default bucket adds no new infrastructure.** The
bucket exists, the env plumbing exists, and a second bucket would be one more
knob with no behavior attached.

## Consequences

- **Gained:** receipts are kept, gated by Postgres-backed authorization,
  with no Firebase Storage SDK in the client bundle and no GCP dependency in
  the test suite (the GCS client is mocked).
- **Accepted:** the backend must hold a service-account key file. V4 signing
  reads the private key locally, so this decision leans on the key staying a
  mounted file.
- **Accepted:** detail above 1600 px is lost for good. Nothing keeps the
  original photo.
- **Accepted:** orphan objects are possible — a file stored just before its path
  fails to commit, or a scan row deleted without its file. A reconciliation sweep
  could compare the prefix against `receipt_scans`, but at this volume an
  orphan costs a fraction of a cent and the list-delete purge bounds its
  lifetime; the sweep is complexity not yet earned.
- **Watch:** a move to keyless workload identity (no mounted key) breaks
  local signing. The escape hatch is IAM-based signing (`signBlob` via
  `roles/iam.serviceAccountTokenCreator`), which the client library supports
  but which adds an IAM call per URL.
- **Watch:** thumbnail memory. The first view of a receipt decodes the
  original inside Cloud Run. A JPEG decodes at reduced scale; a PNG decodes in
  full, so images above 40 MP are refused (the box falls back to its icon).
  At most two decodes run at once per instance, so a list opening many
  unviewed trips cannot stack them. Raise the instance memory before raising
  either limit.
- **Thumbnail details.** The miniature is keyed by scan, not by the
  original's extension, so a re-upload in another format still finds it. The
  original is downloaded pinned to the generation just read, so bytes
  replaced in between are never stored under the old generation. Phone
  photos are turned upright from their EXIF rotation first. Any Pillow error
  (a PDF, a corrupt file, broken EXIF) means no miniature; it is logged, so a
  bug that breaks every render still shows. The box is 160 px wide, enough
  for the trip header's small portrait box on a 3x screen, and up to 640 px
  tall so a long receipt is not squeezed to a sliver.
- **The GCS client is built from the key file,** not from application-default
  credentials, because only the key file carries the private key that V4
  signing needs.

## Cost

Rough math: a list scans on the order of 10 receipts a month at ~2 MB
each — about 0.25 GB per list per year. Standard EU regional storage is
~$0.023/GB/month, so even a hundred active lists a year in costs well under
$1/month; operations (Class A writes, Class B reads) at these request counts
are fractions of a cent. With no age cap, cost grows linearly with retained
history — revisit only if the math above stops being pennies.

## Bucket setup (manual, one-time)

Consistent with the repo's no-Terraform stance, these are documented `gcloud`
steps, not automation. The service account is the one whose key is mounted at
`/secrets/firebase-credentials` — its address is the `client_email` field in
that JSON.

```bash
# Enforce uniform bucket-level access (disables per-object ACLs)
gcloud storage buckets update gs://carroquesi.firebasestorage.app \
  --uniform-bucket-level-access

# Enforce public access prevention (no object can ever be made public)
gcloud storage buckets update gs://carroquesi.firebasestorage.app \
  --public-access-prevention

# Grant the backend service account object admin on this bucket only
gcloud storage buckets add-iam-policy-binding gs://carroquesi.firebasestorage.app \
  --member="serviceAccount:<client_email from the mounted key JSON>" \
  --role="roles/storage.objectAdmin"

# Verify
gcloud storage buckets describe gs://carroquesi.firebasestorage.app \
  --format="value(uniform_bucket_level_access,public_access_prevention)"
```

### CORS (required by the PDF viewer and the kept thumbnails)

The PDF viewer fetches the signed **GET** URL with `fetch` (pdf.js), and so does
the app to keep a thumbnail. Both need a CORS response header to read the bytes.

A plain `<img>` needs nothing — image elements are CORS-exempt — which is
exactly why a missing policy is easy to miss: thumbnails still show, from their
URL, while PDF viewing fails and no thumbnail is kept. Apply the policy once:

```bash
# cors.json:
# [
#   {
#     "origin": [
#       "https://carroquesi.web.app",
#       "http://localhost:5173",
#       "http://localhost:5174",
#       "http://localhost:4173"
#     ],
#     "method": ["GET"],
#     "responseHeader": ["Content-Type"],
#     "maxAgeSeconds": 3600
#   }
# ]
gcloud storage buckets update gs://carroquesi.firebasestorage.app \
  --cors-file=cors.json

# Verify
gcloud storage buckets describe gs://carroquesi.firebasestorage.app \
  --format="json(cors_config)"
```
