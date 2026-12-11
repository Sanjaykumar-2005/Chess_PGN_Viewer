# Chess_PGN_Viewer

Responsive, ChessBase-style PGN viewer ("PGN Studio"). Static site with no build step and no dependencies. Open `index.html` directly or serve the folder.

- `index.html`: layout (title bar + ribbon, board pane, Notation/Games/Info tabs, status bar, paste dialog), SVG icon sprite, script order
- `css/style.css`: theme variables (light/dark, 5 board colour themes) and responsive layouts: phone (stacked), tablet portrait, two-column (tablet landscape/laptop), wide desktop (notation + game list split), short landscape
- `js/chess.js`: rules engine: FEN, legal move generation (perft-verified), SAN read/write. Exposes `window.Chess` (also CommonJS for node tests)
- `js/pgn.js`: splits multi-game PGN, parses headers/moves/variations/comments/NAGs/`[%cal]` `[%csl]` `[%clk]` into a node tree, writes PGN back. Exposes `window.PGN`
- `js/sample.js`: built-in sample database (Opera, Immortal, Evergreen games)
- `js/app.js`: UI controller: board render + animation, drag/tap move entry and promotion, notation tree render, variation chooser popup, game list + search, open/paste/save/drag-drop, keyboard, localStorage persistence (`pgnstudio.*` keys)
- `js/engine.js`: `UciEngine` wrapper around the Stockfish web worker; stop/restart handling so info lines always match the latest position
- `engine/`: Stockfish 19 lite single-threaded WASM (npm `stockfish` 19.0.2, GPLv3, `Copying.txt`). No COOP/COEP headers needed
- `assets/pieces/*.svg`: cburnett piece set (from lichess-org/lila, GPLv2+)

## Recent changes
- 2026-12-11: Initial build of the whole app. Engine perft-tested (start d3, kiwipete d3, pos3 d4, pos4 d3 all exact); sample games round-trip through parse→write.
- 2026-12-11: Added `vercel.json` (clean URLs, 1-week cache on /assets, basic security headers) and `.vercelignore` (excludes CLAUDE.md/README.md) for Vercel static deploy. Pushed to GitHub `main`; Vercel import done by user via dashboard. Live at https://chesspgn-dusky.vercel.app/ (auto-deploys on push to main).
- 2026-12-11: Added Stockfish engine analysis: Engine ribbon button / E key, panel at top of side pane (eval, bar, MultiPV 1–3, clickable PV → adds variation), blue best-move arrow. Engine terminated when toggled off to save battery. Prefs `pgnstudio.engine`, `pgnstudio.mpv`. Doesn't work over file:// (Worker). vercel.json caches /engine for 30 days.
