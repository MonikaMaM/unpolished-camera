// Praca z tekstem strony: słowa, wiersze, dopasowanie cytatu. Bez zależności, żeby dało się testować.
const PL = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
export const fold = (s) => s.toLowerCase().replace(/ł/g, 'l').replace(/[\u00df]/g, 'ss').normalize('NFD').replace(/[^a-z0-9]/g, '');

const isSpace = (u) => u === 32 || u === 9 || u === 10 || u === 13 || u === 160 || (u >= 0x2000 && u <= 0x200b);
const isHyphen = (u) => u === 2 || u === 0xad || u === 45 || u === 0x2010 || u === 0x2011;
const unknown = (u) => u === 0 || u === 0xfffd || u === 0xfffe || u === 0xffff || (u >= 0xe000 && u <= 0xf8ff) || (u < 32 && !isSpace(u) && u !== 2);

// znaki -> wiersze (kolejne znaki na tej samej wysokości)
export function toLines(chars) {
  const lines = [];
  let cur = null;
  chars.forEach((c, i) => {
    if (!(c.x1 > c.x0) || !(c.y1 > c.y0)) return;
    const mid = (c.y0 + c.y1) / 2, size = c.y1 - c.y0;
    const same = cur && Math.min(c.y1, cur.y1) - Math.max(c.y0, cur.y0) > 0.25 * Math.min(size, cur.y1 - cur.y0) && c.x0 > cur.x1 - 3 * size && c.x0 < cur.x1 + 14 * Math.max(size, 6);
    if (!same) { cur = { from: i, to: i, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, mid }; lines.push(cur); return; }
    cur.to = i; cur.x0 = Math.min(cur.x0, c.x0); cur.x1 = Math.max(cur.x1, c.x1); cur.y0 = Math.min(cur.y0, c.y0); cur.y1 = Math.max(cur.y1, c.y1);
  });
  return lines;
}

export function toText(chars) { let s = ''; for (const c of chars) s += unknown(c.u) ? '\ufffd' : c.u === 2 ? '-' : String.fromCodePoint(c.u); return s.replace(/-\s*\r?\n\s*(?=\p{Ll})/gu, '').replace(/\r\n?/g, '\n'); }

export function toWords(chars) {
  const out = [];
  let w = '', from = -1, to = -1, glue = false;
  const push = () => { const f = fold(w); if (f) out.push({ w: f, from, to }); w = ''; from = -1; };
  chars.forEach((c, i) => {
    if (isSpace(c.u)) { if (w && glue) return; if (w) push(); return; }
    if (isHyphen(c.u) && w) { let j = i + 1, nl = false; while (j < chars.length && isSpace(chars[j].u)) { nl = true; j++; } if (nl || c.u === 2) { glue = true; to = i; return; } }
    glue = false;
    if (from < 0) from = i;
    to = i;
    if (!unknown(c.u)) w += String.fromCodePoint(c.u);
  });
  if (w) push();
  return out;
}

// Czy warstwa tekstu nadaje się do czytania? 'tekst' | 'obraz' | 'pusta'
export function quality(chars) {
  const t = toText(chars), letters = (t.match(/\p{L}/gu) || []).length, bad = (t.match(/\ufffd/g) || []).length;
  if (letters < 80) return 'skan';
  if (bad > letters * 0.03) return 'obraz';
  const common = (t.match(/(^|\s)(i|w|z|do|na|jest|oraz|nie|od|po|jak|to|o|a)(?=\s)/g) || []).length;
  const words = t.split(/\s+/).length, pl = (t.match(new RegExp(PL.source, 'g')) || []).length;
  if (letters > 250 && common > words * 0.06 && pl < letters * 0.025) return 'obraz';
  return 'tekst';
}

