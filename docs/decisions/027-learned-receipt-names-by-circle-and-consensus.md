# ADR-027: Learned receipt names count by circle, then by consensus

**Status:** Accepted  
**Date:** 2026-12-22

## Context

When a user saves a receipt, the app learns which product each printed line
is. The next scan at that store uses it. PRODUCT.md («A list is not a
household») sets the rule for this data: share it widely, put the user's own
circle first, and let strangers count only when enough independent users
agree. One row per store and receipt name, shared by all users, breaks that
rule: the last person to save decides the match for everyone.

## Decision

**One row per person.** `receipt_name_mappings` is unique on
`(store, receipt_name, confirmed_by)`. A person has one name for a receipt
line, and saving again replaces only their own.

**A scan tries the names in this order**
(`services/receipt_mappings.learned_names`):

1. the name the person scanning confirmed;
2. the names the list's other current members confirmed, newest first;
3. the names at least three independent voices confirmed, most voices first.

The matcher takes the first name that a free item in its pool has. If none
fits, it falls back to the fuzzy match.

**People who share a list are one voice.** Voters for a name are grouped by
the lists they share today. The link is transitive among those voters: if A
shares a list with B, and B with C, the three are one voice. Only today's lists count, so someone who
left a list, or belongs to none, is a voice of their own.

**Names are compared as the matcher compares them:** without case, accents
or format, so «Limón» and «LIMON 1L» add up.

## Alternatives considered

- **Two voices.** Two accounts are too easy to make.
- **Counting accounts, not voices.** One family would be a crowd.
- **Keeping every name a person ever confirmed.** A corrected mistake would
  stay as a candidate.

## Consequences

- With few users the third step rarely applies, so a new list learns mostly
  from its own members.
- Three unrelated accounts made by one person still pass as a crowd. The
  damage is small: a name only picks among items already in the scanned
  list, no user sees another's names, and the review comes before the save.
- The app sends a name for every line it saves, also for a match the user
  accepted without touching it. Those count as confirmations.
- `chain_article_mappings` stays per list. Nothing reads it yet, so sharing
  it has no effect.
- Columns of `receipt_name_mappings` cannot be renamed freely: migration
  `79fd5e6e70de` selects the current model.
