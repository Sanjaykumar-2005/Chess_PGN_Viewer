# PGN Studio: Chess PGN Viewer

A fast, responsive chess PGN viewer with a classic database-program look. It works on phones, tablets and laptops.

**Run it:** open `index.html` in a browser. It has no build step and no dependencies. You can also host the folder on any static host (GitHub Pages, Netlify, …).

## Features
- Open `.pgn` files (button, Ctrl+O, or drag-and-drop) and multi-game databases, with a searchable game list
- Paste PGN or a FEN position
- Notation pane: bold main line, indented variations, comments, NAG symbols (!, ?!, ±, …), figurine notation
- Board arrows and coloured squares from `[%cal]` / `[%csl]` comments, and clocks from `[%clk]`
- Enter your own moves by drag or tap. New moves become variations. You can promote or delete variations
- A variation chooser opens at branch points (→, ↑/↓, Enter)
- Auto-play, flip board, 5 board colour themes, dark mode, copy FEN
- Save the database, including your edits, as PGN. Your last database is remembered in the browser
- **Engine analysis** (Stockfish 19 lite, running in your browser): evaluation, evaluation bar, 1–3 best lines, and a best-move arrow. Click a move in a line to add it to the game as a variation. Press E to toggle. The engine needs the site served over http(s), so it won't run from `file://`

## Keyboard
← → move · Home/End start/end · Space auto-play · F flip · PgUp/PgDn previous/next game · Ctrl+S save

## Credits
Chess pieces: "cburnett" set by Colin M.L. Burnett (GPLv2+), via lichess-org/lila.

Engine: [Stockfish](https://stockfishchess.org/) 19, WebAssembly build from [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js), licensed GPLv3. The license is in `engine/Copying.txt`, and the source is available at those links.
