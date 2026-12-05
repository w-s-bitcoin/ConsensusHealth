# Launch smoke checklist

CI runs automated Playwright launch E2E against a real API + Postgres (`e2e/launch-backend.spec.ts`, `X_OAUTH_MOCK=1`, `E2E_SERVE_DIST=1`) plus unit/integration tests. Use this after deploy or for checks that still need a real X account.

## Static / routing

- [ ] `/` opens the "Coin freeze" question galaxy (header question: "Freeze coins to prevent quantum theft?"), with no overview or BIP-110 flash
- [ ] The header ⓘ "About this question" panel opens signed out and stays on screen at phone width
- [ ] `/topic/quantum-freeze` shows the same question; `/overview` shows the Consensus Overview
- [ ] `/bip/54`, `/bip/110`, `/bip/448`, `/bip/460` each show the matching galaxy / header label, with Against / Neutral / Approve wording unchanged
- [ ] `/privacy`, `/terms`, `/how-it-works` open the info panel; Esc or Close returns to the view it was opened from (opened directly: `/`) without a full reload
- [ ] `robots.txt` and `sitemap.xml` are reachable
- [ ] `og-card.png` returns 200 (SVG may remain as an optional alternate)

## API

- [ ] `GET /api/health` → 200 `{ ok: true }`
- [ ] `GET /api/ready` → 200 when DB is up
- [ ] `GET /api/proposals` returns enabled proposals **and topics** (`quantum-freeze` first, with `bip_number: null`, `kind: "topic"`)
- [ ] `GET /api/community?proposal=bip110` returns accounts (or empty array, not 5xx)

## Auth + stance (staging / disposable account)

- [ ] Sign in with X
- [ ] First-vote disclosure shows Privacy / Terms once; “Got it” persists (`ch_privacy_disclosure_v1`)
- [ ] Answer the question on `/` (No — don't freeze / Don't know / Yes — freeze; Don't know is white); appears on graph after refresh and only in that galaxy
- [ ] Choose stance on an ongoing BIP; appears on graph after refresh
- [ ] Optional explanation URL flow (attach / remove)
- [ ] Log out clears session chip

## Account deletion (disposable account only)

- [ ] Account menu → Delete my account and data
- [ ] Wrong handle keeps dialog open with error
- [ ] Correct handle deletes; session cleared; user gone from community list

## Failure polish

- [ ] With API down / bad `DATABASE_URL`, UI shows branded maintenance + Retry (not a blank crash, not raw internal errors)
