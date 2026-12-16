(function () {
  'use strict';
  const L = window.RebyLogic;
  const stage = document.getElementById('stage');
  const sceneEl = document.getElementById('scene');
  const muteBtn = document.getElementById('mute');
  const IMG = n => 'assets/img/' + n + '.png';

  // ---------------------------------------------------------------- state
  // Progress survives a refresh (Ata's call); the Restart button on the title page clears it.
  const SAVE_KEY = 'rebysBdayGame.progress', MUTE_KEY = 'rebysBdayGame.muted';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch (e) { /* corrupt save: start fresh */ }
  const state = { done: Math.min(6, Math.max(0, saved.done | 0)), introSeen: !!saved.introSeen, muted: localStorage.getItem(MUTE_KEY) === '1' };
  const save = () => {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ done: state.done, introSeen: state.introSeen }));
    localStorage.setItem(MUTE_KEY, state.muted ? '1' : '0');
  };

  // ---------------------------------------------------------------- gift codes
  // codes.enc.js (written by tools/build.js) holds AES-GCM ciphertext only. The key comes
  // from the private link's #k= fragment, which browsers never send to a server, and is
  // kept in localStorage so reloads still work. No key or a wrong key: no codes shown.
  const KEY_STORE = 'rebysBdayGame.key';
  let CODES = {};
  function loadCodes() {
    // The #k= stays in the address bar on purpose: copying the URL into another browser
    // (each phone browser has its own storage) must carry the key along.
    const hashKey = (location.hash.match(/[#&]k=([A-Za-z0-9_-]+)/) || [])[1];
    const savedKey = localStorage.getItem(KEY_STORE);
    // try the link's key first, then the saved one (an old link may carry an outdated key)
    const keys = [...new Set([hashKey, savedKey].filter(Boolean))];
    if (!window.GIFT_CODES_ENC) return;
    (function tryKey(i) {
      if (i >= keys.length) { if (savedKey) localStorage.removeItem(KEY_STORE); return; } // stale saved key from an older build
      L.decryptCodes(window.GIFT_CODES_ENC, keys[i]).then(
        c => { CODES = c; localStorage.setItem(KEY_STORE, keys[i]); },
        () => tryKey(i + 1));
    })(0);
  }
  loadCodes();
  addEventListener('hashchange', loadCodes); // link pasted into an already-open tab

  // ---------------------------------------------------------------- layout
  function fit() {
    const de = document.documentElement; // the visible area, not a zoomed-out layout
    const s = Math.min(de.clientWidth / 1280, de.clientHeight / 800);
    stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  }
  addEventListener('resize', fit);
  fit();

  // ---------------------------------------------------------------- scenes
  let cleanup = null, keyDown = null, keyUp = null, timers = [];
  const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };

  function scene(build) {
    if (cleanup) cleanup();
    timers.forEach(clearTimeout); timers = [];
    cleanup = keyDown = keyUp = null;
    sceneEl.innerHTML = '';
    const root = el('div', 'scene', sceneEl);
    cleanup = build(root) || null;
  }

  function el(tag, cls, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    parent.appendChild(e);
    return e;
  }
  function img(name, cls, parent) {
    const e = el('img', cls, parent);
    e.src = IMG(name); e.alt = ''; e.draggable = false;
    return e;
  }

  // a click anywhere, Space or Enter calls next() once
  function onAdvance(root, next) {
    let used = false;
    const go = () => { if (!used) { used = true; next(); } };
    root.addEventListener('click', go);
    keyDown = e => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); go(); } };
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'm' || e.key === 'M') { setMuted(!state.muted); return; }
    if (keyDown) keyDown(e);
  });
  document.addEventListener('keyup', e => { if (keyUp) keyUp(e); });

  // ---------------------------------------------------------------- audio
  const sounds = {};
  let currentMusic = null, actx = null;
  const audio = name => sounds[name] || (sounds[name] = Object.assign(new Audio('assets/audio/' + name + '.mp3'), { preload: 'auto' }));

  // A missing file just stays silent: play() rejects and the catch swallows it.
  const VOLUME = { game5: 0.15 }; // quiet under Simon's tones
  function music(name) {
    if (currentMusic === name) return;
    if (currentMusic) audio(currentMusic).pause();
    currentMusic = name;
    if (!name) return;
    const a = audio(name);
    a.loop = true; a.volume = VOLUME[name] || 0.35; a.currentTime = 0;
    if (!state.muted) a.play().catch(() => {});
  }
  function sfx(name, vol) {
    if (state.muted) return;
    // a fresh element each time: Safari won't reliably replay an ended one after a seek
    const a = new Audio('assets/audio/' + name + '.mp3');
    a.volume = vol;
    sounds['sfx:' + name] = a; // so muting stops it too
    a.play().catch(() => {});
  }
  // Ata's two walking samples: a random one starts when she starts walking, another
  // random one follows if she's still walking when it ends, and it stops when she stops.
  const WALKS = ['walk1', 'walk2'];
  let walking = false, walkCur = null;
  function playRandomWalk() {
    const ok = WALKS.map(audio).filter(a => !a.error); // a missing file stays silent
    if (!ok.length || state.muted) return;
    walkCur = ok[Math.floor(Math.random() * ok.length)];
    walkCur.loop = false; walkCur.volume = 0.7; walkCur.currentTime = 0;
    walkCur.onended = () => { if (walking) playRandomWalk(); };
    walkCur.play().catch(() => {});
  }
  function walkSound(on) { // called every frame; only acts when walking starts or stops
    if (on === walking) return;
    walking = on;
    if (on) playRandomWalk();
    else if (walkCur) walkCur.pause();
  }
  function tone(freq, ms) { // Simon beeps, made with Web Audio
    if (state.muted || !actx) return;
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(actx.destination);
    o.start(t); o.stop(t + ms / 1000 + 0.05);
  }
  function unlockAudio() { // must run inside a click: browsers block sound until then
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!actx && AC) actx = new AC();
    if (actx && actx.state === 'suspended') actx.resume();
    if (currentMusic && !state.muted) audio(currentMusic).play().catch(() => {});
  }
  function setMuted(m) {
    state.muted = m; save();
    muteBtn.classList.toggle('muted', m);
    if (m) Object.values(sounds).forEach(a => a.pause());
    else if (currentMusic) audio(currentMusic).play().catch(() => {});
  }
  muteBtn.addEventListener('click', e => { e.stopPropagation(); setMuted(!state.muted); });
  muteBtn.classList.toggle('muted', state.muted);

  // ---------------------------------------------------------------- title + intro
  function title() {
    scene(root => {
      music('map');
      img('game_title', 'abs center-x title-img', root);
      img('click_start', 'abs center-x start-img', root);
      if (state.done || state.introSeen) {
        const r = el('button', 'restart-btn', root);
        r.setAttribute('aria-label', 'Restart');
        img('re_part', '', r); img('start_part', '', r);
        r.addEventListener('click', e => {
          e.stopPropagation();
          state.done = 0; state.introSeen = false; mapPos = 0; save();
          title();
        });
      }
      onAdvance(root, () => {
        unlockAudio();
        if (state.introSeen) mapScene();
        else talk(['intro1', 'intro2', 'intro3', 'intro4', 'intro5', 'intro6'], () => { state.introSeen = true; save(); mapScene(); });
      });
    });
  }

  // Ata's head over a Pokemon-style text box, one handwritten line per box
  function talk(lines, done) {
    scene(root => {
      const head = el('div', 'talk-head', root);
      const closed = img('ata_closed', '', head), open = img('ata_open', '', head);
      const box = el('div', 'textbox', root);
      const line = img(lines[0], 'line', box);
      img('arrow', 'next-arrow', box);
      let i = 0, flap = null, stopT = null;
      const mouth = o => { open.style.visibility = o ? 'visible' : 'hidden'; closed.style.visibility = o ? 'hidden' : 'visible'; };
      function speak() {
        clearInterval(flap); clearTimeout(stopT);
        let o = false;
        flap = setInterval(() => mouth(o = !o), 140);
        // talk longer for longer lines (image area is a decent proxy for amount of text)
        const ms = () => 700 + (line.naturalWidth * line.naturalHeight) / 160;
        const stop = () => { stopT = setTimeout(() => { clearInterval(flap); mouth(false); }, ms()); };
        if (line.complete && line.naturalWidth) stop(); else line.onload = stop;
      }
      function next() {
        if (i >= lines.length) return; // already finished: ignore extra clicks/keys
        if (++i >= lines.length) return done();
        line.src = IMG(lines[i]);
        speak();
      }
      mouth(false);
      speak();
      root.addEventListener('click', next);
      keyDown = e => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); next(); } };
      return () => { clearInterval(flap); clearTimeout(stopT); };
    });
  }

  function message(name, then, extra) {
    scene(root => {
      const m = el('div', 'message', root);
      img(name, '', m);
      img('arrow', 'next-arrow', root);
      onAdvance(root, then);
      if (extra) extra(root); // after onAdvance, so extra can wrap its keyDown
    });
  }

  // ---------------------------------------------------------------- map
  // Road centre line, traced by hand on the map drawing (map units: 1000 x 727).
  // [x, y, stop number or 0]. The map is drawn at 1100 x 800 from x = 90.
  const ROAD = [
    [75, 140, 0], [135, 135], [210, 128], [290, 118], [372, 128, 1],
    [480, 130], [560, 102], [640, 96], [720, 118], [800, 140, 2],
    [822, 190], [810, 250], [780, 290], [730, 315], [690, 330], [612, 335, 3],
    [500, 345], [420, 330], [330, 330], [270, 350], [235, 370], [150, 400, 4],
    [165, 475], [240, 525], [300, 535], [355, 540], [452, 545, 5],
    [590, 558], [680, 563], [760, 550], [805, 530], [865, 495, 6],
  ];
  const PATH = L.buildPath(ROAD.map(([u, v]) => [90 + u * 1.1, v * 1.1]));
  const STOP_S = [];
  ROAD.forEach((p, i) => { if (p[2]) STOP_S[p[2] - 1] = PATH.cum[i]; });
  const SPEED = 230; // px per second
  let mapPos = state.done ? STOP_S[state.done - 1] : 0;
  let facing = 1;

  ['reby_stand', 'reby_walk1', 'reby_walk2'].forEach(n => { new Image().src = IMG(n); });
  function mapScene() {
    scene(root => {
      music('map');
      img('map', 'map-img', root);
      const reby = img('reby_stand', 'reby', root);
      const maxS = () => STOP_S[Math.min(state.done, 5)]; // she can't pass the next locked stop
      mapPos = L.clampMove(mapPos, 0, maxS()); // never start the map past the last unlocked stop
      let target = null, onArrive = null, keyDir = 0, last = performance.now(), raf = 0, walkT = 0;

      STOP_S.forEach((s, i) => {
        const p = L.pointAt(PATH, s);
        const h = el('div', 'hotspot ' + (i < state.done ? 'done' : i === state.done ? 'next' : 'locked'), root);
        h.style.left = p.x + 'px'; h.style.top = (p.y - 40) + 'px';
        h.addEventListener('click', () => {
          if (i < state.done) walkTo(s, () => unlockScreen(i, false));
          else if (i === state.done) walkTo(s, () => startStop(i));
        });
        if (i === state.done) {
          const m = img('arrow', 'next-marker', root);
          m.style.left = p.x + 'px'; m.style.top = (p.y - 55) + 'px';
        }
      });
      const startP = L.pointAt(PATH, 0);
      const sh = el('div', 'hotspot done', root);
      sh.style.left = startP.x + 'px'; sh.style.top = startP.y + 'px';
      sh.addEventListener('click', () => walkTo(0, null));

      function walkTo(s, fn) { target = s; onArrive = fn; keyDir = 0; }

      function draw(moving, ds) {
        const p = L.pointAt(PATH, mapPos);
        if (moving && p.dx) facing = Math.sign(p.dx) * Math.sign(ds) || facing;
        const sprite = IMG(moving ? (Math.floor(walkT / 0.18) % 2 ? 'reby_walk2' : 'reby_walk1') : 'reby_stand');
        // only on change: re-setting src every frame restarts a load that hasn't finished
        // yet, so over the network she never appeared until she moved
        if (reby.getAttribute('src') !== sprite) reby.src = sprite;
        reby.style.left = p.x + 'px'; reby.style.top = p.y + 'px';
        reby.style.transform = `translate(-50%, -82%) scaleX(${moving ? facing : 1})`;
      }

      function frame(now) {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        let ds = 0;
        if (keyDir) ds = keyDir * SPEED * dt;
        else if (target !== null) { const d = target - mapPos; ds = Math.sign(d) * Math.min(Math.abs(d), SPEED * dt); }
        const prev = mapPos;
        mapPos = L.clampMove(mapPos, ds, maxS());
        const moving = mapPos !== prev;
        if (moving) walkT += dt;
        walkSound(moving);
        draw(moving, mapPos - prev);
        if (target !== null && Math.abs(mapPos - target) < 0.01) {
          target = null;
          const fn = onArrive; onArrive = null;
          if (fn) { walkSound(false); return fn(); }
        }
        // walking with the keys onto the next stop starts it
        if (keyDir > 0 && moving && state.done < 6 && mapPos >= maxS()) { walkSound(false); return startStop(state.done); }
        raf = requestAnimationFrame(frame);
      }

      const dirOf = k => (k === 'ArrowRight' || k === 'ArrowUp') ? 1 : (k === 'ArrowLeft' || k === 'ArrowDown') ? -1 : 0;
      keyDown = e => { const d = dirOf(e.key); if (d) { e.preventDefault(); keyDir = d; target = null; onArrive = null; } };
      keyUp = e => { if (dirOf(e.key) === keyDir) keyDir = 0; };

      draw(false, 0);
      raf = requestAnimationFrame(frame);
      return () => { cancelAnimationFrame(raf); walkSound(false); };
    });
  }

  // ---------------------------------------------------------------- a stop
  function startStop(i) {
    mapPos = STOP_S[i];
    talk(['ata' + (i + 1)], () => instruction(i));
  }
  function instruction(i) {
    music('game' + (i + 1));
    message('instr' + (i + 1), () => play(i), backButton);
  }
  function play(i) {
    scene(root => {
      const end = GAMES[i](root,
        () => (i === 5 ? message('success', () => unlockScreen(i, true)) : unlockScreen(i, true)),
        () => message('try_again', () => play(i)));
      backButton(root);
      return end;
    });
  }
  // Ata's arrow, pointing left, top-left corner: back to the map (Escape works too)
  function backButton(root) {
    const b = el('button', 'back-btn', root);
    b.setAttribute('aria-label', 'Back to the map');
    img('arrow', '', b);
    const stop = e => e.stopPropagation(); // games listen for clicks on the whole scene
    b.addEventListener('pointerdown', stop);
    b.addEventListener('click', e => { stop(e); mapScene(); });
    const gameKeys = keyDown;
    keyDown = e => { if (e.key === 'Escape') mapScene(); else if (gameKeys) gameKeys(e); };
  }

  // After a win: GOOD JOB on its own page for a few seconds (a click skips ahead), then
  // the code page. Revisiting a finished stop from the map goes straight to the codes.
  function unlockScreen(i, justWon) {
    if (state.done === i) { state.done = i + 1; save(); }
    music(null);
    if (!justWon) return codePage(i, false);
    sfx('unlock', 0.5);
    scene(root => {
      img('goodjob', 'goodjob-big', root);
      const go = () => codePage(i, true);
      later(go, 3000);
      onAdvance(root, go);
    });
  }

  function codePage(i, justWon) {
    scene(root => {
      const col = el('div', 'unlock-col', root);
      const codes = CODES[i + 1] || [];
      if (i === 4) { // Phonopolis: no code yet, so Ata's "do you have Steam?" note fills the page
        img('no_code_yet', 'no-code-note', root);
        img('arrow', 'next-arrow', root);
        return onAdvance(root, () => mapScene());
      } else if (codes.length) { // stop 6 has three codes: one row and one Copy button each
        img('giftcode', 'label', col);
        codes.forEach(c => {
          const row = el('div', 'code-row', col);
          const code = el('div', 'code', row);
          code.textContent = c;
          const btn = el('button', 'copy-btn', row);
          const label = img('copy', '', btn);
          btn.addEventListener('click', e => {
            e.stopPropagation();
            copyText(c).then(() => { label.src = IMG('copied'); });
          });
          code.addEventListener('click', e => e.stopPropagation());
        });
        if (codes.length > 1) col.classList.add('many');
      }
      img('use_it_for', 'label', col);
      img('title' + (i + 1), 'game-name', col);
      img('arrow', 'next-arrow', root);
      onAdvance(root, () => (justWon && i === 5 ? ending() : mapScene()));
    });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) { // file:// pages are not always a "secure context"
    const t = document.createElement('textarea');
    t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } finally { t.remove(); }
  }

  function ending() {
    music('ending');
    message('ending', () => scene(root => {
      img('ata_open', 'bday-head', root);
      img('happy_bday', 'bday-img', root);
      img('arrow', 'next-arrow', root);
      onAdvance(root, mapScene);
    }));
  }

  // ---------------------------------------------------------------- mini-games
  // each: (root, win, lose) => optional cleanup
  const rand = (a, b) => a + Math.random() * (b - a);

  function ticTacToe(root, win, lose) {
    const board = Array(9).fill(null);
    const wrap = el('div', 'ttt', root);
    img('ttt_grid', 'ttt-grid', wrap);
    // the drawn grid isn't even: line positions measured on the drawing
    const COLS = [0, 0.39, 0.64, 1], ROWS = [0, 0.44, 0.79, 1];
    const cells = [];
    let busy = false;
    for (let k = 0; k < 9; k++) {
      const r = Math.floor(k / 3), c = k % 3, d = el('div', 'cell', wrap);
      Object.assign(d.style, {
        left: COLS[c] * 100 + '%', width: (COLS[c + 1] - COLS[c]) * 100 + '%',
        top: ROWS[r] * 100 + '%', height: (ROWS[r + 1] - ROWS[r]) * 100 + '%',
        cursor: 'pointer',
      });
      d.addEventListener('click', () => {
        if (busy || board[k]) return;
        mark(k, 'X');
        if (finish()) return;
        busy = true;
        later(() => { mark(L.tttAtaMove(board, Math.random), 'O'); busy = false; finish(); }, 450);
      });
      cells.push(d);
    }
    // pieces are their faces: Rebeca is X, Ata is O
    function mark(k, who) { board[k] = who; img(who === 'X' ? 'reby_head' : 'ata_closed', 'face', cells[k]); }
    function finish() {
      const r = L.tttResult(board);
      if (!r) return false;
      busy = true;
      later(r === 'X' ? win : lose, 800);
      return true;
    }
  }

  function catchGoose(root, win, lose) {
    const NEED = 5, TIME = 15000;
    const bar = el('div', 'timerbar', root), fill = img('timer_fill', 'fill', bar);
    img('timer_bar', 'frame', bar);
    const pips = el('div', 'pips', root);
    for (let i = 0; i < NEED; i++) img('dot', 'pip', pips);
    const goose = el('div', 'goose', root);
    const gimg = img('goose', '', goose);
    let hits = 0, over = false, hopT = 0, raf = 0;
    const t0 = performance.now();
    function hop() {
      clearTimeout(hopT);
      goose.style.left = rand(30, 1280 - 230) + 'px';
      goose.style.top = rand(130, 800 - 190) + 'px';
      gimg.style.transform = Math.random() < 0.5 ? 'scaleX(-1)' : '';
      hopT = setTimeout(hop, rand(750, 1100));
    }
    goose.addEventListener('pointerdown', e => {
      e.stopPropagation();
      if (over) return;
      pips.children[hits++].src = IMG('dot_full');
      goose.classList.remove('hit'); void goose.offsetWidth; goose.classList.add('hit');
      if (hits >= NEED) { over = true; clearTimeout(hopT); later(win, 500); } else hop();
    });
    function tick(now) {
      const left = 1 - (now - t0) / TIME;
      fill.style.clipPath = `inset(0 ${(1 - Math.max(0, left)) * 100}% 0 0)`;
      if (over) return;
      if (left <= 0) { over = true; clearTimeout(hopT); return later(lose, 300); }
      raf = requestAnimationFrame(tick);
    }
    hop();
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); clearTimeout(hopT); };
  }

  function slidingPuzzle(root, win) {
    let tiles = L.shufflePuzzle(12, Math.random);
    img('town', 'slide-ref', root);
    const board = el('div', 'slide-board', root);
    const els = [];
    for (let id = 0; id < 9; id++) {
      const t = el('div', 'tile' + (id === 8 ? ' blank' : ''), board);
      t.style.backgroundPosition = `-${(id % 3) * 160}px -${Math.floor(id / 3) * 160}px`;
      t.addEventListener('click', () => {
        if (done) return;
        const next = L.slide(tiles, tiles.indexOf(id));
        if (!next) return;
        tiles = next; draw();
        if (L.isSolved(tiles)) { done = true; board.classList.add('solved'); later(win, 1200); }
      });
      els.push(t);
    }
    let done = false;
    function draw() {
      tiles.forEach((id, pos) => { els[id].style.transform = `translate(${(pos % 3) * 160}px, ${Math.floor(pos / 3) * 160}px)`; });
    }
    draw();
  }

  function fishing(root, win, lose) {
    const NEED = 3, MISSES_ALLOWED = 3;
    const bar = el('div', 'fish-bar', root);
    img('water', 'fish-water', bar);
    const box = img('net', 'fish-box', bar);
    const fish = img('fish', 'fish-fish', bar);
    const caught = el('div', 'fish-row', root); caught.style.top = '200px';
    const missed = el('div', 'fish-row', root); missed.style.top = '520px';
    for (let i = 0; i < NEED; i++) img('fish', 'off', caught);
    const W = 900, FW = 120, BW = 130; // BW: width of .fish-box (the net)
    let x = 0, v = 300, boxX = 0, catches = 0, misses = 0, over = false, last = performance.now(), raf = 0, nextTurn = 0;
    const placeBox = () => { boxX = rand(60, W - BW - 60); box.style.left = boxX + 'px'; };
    placeBox();
    function tick(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (now > nextTurn) { v = Math.sign(v || 1) * rand(260, 480 + catches * 60) * (Math.random() < 0.25 ? -1 : 1); nextTurn = now + rand(500, 1300); }
      x += v * dt;
      if (x < 0) { x = 0; v = Math.abs(v); }
      if (x > W - FW) { x = W - FW; v = -Math.abs(v); }
      fish.style.left = x + 'px';
      fish.style.transform = v < 0 ? 'scaleX(-1)' : '';
      if (!over) raf = requestAnimationFrame(tick);
    }
    function cast() {
      if (over) return;
      const c = x + FW / 2;
      if (c >= boxX && c <= boxX + BW) {
        caught.children[catches++].classList.remove('off');
        box.classList.add('flash'); later(() => box.classList.remove('flash'), 250);
        if (catches >= NEED) { over = true; later(win, 700); } else placeBox();
      } else {
        img('ttt_x', '', missed);
        if (++misses > MISSES_ALLOWED) { over = true; later(lose, 500); }
      }
    }
    root.addEventListener('pointerdown', cast);
    keyDown = e => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); cast(); } };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }

  function simon(root, win, lose) {
    const COLORS = ['red', 'blue', 'green', 'yellow']; // Ata's pad, coloured in by the cutter
    const FREQ = [329.63, 392.0, 523.25, 659.25];
    const LEN = 4;
    const grid = el('div', 'simon locked', root);
    const pads = COLORS.map((c, i) => {
      const p = el('div', 'pad', grid);
      img('pad_' + c, 'pad-bg', p);
      img('megaphone', 'pad-icon', p);
      p.addEventListener('pointerdown', () => press(i));
      return p;
    });
    const seq = [];
    let input = 0, listening = false;
    function flash(i, ms) {
      pads[i].classList.add('lit'); tone(FREQ[i], ms);
      later(() => pads[i].classList.remove('lit'), ms);
    }
    function round() {
      seq.push(Math.floor(Math.random() * 4));
      listening = false; grid.classList.add('locked');
      seq.forEach((p, k) => later(() => flash(p, 420), 700 + k * 650));
      later(() => { listening = true; input = 0; grid.classList.remove('locked'); }, 700 + seq.length * 650);
    }
    function press(i) {
      if (!listening) return;
      flash(i, 250);
      if (i !== seq[input]) { listening = false; return later(lose, 500); }
      if (++input === seq.length) {
        listening = false;
        if (seq.length >= LEN) later(win, 700); else later(round, 500);
      }
    }
    round();
  }

  function chess(root, win, lose) {
    const pieces = { g1: 'w_king', a1: 'w_rook', g8: 'b_king', f7: 'b_pawn', g7: 'b_pawn', h7: 'b_pawn' };
    const wrap = el('div', 'chess', root);
    img('chess_board', 'chess-board', wrap);
    const board = el('div', 'chess-grid', wrap); // even 8x8 cells laid over Ata's board
    const sqs = {};
    let sel = null, over = false;
    for (let r = 8; r >= 1; r--) {
      for (let f = 0; f < 8; f++) {
        const name = 'abcdefgh'[f] + r;
        const d = el('div', 'sq', board);
        if (pieces[name]) img(pieces[name], '', d);
        d.addEventListener('click', () => click(name));
        sqs[name] = d;
      }
    }
    const isWhite = sq => pieces[sq] && pieces[sq][0] === 'w';
    const ring = document.createElement('img'); ring.src = IMG('sel_ring'); ring.className = 'sel-ring'; ring.alt = '';
    function select(sq) { sel = sq; sqs[sq].insertBefore(ring, sqs[sq].firstChild); }
    function click(sq) {
      if (over) return;
      if (!sel) { if (isWhite(sq)) select(sq); return; }
      ring.remove();
      if (sq === sel) { sel = null; return; }
      if (isWhite(sq)) { select(sq); return; }
      // any move other than Ra8# loses
      over = true;
      const from = sel; sel = null;
      sqs[sq].innerHTML = ''; sqs[sq].appendChild(sqs[from].querySelector('img:not(.sel-ring)'));
      later(L.isMateMove(from, sq) ? win : lose, 800);
    }
  }

  const GAMES = [ticTacToe, catchGoose, slidingPuzzle, fishing, simon, chess];

  title();
})();
