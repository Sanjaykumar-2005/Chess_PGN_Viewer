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

## Keyboard
← → move · Home/End start/end · Space auto-play · F flip · PgUp/PgDn previous/next game · Ctrl+S save

## Credits
Chess pieces: "cburnett" set by Colin M.L. Burnett (GPLv2+), via lichess-org/lila.
