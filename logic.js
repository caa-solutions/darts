/* Spiellogik ohne Oberfläche.
 *
 * Ein Wurf ist ein kurzer Code: '5' | 'D16' | 'T20' | '25' (Bull) | '50' (Bullseye) | '0' (daneben).
 * Der Spielzustand speichert nur Einstellungen, bestätigte Aufnahmen und die laufende Aufnahme.
 * Alle Punktestände werden daraus neu berechnet – dadurch sind "Zurück" und Korrekturen immer exakt.
 */
var Darts = (function () {
  'use strict';

  var CRICKET_FIELDS = [20, 19, 18, 17, 16, 15, 25];

  // ---------- Würfe ----------

  function parse(code) {
    if (code === '0') return { field: 0, mult: 0, value: 0, isDouble: false };
    if (code === '25') return { field: 25, mult: 1, value: 25, isDouble: false };
    if (code === '50') return { field: 25, mult: 2, value: 50, isDouble: true };
    var m = /^([DT]?)([1-9]|1\d|20)$/.exec(code);
    if (!m) throw new Error('Ungültiger Wurf: ' + code);
    var mult = m[1] === 'T' ? 3 : m[1] === 'D' ? 2 : 1;
    var field = Number(m[2]);
    return { field: field, mult: mult, value: field * mult, isDouble: mult === 2 };
  }

  function label(code) {
    return code === '25' ? 'Bull' : code === '50' ? 'Bullseye' : code;
  }

  // ---------- Eine Aufnahme auswerten ----------
  // Ergebnis: { players, used, score, bust, winner, over }
  // used = Zahl der gültigen Würfe; nach Bust oder Spielende zählen weitere Würfe nicht mehr.
  // winner = Index des Siegers oder -1. rules = { doubleIn, doubleOut } des werfenden Spielers.

  function playX01(players, active, darts, rules) {
    var player = players[active], next = players.slice();
    var rest = player.rest, isIn = player.isIn, bust = false, win = false, used = 0;
    while (used < darts.length && !bust && !win) {
      var d = parse(darts[used++]);
      if (!isIn && d.isDouble) isIn = true;
      if (!isIn) continue;
      rest -= d.value;
      if (rest < 0) bust = true;
      else if (rules.doubleOut && (rest === 1 || (rest === 0 && !d.isDouble))) bust = true;
      else if (rest === 0) win = true;
    }
    if (bust) { rest = player.rest; isIn = player.isIn; }
    var score = player.rest - rest;
    next[active] = { rest: rest, isIn: isIn, darts: player.darts + used, last: player.last };
    return {
      players: next, used: used, score: score, bust: bust, winner: win ? active : -1,
      over: bust || win || used === 3
    };
  }

  function playCricket(players, active, darts, config) {
    var next = players.map(function (p) {
      return { marks: p.marks.slice(), points: p.points, darts: p.darts, last: p.last };
    });
    var me = next[active], score = 0, winner = -1, used = 0;
    while (used < darts.length && winner < 0) {
      var d = parse(darts[used++]);
      var i = config.fields.indexOf(d.field);
      if (i < 0) continue;
      for (var h = 0; h < d.mult; h++) {
        if (me.marks[i] < 3) { me.marks[i]++; continue; }
        var open = next.filter(function (p) { return p.marks[i] < 3; });
        if (!open.length) break;
        if (config.points === 'none') break;
        if (config.points === 'minus') { // alle, die das Feld noch offen haben, bekommen Minuspunkte
          open.forEach(function (p) { p.points -= d.field; });
          score -= d.field * open.length;
        } else {
          me.points += d.field;
          score += d.field;
        }
      }
      winner = cricketWinner(next, active);
    }
    me.darts += used;
    return { players: next, used: used, score: score, bust: false, winner: winner, over: winner >= 0 || used === 3 };
  }

  // Alles geschlossen und kein Gegner hat mehr Punkte. Mit Minuspunkten kann auch jemand gewinnen,
  // der gerade nicht wirft, weil ein anderer Minuspunkte bekommt.
  function cricketWinner(players, active) {
    for (var k = 0; k < players.length; k++) {
      var i = (active + k) % players.length, p = players[i];
      if (p.marks.every(function (m) { return m === 3; }) &&
          players.every(function (o) { return o.points <= p.points; })) return i;
    }
    return -1;
  }

  function playVisit(players, active, darts, config) {
    return config.game === 'cricket'
      ? playCricket(players, active, darts, config)
      : playX01(players, active, darts, config.players[active]);
  }

  // ---------- Spielzustand ----------

  // config = { game, players: [{ name, doubleIn, doubleOut }], numbers, points }
  // Nur für Cricket: numbers = 'standard' (15–20 und Bull) | 'random6' (6 Zufallszahlen und Bull) | 'random7' (7 Zufallszahlen)
  //                  points = 'plus' | 'minus' | 'none'
  function newGame(config, starter) {
    if (['301', '501', 'cricket'].indexOf(config.game) < 0) throw new Error('Unbekanntes Spiel');
    if (config.players.length < 1 || config.players.length > 4) throw new Error('1 bis 4 Spieler');
    var c = { game: config.game, players: config.players };
    if (c.game === 'cricket') {
      c.numbers = config.numbers || 'standard';
      c.points = config.points || 'plus';
      c.fields = c.numbers === 'random6' ? randomNumbers(6).concat(25)
        : c.numbers === 'random7' ? randomNumbers(7) : CRICKET_FIELDS;
    }
    return { config: c, starter: starter || 0, history: [], current: [] };
  }

  // Verschiedene Zahlen von 1 bis 20, absteigend sortiert
  function randomNumbers(count) {
    var pool = [], picked = [];
    for (var n = 1; n <= 20; n++) pool.push(n);
    while (picked.length < count) picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    return picked.sort(function (a, b) { return b - a; });
  }

  // Berechnet alles, was die Oberfläche anzeigt.
  function view(state) {
    var c = state.config, n = c.players.length;
    var players = c.players.map(function (p) {
      return c.game === 'cricket'
        ? { marks: c.fields.map(function () { return 0; }), points: 0, darts: 0, last: null }
        : { rest: Number(c.game), isIn: !p.doubleIn, darts: 0, last: null };
    });
    var winner = -1, active = state.starter;
    state.history.forEach(function (darts, i) {
      active = (state.starter + i) % n;
      var r = playVisit(players, active, darts, c);
      players = r.players;
      players[active].last = { darts: darts, score: r.score, bust: r.bust };
      winner = r.winner;
    });
    if (winner < 0) active = (state.starter + state.history.length) % n;
    var visit = playVisit(players, active, winner < 0 ? state.current : [], c);
    // players enthält die Vorschau der laufenden Aufnahme
    return { players: visit.players, active: active, winner: winner, visit: visit };
  }

  function average(player, config) {
    return player.darts ? (Number(config.game) - player.rest) / player.darts * 3 : 0;
  }

  // ---------- Aktionen (geben jeweils einen neuen Zustand zurück) ----------

  function withChange(state, history, current) {
    return { config: state.config, starter: state.starter, history: history, current: current };
  }

  function addDart(state, code) {
    parse(code);
    var v = view(state);
    if (v.winner >= 0 || v.visit.over || state.current.length >= 3) return state;
    return withChange(state, state.history, state.current.concat(code));
  }

  function replaceDart(state, index, code) {
    parse(code);
    if (!(index >= 0 && index < state.current.length)) return state;
    var current = state.current.slice();
    current[index] = code;
    return withChange(state, state.history, current);
  }

  function canConfirm(state) {
    var v = view(state);
    return v.winner < 0 && v.visit.over;
  }

  function confirm(state) {
    var v = view(state);
    if (v.winner >= 0 || !v.visit.over) return state;
    return withChange(state, state.history.concat([state.current.slice(0, v.visit.used)]), []);
  }

  function canUndo(state) { return state.current.length > 0 || state.history.length > 0; }

  function undo(state) {
    if (state.current.length) return withChange(state, state.history, state.current.slice(0, -1));
    if (!state.history.length) return state;
    return withChange(state, state.history.slice(0, -1), state.history[state.history.length - 1].slice());
  }

  function rematch(state) {
    return newGame(state.config, (state.starter + 1) % state.config.players.length);
  }

  // ---------- Checkout-Vorschläge ----------

  // Gängige Wege bei Double Out (61–170). Kleinere Reste stehen darunter.
  var ROUTES = {
    170: 'T20 T20 50', 167: 'T20 T19 50', 164: 'T20 T18 50', 161: 'T20 T17 50', 160: 'T20 T20 D20',
    158: 'T20 T20 D19', 157: 'T20 T19 D20', 156: 'T20 T20 D18', 155: 'T20 T19 D19', 154: 'T20 T18 D20',
    153: 'T20 T19 D18', 152: 'T20 T20 D16', 151: 'T20 T17 D20', 150: 'T20 T18 D18', 149: 'T20 T19 D16',
    148: 'T20 T16 D20', 147: 'T20 T17 D18', 146: 'T20 T18 D16', 145: 'T20 T15 D20', 144: 'T20 T20 D12',
    143: 'T20 T17 D16', 142: 'T20 T14 D20', 141: 'T20 T19 D12', 140: 'T20 T20 D10', 139: 'T20 T13 D20',
    138: 'T20 T18 D12', 137: 'T20 T19 D10', 136: 'T20 T20 D8', 135: 'T20 T17 D12', 134: 'T20 T14 D16',
    133: 'T20 T19 D8', 132: 'T20 T16 D12', 131: 'T20 T13 D16', 130: 'T20 T20 D5', 129: 'T19 T16 D12',
    128: 'T18 T14 D16', 127: 'T20 T17 D8', 126: 'T19 T19 D6', 125: '25 T20 D20', 124: 'T20 T16 D8',
    123: 'T19 T16 D9', 122: 'T18 T18 D7', 121: 'T20 T11 D14', 120: 'T20 20 D20', 119: 'T19 T12 D13',
    118: 'T20 18 D20', 117: 'T20 17 D20', 116: 'T20 16 D20', 115: 'T20 15 D20', 114: 'T20 14 D20',
    113: 'T20 13 D20', 112: 'T20 20 D16', 111: 'T20 19 D16', 110: 'T20 18 D16', 109: 'T20 17 D16',
    108: 'T20 16 D16', 107: 'T19 18 D16', 106: 'T20 14 D16', 105: 'T20 13 D16', 104: 'T18 18 D16',
    103: 'T19 10 D18', 102: 'T20 10 D16', 101: 'T17 10 D20', 100: 'T20 D20', 99: 'T19 10 D16',
    98: 'T20 D19', 97: 'T19 D20', 96: 'T20 D18', 95: 'T19 D19', 94: 'T18 D20', 93: 'T19 D18',
    92: 'T20 D16', 91: 'T17 D20', 90: 'T18 D18', 89: 'T19 D16', 88: 'T20 D14', 87: 'T17 D18',
    86: 'T18 D16', 85: 'T15 D20', 84: 'T20 D12', 83: 'T17 D16', 82: 'T14 D20', 81: 'T19 D12',
    80: 'T20 D10', 79: 'T13 D20', 78: 'T18 D12', 77: 'T19 D10', 76: 'T20 D8', 75: 'T17 D12',
    74: 'T14 D16', 73: 'T19 D8', 72: 'T16 D12', 71: 'T13 D16', 70: 'T18 D8', 69: 'T19 D6',
    68: 'T20 D4', 67: 'T17 D8', 66: 'T10 D18', 65: '25 D20', 64: 'T16 D8', 63: 'T13 D12',
    62: 'T10 D16', 61: 'T15 D8',
    60: '20 D20', 59: '19 D20', 58: '18 D20', 57: '17 D20', 56: '16 D20', 55: '15 D20', 54: '14 D20',
    53: '13 D20', 52: '20 D16', 51: '19 D16', 50: '18 D16', 49: '17 D16', 48: '16 D16', 47: '15 D16',
    46: '6 D20', 45: '13 D16', 44: '12 D16', 43: '3 D20', 42: '10 D16', 41: '9 D16',
    39: '7 D16', 37: '5 D16', 35: '3 D16', 33: '1 D16', 31: '15 D8', 29: '13 D8', 27: '11 D8',
    25: '9 D8', 23: '7 D8', 21: '5 D8', 19: '3 D8', 17: '1 D8', 15: '7 D4', 13: '5 D4', 11: '3 D4',
    9: '1 D4', 7: '3 D2', 5: '1 D2', 3: '1 D1'
  };

  var ALL_DARTS = (function () {
    var list = [], n;
    for (n = 20; n >= 1; n--) list.push('T' + n);
    for (n = 20; n >= 1; n--) list.push(String(n));
    list.push('25', '50');
    for (n = 20; n >= 1; n--) list.push('D' + n);
    return list.map(function (code) {
      var d = parse(code);
      // Aufwand: normales Einzelfeld leicht, alles andere etwa gleich schwer
      return { code: code, value: d.value, isDouble: d.isDouble, cost: d.mult === 1 && d.field !== 25 ? 1 : 3 };
    });
  })();

  // Leichtester Weg mit höchstens `darts` Würfen; bei Gleichstand gewinnt der kürzere, dann der zuerst gefundene.
  function search(rest, darts, doubleOut) {
    var best = null;
    ALL_DARTS.forEach(function (d) {
      var after = rest - d.value, route = null;
      if (after === 0 && (d.isDouble || !doubleOut)) route = { cost: d.cost, codes: [d.code] };
      else if (after > 0 && darts > 1) {
        var tail = search(after, darts - 1, doubleOut);
        if (tail) route = { cost: d.cost + tail.cost, codes: [d.code].concat(tail.codes) };
      }
      if (route && (!best || route.cost < best.cost ||
          (route.cost === best.cost && route.codes.length < best.codes.length))) best = route;
    });
    return best;
  }

  var cache = {};

  // Liefert eine Liste von Würfen oder null, wenn der Rest mit so vielen Darts nicht möglich ist.
  function checkout(rest, dartsLeft, doubleOut) {
    if (rest < 1 || rest > 170 || dartsLeft < 1) return null;
    var key = rest + '/' + dartsLeft + '/' + !!doubleOut;
    if (!(key in cache)) {
      var route = null;
      if (doubleOut && rest <= 40 && rest % 2 === 0) route = ['D' + rest / 2];
      else if (doubleOut && ROUTES[rest]) route = ROUTES[rest].split(' ');
      if (!route || route.length > dartsLeft) {
        var found = search(rest, dartsLeft, doubleOut);
        route = found && found.codes;
      }
      cache[key] = route;
    }
    return cache[key];
  }

  return {
    CRICKET_FIELDS: CRICKET_FIELDS, parse: parse, label: label, newGame: newGame, view: view, average: average,
    addDart: addDart, replaceDart: replaceDart, canConfirm: canConfirm, confirm: confirm,
    canUndo: canUndo, undo: undo, rematch: rematch, checkout: checkout
  };
})();
