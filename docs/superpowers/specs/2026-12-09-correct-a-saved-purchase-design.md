# Correct a saved purchase (JAV-316)

## Why

Once a purchase is saved, its total, store and date can never change. No route
writes them, and `TripCard` has no edit control. A typo in a manual purchase, or
a date Gemini misread on a receipt, stays in the spend history and the monthly
report for good. JAV-304 accepted a lost correction for the same reason: there
was nowhere to fix the record afterwards.

## Goal

From the stack, any list member can correct the store, date and total of a
closed purchase. Manual and scanned purchases alike.

## Non-goals

- Deleting a purchase.
- Editing lines from this sheet. Line fields already open from the ficha.
- Correcting an open trip. It is corrected by closing it, as today.
- Changing how `ReceiptIllegibleSheet` handles the 409 (JAV-304 stays).
- Re-sending a monthly report that already went out.

## Anti-goals

- A correction must not lose price data. Clearing the store never touches the
  lines.
- A correction must not reopen the un-purchase grace window: `updated_at` on
  lines stays as it is.
- A correction is silent: no push.

## Decisions (made with the maintainer)

- **Scope:** every closed purchase, scanned ones included. A misread receipt
  date is the main case.
- **Date:** any day up to today, in the viewer's timezone. The purchase moves
  month in the app's spend. A monthly report already sent (`report_runs`) is a
  snapshot and is not re-sent.
- **Store:** a new store goes through `ensure_stores`. Lines whose
  `price_store` keys (`store_key`) to the purchase's old store move to the new
  one. Lines with a different `price_store` stay. Clearing the store («Sin
  tienda») changes only the purchase; lines keep their `price_store`.
- **Total:** can change. Once a purchase has a total it cannot be cleared
  (ADR-014: a confirmed figure). A purchase with no total may gain one, or stay
  without.
- **Entry point:** a grey (`ink-3`) pencil in the trip card header, in place of
  the chevron, shown only while the card is expanded. A closed purchase with no
  lines cannot expand, so it always shows the pencil. The collapsed stack looks
  as it does today. Long press and other hidden gestures were rejected: nothing
  in the app uses them, and non-technical members must succeed unaided.
- **Sheet:** `SaveTicketSheet` gains an edit mode. See Approaches.

## Approaches

1. **Edit mode on `SaveTicketSheet`** — chosen. Reuses the store select, the
   «Nueva tienda» subsheet and the discard guard. Cost: one component with two
   modes.
2. **A new `CorrectTripSheet`.** Simpler per file, but copies the store list,
   the subsheet and the guard: the same rules in two places.
3. **Extract shared fields** used by both sheets. Clean, but an abstraction for
   two callers; the repo abstracts on the third.

## Backend

New route `PATCH /lists/{list_id}/purchases/{purchase_id}` in
`backend/app/routers/purchases.py`, member-guarded (`MemberDep`), takes
`ClientTimezone`. Body `PurchasePatchBody`: `store`, `date`, `total`, each
optional; only fields in `model_fields_set` change. Answers `PurchaseRead`.

- 404 when the purchase is not in the list.
- 409 when the purchase is still open (`trips.is_open`).
- `total`: `reject_bad_amount`. 422 when it is `null` and the purchase has a
  total.
- `store`: blank or whitespace means none, as in `/manual`. Max length as in
  `PurchaseManualBody`.
- `date`: 422 when after today in the client timezone, with the same message
  style as `/manual`.
- Moving the date shifts by whole local days. With `delta` = new date − the
  purchase's current local date (`opened_at` in the client timezone):
  `opened_at += delta`; `tears_off_at = trips.tears_off_at_for(opened_at, tz)`;
  `closed_at = min(closed_at + delta, tears_off_at, now)`. Every line of the
  purchase with `purchased_at` set gets `purchased_at = min(purchased_at +
  delta, now)`. Line `updated_at` is not touched.
- Bumps `lists.updated_at`. Sends no push.

Regenerate `backend/openapi.json` and the frontend types (`just openapi`).

## Frontend

- `lib/api.ts`: `patchPurchase(getToken, listId, purchaseId, body)`.
- `TripCard`: new optional `onCorrect(trip)` prop. Renders the grey pencil
  button (lucide `Pencil`, `aria-label="Corregir la compra"`) where the chevron
  sits when expanded, and in the static header of a closed purchase with no
  lines. Only for closed records, never for a proto trip or a search result.
- `Stack` / `ListScreen`: thread `onCorrect` and open `SaveTicketSheet` with the
  trip.
- `SaveTicketSheet` edit mode, given a `trip`:
  - fields prefilled from the trip; title «Corregir la compra», subtitle
    «Cambia la tienda, la fecha o el total»; button «Guardar cambios»
    («Guardando…» while saving);
  - no «Escanear el ticket» button;
  - the subsheet back button reads «Corregir la compra»;
  - «Guardar cambios» disabled until a field differs from the trip;
  - the discard guard fires when a field differs from the trip;
  - the total label drops «· opcional» when the trip has a total, and saving
    with it empty is blocked;
  - the body sends only changed fields;
  - offline: «Sin conexión» toast, as today. Failure toast: «No se pudo
    guardar el cambio».
  - On success the stack refetches, as after a manual save, so the card moves
    to its new place.

## Tests

- Backend: each field alone; date move across a month (lines'
  `purchased_at` shifted, `updated_at` untouched, clamped to now when moved to
  today); store move drags matching `price_store` only; store cleared leaves
  lines alone; total cannot be cleared; open trip 409; future date 422; other
  list 404; non-member 403; `lists.updated_at` bumped.
- Frontend: pencil visibility (collapsed, expanded, no lines, proto, search);
  edit mode prefill, disabled save, guard, partial body.
- E2E screenshot of an expanded trip card with the pencil, and the sheet in
  edit mode. Assert the pencil's colour as computed style too: a small icon can
  fall under the pixel budget.

## Left to the builder

- Exact markup and CSS of the pencil, within DESIGN.md tokens.
- Test file layout.
