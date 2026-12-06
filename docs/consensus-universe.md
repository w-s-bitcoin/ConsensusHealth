# Consensus Universe

Internal notes for the multi-proposal (galaxy) data model and migrations.

## Canonical data model

- `user_proposal_stances` and `user_proposal_stance_history` are **authoritative** for every proposal — numbered BIPs (including BIP110) and non-BIP topics such as `quantum-freeze`.
- `community_users.stance`, `stance_history`, and `stance_events` are BIP110 **compatibility mirrors only**.
- After migration `2026-07-consensus-universe-v1`, user-visible reads must not use legacy stance columns/tables.
- Dual-write: every BIP110 stance change updates canonical tables first, then mirrors legacy tables in the **same transaction**. If the mirror fails, the whole write rolls back.
- Legacy mirrors may be removed later once all consumers and operational scripts use proposal tables only.

## Proposals vs. topics

- A row in `proposals` is either a numbered **BIP** (`bip_number` set) or a non-BIP **topic** / open question (`bip_number IS NULL`). Never invent a BIP number for a topic.
- `bip_number` is nullable (`ALTER TABLE proposals ALTER COLUMN bip_number DROP NOT NULL`, idempotent and metadata-only, run inside the locked boot transaction). `UNIQUE` still holds for numbered rows; any number of topics may be `NULL`.
- `GET /api/proposals` returns `bip_number: null` and `kind: "topic"` for topics (`kind: "bip"` otherwise), ordered by `display_order, bip_number NULLS LAST, id`.
- Topic ids are lowercase slugs matching `^[a-z][a-z0-9-]{1,63}$`. Resolvers match an exact topic id first, then the legacy BIP forms (`bip110`, `110`, `BIP-110`). A number can never resolve to a topic.
- Routes: BIPs live at `/bip/:n`, topics at `/topic/:slug`. The overview is at `/overview`.
- Stance values stay `against` / `neutral` / `approve` for every row. Topic-specific wording and colours (for `quantum-freeze`: Never freeze / Undecided / Freeze vulnerable coins, with a white middle answer) live only in `src/config/proposalPresentation.ts`; BIPs keep Against / Neutral / Approve and their existing colours.

## `DEFAULT_PROPOSAL_ID` vs. the landing galaxy

- `DEFAULT_PROPOSAL_ID` is the **BIP110 compatibility identity** and must stay `"bip110"` on server and client. It gates the legacy mirror writes, the BIP110-only seed union, the legacy bare-array `/api/community` response, the legacy `/api/me.stance` field, and the default for API callers that omit `proposal`. Server code uses the explicit alias `BIP110_COMPAT_PROPOSAL_ID` at those gates.
- The homepage (`/`) shows `LANDING_PROPOSAL_ID` (`quantum-freeze`), a **frontend-only** concept in `src/config/proposals.ts`. `/`, unknown paths, `/bip/<unknown>` and `/topic/<unknown>` resolve to the landing galaxy (or the first accessible proposal if it is unavailable). The server never reads the landing id.
- Never point `DEFAULT_PROPOSAL_ID` at the landing topic: mirror writes and seed unions would move to the wrong galaxy.

## Migration behavior

- `ensureProposalSchema(pool)` uses a dedicated pool client, then:

  ```
  BEGIN
  SELECT pg_advisory_xact_lock(<stable app key>)
  ... schema / catalog / backfill ...
  COMMIT
  ```

- The lock is **transaction-scoped** (`pg_advisory_xact_lock`) so it cannot remain held after commit/rollback.
- Concurrent Render instance boots serialize migration execution safely.
- Version is recorded in `schema_migrations` only after every required step succeeds.
- Catalog sync (`proposals` upsert) is idempotent and runs on every boot.
- One-time BIP110 stance/history backfill runs only when the version is not yet recorded.
- **Do not bump `CONSENSUS_UNIVERSE_MIGRATION_VERSION` for catalog-only or additive schema changes.** A new version string re-runs the BIP110 backfill against live data. Put idempotent DDL (like the `bip_number` change) outside the version-gated branch.
- Stance backfill uses `ON CONFLICT DO NOTHING` and never overwrites a newer canonical stance with an older legacy value.
- History backfill stores `legacy_stance_history_id` and uses `ON CONFLICT DO NOTHING` against a unique index on that column.
- Failure → `ROLLBACK` + client release + rethrow. No partial commit of that migration transaction.
- Logs (no secrets): migration started / lock acquired / migration completed / migration failed.

## History uniqueness

- Preferred key: `legacy_stance_history_id` (stable PK from legacy `stance_history.id`).
- Unique index on `legacy_stance_history_id` (NULLs allowed for runtime events so genuine repeated transitions at different times remain valid).
- Duplicate cleanup keeps the smallest `id` before creating the unique index.

