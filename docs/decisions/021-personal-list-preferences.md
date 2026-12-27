# ADR-021: A list's identity is shared, its orientation is personal

**Status:** Accepted, boards retired 2026-12-14  
**Date:** 2026-11-30

> **Boards retired on 2026-12-14 (JAV-332).** The 2026-12 polish replaced the
> per-list boards with one ground for every list (DESIGN.md, _The ground_).
> The board was the only personal preference, so
> `PUT /lists/{id}/prefs/board` and `ListRead.board` were removed. The
> `user_list_prefs` table stayed one release so the previous backend
> revision could still run during rollout or rollback, and was dropped in
> JAV-339. The split below still holds: if a personal preference returns, it
> gets its own table again, and its writes never bump `lists.updated_at`.

> **Amended on 2026-12-27 (JAV-488).** A personal preference is back:
> archiving a list. It lives in `list_archives`, one row per (user, list), and
> follows the split below: its own table, never sent to the other members, no
> bump of `lists.updated_at`, and gone with the membership. An archived list
> sends its member no push and, if they own it, no monthly report. The report
> opt-out is a separate choice and is not touched.

## Context

The redesign gives each list a board: the paper backdrop a member sees behind
it. Members of one list may want different boards. Name and emoji, on the
other hand, are the list itself, and every member sees the same ones.

## Decision

**Personal presentation lives in `user_list_prefs`, not on `list_members`.**
One row per (user, list). Keeping it in its own table makes the
shared/personal split explicit in the schema. A member's board is never sent
to the other members.

**Writes here never bump `lists.updated_at`.** That timestamp drives every
member's poll ([ADR-001](001-short-polling-for-list-sync.md)); a personal
choice must not make the others re-fetch. `list_members.is_default` follows
the same rule.

**The board is plain TEXT, validated at the API.** The palette lives in
`app/services/list_board.py` and the request schema, not in a database
constraint, so a new board never needs a migration. A board is assigned
lazily on the first single-list read, walking the palette before repeating.

## Consequences

- A new personal preference goes into this table, not onto the membership.
- The database accepts any board string; only the API keeps the palette.
- Once every board in the palette is in use, the next one wraps by the
  member's number of prefs. Assignment stays deterministic with nothing to
  track.
- Two devices can open a list at once. Both miss the lookup and both insert.
  The unique pair `(user_id, list_id)` fails the second insert, and
  `ensure_board` returns the first one's board instead of failing the open.
  Any other integrity error is raised as itself.
- Only the single-list read assigns a board. Other reads that carry a pref
  through (a rename response, say) use the read-only lookup, so they never
  create one as a side effect.
- A pref belongs to a membership, so it leaves with it. A member who leaves
  and joins again starts clean and gets a new board on the next open.
