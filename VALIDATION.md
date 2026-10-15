# Validation — 14 October 2026

- `npm run build`: passed (TypeScript strict checks + Vite production build).
- `npm test`: 15 passed, 0 failed, 0 skipped.
- Every one of the 823 saved JSON snapshots normalized successfully.
- All 8,617 recorded observations replayed to Header 100–82, matching both box score team totals and the score evolution endpoint.
- Pipeline coverage: empty pregame bodies; backward seeks; finalizing/final; synthetic OT1/OT2; malformed JSON/schema; network recovery; 403/429; independent backoff; global polling halt; meaningful changes; timeline corrections.
- A running local production server passed REST, Socket.IO subscription/update, replay seek, reconnect snapshot, and invalid-command tests.

Not verified: a real outgoing live EuroLeague session; an upcoming game code; visual browser rendering; real overtime payloads; multiple simultaneous real games. Run the local app before the game and use your independently verified fixture code.

# Validation — 15 October 2026 (live update investigation)

- `npm run build`: passed. `npm test`: 21 passed, 0 failed, 0 skipped (Windows 11, Node 24.14.1, Chrome 155 headless).
- The replay transport test previously failed on Windows: production static serving rejected every `dist` file (`startsWith(dist + "/")` against backslash paths). Fixed.
- `tests/live-transport.test.ts`: a live-mode server with mocked upstream responses at `--interval 3` delivers successive snapshots over default Socket.IO transports (polling, then WebSocket); health-only updates (checkedAt/validAt advance, changedAt unchanged), data changes, and empty bodies (data retained) all arrive; every request is logged; 429 stops polling, is broadcast, and is logged.
- `tests/browser.test.ts`: the real React app in dev mode (StrictMode, Vite) updates Overview, Source health (core and supplementary), Box score, and Play-by-play without any page navigation, with no console errors. After a server restart with a different `--games`, an open production page switches to the new game without a reload; this test fails against the previous client.
- Manually verified: a half-open connection (server paused in the inspector) is detected 5.2 s after the tab resumes and recovers 0.2 s after the server returns, without a reload.

Not verified: a real live EuroLeague game; the user's own browser and extensions; mobile browsers.