## BIP110 seed accounts

- Seed accounts are associated with BIP110 at the **query layer** via a clearly scoped `UNION` for graph/CSV.
- Seeds are **not** copied into BIP54/BIP448/BIP460 or any topic, and do not create duplicate `community_users` rows. Topics always start empty.

## Admin-entered positions

- The privileged editor sets a position for one question at a time through `POST /api/admin/stance` (explicit `proposal`). It writes the canonical `user_proposal_stances` row plus a `changed_by = 'admin'` history row for that question only; the BIP110 legacy mirrors are updated only when the question is BIP110. Other questions' stances are untouched.
- The target is resolved to an existing `community_users` row by X user id, then by handle; otherwise a `manual:<handle>` identity is created with no name, avatar or follower count (profile data is never fabricated). Existing profile fields are preserved.
- **Tombstone guard:** before any identity, stance or history write, the request is rejected with `409 identity_privacy_deleted` if any supplied or resolved handle / X user id matches `privacy_suppressions` (account deleted for privacy), or `409 identity_removed` if it matches `removed_community_users` (moderation removal). The transaction is rolled back; tombstones and removal rows are never modified by this path. An account owner's own sign-in / re-registration path is unchanged.
- Final-locked questions still reject admin writes (`409 proposal_stances_frozen`), and non-privileged sessions get `403`.

## "New since your last visit" intro

- Public on every individual galaxy (BIPs and topics; never the overview). `GET /api/stances/new?proposal=<id>` returns the latest canonical `user_proposal_stance_history` event per account (`changed_by` user/admin) for that question only, newest first, capped at 9, for accounts still present in `community_users` with a stance on that question.
- The browser keeps state per galaxy: last-seen marker `consensus_health_last_seen_stance_event_v3:<id>` (localStorage) and in-progress session `consensus_health_new_stances_playing_v3:<id>` (sessionStorage). The legacy global v2 marker is read only as BIP110's earlier seen history and is never applied to or written for another galaxy.
- Only avatars drawn in the current roster animate; the marker advances to the newest animated event but never past activity that is in the roster yet hidden by a display filter, or that had not landed when the intro was interrupted (navigation, roster rebuild). Debug mode (`?debugNewStances=1`) never persists anything.

## Adding another proposal

1. Add a seed entry in `server/src/proposalCatalog.ts` (`PROPOSAL_SEEDS`) with `adminOnly`, `themeKey`, copy, and display order. For a non-BIP topic set `bipNumber: null` and use a slug id.
2. Mirror it in `FALLBACK_PROPOSALS` (`src/config/proposals.ts`); a unit test compares both lists.
3. If needed, add an approved theme in `src/config/proposalThemes.ts` and the server `isValidThemeKey` (`nebula-red` | `nebula-cyan` | `nebula-violet` | `nebula-yellow` | `nebula-blue` or a new validated key). Never apply raw DB CSS.
4. For a topic, add its wording/context in `src/config/proposalPresentation.ts` (otherwise a neutral No / Don't know / Yes default is used).
5. Deploy; boot migration syncs the `proposals` table. No new proposal-specific API routes should normally be required.
6. Access policy comes from `admin_only` / `enabled` on the proposal row (seed sync re-applies known seed values on boot).
7. Confirm seed policy: only BIP110 unions static seed JSON; new galaxies start empty (no seeds).

Frontend navigation, adjacent wrapping, distant galaxies, header labels, URL parsing, and themes derive from `/api/proposals` (accessible catalog). Invalid URLs fall back to the landing galaxy (`quantum-freeze`), else the first accessible proposal.

## Staging and rollback

- Prefer a **copied database** on a temporary Render service before production.
- Safe code rollback: redeploy previous commit / check out `main`. Does not destroy recorded positions.
- Older code against a database that already has the topic row: boots normally (its sync upserts only its own four BIP seeds and leaves the topic untouched). It lists the topic in `/api/proposals` but cannot open it, and `/` shows the overview again. No data is lost. To hide the topic after such a rollback (owner-authorized, non-destructive): `UPDATE proposals SET enabled = FALSE WHERE id = 'quantum-freeze';` — recorded answers are kept, and redeploying newer code re-enables it.
- **Never delete a `proposals` row**: `ON DELETE CASCADE` removes every recorded answer for it. Re-adding `NOT NULL` to `bip_number` is neither needed nor possible while a topic row exists.
- Destructive data rollback: dropping `user_proposal_*` tables **destroys** BIP54/BIP448 positions and canonical BIP110 history. Do **not** drop after collecting production positions.

## Local integration tests

```bash
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/consensus_test npm run test:integration
```

Do not point `TEST_DATABASE_URL` at production or shared development data.
