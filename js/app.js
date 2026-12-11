/* PGN Studio — UI controller */
(function () {
  'use strict';

  var FIG = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
  var THEMES = ['blue', 'brown', 'green', 'slate', 'wood'];
  var LIST_LIMIT = 2000;
  var STORE = 'pgnstudio.';

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    board: $('board'), squares: $('squares'), pieces: $('pieces'), arrowLayer: $('arrowLayer'), promo: $('promo'),
    notation: $('notation'), gameHead: $('gameHead'), gamePos: $('gamePos'), rows: $('gameRows'), tableWrap: $('tableWrap'),
    search: $('search'), listCount: $('listCount'), gameCount: $('gameCount'), tagTable: $('tagTable'), fenBox: $('fenBox'),
    status: $('status'), varPopup: $('varPopup'), toast: $('toast'), drop: $('dropOverlay'), docName: $('docName'),
    playerTop: $('playerTop'), playerBottom: $('playerBottom'), navPlay: $('navPlay'), fileInput: $('fileInput'),
    pasteDialog: $('pasteDialog'), pasteText: $('pasteText'), btnFig: $('btnFig'), btnPromote: $('btnPromote'), btnDelete: $('btnDelete'),
    engPanel: $('enginePanel'), engEval: $('engEval'), engFill: $('engFill'), engMeta: $('engMeta'), engLines: $('engLines'),
    engLinesBtn: $('engLinesBtn'), btnEngine: $('btnEngine')
  };
  var ENGINE_PATH = 'engine/stockfish-19-lite-single.js';
  var ENG = { on: false, engine: null, node: null, fen: null, lines: [], multipv: 3, raf: 0, name: 'Stockfish', terminal: null, done: false };

  var S = {
    db: [], gi: -1, game: null, cur: null, flipped: false, figurine: true,
    playTimer: null, sel: -1, filtered: [], docName: '', mvEls: {}, sqEls: [], vp: null, theme: 'blue', saveTimer: null
  };

  /* ---------------- utilities ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pref(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(STORE + k);
      localStorage.setItem(STORE + k, v);
    } catch (e) { /* storage unavailable */ }
    return null;
  }
  var toastTimer;
  function toast(msg) {
    el.toast.textContent = msg; el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, 2400);
  }
  function sanHtml(san) {
    var s = esc(san);
    return S.figurine ? s.replace(/[KQRBN]/g, function (c) { return '<span class="fig">' + FIG[c] + '</span>'; }) : s;
  }
  function nagHtml(nags) {
    var out = '';
    nags.forEach(function (n) {
      var t = esc(PGN.nagText(n));
      out += n <= 9 ? t : ' <span class="nag">' + t + '</span>';
    });
    return out;
  }
  function moveLabel(node, forceNum) {
    var num = PGN.isWhiteMove(node) ? PGN.moveNumber(node) + '.' : forceNum ? PGN.moveNumber(node) + '...' : '';
    return num + sanHtml(node.san) + nagHtml(node.nags);
  }
  function isTyping(e) {
    var t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) || el.pasteDialog.open;
  }
  function legalMoves(node) {
    if (!node._legal) node._legal = Chess.genMoves(node.state);
    return node._legal;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
  }

  /* ---------------- database ---------------- */
  function looksLikeFen(t) { return /^\s*[1-8pnbrqkPNBRQK]+(\/[1-8pnbrqkPNBRQK]+){7}\s+[wb]\b/.test(t); }

  function loadText(text, name) {
    var raws = PGN.splitGames(text);
    if (!raws.length) { toast('No games found in ' + (name || 'that text')); return false; }
    S.db = raws.map(function (raw) { return { raw: raw, headers: PGN.parseHeaders(raw), game: null }; });
    S.docName = name || 'Untitled';
    el.docName.textContent = S.docName;
    el.search.value = '';
    applyFilter();
    openGame(0);
    persist(true);
    return true;
  }

  function appendGames(text) {
    var start = S.db.length;
    if (looksLikeFen(text)) {
      var g = PGN.createGame(newHeaders(), text.trim());
      if (g.errors.length) { toast(g.errors[0]); return; }
      g.headers.SetUp = '1'; g.headers.FEN = g.startFen; g.dirty = true;
      S.db.push({ raw: '', headers: g.headers, game: g });
    } else {
      var raws = PGN.splitGames(text);
      if (!raws.length) { toast('No games found'); return; }
      raws.forEach(function (raw) { S.db.push({ raw: raw, headers: PGN.parseHeaders(raw), game: null }); });
    }
    applyFilter();
    openGame(start);
    persist();
    toast((S.db.length - start) + ' game' + (S.db.length - start > 1 ? 's' : '') + ' added');
  }

  function newHeaders() {
    return { Event: '?', Site: '?', Date: today(), Round: '?', White: 'White', Black: 'Black', Result: '*' };
  }

  function newGame() {
    var g = PGN.createGame(newHeaders());
    g.dirty = true;
    S.db.push({ raw: '', headers: g.headers, game: g });
    applyFilter();
    openGame(S.db.length - 1);
    persist();
    toast('New game — make moves on the board');
  }

  function serializeDb() {
    return S.db.map(function (e) {
      return e.game && e.game.dirty ? PGN.writeGame(e.game) : e.raw.trim() + '\n';
    }).join('\n');
  }

  function persist(now) {
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(function () {
      var text = serializeDb();
      if (text.length < 4e6) { pref('pgn', text); pref('name', S.docName); }
      pref('gi', String(S.gi));
    }, now ? 0 : 700);
  }

  function markDirty() {
    S.game.dirty = true;
    persist();
    updateStatus();
  }

  function download() {
    var text = serializeDb();
    var name = (S.docName || 'games').replace(/\.(pgn|txt)$/i, '') + '.pgn';
    var blob = new Blob([text], { type: 'application/x-chess-pgn' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast('Saved ' + name);
  }

  function readFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var buf = reader.result, text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
      catch (e) { text = new TextDecoder('windows-1252').decode(buf); }
      if (loadText(text, file.name)) toast('Opened ' + file.name + ' — ' + S.db.length + ' game' + (S.db.length > 1 ? 's' : ''));
    };
    reader.readAsArrayBuffer(file);
  }

  /* ---------------- game list ---------------- */
  function searchText(e) {
    if (!e.search) {
      var h = e.headers;
      e.search = [h.White, h.Black, h.Event, h.Site, h.Date, h.ECO, h.Result, h.Round, h.Opening, h.Annotator].join(' ').toLowerCase();
    }
    return e.search;
  }

  function applyFilter() {
    var terms = el.search.value.toLowerCase().split(/\s+/).filter(Boolean);
    S.filtered = [];
    S.db.forEach(function (e, i) {
      var t = searchText(e);
      if (terms.every(function (w) { return t.indexOf(w) >= 0; })) S.filtered.push(i);
    });
    renderList();
  }

  function renderList() {
    var html = '', n = Math.min(S.filtered.length, LIST_LIMIT);
    for (var k = 0; k < n; k++) {
      var i = S.filtered[k], h = S.db[i].headers;
      html += '<tr data-i="' + i + '"' + (i === S.gi ? ' class="active"' : '') + '>' +
        '<td class="c-num">' + (i + 1) + '</td><td>' + esc(h.White || '?') + '</td><td class="c-elo">' + esc(h.WhiteElo || '') +
        '</td><td>' + esc(h.Black || '?') + '</td><td class="c-elo">' + esc(h.BlackElo || '') + '</td><td class="c-res">' +
        esc(h.Result === '1/2-1/2' ? '½-½' : (h.Result || '*')) + '</td><td class="c-eco">' + esc(h.ECO || '') +
        '</td><td class="c-event">' + esc(h.Event && h.Event !== '?' ? h.Event : '') + '</td><td class="c-date">' + esc((h.Date || '').replace(/\.\?\?/g, '')) + '</td></tr>';
    }
    if (S.filtered.length > LIST_LIMIT) {
      html += '<tr class="more"><td colspan="9">Showing ' + LIST_LIMIT + ' of ' + S.filtered.length + ' — refine the search to see more</td></tr>';
    }
    if (!S.filtered.length) html = '<tr class="more"><td colspan="9">No games match</td></tr>';
    el.rows.innerHTML = html;
    el.gameCount.textContent = S.db.length;
    el.listCount.textContent = S.filtered.length === S.db.length ? S.db.length + ' games' : S.filtered.length + ' of ' + S.db.length;
  }

  function markActiveRow() {
    var old = el.rows.querySelector('tr.active');
    if (old) old.classList.remove('active');
    var row = el.rows.querySelector('tr[data-i="' + S.gi + '"]');
    if (row) {
      row.classList.add('active');
      var w = el.tableWrap, top = row.offsetTop - 30, bottom = row.offsetTop + row.offsetHeight;
      if (top < w.scrollTop) w.scrollTop = top;
      else if (bottom > w.scrollTop + w.clientHeight) w.scrollTop = bottom - w.clientHeight;
    }
  }

  /* ---------------- open / navigate ---------------- */
  function openGame(i) {
    if (i < 0 || i >= S.db.length) return;
    var e = S.db[i];
    if (!e.game) e.game = PGN.parseGame(e.raw);
    stopPlay();
    S.gi = i; S.game = e.game; S.cur = S.game.root; S.sel = -1;
    hideVarPopup(); hidePromo();
    renderHead(); renderNotation(); renderBoard(); renderPlayers(); renderInfo(); markActiveRow(); updateStatus();
    el.gamePos.textContent = 'Game ' + (i + 1) + ' / ' + S.db.length;
    pref('gi', String(i));
    engineUpdate();
    if (S.game.errors.length) toast('Note: ' + S.game.errors[0]);
  }

  function stepGame(d) {
    var k = S.filtered.indexOf(S.gi);
    var list = S.filtered.length ? S.filtered : S.db.map(function (_, i) { return i; });
    var next = k < 0 ? list[0] : list[k + d];
    if (next !== undefined) openGame(next);
  }

  function goTo(node, animate) {
    if (!node) return;
    var prev = S.cur, anim = null;
    S.cur = node; S.sel = -1;
    hideVarPopup(); hidePromo();
    if (animate) {
      if (node.parent === prev && node.move && !node.move.nullMove) anim = { at: node.move.to, from: node.move.from };
      else if (prev.parent === node && prev.move && !prev.move.nullMove) anim = { at: prev.move.from, from: prev.move.to };
    }
    renderBoard(anim); updateCurrentMove(); renderPlayers(); updateStatus();
    el.fenBox.value = Chess.toFen(S.cur.state);
    engineUpdate();
  }

  function next() {
    var c = S.cur.children;
    if (!c.length) return false;
    if (c.length === 1) goTo(c[0], true); else showVarPopup();
    return true;
  }
  function prev() { if (S.cur.parent) goTo(S.cur.parent, true); }
  function first() { goTo(S.game.root); }
  function last() { var n = S.cur; while (n.children.length) n = n.children[0]; goTo(n); }

  function togglePlay() { if (S.playTimer) stopPlay(); else startPlay(); }
  function startPlay() {
    if (!S.cur.children.length) goTo(S.game.root);
    S.playTimer = setInterval(function () {
      if (S.cur.children.length) goTo(S.cur.children[0], true); else stopPlay();
    }, 1100);
    el.navPlay.querySelector('use').setAttribute('href', '#i-pause');
  }
  function stopPlay() {
    if (S.playTimer) clearInterval(S.playTimer);
    S.playTimer = null;
    el.navPlay.querySelector('use').setAttribute('href', '#i-play');
  }

  /* ---------------- board ---------------- */
  function buildSquares() {
    var html = '';
    for (var pos = 0; pos < 64; pos++) {
      var idx = S.flipped ? 63 - pos : pos, dark = ((idx >> 3) + (idx & 7)) % 2 === 1, coords = '';
      if ((pos >> 3) === 7) coords += '<span class="coord f">' + Chess.FILES[idx & 7] + '</span>';
      if ((pos & 7) === 0) coords += '<span class="coord r">' + (8 - (idx >> 3)) + '</span>';
      html += '<div class="sq' + (dark ? ' d' : '') + '" data-sq="' + idx + '">' + coords + '</div>';
    }
    el.squares.innerHTML = html;
    S.sqEls = [];
    Array.prototype.forEach.call(el.squares.children, function (d) {
      S.sqEls[+d.dataset.sq] = d;
      d.dataset.base = d.className;
    });
  }

  function dispXY(idx) { var d = S.flipped ? 63 - idx : idx; return [d & 7, d >> 3]; }
  function pieceTransform(idx) { var p = dispXY(idx); return 'translate(' + p[0] * 100 + '%,' + p[1] * 100 + '%)'; }

  function renderBoard(anim) {
    var node = S.cur, st = node.state, b = st.board, extra = {};
    function add(i, c) { extra[i] = (extra[i] || '') + ' ' + c; }
    if (node.move && !node.move.nullMove) { add(node.move.from, 'last'); add(node.move.to, 'last'); }
    if (Chess.inCheck(st)) add(Chess.kingSquare(b, st.turn), 'check');
    node.squares.forEach(function (m) { add(Chess.sqIndex(m.sq), 'mk-' + m.color); });
    if (S.sel >= 0) {
      add(S.sel, 'sel');
      legalMoves(node).forEach(function (m) { if (m.from === S.sel) add(m.to, b[m.to] || m.ep ? 'cap' : 'dot'); });
    }
    for (var i = 0; i < 64; i++) S.sqEls[i].className = S.sqEls[i].dataset.base + (extra[i] || '');

    var html = '';
    for (i = 0; i < 64; i++) {
      var p = b[i];
      if (!p) continue;
      var cls = (p === p.toUpperCase() ? 'w' : 'b') + p.toUpperCase();
      html += '<div class="pc ' + cls + '" data-sq="' + i + '" style="transform:' + pieceTransform(i) + '"></div>';
    }
    el.pieces.innerHTML = html;

    if (anim) {
      var pe = el.pieces.querySelector('[data-sq="' + anim.at + '"]');
      if (pe) {
        pe.style.transform = pieceTransform(anim.from);
        void pe.offsetWidth;
        pe.classList.add('anim');
        pe.style.transform = pieceTransform(anim.at);
      }
    }
    renderArrows(node);
  }

  function renderArrows(node) {
    var svg = '';
    node.arrows.forEach(function (a) {
      var col = { G: '#15781B', R: '#C42020', B: '#1858C8', Y: '#D8A400' }[a.color] || '#15781B';
      var mk = { G: 'G', R: 'R', B: 'B', Y: 'Y' }[a.color] || 'G';
      svg += arrowSvg(a.from, a.to, col, mk, '');
    });
    var best = ENG.on && ENG.node === node && ENG.lines[0] && ENG.lines[0].pv && ENG.lines[0].pv[0];
    if (best) svg += arrowSvg(best.slice(0, 2), best.slice(2, 4), '#1858C8', 'B', 'eng');
    el.arrowLayer.innerHTML = svg;
  }

  function arrowSvg(from, to, col, mk, cls) {
    var f = dispXY(Chess.sqIndex(from)), t = dispXY(Chess.sqIndex(to));
    var x1 = f[0] * 100 + 50, y1 = f[1] * 100 + 50, x2 = t[0] * 100 + 50, y2 = t[1] * 100 + 50;
    var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy) || 1, cut = 28;
    x2 -= dx / len * cut; y2 -= dy / len * cut;
    return '<line' + (cls ? ' class="' + cls + '"' : '') + ' x1="' + x1 + '" y1="' + y1 + '" x2="' + x2.toFixed(1) +
      '" y2="' + y2.toFixed(1) + '" stroke="' + col + '" marker-end="url(#ah-' + mk + ')"/>';
  }

  function sqFromPoint(x, y) {
    var r = el.board.getBoundingClientRect();
    var fx = Math.floor((x - r.left) / r.width * 8), fy = Math.floor((y - r.top) / r.height * 8);
    if (fx < 0 || fx > 7 || fy < 0 || fy > 7) return -1;
    var d = fy * 8 + fx;
    return S.flipped ? 63 - d : d;
  }

  function targetsFrom(from) {
    return legalMoves(S.cur).filter(function (m) { return m.from === from; }).map(function (m) { return m.to; });
  }

  var drag = null;
  el.board.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!el.promo.hidden) return;
    var sq = sqFromPoint(e.clientX, e.clientY);
    if (sq < 0) return;
    hideVarPopup();
    stopPlay();
    var st = S.cur.state, p = st.board[sq];
    if (S.sel >= 0 && S.sel !== sq && targetsFrom(S.sel).indexOf(sq) >= 0) { tryMove(S.sel, sq, true); e.preventDefault(); return; }
    if (p && Chess.colorOf(p) === st.turn) {
      var wasSel = S.sel === sq;
      S.sel = sq; renderBoard();
      drag = { from: sq, el: el.pieces.querySelector('[data-sq="' + sq + '"]'), x: e.clientX, y: e.clientY, moved: false, wasSel: wasSel };
      try { el.board.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    } else if (S.sel >= 0) { S.sel = -1; renderBoard(); }
  });
  el.board.addEventListener('pointermove', function (e) {
    if (!drag || !drag.el) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 5) return;
    drag.moved = true;
    var r = el.board.getBoundingClientRect(), s = r.width / 8;
    drag.el.classList.add('drag');
    drag.el.style.transform = 'translate(' + (e.clientX - r.left - s / 2) + 'px,' + (e.clientY - r.top - s / 2) + 'px)';
  });
  el.board.addEventListener('pointerup', function (e) {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.moved) {
      var to = sqFromPoint(e.clientX, e.clientY);
      if (to >= 0 && to !== d.from && targetsFrom(d.from).indexOf(to) >= 0) tryMove(d.from, to, false);
      else renderBoard();
    } else if (d.wasSel) { S.sel = -1; renderBoard(); }
  });
  el.board.addEventListener('pointercancel', function () { if (drag) { drag = null; renderBoard(); } });

  function tryMove(from, to, animate) {
    var c = legalMoves(S.cur).filter(function (m) { return m.from === from && m.to === to; });
    if (!c.length) return;
    if (c.length > 1) { showPromo(c, animate); return; }
    commitMove(c[0], animate);
  }

  function commitMove(m, animate) {
    var existing = S.cur.children.filter(function (c) {
      return c.move && c.move.from === m.from && c.move.to === m.to && (c.move.promotion || null) === (m.promotion || null);
    })[0];
    if (existing) { goTo(existing, animate); return; }
    var node = PGN.addMove(S.game, S.cur, m, legalMoves(S.cur));
    renderNotation();
    goTo(node, animate);
    markDirty();
  }

  function showPromo(cands, animate) {
    var color = S.cur.state.turn;
    el.promo.innerHTML = ['q', 'r', 'b', 'n'].map(function (p) {
      return '<button data-p="' + p + '" title="' + p.toUpperCase() + '" style="background-image:url(assets/pieces/' + color + p.toUpperCase() + '.svg)"></button>';
    }).join('');
    el.promo.hidden = false;
    el.promo.onclick = function (e) {
      var b = e.target.closest('button');
      hidePromo();
      if (b) commitMove(cands.filter(function (m) { return m.promotion === b.dataset.p; })[0], animate);
      else { S.sel = -1; renderBoard(); }
    };
  }
  function hidePromo() { el.promo.hidden = true; el.promo.onclick = null; }

  /* ---------------- players / head / info / status ---------------- */
  function findClock(color) {
    for (var n = S.cur; n && n.move; n = n.parent) {
      if (n.parent.state.turn === color && n.clock) return n.clock.replace(/^0:(?=\d\d:)/, '').replace(/\.\d+$/, '');
    }
    return null;
  }

  function playerHtml(color) {
    var h = S.game.headers, W = color === 'w';
    var name = (W ? h.White : h.Black) || (W ? 'White' : 'Black');
    var elo = W ? h.WhiteElo : h.BlackElo;
    var clock = findClock(color), toMove = S.cur.state.turn === color;
    return '<span class="dot ' + color + '"></span><span class="pname">' + esc(name) + '</span>' +
      (elo && elo !== '?' && elo !== '0' ? '<span class="pelo">' + esc(elo) + '</span>' : '') +
      '<span class="tomove' + (toMove ? ' on' : '') + '" title="To move"></span>' +
      (clock ? '<span class="clock' + (toMove ? ' on' : '') + '">' + esc(clock) + '</span>' : '');
  }
  function renderPlayers() {
    el.playerTop.innerHTML = playerHtml(S.flipped ? 'w' : 'b');
    el.playerBottom.innerHTML = playerHtml(S.flipped ? 'b' : 'w');
  }

  function renderHead() {
    var h = S.game.headers;
    function nm(n, e) { return esc(n || '?') + (e && e !== '?' && e !== '0' ? ' <span class="elo">' + esc(e) + '</span>' : ''); }
    var res = h.Result && h.Result !== '*' ? (h.Result === '1/2-1/2' ? '½-½' : h.Result) : '';
    var sub = [];
    var ev = [h.Event, h.Site].filter(function (x) { return x && x !== '?'; }).join(', ');
    if (ev) sub.push(esc(ev));
    if (h.Round && h.Round !== '?' && h.Round !== '-') sub.push('Round ' + esc(h.Round));
    if (h.Date && h.Date !== '????.??.??') sub.push(esc(h.Date.replace(/\.\?\?/g, '')));
    if (h.ECO) sub.push('[' + esc(h.ECO) + ']' + (h.Opening ? ' ' + esc(h.Opening) + (h.Variation ? ', ' + esc(h.Variation) : '') : ''));
    if (h.Annotator) sub.push('Annotated by ' + esc(h.Annotator));
    el.gameHead.innerHTML = '<div class="gh-players">' + nm(h.White, h.WhiteElo) + ' – ' + nm(h.Black, h.BlackElo) +
      (res ? '<span class="res">' + esc(res) + '</span>' : '') + '</div>' +
      (sub.length ? '<div class="gh-sub">' + sub.join(' · ') + '</div>' : '') +
      (S.game.errors.length ? '<div class="gh-err">⚠ ' + esc(S.game.errors[0]) + '</div>' : '');
  }

  function renderInfo() {
    var h = S.game.headers, html = '';
    Object.keys(h).forEach(function (k) { html += '<tr><th>' + esc(k) + '</th><td>' + esc(h[k]) + '</td></tr>'; });
    html += '<tr><th>Moves</th><td>' + Math.ceil(PGN.mainlineLength(S.game) / 2) + '</td></tr>';
    el.tagTable.innerHTML = html;
    el.fenBox.value = Chess.toFen(S.cur.state);
  }

  function updateStatus() {
    var parts = ['Game ' + (S.gi + 1) + ' of ' + S.db.length];
    var n = S.cur;
    if (n.move) parts.push('After ' + PGN.moveNumber(n) + (PGN.isWhiteMove(n) ? '.' : '...') + n.san);
    else parts.push('Start position');
    var legal = legalMoves(n);
    if (!legal.length) parts.push(Chess.inCheck(n.state) ? 'Checkmate' : 'Stalemate');
    else parts.push((n.state.turn === 'w' ? 'White' : 'Black') + ' to move');
    if (n.children.length > 1) parts.push(n.children.length + ' continuations');
    if (S.game.dirty) parts.push('modified');
    el.status.textContent = parts.join('  ·  ');
    var inVar = false;
    for (var x = n; x.parent; x = x.parent) if (x.parent.children[0] !== x) { inVar = true; break; }
    el.btnPromote.disabled = !inVar;
    el.btnDelete.disabled = !n.parent;
  }

  /* ---------------- notation ---------------- */
  function cmtEl(text, pre) {
    var s = document.createElement('span');
    s.className = 'cmt' + (pre ? ' pre' : '');
    s.textContent = text;
    return s;
  }

  function moveEl(node, forceNum) {
    var s = document.createElement('span');
    s.className = 'mv';
    s.dataset.id = node.id;
    s.innerHTML = moveLabel(node, forceNum);
    S.mvEls[node.id] = s;
    return s;
  }

  function renderSeq(start, box, depth) {
    var node = start, needNum = true;
    while (node) {
      if (node.preComment) { box.append(cmtEl(node.preComment, true), ' '); needNum = true; }
      box.append(moveEl(node, needNum), ' ');
      needNum = false;
      if (node.comment) { box.append(cmtEl(node.comment), ' '); needNum = true; }
      var p = node.parent;
      if (p.children[0] === node && p.children.length > 1) {
        for (var k = 1; k < p.children.length; k++) {
          if (depth < 2) {
            var vb = document.createElement('div');
            vb.className = 'vb';
            renderSeq(p.children[k], vb, depth + 1);
            box.append(vb);
          } else {
            var vi = document.createElement('span');
            vi.className = 'vi';
            vi.append('(');
            renderSeq(p.children[k], vi, depth + 1);
            if (vi.lastChild && vi.lastChild.nodeType === 3) vi.lastChild.remove();
            vi.append(')');
            box.append(vi, ' ');
          }
        }
        needNum = true;
      }
      node = node.children[0];
    }
  }

  function renderNotation() {
    var g = S.game, box = el.notation;
    S.mvEls = {};
    box.innerHTML = '';
    if (g.root.comment) { var c = cmtEl(g.root.comment); c.style.display = 'block'; c.style.marginBottom = '6px'; box.append(c); }
    var ml = document.createElement('div');
    ml.className = 'ml';
    if (!g.root.children.length) ml.innerHTML = '<span class="empty-note">No moves yet — drag or tap pieces on the board to enter moves.</span>';
    else renderSeq(g.root.children[0], ml, 0);
    box.append(ml);
    var res = g.headers.Result;
    if (res && res !== '*') {
      var r = document.createElement('span');
      r.className = 'result';
      r.textContent = res === '1/2-1/2' ? '½-½' : res;
      box.append(r);
    }
    updateCurrentMove();
  }

  function updateCurrentMove() {
    var old = el.notation.querySelector('.mv.cur');
    if (old) old.classList.remove('cur');
    var m = S.mvEls[S.cur.id], box = el.notation;
    if (!m) { box.scrollTop = 0; return; }
    m.classList.add('cur');
    var top = m.offsetTop, bottom = top + m.offsetHeight;
    if (top < box.scrollTop + 10) box.scrollTop = Math.max(0, top - 40);
    else if (bottom > box.scrollTop + box.clientHeight - 10) box.scrollTop = bottom - box.clientHeight + 60;
  }

  el.notation.addEventListener('click', function (e) {
    var m = e.target.closest('.mv');
    if (m) { stopPlay(); goTo(S.game.nodes[m.dataset.id]); }
  });

  function promoteVariation() {
    var n = S.cur;
    while (n.parent && n.parent.children[0] === n) n = n.parent;
    if (!n.parent) return;
    var sib = n.parent.children;
    sib.splice(sib.indexOf(n), 1);
    sib.unshift(n);
    renderNotation(); markDirty();
    toast('Variation promoted');
  }

  function deleteFromHere() {
    var n = S.cur, p = n.parent;
    if (!p) return;
    (function drop(x) { delete S.game.nodes[x.id]; x.children.forEach(drop); })(n);
    p.children.splice(p.children.indexOf(n), 1);
    S.cur = p;
    renderNotation(); goTo(p); markDirty();
    toast('Moves deleted');
  }

  /* ---------------- variation chooser ---------------- */
  function showVarPopup() {
    var kids = S.cur.children;
    S.vp = { idx: 0 };
    el.varPopup.innerHTML = '<div class="vp-title">Choose a continuation</div>' + kids.map(function (k, i) {
      return '<button data-i="' + i + '" class="' + (i === 0 ? 'on' : '') + '">' + moveLabel(k, true) +
        (i === 0 ? ' <small style="opacity:.6">main</small>' : '') + '</button>';
    }).join('');
    el.varPopup.hidden = false;
    var r = el.board.getBoundingClientRect(), pw = el.varPopup.offsetWidth, ph = el.varPopup.offsetHeight;
    var left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left + r.width / 2 - pw / 2));
    var top = Math.max(8, Math.min(window.innerHeight - ph - 8, r.top + r.height / 2 - ph / 2));
    el.varPopup.style.left = left + 'px';
    el.varPopup.style.top = top + 'px';
  }
  function hideVarPopup() { el.varPopup.hidden = true; S.vp = null; }
  function moveVp(d) {
    var btns = el.varPopup.querySelectorAll('button');
    S.vp.idx = (S.vp.idx + d + btns.length) % btns.length;
    btns.forEach(function (b, i) { b.classList.toggle('on', i === S.vp.idx); });
  }
  function chooseVp(i) { var k = S.cur.children[i]; hideVarPopup(); goTo(k, true); }
  el.varPopup.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) chooseVp(+b.dataset.i);
  });
  document.addEventListener('pointerdown', function (e) {
    if (S.vp && !el.varPopup.contains(e.target) && !e.target.closest('#navNext')) hideVarPopup();
  });

  /* ---------------- tabs ---------------- */
  var wideMq = window.matchMedia('(min-width: 1180px) and (min-height: 600px)');
  function setTab(name) {
    if (name === 'games' && wideMq.matches) name = 'notation';
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === name); });
    document.querySelectorAll('.panel').forEach(function (p) { p.classList.toggle('active', p.id === 'panel-' + name); });
    if (name === 'notation') updateCurrentMove();
    if (name === 'games') markActiveRow();
  }
  document.querySelector('.tabs').addEventListener('click', function (e) {
    var t = e.target.closest('.tab');
    if (t) setTab(t.dataset.tab);
  });
  function onMq() { if (wideMq.matches && $('panel-games').classList.contains('active')) setTab('notation'); }
  if (wideMq.addEventListener) wideMq.addEventListener('change', onMq); else wideMq.addListener(onMq);

  /* ---------------- engine analysis ---------------- */
  function engineToggle(on) {
    ENG.on = on;
    pref('engine', on ? '1' : '0');
    el.btnEngine.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.engPanel.hidden = !on;
    if (on) {
      if (!ENG.engine) {
        ENG.engine = new UciEngine(ENGINE_PATH, { multipv: ENG.multipv, depth: 24 });
        ENG.engine.oninfo = onEngineInfo;
        ENG.engine.onready = function (name) { ENG.name = name.replace(/\s*\(.*\)$/, ''); scheduleEngineRender(); };
        ENG.engine.ondone = function (fen) { if (fen === ENG.fen) { ENG.done = true; scheduleEngineRender(); } };
        ENG.engine.onerror = function () {
          el.engMeta.textContent = location.protocol === 'file:' ? 'Engine needs the site served over http(s), not file://' : 'Engine failed to load';
        };
      }
      engineUpdate();
    } else {
      if (ENG.engine) ENG.engine.terminate(); // frees CPU / battery
      ENG.engine = null; ENG.node = null; ENG.lines = [];
      if (S.cur) renderArrows(S.cur);
    }
  }

  function engineUpdate() {
    if (!ENG.on || !ENG.engine || !S.cur) return;
    ENG.node = S.cur; ENG.lines = []; ENG.done = false; ENG.pvCache = {};
    if (!legalMoves(S.cur).length) {
      ENG.engine.stop();
      ENG.fen = null;
      ENG.terminal = Chess.inCheck(S.cur.state) ? 'Checkmate' : 'Stalemate';
    } else {
      ENG.terminal = null;
      ENG.fen = Chess.toFen(S.cur.state);
      ENG.engine.analyze(ENG.fen);
    }
    scheduleEngineRender();
  }

  function onEngineInfo(info) {
    if (info.fen !== ENG.fen || !info.pv || !info.pv.length) return;
    ENG.lines[info.multipv - 1] = info;
    scheduleEngineRender();
  }

  function scheduleEngineRender() {
    if (ENG.raf) return;
    ENG.raf = requestAnimationFrame(function () {
      ENG.raf = 0;
      renderEngine();
      if (S.cur) renderArrows(S.cur);
    });
  }

  function whiteScore(info, node) {
    var sign = node.state.turn === 'w' ? 1 : -1;
    if (info.mate != null) return { mate: info.mate * sign };
    return { cp: info.cp * sign };
  }
  function scoreText(s) {
    if (s.mate != null) return (s.mate > 0 ? '+' : '−') + '#' + Math.abs(s.mate);
    var v = s.cp / 100;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
  }
  function whiteShare(s) {
    if (s.mate != null) return s.mate > 0 ? 100 : 0;
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s.cp)) - 1);
  }

  function pvMoves(node, pv, max) {
    var st = node.state, out = [];
    for (var i = 0; i < Math.min(pv.length, max); i++) {
      var u = pv[i], from = Chess.sqIndex(u.slice(0, 2)), to = Chess.sqIndex(u.slice(2, 4)), pr = u[4] || null;
      var legal = Chess.genMoves(st);
      var m = legal.filter(function (x) { return x.from === from && x.to === to && (x.promotion || null) === pr; })[0];
      if (!m) break;
      out.push({ san: Chess.toSan(st, m, legal), white: st.turn === 'w', num: st.full, move: m });
      st = Chess.applyMove(st, m);
    }
    return out;
  }

  function renderEngine() {
    if (!ENG.on) return;
    var node = ENG.node;
    if (!ENG.engine || !ENG.engine.ready) {
      el.engMeta.textContent = 'Loading ' + ENG.name + '…';
      el.engEval.textContent = '…';
      el.engLines.innerHTML = '';
      return;
    }
    if (ENG.terminal) {
      el.engEval.textContent = '—';
      el.engFill.style.width = ENG.terminal === 'Checkmate' ? (node.state.turn === 'w' ? '0%' : '100%') : '50%';
      el.engMeta.textContent = ENG.name;
      el.engLines.innerHTML = '<div class="eng-note">' + ENG.terminal + ' — nothing to analyse.</div>';
      return;
    }
    var top = ENG.lines[0];
    if (!top) {
      el.engEval.textContent = '…';
      el.engMeta.textContent = ENG.name + ' · thinking…';
      el.engLines.innerHTML = '';
      return;
    }
    var s0 = whiteScore(top, node);
    el.engEval.textContent = scoreText(s0);
    el.engFill.style.width = whiteShare(s0).toFixed(1) + '%';
    el.engMeta.textContent = ENG.name + ' · depth ' + top.depth + (ENG.done ? ' (done)' : '') +
      (top.nps ? ' · ' + Math.round(top.nps / 1000) + ' kN/s' : '');
    var html = '';
    for (var l = 0; l < ENG.multipv; l++) {
      var info = ENG.lines[l];
      if (!info) continue;
      var key = info.pv.slice(0, 14).join(' ');
      var mv = ENG.pvCache[key] || (ENG.pvCache[key] = pvMoves(node, info.pv, 14));
      var pvHtml = mv.map(function (x, k) {
        var num = x.white ? x.num + '.' : k === 0 ? x.num + '...' : '';
        return '<span class="pm" data-l="' + l + '" data-k="' + k + '">' + num + sanHtml(x.san) + '</span>';
      }).join(' ');
      html += '<div class="eng-line"><span class="sc">' + scoreText(whiteScore(info, node)) + '</span><span class="pv">' + pvHtml + '</span></div>';
    }
    el.engLines.innerHTML = html;
  }

  function playPv(l, k) {
    var info = ENG.lines[l];
    if (!info || ENG.node !== S.cur) return;
    var node = S.cur, added = false;
    pvMoves(node, info.pv, k + 1).forEach(function (x) {
      var child = node.children.filter(function (c) {
        return c.move && c.move.from === x.move.from && c.move.to === x.move.to && (c.move.promotion || null) === (x.move.promotion || null);
      })[0];
      if (!child) { child = PGN.addMove(S.game, node, x.move); added = true; }
      node = child;
    });
    if (added) { renderNotation(); markDirty(); }
    stopPlay();
    goTo(node, k === 0);
  }

  el.engLines.addEventListener('click', function (e) {
    var p = e.target.closest('.pm');
    if (p) playPv(+p.dataset.l, +p.dataset.k);
  });
  el.btnEngine.onclick = function () { engineToggle(!ENG.on); };
  $('engClose').onclick = function () { engineToggle(false); };
  el.engLinesBtn.onclick = function () {
    ENG.multipv = ENG.multipv % 3 + 1;
    pref('mpv', String(ENG.multipv));
    el.engLinesBtn.textContent = ENG.multipv + (ENG.multipv > 1 ? ' lines' : ' line');
    ENG.lines = [];
    if (ENG.engine) ENG.engine.setMultiPV(ENG.multipv);
    scheduleEngineRender();
  };

  /* ---------------- settings ---------------- */
  function setFlip(f) { S.flipped = f; pref('flip', f ? '1' : '0'); buildSquares(); renderBoard(); renderPlayers(); }
  function setTheme(t) { S.theme = t; document.documentElement.dataset.board = t; pref('theme', t); }
  function setDark(on) {
    document.documentElement.dataset.dark = on ? '1' : '0';
    pref('dark', on ? '1' : '0');
    $('btnDark').setAttribute('aria-pressed', on ? 'true' : 'false');
    document.querySelector('meta[name="theme-color"]').setAttribute('content', on ? '#0f1a2a' : '#1f3b63');
  }
  function setFig(on) {
    S.figurine = on; pref('fig', on ? '1' : '0');
    el.btnFig.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (S.game) renderNotation();
  }

  function copyFen() {
    var fen = Chess.toFen(S.cur.state);
    function fallback() { el.fenBox.value = fen; el.fenBox.select(); try { document.execCommand('copy'); } catch (e) { } toast('FEN copied'); }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(fen).then(function () { toast('FEN copied'); }, fallback);
    else fallback();
  }

  /* ---------------- wiring ---------------- */
  $('navFirst').onclick = function () { stopPlay(); first(); };
  $('navPrev').onclick = function () { stopPlay(); prev(); };
  $('navNext').onclick = function () { stopPlay(); if (S.vp) chooseVp(S.vp.idx); else next(); };
  $('navLast').onclick = function () { stopPlay(); last(); };
  el.navPlay.onclick = togglePlay;
  $('navFlip').onclick = $('btnFlip').onclick = function () { setFlip(!S.flipped); };
  $('btnOpen').onclick = function () { el.fileInput.click(); };
  el.fileInput.onchange = function () { readFile(el.fileInput.files[0]); el.fileInput.value = ''; };
  $('btnPaste').onclick = function () { el.pasteText.value = ''; el.pasteDialog.showModal(); el.pasteText.focus(); };
  el.pasteDialog.addEventListener('close', function () {
    if (el.pasteDialog.returnValue === 'ok' && el.pasteText.value.trim()) appendGames(el.pasteText.value);
  });
  $('btnNew').onclick = newGame;
  $('btnSave').onclick = download;
  $('btnFig').onclick = function () { setFig(!S.figurine); };
  $('btnTheme').onclick = function () {
    var t = THEMES[(THEMES.indexOf(S.theme) + 1) % THEMES.length];
    setTheme(t); toast('Board: ' + t);
  };
  $('btnDark').onclick = function () { setDark(document.documentElement.dataset.dark !== '1'); };
  $('btnFen').onclick = $('btnFen2').onclick = copyFen;
  $('gamePrev').onclick = function () { stepGame(-1); };
  $('gameNext').onclick = function () { stepGame(1); };
  el.btnPromote.onclick = promoteVariation;
  el.btnDelete.onclick = deleteFromHere;
  el.search.addEventListener('input', applyFilter);
  el.rows.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-i]');
    if (!tr) return;
    openGame(+tr.dataset.i);
    if (!wideMq.matches) setTab('notation');
  });

  document.addEventListener('keydown', function (e) {
    if (isTyping(e)) return;
    var k = e.key;
    if ((e.ctrlKey || e.metaKey) && (k === 'o' || k === 'O')) { e.preventDefault(); el.fileInput.click(); return; }
    if ((e.ctrlKey || e.metaKey) && (k === 's' || k === 'S')) { e.preventDefault(); download(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (S.vp) {
      if (k === 'ArrowDown') moveVp(1);
      else if (k === 'ArrowUp') moveVp(-1);
      else if (k === 'Enter' || k === 'ArrowRight') chooseVp(S.vp.idx);
      else if (k === 'Escape' || k === 'ArrowLeft') hideVarPopup();
      else return;
      e.preventDefault(); return;
    }
    switch (k) {
      case 'ArrowRight': stopPlay(); next(); break;
      case 'ArrowLeft': stopPlay(); prev(); break;
      case 'Home': stopPlay(); first(); break;
      case 'End': stopPlay(); last(); break;
      case 'PageUp': stepGame(-1); break;
      case 'PageDown': stepGame(1); break;
      case ' ': togglePlay(); break;
      case 'f': case 'F': setFlip(!S.flipped); break;
      case 'e': case 'E': engineToggle(!ENG.on); break;
      case 'Escape': if (S.sel >= 0) { S.sel = -1; renderBoard(); } break;
      default: return;
    }
    e.preventDefault();
  });

  // mouse wheel over the board steps through moves (desktop habit from database programs)
  el.board.addEventListener('wheel', function (e) {
    e.preventDefault();
    stopPlay();
    if (e.deltaY > 0) { if (S.cur.children.length) goTo(S.cur.children[0], true); } else prev();
  }, { passive: false });

  // drag & drop files
  var dragDepth = 0;
  window.addEventListener('dragenter', function (e) {
    if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0) { dragDepth++; el.drop.hidden = false; }
  });
  window.addEventListener('dragleave', function () { if (--dragDepth <= 0) { dragDepth = 0; el.drop.hidden = true; } });
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('drop', function (e) {
    e.preventDefault(); dragDepth = 0; el.drop.hidden = true;
    var f = e.dataTransfer && e.dataTransfer.files[0];
    if (f) readFile(f);
  });

  /* ---------------- start ---------------- */
  setTheme(THEMES.indexOf(pref('theme')) >= 0 ? pref('theme') : 'blue');
  setDark(pref('dark') === '1' || (pref('dark') === null && window.matchMedia('(prefers-color-scheme: dark)').matches));
  S.figurine = pref('fig') !== '0';
  el.btnFig.setAttribute('aria-pressed', S.figurine ? 'true' : 'false');
  S.flipped = pref('flip') === '1';
  ENG.multipv = Math.min(3, Math.max(1, parseInt(pref('mpv'), 10) || 3));
  el.engLinesBtn.textContent = ENG.multipv + (ENG.multipv > 1 ? ' lines' : ' line');
  buildSquares();

  var saved = pref('pgn');
  if (!(saved && loadText(saved, pref('name') || 'Saved games'))) loadText(window.SAMPLE_PGN, 'Sample games');
  var gi = parseInt(pref('gi'), 10);
  if (gi > 0 && gi < S.db.length) openGame(gi);
  onMq();
  if (pref('engine') === '1') engineToggle(true);
})();
