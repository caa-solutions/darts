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

  // „Triple …“ mit Denkpause: noch nicht auswerten, die Zahl fehlt
  function incomplete(text) {
    var tokens = split(text);
    return Object.prototype.hasOwnProperty.call(MULT, tokens[tokens.length - 1]);
  }

  // Führt eine Ansage im Spiel aus: ganz oder gar nicht.
  function apply(state, items, editing) {
    var next = state;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item === 'OK') {
        if (!Darts.canConfirm(next)) return { state: state, error: 'Für OK fehlen noch Würfe' };
        next = Darts.confirm(next);
      } else if (item === 'ZURUECK') {
        next = Darts.undo(next);
      } else if (editing >= 0) {
        next = Darts.replaceDart(next, editing, item);
        editing = -1;
      } else {
        if (next.current.length >= 3) return { state: state, error: items.length > 1 ? 'Zu viele Würfe' : 'Erst OK sagen' };
        next = Darts.addDart(next, item);
      }
    }
    return { state: next, error: '' };
  }

  // ---------- Mikrofon ----------

  var ERRORS = {
    'not-allowed': 'Das Mikrofon ist nicht freigegeben. Bitte in den iPad-Einstellungen für Safari erlauben.',
    'service-not-allowed': 'Die Spracherkennung ist gesperrt. Bitte Siri oder die Diktierfunktion in den iPad-Einstellungen einschalten. Im Vollbild vom Home-Bildschirm klappt es eventuell gar nicht; dann direkt in Safari versuchen.',
    'audio-capture': 'Kein Mikrofon gefunden.',
    'network': 'Die Spracherkennung braucht hier eine Internetverbindung.',
    'language-not-supported': 'Deutsch wird von der Spracherkennung nicht unterstützt.'
  };
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  /* Hört zu, bis stop() kommt, und startet nach Aussetzern selbst neu.
   * on.texts(Lesarten)  fertige Ansage      on.heard(Text)    Zwischenstand
   * on.state('an' | 'warten')               on.fail(Meldung)  beendet wegen Fehler
   * on.note(Text)       Protokoll, optional
   * once: nach jeder Ansage beenden und neu starten, statt durchgehend zuzuhören
   * Nie abort(): Safari hört danach bis zum nächsten Timeout nichts.
   */
  function listener(on, once) {
    var rec = null, wanted = false, words = null, timer = 0, short = 0;
    function note(text) { if (on.note) on.note(text); }
    function fail(message) { stop(); on.fail(message); }

    function open() {
      var r = rec = new Recognition(), mine = words = collector(), ending = false, since = Date.now();
      r.lang = 'de-DE'; r.interimResults = true; r.maxAlternatives = 5; r.continuous = !once;
      function finish() {
        clearTimeout(timer);
        if (ending || !wanted || rec !== r) return;
        var texts = mine.take();
        if (!texts.length) return;
        note('gewertet: ' + texts[0]);
        if (once) { ending = true; on.state('warten'); }
        on.texts(texts);
        if (once) halt(r);
      }
      r.onstart = function () { note('gestartet'); if (wanted && rec === r) on.state('an'); };
      r.onaudiostart = function () { note('Mikrofon an'); };
      r.onspeechstart = function () { note('Sprache erkannt'); };
      r.onaudioend = function () { note('Mikrofon aus'); };
      r.onresult = function (e) {
        if (ending || !wanted || rec !== r) return;
        short = 0;
        mine.update([].map.call(e.results, function (result) {
          return [].map.call(result, function (a) { return a.transcript.trim(); }).filter(Boolean);
        }));
        var texts = mine.pending(), last = e.results[e.results.length - 1];
        if (!texts.length) return;
        note((last.isFinal ? 'Text fertig: ' : 'Text: ') + texts[0]);
        on.heard(texts[0]);
        clearTimeout(timer);
        // Safari meldet das Ende manchmal nicht: nach kurzer Ruhe gilt der Text
        timer = setTimeout(finish, incomplete(texts[0]) ? 3000 : last.isFinal ? 400 : 1200);
      };
      r.onerror = function (e) {
        note('Fehler: ' + e.error);
        if (!wanted || rec !== r || e.error === 'no-speech' || e.error === 'aborted') return;
        fail(ERRORS[e.error] || 'Fehler der Spracherkennung: ' + e.error);
      };
      r.onend = function () {
        note('beendet');
        if (rec !== r) return;
        finish();
        clearTimeout(timer);
        rec = null;
        if (!wanted) return;
        short = Date.now() - since < 1000 ? short + 1 : 0;
        if (short >= 5) { fail('Das Mikrofon schaltet sich immer wieder ab. Bitte noch einmal einschalten.'); return; }
        on.state('warten');
        setTimeout(function () { if (wanted && !rec) open(); }, 600);
      };
      try { r.start(); } catch (e) { rec = null; fail('Die Spracherkennung konnte nicht starten: ' + e.message); }
    }
    function halt(r) { try { r.stop(); } catch (e) { /* schon beendet */ } }

    function start() {
      if (wanted) return;
      wanted = true; short = 0;
      if (!rec) { open(); return; }
      var old = rec; // endet noch; meldet Safari das Ende nicht, trotzdem weitermachen
      setTimeout(function () { if (wanted && rec === old) { rec = null; open(); } }, 2000);
    }
    function stop() {
      wanted = false;
      clearTimeout(timer);
      if (rec) halt(rec);
    }
    return {
      start: start, stop: stop,
      active: function () { return wanted; },
      skip: function () { clearTimeout(timer); if (words) words.take(); }
    };
  }

  return {
    parse: parse, best: best, collector: collector, incomplete: incomplete, apply: apply, listener: listener,
    available: !!(window.isSecureContext && Recognition)
  };
})();
