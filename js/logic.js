// Pure game logic: no DOM. Loaded by index.html (window.RebyLogic) and by tests/selfcheck.js (node).
(function (root) {
  // ---- map path -------------------------------------------------------
  function buildPath(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    return { pts, cum, total: cum[cum.length - 1] };
  }

  function pointAt(path, s) {
    s = Math.max(0, Math.min(path.total, s));
    let i = 1;
    while (i < path.pts.length - 1 && path.cum[i] < s) i++;
    const a = path.pts[i - 1], b = path.pts[i];
    const t = (s - path.cum[i - 1]) / ((path.cum[i] - path.cum[i - 1]) || 1);
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, dx: b[0] - a[0] };
  }

  // Rebeca never leaves [0, maxS]; maxS is the next locked stop.
  function clampMove(s, ds, maxS) {
    return Math.max(0, Math.min(maxS, s + ds));
  }

  // ---- tic-tac-toe ------------------------------------------------------
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

  function tttResult(b) {
    for (const [x, y, z] of LINES) if (b[x] && b[x] === b[y] && b[x] === b[z]) return b[x];
    return b.every(Boolean) ? 'draw' : null;
  }

  // Ata is weak on purpose: he only takes a winning square 1 time in 4, otherwise random.
  function tttAtaMove(b, rnd) {
    const free = [];
    b.forEach((v, k) => { if (!v) free.push(k); });
    if (rnd() < 0.25) {
      for (const k of free) {
        const t = b.slice(); t[k] = 'O';
        if (tttResult(t) === 'O') return k;
      }
    }
    return free[Math.floor(rnd() * free.length)];
  }

  // ---- sliding puzzle (tiles[pos] = tile id, 8 = blank) ---------------------
  function neighbors(pos) {
    const r = Math.floor(pos / 3), c = pos % 3, n = [];
    if (r > 0) n.push(pos - 3);
    if (r < 2) n.push(pos + 3);
    if (c > 0) n.push(pos - 1);
    if (c < 2) n.push(pos + 1);
    return n;
  }

  function slide(tiles, pos) {
    const e = tiles.indexOf(8);
    if (!neighbors(e).includes(pos)) return null;
    const t = tiles.slice();
    t[e] = t[pos]; t[pos] = 8;
    return t;
  }

  const isSolved = t => t.every((v, i) => v === i);

  // Random legal moves from solved, never undoing the previous one: always solvable.
  function shufflePuzzle(moves, rnd) {
    let t = [0, 1, 2, 3, 4, 5, 6, 7, 8], prev = -1;
    for (let m = 0; m < moves; m++) {
      const e = t.indexOf(8);
      const opts = neighbors(e).filter(p => p !== prev);
      const p = opts[Math.floor(rnd() * opts.length)];
      prev = e;
      t = slide(t, p);
    }
    return isSolved(t) ? shufflePuzzle(moves, rnd) : t;
  }

  function isSolvable(t) { // 3x3: solvable iff the number of inversions is even
    const v = t.filter(x => x !== 8);
    let inv = 0;
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (v[i] > v[j]) inv++;
    return inv % 2 === 0;
  }

  // ---- chess: back-rank mate, only Ra8# counts -------------------------------
  const isMateMove = (from, to) => from === 'a1' && to === 'a8';

  // ---- gift codes: AES-GCM ciphertext from tools/build.js, key from the link -------
  function b64urlToBytes(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return Uint8Array.from(atob(s), c => c.charCodeAt(0));
  }

  // enc = { iv, ct } (base64url, ct includes the GCM tag). Resolves to { "1": [...], ... }.
  // Rejects on a wrong key or tampered data, since GCM authenticates.
  async function decryptCodes(enc, keyB64) {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (!subtle) throw new Error('Web Crypto unavailable');
    const key = await subtle.importKey('raw', b64urlToBytes(keyB64), 'AES-GCM', false, ['decrypt']);
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64urlToBytes(enc.iv) }, key, b64urlToBytes(enc.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  const api = { decryptCodes, buildPath, pointAt, clampMove, tttResult, tttAtaMove, neighbors, slide, isSolved, shufflePuzzle, isSolvable, isMateMove };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RebyLogic = api;
})(this);
