/* PGN parsing / writing. Builds a move tree:
   node = { id, parent, children[] (children[0] = main line), state, move, san,
            comment, preComment, nags[], arrows[], squares[], clock } */
(function (global) {
  'use strict';
  var Chess = global.Chess || (typeof require !== 'undefined' ? require('./chess.js') : null);

  var SYMBOL_NAG = {
    '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6, '□': 7, '=': 10, '∞': 13,
    '+/=': 14, '⩲': 14, '=/+': 15, '⩱': 15, '+/-': 16, '±': 16, '-/+': 17, '∓': 17,
    '+-': 18, '-+': 19, 'N': 146
  };
  var NAG_TEXT = {
    1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!', 7: '□', 8: '□', 10: '=', 11: '=', 12: '=',
    13: '∞', 14: '⩲', 15: '⩱', 16: '±', 17: '∓', 18: '+−', 19: '−+', 22: '⨀', 23: '⨀',
    32: '⟳', 33: '⟳', 36: '→', 37: '→', 40: '↑', 41: '↑', 44: '=/∞', 45: '=/∞',
    132: '⇆', 133: '⇆', 138: '⊕', 139: '⊕', 140: '∆', 142: '⌓', 145: 'RR', 146: 'N'
  };
  var TAG_ORDER = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'];

  /* ---------- splitting a database into raw games ---------- */
  function splitGames(text) {
    text = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    var lines = text.split('\n'), games = [], cur = [], seenMoves = false, depth = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], t = line.trim();
      if (depth === 0 && seenMoves && /^\[\s*[A-Za-z0-9_]+\s+"/.test(t)) {
        games.push(cur.join('\n'));
        cur = []; seenMoves = false;
      }
      cur.push(line);
      if (depth === 0 && t && t[0] !== '[' && t[0] !== '%') seenMoves = true;
      for (var k = 0; k < line.length; k++) {
        if (line[k] === '{') depth++;
        else if (line[k] === '}' && depth > 0) depth--;
        else if (line[k] === ';' && depth === 0) break;
      }
    }
    if (cur.join('').trim()) games.push(cur.join('\n'));
    return games;
  }

  function splitRaw(raw) {
    var lines = raw.split('\n'), headers = {}, i = 0;
    var tagRe = /\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/g;
    for (; i < lines.length; i++) {
      var t = lines[i].trim();
      if (!t) continue;
      if (t[0] !== '[') break;
      var m, found = false;
      tagRe.lastIndex = 0;
      while ((m = tagRe.exec(t))) { headers[m[1]] = m[2].replace(/\\(["\\])/g, '$1'); found = true; }
      if (!found) break;
    }
    return { headers: headers, movetext: lines.slice(i).join('\n') };
  }

  function parseHeaders(raw) { return splitRaw(raw).headers; }

  /* ---------- tokenizer ---------- */
  function tokenize(t) {
    var out = [], i = 0, n = t.length;
    while (i < n) {
      var c = t[i], j;
      if (/\s/.test(c)) { i++; continue; }
      if (c === '{') {
        j = t.indexOf('}', i + 1); if (j < 0) j = n;
        out.push({ type: 'comment', value: t.slice(i + 1, j) }); i = j + 1; continue;
      }
      if (c === ';') {
        j = t.indexOf('\n', i); if (j < 0) j = n;
        out.push({ type: 'comment', value: t.slice(i + 1, j) }); i = j; continue;
      }
      if (c === '%' && (i === 0 || t[i - 1] === '\n')) {
        j = t.indexOf('\n', i); i = j < 0 ? n : j; continue;
      }
      if (c === '(') { out.push({ type: 'open' }); i++; continue; }
      if (c === ')') { out.push({ type: 'close' }); i++; continue; }
      if (c === '$') {
        var mm = /^\$(\d+)/.exec(t.slice(i, i + 6));
        if (mm) { out.push({ type: 'nag', value: +mm[1] }); i += mm[0].length; continue; }
        i++; continue;
      }
      j = i;
      while (j < n && !/[\s(){};]/.test(t[j])) j++;
      var w = t.slice(i, j);
      i = j;
      if (/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(w)) { out.push({ type: 'result', value: w === '½-½' ? '1/2-1/2' : w }); continue; }
      if (SYMBOL_NAG[w] !== undefined) { out.push({ type: 'nag', value: SYMBOL_NAG[w] }); continue; }
      w = w.replace(/^\d+\s*\.+/, '');
      if (!w || /^\.+$/.test(w) || /^\d+$/.test(w)) continue;
      var sfx = /([!?]+)$/.exec(w);
      if (sfx && w !== sfx[1]) {
        out.push({ type: 'move', value: w.slice(0, -sfx[1].length) });
        if (SYMBOL_NAG[sfx[1]]) out.push({ type: 'nag', value: SYMBOL_NAG[sfx[1]] });
      } else if (sfx) {
        if (SYMBOL_NAG[w]) out.push({ type: 'nag', value: SYMBOL_NAG[w] });
      } else out.push({ type: 'move', value: w });
    }
    return out;
  }

  /* ---------- comments with embedded commands ---------- */
  function applyComment(node, text, pre) {
    var cmdRe = /\[%(\w+)\s+([^\]]*)\]/g, m;
    while ((m = cmdRe.exec(text))) {
      var cmd = m[1].toLowerCase(), arg = m[2].trim();
      if (cmd === 'cal') {
        arg.split(',').forEach(function (a) {
          a = a.trim();
          if (/^[RGBYOC][a-h][1-8][a-h][1-8]$/i.test(a)) node.arrows.push({ color: a[0].toUpperCase(), from: a.slice(1, 3), to: a.slice(3, 5) });
        });
      } else if (cmd === 'csl') {
        arg.split(',').forEach(function (a) {
          a = a.trim();
          if (/^[RGBYOC][a-h][1-8]$/i.test(a)) node.squares.push({ color: a[0].toUpperCase(), sq: a.slice(1, 3) });
        });
      } else if (cmd === 'clk') node.clock = arg;
      else if (cmd === 'eval') node.evalText = arg;
    }
    var clean = text.replace(cmdRe, '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    if (pre) node.preComment = node.preComment ? node.preComment + ' ' + clean : clean;
    else node.comment = node.comment ? node.comment + ' ' + clean : clean;
  }

  /* ---------- game construction ---------- */
  function newNode(game, parent, state) {
    var node = {
      id: game.nextId++, parent: parent, children: [], state: state, move: null, san: null,
      comment: '', preComment: '', nags: [], arrows: [], squares: [], clock: null
    };
    game.nodes[node.id] = node;
    return node;
  }

  function addMove(game, parent, move, legal) {
    var san = Chess.toSan(parent.state, move, legal);
    var node = newNode(game, parent, Chess.applyMove(parent.state, move));
    node.move = move;
    node.san = san;
    parent.children.push(node);
    return node;
  }

  function createGame(headers, fen) {
    var game = { headers: headers || {}, nodes: {}, nextId: 0, errors: [], dirty: false };
    var startFen = fen || Chess.START_FEN;
    var state;
    try { state = Chess.parseFen(startFen); }
    catch (e) { game.errors.push(e.message); state = Chess.parseFen(Chess.START_FEN); }
    game.root = newNode(game, null, state);
    game.startFen = Chess.toFen(state);
    return game;
  }

  function parseGame(raw) {
    var parts = splitRaw(raw), h = parts.headers;
    var game = createGame(h, h.FEN && h.SetUp !== '0' ? h.FEN : null);
    var tokens = tokenize(parts.movetext);
    var cur = game.root, stack = [], fresh = true, skip = 0, pendingPre = null;
    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i];
      if (skip > 0) {
        if (tk.type === 'open') skip++;
        else if (tk.type === 'close' && --skip === 0) { cur = stack.pop(); fresh = false; }
        continue;
      }
      if (tk.type === 'move') {
        var legal = Chess.genMoves(cur.state);
        var mv = Chess.moveFromSan(cur.state, tk.value, legal);
        if (!mv) {
          var num = cur.state.full + (cur.state.turn === 'w' ? '.' : '...');
          game.errors.push('Illegal or unreadable move "' + num + tk.value + '"' + (stack.length ? ' in a variation' : ''));
          if (!stack.length) break;
          skip = 1; continue;
        }
        cur = addMove(game, cur, mv, legal);
        if (pendingPre) { applyComment(cur, pendingPre, true); pendingPre = null; }
        fresh = false;
      } else if (tk.type === 'comment') {
        if (fresh && cur === game.root && !stack.length) applyComment(game.root, tk.value, false);
        else if (fresh) pendingPre = (pendingPre ? pendingPre + ' ' : '') + tk.value;
        else applyComment(cur, tk.value, false);
      } else if (tk.type === 'nag') {
        if (cur.move && !fresh) cur.nags.push(tk.value);
      } else if (tk.type === 'open') {
        if (!cur.parent) { stack.push(cur); skip = 1; continue; }
        stack.push(cur);
        cur = cur.parent; fresh = true; pendingPre = null;
      } else if (tk.type === 'close') {
        if (stack.length) { cur = stack.pop(); fresh = false; pendingPre = null; }
      } else if (tk.type === 'result') {
        if (!stack.length) game.resultToken = tk.value;
      }
    }
    if (!h.Result && game.resultToken) h.Result = game.resultToken;
    return game;
  }

  /* ---------- helpers ---------- */
  function moveNumber(node) { return node.parent.state.full; }
  function isWhiteMove(node) { return node.parent.state.turn === 'w'; }
  function nagText(n) { return NAG_TEXT[n] || ('$' + n); }

  function mainlineLength(game) {
    var n = 0, x = game.root;
    while (x.children.length) { x = x.children[0]; n++; }
    return n;
  }

  /* ---------- writing ---------- */
  function commentString(node, pre) {
    var text = pre ? node.preComment : node.comment;
    if (pre) return text ? '{' + text.replace(/}/g, ')') + '}' : '';
    var cmds = [];
    if (node.arrows.length) cmds.push('[%cal ' + node.arrows.map(function (a) { return a.color + a.from + a.to; }).join(',') + ']');
    if (node.squares.length) cmds.push('[%csl ' + node.squares.map(function (s) { return s.color + s.sq; }).join(',') + ']');
    if (node.evalText) cmds.push('[%eval ' + node.evalText + ']');
    if (node.clock) cmds.push('[%clk ' + node.clock + ']');
    var all = (text ? text.replace(/}/g, ')') : '') + (cmds.length ? (text ? ' ' : '') + cmds.join(' ') : '');
    return all ? '{' + all + '}' : '';
  }

  function writeSeq(node, out) {
    var needNum = true;
    while (node) {
      var pc = commentString(node, true);
      if (pc) { out.push(pc); needNum = true; }
      var num = isWhiteMove(node) ? moveNumber(node) + '.' : needNum ? moveNumber(node) + '...' : '';
      out.push(num ? num + '\u0001' + node.san : node.san);
      node.nags.forEach(function (n) { out.push('$' + n); });
      needNum = false;
      var c = commentString(node, false);
      if (c) { out.push(c); needNum = true; }
      var p = node.parent;
      if (p.children[0] === node && p.children.length > 1) {
        for (var k = 1; k < p.children.length; k++) {
          out.push('(');
          writeSeq(p.children[k], out);
          out.push(')');
        }
        needNum = true;
      }
      node = node.children[0];
    }
  }

  function wrap(text, width) {
    var words = text.split(' '), lines = [], line = '';
    words.forEach(function (w) {
      if (line && (line.length + 1 + w.length) > width) { lines.push(line); line = w; }
      else line = line ? line + ' ' + w : w;
    });
    if (line) lines.push(line);
    return lines.join('\n');
  }

  function writeGame(game) {
    var h = game.headers, keys = [], lines = [];
    var result = h.Result || '*';
    TAG_ORDER.forEach(function (k) { keys.push(k); });
    Object.keys(h).forEach(function (k) { if (TAG_ORDER.indexOf(k) < 0) keys.push(k); });
    if (game.startFen !== Chess.START_FEN) {
      if (keys.indexOf('SetUp') < 0) keys.push('SetUp');
      if (keys.indexOf('FEN') < 0) keys.push('FEN');
    }
    keys.forEach(function (k) {
      var v = k === 'Result' ? result : k === 'SetUp' && game.startFen !== Chess.START_FEN ? '1'
        : k === 'FEN' && game.startFen !== Chess.START_FEN ? game.startFen : (h[k] !== undefined ? h[k] : '?');
      lines.push('[' + k + ' "' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]');
    });
    var out = [];
    var rc = commentString(game.root, false);
    if (rc) out.push(rc);
    if (game.root.children.length) {
      writeSeq(game.root.children[0], out);
    }
    out.push(result);
    var movetext = out.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')');
    return lines.join('\n') + '\n\n' + wrap(movetext, 80).replace(/\u0001/g, ' ') + '\n';
  }

  var api = {
    splitGames: splitGames, parseHeaders: parseHeaders, parseGame: parseGame, createGame: createGame,
    addMove: addMove, writeGame: writeGame, moveNumber: moveNumber, isWhiteMove: isWhiteMove,
    nagText: nagText, mainlineLength: mainlineLength, NAG_TEXT: NAG_TEXT
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PGN = api;
})(this);