function near(a, b) {
  if (a === b) return 1;
  const n = a.length, m = b.length;
  if (n < 4 || m < 4 || Math.abs(n - m) > 2) return 0;
  let p = Array.from({ length: m + 1 }, (_, i) => i);
  for (let i = 1; i <= n; i++) { const c = [i]; for (let j = 1; j <= m; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  const r = 1 - p[m] / Math.max(n, m);
  return r >= 0.72 ? 0.7 : 0;
}

// Lokalne dopasowanie słów cytatu do słów strony. Słowa z polskimi znakami mogą brakować w warstwie tekstu.
export function match(words, quote) {
  const q = quote.split(/\s+/).map((raw) => ({ w: fold(raw), pl: PL.test(raw), len: raw.length })).filter((x) => x.w).slice(0, 60);
  const m = q.length, n = words.length;
  if (!m || !n) return null;
  const weight = (w) => Math.min(1, 0.25 + w.length / 6);
  const H = Array.from({ length: m + 1 }, () => new Float32Array(n + 1)), T = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1));
  let best = 0, bi = 0, bj = 0;
  for (let i = 1; i <= m; i++) {
    const wq = weight(q[i - 1].w), gq = q[i - 1].pl ? 0.1 : 0.9 * wq;
    for (let j = 1; j <= n; j++) {
      const s = near(q[i - 1].w, words[j - 1].w), d = H[i - 1][j - 1] + (s ? 2 * wq * s : -1.2), u = H[i - 1][j] - gq, l = H[i][j - 1] - 0.7;
      let v = 0, t = 0;
      if (d > v) { v = d; t = 1; } if (u > v) { v = u; t = 2; } if (l > v) { v = l; t = 3; }
      H[i][j] = v; T[i][j] = t;
      if (v > best) { best = v; bi = i; bj = j; }
    }
  }
  if (!best) return null;
  let i = bi, j = bj, first = null, last = null, hits = 0; const hit = new Set();
  while (i > 0 && j > 0 && T[i][j]) {
    const t = T[i][j];
    if (t === 1) { if (near(q[i - 1].w, words[j - 1].w)) { hits++; hit.add(i - 1); first = [i - 1, j - 1]; if (!last) last = [i - 1, j - 1]; } i--; j--; } else if (t === 2) i--; else j--;
  }
  if (!first) return null;
  let full = 0; q.forEach((x, k) => { if (!x.pl || hit.has(k)) full += 2 * weight(x.w); });
  const score = full ? best / full : 0;
  if (score < 0.6 || hits < Math.min(3, m)) return null;
  const size = (a, b) => q.slice(a, b).reduce((s, x) => s + x.len + 1, 0);
  return { from: words[first[1]].from, to: words[last[1]].to, score, before: size(0, first[0]), after: size(last[0] + 1, m) };
}

// Ciągłe zaznaczenie wiersz po wierszu, także tam, gdzie brakuje liter.
export function markRects(chars, lines, hit) {
  const use = lines.filter((l) => l.to >= hit.from && l.from <= hit.to);
  if (!use.length) return [];
  const out = use.map((l, k) => {
    let x0 = Infinity, x1 = -Infinity, n = 0;
    for (let i = Math.max(l.from, hit.from); i <= Math.min(l.to, hit.to); i++) { const c = chars[i]; if (c.x1 > c.x0 && c.y1 > c.y0) { x0 = Math.min(x0, c.x0); x1 = Math.max(x1, c.x1); n++; } }
    if (!n) return null;
    const near = lines.filter((o) => Math.abs(o.mid - l.mid) < 160 && Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) > 0.5 * Math.min(o.x1 - o.x0, l.x1 - l.x0));
    const lo = near.map((o) => o.x0).sort((a, b) => a - b), hi = near.map((o) => o.x1).sort((a, b) => a - b);
    const L = Math.min(l.x0, lo[Math.floor(lo.length * 0.25)]), R = Math.max(l.x1, hi[Math.floor(hi.length * 0.75)]), cw = (x1 - x0) / Math.max(1, n);
    if (k > 0) x0 = Math.min(x0, L); else if (hit.before) x0 = Math.max(L, x0 - cw * hit.before);
    if (k < use.length - 1) x1 = Math.max(x1, R); else if (hit.after) x1 = Math.min(R, x1 + cw * hit.after);
    return { x0, x1, y0: l.y0, y1: l.y1 };
  });
  return out.filter(Boolean);
}

// Numer wydrukowany na stronie: szukamy stałej różnicy między numerem w pliku a liczbą u góry lub u dołu strony.
export function findOffset(samples) {
  const votes = new Map(); let seen = 0;
  for (const s of samples) {
    if (!s.nums.length) continue;
    seen++;
    for (const d of new Set(s.nums.map((x) => s.n - x))) if (d >= -5 && d < 400) votes.set(d, (votes.get(d) || 0) + 1);
  }
  const [d, v] = [...votes].sort((a, b) => b[1] - a[1])[0] || [0, 0];
  return v >= 3 && v >= seen * 0.5 ? d : null;
}
