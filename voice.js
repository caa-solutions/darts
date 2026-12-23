/* Übersetzt gesprochenen Text in Würfe und Befehle. Ohne Oberfläche, damit es testbar ist.
 * parse('triple zwanzig, 5, daneben') -> { items: ['T20', '5', '0'], unknown: [] }
 * Befehle erscheinen als 'OK' und 'ZURUECK'.
 */
var DartsVoice = (function () {
  'use strict';

  var NUMBERS = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf',
    'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn', 'zwanzig'];
  var WORDS = {
    zwo: '2', 'fünfundzwanzig': '25', 'fünfzig': '50',
    bull: '25', bulls: '25', bullseye: '50', daneben: '0', vorbei: '0',
    ok: 'OK', okay: 'OK', okey: 'OK', 'bestätigen': 'OK', 'zurück': 'ZURUECK'
  };
  NUMBERS.forEach(function (w, n) { WORDS[w] = String(n); });
  // So schreibt die Erkennung ein kurzes „Bull“ gern
  ['bul', 'bulle', 'bullen', 'bully', 'bulli', 'buhl', 'bühl', 'boule', 'pull', 'pulle', 'pulli', 'puls', 'pool', 'poll', 'ball']
    .forEach(function (w) { WORDS[w] = '25'; });
  var MULT = {
    single: '', einfach: '',
    double: 'D', doppel: 'D', doppelt: 'D', doppelte: 'D', dabbel: 'D', dabel: 'D', dobbel: 'D', dubbel: 'D', d: 'D',
    triple: 'T', tripel: 'T', trippel: 'T', tripple: 'T', tribbel: 'T', trible: 'T', treble: 'T', dreifach: 'T', dreifache: 'T', t: 'T'
  };

  function word(w) {
    if (Object.prototype.hasOwnProperty.call(WORDS, w)) return WORDS[w];
    return /^([0-9]|1[0-9]|20|25|50)$/.test(w) ? w : null;
  }

  // „fünf, eins“ kommt oft als 51 an, „zwanzig, fünf“ als 205. Zerlegt wird nur, wenn es genau
  // eine Möglichkeit gibt; 21 bis 29 bleiben offen (2 und 1 oder 20 und 1?).
  function expand(token) {
    if (!/^\d{2,6}$/.test(token) || word(token) !== null || /^2\d$/.test(token)) return [token];
    var ways = [];
    (function step(rest, parts) {
      if (!rest) { ways.push(parts); return; }
      if (parts.length === 3) return;
      [1, 2].forEach(function (n) {
        var part = rest.slice(0, n);
        if (part.length === n && /^([1-9]|1[0-9]|20)$/.test(part)) step(rest.slice(n), parts.concat(part));
      });
    })(token, []);
    return ways.length === 1 ? ways[0] : [token];
  }

  // „Doppelbull“, „Doppelzwanzig“: Vorsilbe abtrennen, wenn der Rest bekannt ist
  function compound(token) {
    var m = /^(doppel|double|triple|tripel|trippel|dreifach)(.+)$/.exec(token);
    return m && word(m[2]) !== null ? [m[1], m[2]] : [token];
  }

  function flatMap(list, fn) { return Array.prototype.concat.apply([], list.map(fn)); }

  function split(text) {
    var tokens = String(text).toLowerCase()
      .replace(/bull'?s?[\s-]*(eye|ei|ai)\b/g, 'bullseye')
      .replace(/([a-zäöü])(\d)/g, '$1 $2').replace(/(\d)([a-zäöü])/g, '$1 $2')
      .split(/[^a-z0-9äöüß]+/).filter(Boolean);
    return flatMap(flatMap(tokens, compound), expand);
  }

  function parse(text) {
    var tokens = split(text);
    var items = [], unknown = [];
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (t === 'und' || t === 'uhr' || t === 'euro') continue; // aus „20, 51“ wird manchmal 20:51 Uhr
      if (Object.prototype.hasOwnProperty.call(MULT, t)) {
        var n = i + 1 < tokens.length ? word(tokens[i + 1]) : null;
        if (n !== null && Number(n) >= 1 && Number(n) <= 20) { items.push(MULT[t] + n); i++; }
        else if (MULT[t] === 'D' && n === '25') { items.push('50'); i++; } // Doppelbull
        else unknown.push(t);
      } else if (word(t) !== null) items.push(word(t));
      else unknown.push(t);
    }
    return { items: items, unknown: unknown };
  }

  // Die Erkennung liefert mehrere Lesarten; die erste vollständig verständliche gewinnt.
  function best(texts) {
    var parsed = texts.map(parse);
    return parsed.filter(function (p) { return p.items.length && !p.unknown.length; })[0] ||
      parsed.filter(function (p) { return p.items.length; })[0] || { items: [], unknown: [] };
  }

  // Bei durchgehendem Zuhören wächst der Text immer weiter. Der Sammler merkt sich,
  // wie viele Wörter jedes Ergebnisses schon ausgewertet sind, und liefert nur neue.
  function collector() {
    var results = [], used = [];
    function pending() {
      var open = results.map(function (alternatives, i) {
        var n = used[i] || 0;
        if (n) return [split(alternatives[0]).slice(n).join(' ')]; // andere Lesarten sind evtl. verschieden lang
        return alternatives;
      }).filter(function (alternatives) { return alternatives[0]; });
      if (!open.length) return [];
      var count = Math.max.apply(null, open.map(function (a) { return a.length; })), texts = [];
      for (var k = 0; k < count; k++) texts.push(open.map(function (a) { return a[k] || a[0]; }).join(' '));
      return texts;
    }
    return {
      update: function (list) { results = list; },
      pending: pending,
      take: function () {
        var texts = pending();
        results.forEach(function (a, i) { used[i] = Math.max(used[i] || 0, split(a[0] || '').length); });
        return texts;
      }
    };
  }

  return { parse: parse, best: best, collector: collector };
})();
