# JeopardyHost Security Specification

## 1. Data Invariants

- Every `/games/{gameId}` document must have an unguessable valid document ID matching `^[a-zA-Z0-9_\-]+$` (max length 128).
- Every game document contains strictly the 7 keys: `ownerId`, `title`, `pointStep`, `categories`, `finalJeopardy`, `createdAt`, `updatedAt`.
- `ownerId` must equal `request.auth.uid` on creation and is immutable forever on updates.
- `createdAt` must equal `request.time` on creation and is immutable forever on updates.
- `updatedAt` must equal `request.time` on both creation and updates.
- `pointStep` must be an integer/number between `50` and `1000`.
- `categories` must be a list of `3` to `7` category maps, each bounded to `{ title, clues }` where `clues` is a list of `3` to `6` items.
- `finalJeopardy` must be a map with strictly `{ enabled, category, q, a }` and bounded string lengths.
- Zero PII (email, phone, address, displayName) is stored in `/games/{gameId}`.
- Public single-document `get` is permitted by exact ID so a host can open `/play/{gameId}` on any projector/classroom computer without signing in.
- Collection `list` is strictly restricted to `isSignedIn() && resource.data.ownerId == request.auth.uid`.
- Create, update, and delete require `isSignedIn() && request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Unauthenticated Create**: `{ title: "Hack", ownerId: "anon", ... }` with `auth: null` -> DENIED.
2. **Unverified Email Create**: Verified owner claim missing (`email_verified: false`) -> DENIED.
3. **Owner Spoofing**: Authenticated as `alice`, sets `ownerId: "bob"` -> DENIED.
4. **Shadow / Ghost Field Injection**: Valid payload plus `isAdmin: true` or `isFeatured: true` -> DENIED (`hasOnly` check).
5. **Poisoned Document ID**: `gameId` contains spaces, `$`, or exceeds 128 chars -> DENIED (`isValidId`).
6. **Oversized Title DoW**: `title` has 5,000 characters (> 120) -> DENIED.
7. **Unbounded Categories Array**: `categories` has 50 categories (> 7) -> DENIED.
8. **Malformed Category Entry**: `categories[0]` is a string or missing `clues` -> DENIED.
9. **Spoofed Timestamps**: `createdAt` or `updatedAt` set to client date instead of `request.time` -> DENIED.
10. **Cross-Owner Update / Delete**: `bob` tries to update or delete `alice`'s game -> DENIED.
11. **Immutable Field Mutation**: `alice` attempts to change `ownerId` or `createdAt` on update -> DENIED.
12. **Blanket Collection Scraping**: Unauthenticated user or `bob` runs `list /games` without `where('ownerId', '==', auth.uid)` -> DENIED.
