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
  var MULT = {
    single: '', einfach: '',
    double: 'D', doppel: 'D', doppelt: 'D', doppelte: 'D', dabbel: 'D', d: 'D',
    triple: 'T', tripel: 'T', trippel: 'T', treble: 'T', dreifach: 'T', dreifache: 'T', t: 'T'
  };

  function word(w) {
    if (Object.prototype.hasOwnProperty.call(WORDS, w)) return WORDS[w];
    return /^([0-9]|1[0-9]|20|25|50)$/.test(w) ? w : null;
  }

  function parse(text) {
    var tokens = String(text).toLowerCase()
      .replace(/bull'?s?[\s-]*(eye|ei|ai)\b/g, 'bullseye')
      .replace(/([a-zäöü])(\d)/g, '$1 $2').replace(/(\d)([a-zäöü])/g, '$1 $2')
      .split(/[^a-z0-9äöüß]+/).filter(Boolean);
    var items = [], unknown = [];
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (t === 'und') continue;
      if (Object.prototype.hasOwnProperty.call(MULT, t)) {
        var n = i + 1 < tokens.length ? word(tokens[i + 1]) : null;
        if (n !== null && Number(n) >= 1 && Number(n) <= 20) { items.push(MULT[t] + n); i++; }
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

  return { parse: parse, best: best };
})();
