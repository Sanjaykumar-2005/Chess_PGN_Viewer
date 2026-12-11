/* Minimal chess rules engine: FEN, legal move generation, SAN read/write.
   Board: array[64], index 0 = a8 ... 63 = h1. Pieces: 'PNBRQK' white, 'pnbrqk' black. */
(function (global) {
  'use strict';

  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  var FILES = 'abcdefgh';
  var KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  var KG = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  var DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  var ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function sqName(i) { return FILES[i & 7] + (8 - (i >> 3)); }
  function sqIndex(n) { return (8 - parseInt(n[1], 10)) * 8 + FILES.indexOf(n[0]); }
  function colorOf(p) { return p ? (p === p.toUpperCase() ? 'w' : 'b') : null; }
  function at(b, f, r) { return (f < 0 || f > 7 || r < 0 || r > 7) ? undefined : b[r * 8 + f]; }
  function side(p, c) { return c === 'w' ? p.toUpperCase() : p.toLowerCase(); }

  function parseFen(fen) {
    var parts = String(fen).trim().split(/\s+/);
    var rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('Invalid FEN: ' + fen);
    var board = new Array(64).fill(null);
    for (var r = 0; r < 8; r++) {
      var f = 0;
      for (var k = 0; k < rows[r].length; k++) {
        var ch = rows[r][k];
        if (/[1-8]/.test(ch)) f += +ch;
        else if (/[pnbrqkPNBRQK]/.test(ch) && f < 8) board[r * 8 + f++] = ch;
        else throw new Error('Invalid FEN: ' + fen);
      }
      if (f !== 8) throw new Error('Invalid FEN: ' + fen);
    }
    var castling = (parts[2] || '-').replace(/[^KQkq]/g, '');
    var ep = parts[3] && /^[a-h][36]$/.test(parts[3]) ? sqIndex(parts[3]) : -1;
    return {
      board: board,
      turn: parts[1] === 'b' ? 'b' : 'w',
      castling: castling,
      ep: ep,
      half: parseInt(parts[4], 10) || 0,
      full: parseInt(parts[5], 10) || 1
    };
  }

  function toFen(s) {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var row = '', empty = 0;
      for (var f = 0; f < 8; f++) {
        var p = s.board[r * 8 + f];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        row += p;
      }
      if (empty) row += empty;
      rows.push(row);
    }
    return [rows.join('/'), s.turn, s.castling || '-', s.ep >= 0 ? sqName(s.ep) : '-', s.half, s.full].join(' ');
  }

  function isAttacked(b, sq, by) {
    var f = sq & 7, r = sq >> 3, i, d, x, y, p;
    var pr = by === 'w' ? r + 1 : r - 1;
    var P = side('p', by), N = side('n', by), K = side('k', by);
    var B = side('b', by), R = side('r', by), Q = side('q', by);
    if (at(b, f - 1, pr) === P || at(b, f + 1, pr) === P) return true;
    for (i = 0; i < 8; i++) {
      if (at(b, f + KN[i][0], r + KN[i][1]) === N) return true;
      if (at(b, f + KG[i][0], r + KG[i][1]) === K) return true;
    }
    for (i = 0; i < 4; i++) {
      d = DIAG[i]; x = f + d[0]; y = r + d[1];
      while (x >= 0 && x < 8 && y >= 0 && y < 8) {
        p = b[y * 8 + x];
        if (p) { if (p === B || p === Q) return true; break; }
        x += d[0]; y += d[1];
      }
      d = ORTH[i]; x = f + d[0]; y = r + d[1];
      while (x >= 0 && x < 8 && y >= 0 && y < 8) {
        p = b[y * 8 + x];
        if (p) { if (p === R || p === Q) return true; break; }
        x += d[0]; y += d[1];
      }
    }
    return false;
  }

  function kingSquare(b, c) { return b.indexOf(side('k', c)); }

  function inCheck(s) {
    var k = kingSquare(s.board, s.turn);
    return k >= 0 && isAttacked(s.board, k, s.turn === 'w' ? 'b' : 'w');
  }

  function applyMove(s, m) {
    var b = s.board.slice(), us = s.turn;
    if (m.nullMove) {
      return { board: b, turn: us === 'w' ? 'b' : 'w', castling: s.castling, ep: -1,
        half: s.half + 1, full: us === 'b' ? s.full + 1 : s.full };
    }
    var piece = b[m.from];
    b[m.from] = null;
    if (m.ep) b[m.to + (us === 'w' ? 8 : -8)] = null;
    if (m.promotion) piece = side(m.promotion, us);
    b[m.to] = piece;
    if (m.castle) {
      var row = us === 'w' ? 56 : 0;
      if (m.castle === 'K') { b[row + 5] = b[row + 7]; b[row + 7] = null; }
      else { b[row + 3] = b[row]; b[row] = null; }
    }
    var c = s.castling;
    if (piece.toUpperCase() === 'K') c = c.replace(us === 'w' ? /[KQ]/g : /[kq]/g, '');
    [m.from, m.to].forEach(function (sq) {
      if (sq === 63) c = c.replace('K', '');
      if (sq === 56) c = c.replace('Q', '');
      if (sq === 7) c = c.replace('k', '');
      if (sq === 0) c = c.replace('q', '');
    });
    var pawn = piece.toUpperCase() === 'P' || !!m.promotion;
    return {
      board: b,
      turn: us === 'w' ? 'b' : 'w',
      castling: c,
      ep: m.double ? (m.from + m.to) / 2 : -1,
      half: (pawn || m.captured) ? 0 : s.half + 1,
      full: us === 'b' ? s.full + 1 : s.full
    };
  }

  function genMoves(s) {
    var b = s.board, us = s.turn, them = us === 'w' ? 'b' : 'w', out = [];
    function push(from, to, extra) {
      var m = { from: from, to: to, piece: b[from], captured: b[to] || null };
      if (extra) for (var k in extra) m[k] = extra[k];
      out.push(m);
    }
    for (var i = 0; i < 64; i++) {
      var p = b[i];
      if (!p || colorOf(p) !== us) continue;
      var f = i & 7, r = i >> 3, t = p.toUpperCase(), j, x, y, q;
      if (t === 'P') {
        var dir = us === 'w' ? -1 : 1, startRow = us === 'w' ? 6 : 1, lastRow = us === 'w' ? 0 : 7;
        var r1 = r + dir;
        var pawnPush = function (from, to) {
          if ((to >> 3) === lastRow) ['q', 'r', 'b', 'n'].forEach(function (pp) { push(from, to, { promotion: pp }); });
          else push(from, to);
        };
        if (r1 >= 0 && r1 < 8 && !b[r1 * 8 + f]) {
          pawnPush(i, r1 * 8 + f);
          if (r === startRow && !b[(r + 2 * dir) * 8 + f]) push(i, (r + 2 * dir) * 8 + f, { double: true });
        }
        [-1, 1].forEach(function (df) {
          var xx = f + df;
          if (xx < 0 || xx > 7 || r1 < 0 || r1 > 7) return;
          var to = r1 * 8 + xx;
          if (b[to] && colorOf(b[to]) === them) pawnPush(i, to);
          else if (to === s.ep && !b[to]) push(i, to, { ep: true, captured: side('p', them) });
        });
      } else if (t === 'N' || t === 'K') {
        var steps = t === 'N' ? KN : KG;
        for (j = 0; j < 8; j++) {
          x = f + steps[j][0]; y = r + steps[j][1];
          if (x < 0 || x > 7 || y < 0 || y > 7) continue;
          q = b[y * 8 + x];
          if (!q || colorOf(q) === them) push(i, y * 8 + x);
        }
      } else {
        var dirs = t === 'B' ? DIAG : t === 'R' ? ORTH : DIAG.concat(ORTH);
        for (j = 0; j < dirs.length; j++) {
          x = f + dirs[j][0]; y = r + dirs[j][1];
          while (x >= 0 && x < 8 && y >= 0 && y < 8) {
            q = b[y * 8 + x];
            if (!q) push(i, y * 8 + x);
            else { if (colorOf(q) === them) push(i, y * 8 + x); break; }
            x += dirs[j][0]; y += dirs[j][1];
          }
        }
      }
    }
    // castling
    var row = us === 'w' ? 56 : 0, K = side('k', us), R = side('r', us);
    if (b[row + 4] === K && !isAttacked(b, row + 4, them)) {
      if (s.castling.indexOf(us === 'w' ? 'K' : 'k') >= 0 && b[row + 7] === R &&
          !b[row + 5] && !b[row + 6] && !isAttacked(b, row + 5, them) && !isAttacked(b, row + 6, them)) {
        push(row + 4, row + 6, { castle: 'K' });
      }
      if (s.castling.indexOf(us === 'w' ? 'Q' : 'q') >= 0 && b[row] === R &&
          !b[row + 1] && !b[row + 2] && !b[row + 3] && !isAttacked(b, row + 3, them) && !isAttacked(b, row + 2, them)) {
        push(row + 4, row + 2, { castle: 'Q' });
      }
    }
    return out.filter(function (m) {
      var ns = applyMove(s, m);
      var k = kingSquare(ns.board, us);
      return k < 0 || !isAttacked(ns.board, k, them);
    });
  }

  function toSan(s, m, legal) {
    if (m.nullMove) return '--';
    var san, t = s.board[m.from].toUpperCase();
    if (m.castle) san = m.castle === 'K' ? 'O-O' : 'O-O-O';
    else if (t === 'P') {
      san = (m.captured ? FILES[m.from & 7] + 'x' : '') + sqName(m.to) +
        (m.promotion ? '=' + m.promotion.toUpperCase() : '');
    } else {
      legal = legal || genMoves(s);
      var others = legal.filter(function (o) {
        return o.to === m.to && o.from !== m.from && s.board[o.from] === s.board[m.from];
      });
      var d = '';
      if (others.length) {
        var sameFile = others.some(function (o) { return (o.from & 7) === (m.from & 7); });
        var sameRank = others.some(function (o) { return (o.from >> 3) === (m.from >> 3); });
        if (!sameFile) d = FILES[m.from & 7];
        else if (!sameRank) d = String(8 - (m.from >> 3));
        else d = sqName(m.from);
      }
      san = t + d + (m.captured ? 'x' : '') + sqName(m.to);
    }
    var ns = applyMove(s, m);
    if (inCheck(ns)) san += genMoves(ns).length ? '+' : '#';
    return san;
  }

  var SAN_RE = /^([NBRQK])?([a-h])?([1-8])?[x:]?-?([a-h][1-8])(?:=?\(?([NBRQnbrq])\)?)?$/;

  function moveFromSan(s, sanIn, legal) {
    var san = String(sanIn).replace(/[+#!?]+$/g, '').replace(/e\.p\.$/, '').trim();
    if (san === '--' || san === 'Z0' || san === 'null') return { nullMove: true };
    legal = legal || genMoves(s);
    if (/^[O0o]-?[O0o]-?[O0o]$/.test(san)) return legal.find(function (m) { return m.castle === 'Q'; }) || null;
    if (/^[O0o]-?[O0o]$/.test(san)) return legal.find(function (m) { return m.castle === 'K'; }) || null;
    var mm = san.match(SAN_RE);
    if (!mm) return null;
    var pc = mm[1], ff = mm[2], fr = mm[3], to = sqIndex(mm[4]), promo = mm[5];
    var c = legal.filter(function (m) { return m.to === to; });
    if (pc) c = c.filter(function (m) { return s.board[m.from].toUpperCase() === pc; });
    else if (ff && fr) c = c.filter(function (m) { return m.from === sqIndex(ff + fr); });
    else c = c.filter(function (m) { return s.board[m.from].toUpperCase() === 'P'; });
    if (ff) c = c.filter(function (m) { return FILES[m.from & 7] === ff; });
    if (fr) c = c.filter(function (m) { return String(8 - (m.from >> 3)) === fr; });
    if (promo) c = c.filter(function (m) { return m.promotion === promo.toLowerCase(); });
    else c = c.filter(function (m) { return !m.promotion || m.promotion === 'q'; });
    return c[0] || null;
  }

  var api = {
    START_FEN: START_FEN, FILES: FILES,
    parseFen: parseFen, toFen: toFen, genMoves: genMoves, applyMove: applyMove,
    toSan: toSan, moveFromSan: moveFromSan, inCheck: inCheck, kingSquare: kingSquare,
    sqName: sqName, sqIndex: sqIndex, colorOf: colorOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Chess = api;
})(this);
