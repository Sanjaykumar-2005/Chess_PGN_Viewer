/* UCI wrapper around a Stockfish web worker.
   Guarantees info lines delivered to `oninfo` always belong to the latest requested position:
   when the position changes mid-search we send `stop` and ignore output until `bestmove` arrives. */
(function (global) {
  'use strict';

  function Engine(path, opts) {
    opts = opts || {};
    this.path = path;
    this.multipv = opts.multipv || 3;
    this.depth = opts.depth || 24;
    this.worker = null;
    this.ready = false;
    this.searching = false;
    this.stopping = false;
    this.pending = null;      // fen waiting to be searched
    this.reconfigure = false; // send options after current search stops
    this.fen = null;
    this.name = 'Stockfish';
    this.oninfo = null; this.onready = null; this.onerror = null; this.ondone = null;
  }

  Engine.prototype.start = function () {
    if (this.worker) return;
    var self = this;
    try { this.worker = new Worker(this.path); }
    catch (e) { if (this.onerror) this.onerror(e); return; }
    this.worker.onmessage = function (e) { self._line(String(e.data)); };
    this.worker.onerror = function (e) { if (self.onerror) self.onerror(e); };
    this.send('uci');
  };

  Engine.prototype.send = function (cmd) { if (this.worker) this.worker.postMessage(cmd); };

  Engine.prototype._options = function () {
    this.send('setoption name MultiPV value ' + this.multipv);
  };

  Engine.prototype._go = function (fen) {
    this.fen = fen;
    this.searching = true;
    this.stopping = false;
    this.send('position fen ' + fen);
    this.send('go depth ' + this.depth);
  };

  Engine.prototype._line = function (line) {
    if (line.indexOf('id name ') === 0) { this.name = line.slice(8).trim(); return; }
    if (line === 'uciok') {
      this.send('setoption name Hash value 32');
      this._options();
      this.send('isready');
      return;
    }
    if (line === 'readyok') {
      if (this.ready) return;
      this.ready = true;
      if (this.onready) this.onready(this.name);
      if (this.pending) { var p = this.pending; this.pending = null; this._go(p); }
      return;
    }
    if (line.indexOf('bestmove') === 0) {
      var wasStopping = this.stopping;
      this.searching = false; this.stopping = false;
      if (this.reconfigure) { this.reconfigure = false; this._options(); }
      if (this.pending) { var q = this.pending; this.pending = null; this._go(q); }
      else if (!wasStopping && this.ondone) this.ondone(this.fen);
      return;
    }
    if (line.indexOf('info ') === 0 && this.searching && !this.stopping && line.indexOf(' pv ') > 0) {
      var t = line.split(' '), info = { fen: this.fen, multipv: 1 };
      for (var i = 1; i < t.length; i++) {
        var k = t[i];
        if (k === 'depth') info.depth = +t[++i];
        else if (k === 'seldepth') info.seldepth = +t[++i];
        else if (k === 'multipv') info.multipv = +t[++i];
        else if (k === 'nodes') info.nodes = +t[++i];
        else if (k === 'nps') info.nps = +t[++i];
        else if (k === 'score') {
          var kind = t[++i], val = +t[++i];
          if (kind === 'cp') info.cp = val; else if (kind === 'mate') info.mate = val;
          if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') { info.bound = true; i++; }
        } else if (k === 'pv') { info.pv = t.slice(i + 1); break; }
      }
      if (!info.bound && this.oninfo) this.oninfo(info);
    }
  };

  /** Analyse a position; safe to call on every move. */
  Engine.prototype.analyze = function (fen) {
    if (!this.worker) this.start();
    if (!this.ready) { this.pending = fen; return; }
    if (this.searching) {
      this.pending = fen;
      if (!this.stopping) { this.stopping = true; this.send('stop'); }
      return;
    }
    this._go(fen);
  };

  Engine.prototype.stop = function () {
    this.pending = null;
    if (this.searching && !this.stopping) { this.stopping = true; this.send('stop'); }
  };

  Engine.prototype.setMultiPV = function (n) {
    this.multipv = n;
    if (!this.worker || !this.ready) return;
    if (this.searching) {
      this.reconfigure = true;
      this.pending = this.pending || this.fen;
      if (!this.stopping) { this.stopping = true; this.send('stop'); }
    } else {
      this._options();
      if (this.fen) this._go(this.fen);
    }
  };

  Engine.prototype.terminate = function () {
    if (this.worker) this.worker.terminate();
    this.worker = null; this.ready = false; this.searching = false; this.stopping = false; this.pending = null;
  };

  global.UciEngine = Engine;
})(this);
