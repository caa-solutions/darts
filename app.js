/* Oberfläche: zeichnet den Zustand aus logic.js und leitet Eingaben dorthin weiter. */
(function () {
  'use strict';

  var ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  // Radien der Scheibe; Double und Triple sind deutlich breiter als im Original.
  var R = { bullseye: 9.5, bull: 20, tripleIn: 45, tripleOut: 62, doubleIn: 82, doubleOut: 100, number: 106.3 };
  var SVG = 'http://www.w3.org/2000/svg';
  var GAME_KEY = 'darts.spiel', SETUP_KEY = 'darts.einstellungen';

  var state = null;   // laufendes Spiel
  var playerRows = []; // Eingabezeilen auf dem Startbildschirm
  var editing = -1;   // Feld, das gerade korrigiert wird
  var setup = { count: 2, game: '501', numbers: 'standard', points: 'plus', players: [0, 1, 2, 3].map(function () {
    return { name: '', doubleIn: false, doubleOut: true };
  }) };

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function svg(tag, attrs, parent) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }

  // ---------- Speicher ----------

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function save(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* z. B. privater Modus: Spiel läuft ohne Sicherung weiter */ }
  }

  // ---------- Dartscheibe ----------

  function ringSegment(index, r1, r2) {
    function point(r, deg) {
      var a = (deg - 90) * Math.PI / 180;
      return (r * Math.cos(a)).toFixed(3) + ' ' + (r * Math.sin(a)).toFixed(3);
    }
    var a1 = index * 18 - 9, a2 = index * 18 + 9;
    return 'M' + point(r1, a1) + 'L' + point(r2, a1) + 'A' + r2 + ' ' + r2 + ' 0 0 1 ' + point(r2, a2) +
      'L' + point(r1, a2) + 'A' + r1 + ' ' + r1 + ' 0 0 0 ' + point(r1, a1) + 'Z';
  }

  function drawBoard() {
    var board = $('board');
    svg('circle', { r: 112.5, class: 'rim' }, board);
    ORDER.forEach(function (n, i) {
      var dark = i % 2 === 0, single = dark ? 'black' : 'cream', multi = dark ? 'red' : 'green';
      [[R.bull, R.tripleIn, '', single], [R.tripleIn, R.tripleOut, 'T', multi],
       [R.tripleOut, R.doubleIn, '', single], [R.doubleIn, R.doubleOut, 'D', multi]].forEach(function (s) {
        svg('path', { d: ringSegment(i, s[0], s[1]), class: 'seg ' + s[3], 'data-code': s[2] + n }, board);
      });
      var a = (i * 18 - 90) * Math.PI / 180;
      svg('text', { x: R.number * Math.cos(a), y: R.number * Math.sin(a), dy: '.36em', class: 'number' }, board).textContent = n;
    });
    svg('circle', { r: R.bull, class: 'seg green', 'data-code': '25' }, board);
    svg('circle', { r: R.bullseye, class: 'seg red', 'data-code': '50' }, board);

    // Rahmen und gesamter Hintergrund links der rechten Spalte zählen als daneben
    $('game').addEventListener('pointerdown', function (e) {
      if (!e.isPrimary || e.button > 0 || e.target.closest('button, .right')) return;
      if (e.clientX >= document.querySelector('.right').getBoundingClientRect().left) return;
      var code = e.target.getAttribute('data-code');
      if (throwDart(code || '0')) flash(code ? e.target : document.querySelector('.rim'));
    });
  }

  function flash(seg) {
    seg.classList.remove('hit');
    seg.getBoundingClientRect(); // Animation neu starten
    seg.classList.add('hit');
  }

  // ---------- Aktionen ----------

  function change(next) {
    var changed = next !== state;
    state = next;
    editing = -1;
    save(GAME_KEY, state);
    render();
    return changed;
  }

  function throwDart(code) {
    return change(editing >= 0 ? Darts.replaceDart(state, editing, code) : Darts.addDart(state, code));
  }

  function startGame() {
    keepNames();
    save(SETUP_KEY, setup);
    var x01 = setup.game !== 'cricket';
    closeDialog();
    change(Darts.newGame({
      game: setup.game, numbers: setup.numbers, points: setup.points,
      players: setup.players.slice(0, setup.count).map(function (p, i) {
        return { name: p.name || 'Spieler ' + (i + 1), doubleIn: x01 && p.doubleIn, doubleOut: x01 && p.doubleOut };
      })
    }, 0));
  }

  function toSetup() { closeDialog(); micOff(); change(null); }

  // ---------- Ansage per Mikrofon ----------

  var mic = null, wakeLock = null;

  function heard(text, problem) {
    $('heard').textContent = text;
    $('heard').className = 'corner heard' + (problem ? ' problem' : '');
  }

  function announce(texts) {
    if (!state || !$('dialog').hidden) return;
    var parsed = DartsVoice.best(texts);
    // Gespräche nebenbei dürfen nichts eintragen: Jedes Wort muss passen
    if (!parsed.items.length || parsed.unknown.length) { heard('Unklar: ' + texts[0], true); return; }
    var result = DartsVoice.apply(state, parsed.items, editing);
    if (result.error) { heard(result.error, true); return; }
    heard(parsed.items.map(function (i) { return i === 'OK' ? 'OK' : i === 'ZURUECK' ? 'Zurück' : Darts.label(i); }).join(', '));
    if (!change(result.state)) return;
    parsed.items.forEach(function (code) {
      if (code === '0') flash(document.querySelector('.rim'));
      else [].forEach.call(document.querySelectorAll('.seg[data-code="' + code + '"]'), flash);
    });
  }

  function micOn() {
    if (!mic) mic = DartsVoice.listener({
      texts: announce,
      heard: function (text) { heard(text + ' …'); },
      state: function (s) { $('mic').classList.toggle('waiting', s !== 'an'); },
      fail: function (message) { micOff(); if (state) showDialog('Ansage', message, [['Schließen', closeDialog]]); }
    });
    mic.start();
    $('mic').setAttribute('aria-pressed', 'true');
    $('mic').classList.add('waiting');
    heard('');
    // Ohne Berührung ginge sonst der Bildschirm aus
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (lock) {
      if (mic.active() && !wakeLock) wakeLock = lock; else lock.release();
    }).catch(function () { /* nicht erlaubt: Bildschirmsperre bleibt normal */ });
  }

  function micOff() {
    if (mic) mic.stop();
    if (wakeLock) { wakeLock.release(); wakeLock = null; }
    $('mic').setAttribute('aria-pressed', 'false');
    $('mic').classList.remove('waiting');
    heard('');
  }

  // ---------- Anzeige ----------

  function render() {
    $('setup').hidden = !!state;
    $('game').hidden = !state;
    if (!state) { renderSetup(); return; }
    var v = Darts.view(state);
    renderControls(v);
    var score = $('score');
    score.textContent = '';
    score.className = state.config.game === 'cricket' ? 'cricket' : 'x01';
    if (state.config.game === 'cricket') renderCricket(score, v);
    else renderX01(score, v);
    renderCheckout(v);
    if (v.winner >= 0) showEnd(v);
  }

  function renderSetup() {
    function mark(box, value) {
      [].forEach.call($(box).children, function (b) { b.setAttribute('aria-pressed', b.dataset.value === String(value)); });
    }
    var cricket = setup.game === 'cricket';
    mark('pick-count', setup.count);
    mark('pick-game', setup.game);
    $('names-caption').textContent = cricket ? 'Namen' : 'Namen und Regeln';
    playerRows.forEach(function (r, i) {
      var p = setup.players[i];
      r.row.hidden = i >= setup.count;
      r.row.className = 'player-row' + (cricket ? ' plain' : '');
      r.name.value = p.name;
      r.doubleIn.hidden = r.doubleOut.hidden = cricket;
      r.doubleIn.setAttribute('aria-pressed', p.doubleIn);
      r.doubleOut.setAttribute('aria-pressed', p.doubleOut);
    });
    $('cricket-options').hidden = !cricket;
    $('points-options').hidden = setup.count === 1;
    mark('pick-numbers', setup.numbers);
    mark('pick-points', setup.points);
    $('variant-text').textContent = setup.count === 1 ? 'Alle Felder mit möglichst wenigen Darts schließen.' : {
      plus: 'Weitere Treffer geben dir Punkte, solange ein Gegner das Feld noch offen hat.',
      minus: 'Weitere Treffer geben allen Gegnern Minuspunkte, die das Feld noch offen haben.',
      none: 'Wer zuerst alle Felder geschlossen hat, gewinnt.'
    }[setup.points];
  }

  function renderControls(v) {
    var cricket = state.config.game === 'cricket';
    [].forEach.call(document.querySelectorAll('.slot'), function (b, i) {
      var code = state.current[i];
      b.textContent = code ? Darts.label(code) : '';
      b.disabled = !code;
      b.className = 'slot' + (code ? ' filled' : '') + (code === '50' ? ' long' : '') + (i === editing ? ' editing' : '') +
        (code && i >= v.visit.used ? ' void' : '') +
        (!code && i === state.current.length && !v.visit.over && v.winner < 0 ? ' next' : '');
      b.setAttribute('aria-label', 'Wurf ' + (i + 1) + (code ? ': ' + Darts.label(code) + ', antippen zum Korrigieren' : ': leer'));
    });
    $('ok').disabled = !Darts.canConfirm(state);
    $('undo').disabled = !Darts.canUndo(state);
    $('miss').disabled = editing < 0 && v.visit.over;

    // Bei Zufallszahlen treten die Felder zurück, die nicht zählen
    [].forEach.call(document.querySelectorAll('.seg'), function (s) {
      s.classList.toggle('unused', cricket && state.config.numbers !== 'standard' &&
        state.config.fields.indexOf(Darts.parse(s.getAttribute('data-code')).field) < 0);
    });

    var turn = $('turn');
    turn.textContent = '';
    turn.className = 'corner turn' + (v.visit.bust ? ' bust' : '');
    if (editing >= 0) turn.appendChild(el('span', 'hint', 'Wurf ' + (editing + 1) + ' neu antippen'));
    else if (!cricket || (state.config.points !== 'none' && v.players.length > 1)) {
      turn.appendChild(el('span', '', cricket ? 'Punkte' : 'Aufnahme'));
      turn.appendChild(el('strong', '', v.visit.bust ? 'Bust' : number(v.visit.score)));
    }
  }

  function lastVisit(p) {
    if (!p.last) return '–';
    var list = p.last.darts.map(Darts.label).join(', ');
    if (state.config.game === 'cricket') return list;
    return (p.last.bust ? 'Bust' : p.last.score) + ' (' + list + ')';
  }

  function number(n) { return String(n).replace('-', '−'); }
  function decimal(x) { return x.toFixed(1).replace('.', ','); }

  function renderX01(box, v) {
    if (v.players.length > 2) box.className += ' compact';
    v.players.forEach(function (p, i) {
      var rules = state.config.players[i], active = i === v.active, card = el('div', 'card' + (active ? ' active' : ''));
      var head = el('div', 'head');
      head.appendChild(el('span', 'name', rules.name));
      if (rules.doubleIn) head.appendChild(el('span', 'badge' + (p.isIn ? '' : ' missing'), 'DI'));
      if (rules.doubleOut) head.appendChild(el('span', 'badge', 'DO'));
      card.appendChild(head);
      card.appendChild(el('div', 'rest' + (active && v.visit.bust ? ' bust' : ''), p.rest));
      var stats = el('dl');
      [[v.players.length > 2 ? 'Ø' : 'Average', p.darts ? decimal(Darts.average(p, state.config)) : '–'], ['Letzte', lastVisit(p)]].forEach(function (s) {
        stats.appendChild(el('dt', '', s[0]));
        stats.appendChild(el('dd', '', s[1]));
      });
      card.appendChild(stats);
      box.appendChild(card);
    });
  }

  function markIcon(count) {
    var s = svg('svg', { viewBox: '-12 -12 24 24', class: 'mark', role: 'img', 'aria-label': count + ' Treffer' });
    if (count >= 1) svg('path', { d: 'M-5.5 5.5L5.5-5.5' }, s);
    if (count >= 2) svg('path', { d: 'M-5.5-5.5L5.5 5.5' }, s);
    if (count >= 3) svg('circle', { r: 10 }, s);
    return s;
  }

  function renderCricket(box, v) {
    var n = v.players.length, solo = n === 1, table = el('div', 'table p' + n);
    // Bei zwei Spielern steht das Feld in der Mitte, sonst links
    function row(className, field, cell) {
      var r = el('div', 'tr ' + className);
      v.players.forEach(function (p, i) {
        if (i === (n === 2 ? 1 : 0)) r.appendChild(el('div', 'field', field));
        var c = el('div', 'td' + (i === v.active ? ' active' : ''));
        c.appendChild(cell(p, i));
        r.appendChild(c);
      });
      table.appendChild(r);
    }
    row('names', '', function (p, i) { return el('span', 'name', state.config.players[i].name); });
    if (solo || state.config.points !== 'none') row('points', solo ? 'Darts' : 'Punkte', function (p) { return el('span', '', solo ? p.darts : number(p.points)); });
    state.config.fields.forEach(function (field, f) {
      var closed = v.players.every(function (p) { return p.marks[f] === 3; });
      row(closed ? 'closed' : '', field === 25 ? 'Bull' : field, function (p) { return markIcon(p.marks[f]); });
    });
    if (n < 3) row('last', 'Letzte', function (p) { return el('span', '', lastVisit(p)); });
    box.appendChild(table);
  }

  function renderCheckout(v) {
    var box = $('checkout'), c = state.config;
    box.hidden = c.game === 'cricket';
    if (box.hidden) return;
    box.textContent = '';
    box.appendChild(el('div', 'caption', 'Checkout'));
    var p = v.players[v.active], rules = c.players[v.active], left = 3 - state.current.length, line = el('div', 'route');
    if (v.visit.over || v.winner >= 0) {
      line.className += ' quiet';
      line.textContent = v.visit.bust ? 'Bust – mit OK weiter' : v.visit.winner >= 0 ? 'Geschafft! Mit OK beenden' : 'Mit OK bestätigen';
    } else if (!p.isIn) {
      line.className += ' quiet';
      line.textContent = 'Erst Double In werfen';
    } else if (p.rest > 170) {
      line.className += ' quiet';
      line.textContent = 'Ab Rest 170';
    } else {
      var route = Darts.checkout(p.rest, left, rules.doubleOut);
      if (route) route.forEach(function (code) { line.appendChild(el('span', code === '50' ? 'dart long' : 'dart', Darts.label(code))); });
      else { line.className += ' quiet'; line.textContent = 'Kein Checkout'; }
    }
    box.appendChild(line);
  }

  // ---------- Dialoge ----------

  function showDialog(title, text, buttons) {
    $('dialog-title').textContent = title;
    $('dialog-text').textContent = text;
    var box = $('dialog-buttons');
    box.textContent = '';
    buttons.forEach(function (b, i) {
      var button = el('button', i === 0 ? 'primary' : '', b[0]);
      button.type = 'button';
      button.addEventListener('click', b[1]);
      box.appendChild(button);
    });
    $('dialog').hidden = false;
  }
  function closeDialog() { $('dialog').hidden = true; }

  function showEnd(v) {
    var c = state.config, w = v.players[v.winner], solo = c.players.length === 1, name = c.players[v.winner].name, text;
    if (c.game !== 'cricket') text = c.game + ' mit ' + w.darts + ' Darts, Average ' + decimal(Darts.average(w, c));
    else if (solo || c.points === 'none') text = 'Alle Felder geschlossen mit ' + w.darts + ' Darts';
    else text = v.players.map(function (p, i) { return c.players[i].name + ' ' + number(p.points); }).join(' · ');
    showDialog(name + (solo ? ' hat es geschafft!' : ' gewinnt!'), text, [
      [solo ? 'Noch einmal' : 'Revanche', function () { closeDialog(); change(Darts.rematch(state)); }],
      ['Neues Spiel', toSetup],
      ['Zurück', function () { closeDialog(); change(Darts.undo(state)); }]
    ]);
  }

  // ---------- Eingaben verbinden ----------

  function onClick(id, fn) { $(id).addEventListener('click', fn); }

  function pick(id, fn) {
    onClick(id, function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      keepNames();
      fn(b.dataset.value);
      renderSetup();
    });
  }
  function keepNames() { playerRows.forEach(function (r, i) { setup.players[i].name = r.name.value.trim(); }); }

  pick('pick-count', function (v) { setup.count = Number(v); });
  pick('pick-game', function (v) { setup.game = v; });
  pick('pick-numbers', function (v) { setup.numbers = v; });
  pick('pick-points', function (v) { setup.points = v; });

  function toggle(button, object, key) {
    button.addEventListener('click', function () {
      keepNames();
      object()[key] = !object()[key];
      renderSetup();
    });
  }
  function buildPlayerRows() {
    return [0, 1, 2, 3].map(function (i) {
      var r = { row: el('div'), name: el('input'), doubleIn: el('button', 'toggle', 'Double In'), doubleOut: el('button', 'toggle', 'Double Out') };
      r.name.maxLength = 14;
      r.name.placeholder = 'Spieler ' + (i + 1);
      r.name.spellcheck = false;
      r.name.setAttribute('aria-label', 'Name Spieler ' + (i + 1));
      r.name.setAttribute('autocorrect', 'off');
      r.name.setAttribute('enterkeyhint', 'done');
      // Enter auf der Bildschirmtastatur schließt nur die Tastatur
      r.name.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
      r.name.addEventListener('blur', function () { window.scrollTo(0, 0); }); // iOS verschiebt die Seite beim Tippen
      r.row.appendChild(r.name);
      ['doubleIn', 'doubleOut'].forEach(function (key) {
        r[key].type = 'button';
        toggle(r[key], function () { return setup.players[i]; }, key);
        r.row.appendChild(r[key]);
      });
      $('player-rows').appendChild(r.row);
      return r;
    });
  }

  $('setup-form').addEventListener('submit', function (e) {
    e.preventDefault();
    startGame();
  });
  onClick('miss', function () { throwDart('0'); });
  onClick('undo', function () { change(Darts.undo(state)); });
  onClick('ok', function () { change(Darts.confirm(state)); });
  [].forEach.call(document.querySelectorAll('.slot'), function (b, i) {
    b.addEventListener('click', function () {
      if (i >= state.current.length) return;
      editing = editing === i ? -1 : i;
      render();
    });
  });
  onClick('menu', function () {
    showDialog('Menü', 'Bei einem neuen Spiel geht der aktuelle Stand verloren.', [
      ['Weiterspielen', closeDialog],
      ['Neues Spiel', toSetup]
    ]);
  });

  $('mic').hidden = !DartsVoice.available;
  onClick('mic', function () { if (mic && mic.active()) micOff(); else micOn(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) micOff(); });

  // Kein Zoomen und kein Verschieben der Seite
  ['gesturestart', 'dblclick'].forEach(function (t) {
    document.addEventListener(t, function (e) { e.preventDefault(); });
  });
  document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ---------- Start ----------

  if (window.isSecureContext) { // nur über HTTPS: Offline-Betrieb und Mikrofon
    $('voice-test').hidden = false;
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { /* läuft auch ohne */ });
  }

  // Einstellungen und Spielstände früherer Versionen kannten nur minus und random
  function upgradeCricket(o) {
    if (o.points) return;
    o.numbers = o.random ? 'random6' : 'standard';
    o.points = o.minus ? 'minus' : 'plus';
  }

  drawBoard();
  var oldSetup = load(SETUP_KEY);
  if (oldSetup && Array.isArray(oldSetup.players)) { setup = oldSetup; upgradeCricket(setup); }
  else if (oldSetup && Array.isArray(oldSetup.names)) { // Namen aus der ersten Version übernehmen
    oldSetup.names.forEach(function (name, i) { setup.players[i].name = name; });
  }
  playerRows = buildPlayerRows();
  state = load(GAME_KEY);
  if (state && typeof state.config.players[0] === 'string') state = null; // Spielstand der ersten Version
  if (state) upgradeCricket(state.config);
  try { render(); } catch (e) { change(null); } // unlesbarer alter Spielstand
})();
