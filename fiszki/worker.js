// Czyta PDF po kawałku. Cała książka nigdy nie trafia do pamięci.
import { init } from './pdfium.js';
import { toLines, toText, toWords, quality, match, markRects, findOffset } from './text.js';

const BLOCK = 256 * 1024, MAX_BLOCKS = 48, CHUNK = 8 * 1024 * 1024;
let P, book = null;

async function start() {
  if (P) return;
  const r = await fetch(new URL('./pdfium.wasm', import.meta.url));
  if (!r.ok) throw new Error('Nie udało się wczytać czytnika PDF. Sprawdź internet i spróbuj ponownie.');
  P = await init({ wasmBinary: await r.arrayBuffer() });
  P.PDFiumExt_Init();
}
const dir = () => navigator.storage.getDirectory();
const nameOf = (id) => 'ksiazka-' + id + '.pdf';

async function source(id) {
  const fh = await (await dir()).getFileHandle(nameOf(id)).catch(() => { throw new Error('BRAK_PLIKU'); });
  try {
    const h = await fh.createSyncAccessHandle();
    return { size: h.getSize(), read: (at, n) => { const b = new Uint8Array(n), got = h.read(b, { at }); return got === n ? b : b.subarray(0, got); }, close: () => h.close() };
  } catch {
    const f = await fh.getFile(), r = new FileReaderSync();
    return { size: f.size, read: (at, n) => new Uint8Array(r.readAsArrayBuffer(f.slice(at, at + n))), close() {} };
  }
}
function cached(src) {
  const map = new Map();
  return { size: src.size, close: src.close, block(i) {
    let b = map.get(i);
    if (b) { map.delete(i); map.set(i, b); return b; }
    b = src.read(i * BLOCK, Math.min(BLOCK, src.size - i * BLOCK));
    map.set(i, b);
    if (map.size > MAX_BLOCKS) map.delete(map.keys().next().value);
    return b;
  } };
}
function closeBook() {
  if (!book) return;
  if (book.doc) P.FPDF_CloseDocument(book.doc);
  P.pdfium.removeFunction(book.fn);
  P.pdfium.wasmExports.free(book.access);
  book.src.close();
  book = null;
}
async function need(id) {
  await start();
  if (book && book.id === id) return;
  closeBook();
  const m = P.pdfium, src = cached(await source(id));
  let bad = null;
  const fn = m.addFunction((_, pos, buf, size) => {
    try {
      pos >>>= 0; buf >>>= 0; size >>>= 0;
      let done = 0;
      while (done < size) {
        const at = pos + done, i = Math.floor(at / BLOCK), off = at - i * BLOCK, b = src.block(i), n = Math.min(size - done, b.length - off);
        if (n <= 0) return 0;
        m.HEAPU8.set(b.subarray(off, off + n), buf + done);
        done += n;
      }
      return 1;
    } catch (e) { bad = e; return 0; }
  }, 'iiiii');
  const access = m.wasmExports.malloc(12), v = new DataView(m.HEAPU8.buffer);
  v.setUint32(access, src.size, true); v.setUint32(access + 4, fn, true); v.setUint32(access + 8, 0, true);
  book = { id, src, fn, access, doc: 0, texts: new Map() };
  book.doc = P.FPDF_LoadCustomDocument(access, '');
  if (!book.doc) {
    const code = P.FPDF_GetLastError(); closeBook();
    throw new Error(bad ? 'Nie da się odczytać pliku: ' + bad.message : code === 4 ? 'Ten PDF jest zabezpieczony hasłem.' : 'To nie wygląda na poprawny PDF.');
  }
  book.pages = P.FPDF_GetPageCount(book.doc);
}
function withPage(n, fn) {
  const page = P.FPDF_LoadPage(book.doc, n - 1);
  if (!page) throw new Error('Nie da się otworzyć tej strony.');
  try { return fn(page); } finally { P.FPDF_ClosePage(page); }
}
function readChars(n) {
  if (book.texts.has(n)) return book.texts.get(n);
  const out = withPage(n, (page) => {
    const m = P.pdfium, tp = P.FPDFText_LoadPage(page);
    if (!tp) return { chars: [], lines: [], box: [] };
    const count = Math.max(0, P.FPDFText_CountChars(tp)), b = m.wasmExports.malloc(32), pt = m.wasmExports.malloc(8), chars = new Array(count), S = 20000;
    const conv = (x, y) => { P.FPDF_PageToDevice(page, 0, 0, S, S, 0, x, y, pt, pt + 4); const d = new DataView(m.HEAPU8.buffer, pt, 8); return [d.getInt32(0, true) / S, d.getInt32(4, true) / S]; };
    const w = P.FPDF_GetPageWidthF(page), h = P.FPDF_GetPageHeightF(page), o = conv(0, 0), ex = conv(1000, 0), ey = conv(0, 1000);
    const at = (x, y) => [(o[0] + (ex[0] - o[0]) * x / 1000 + (ey[0] - o[0]) * y / 1000) * w, (o[1] + (ex[1] - o[1]) * x / 1000 + (ey[1] - o[1]) * y / 1000) * h];
    for (let i = 0; i < count; i++) {
      const u = P.FPDFText_GetUnicode(tp, i) >>> 0, ok = P.FPDFText_GetCharBox(tp, i, b, b + 8, b + 16, b + 24);
      const d = new DataView(m.HEAPU8.buffer, b, 32);
      if (!ok) { chars[i] = { u, x0: 0, x1: 0, y0: 0, y1: 0 }; continue; }
      const p = at(d.getFloat64(0, true), d.getFloat64(24, true)), q = at(d.getFloat64(8, true), d.getFloat64(16, true));
      chars[i] = { u, x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) };
    }
    m.wasmExports.free(b); m.wasmExports.free(pt); P.FPDFText_ClosePage(tp);
    return { chars, lines: toLines(chars), w, h };
  });
  book.texts.set(n, out);
  if (book.texts.size > 24) book.texts.delete(book.texts.keys().next().value);
  return out;
}
function paint(n, width) {
  return withPage(n, (page) => {
    const m = P.pdfium, pw = P.FPDF_GetPageWidthF(page), ph = P.FPDF_GetPageHeightF(page), s = Math.min(width / pw, 4096 / ph);
    const w = Math.max(1, Math.round(pw * s)), h = Math.max(1, Math.round(ph * s)), stride = w * 4, buf = m.wasmExports.malloc(stride * h);
    const bmp = P.FPDFBitmap_CreateEx(w, h, 4, buf, stride);
    P.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xFFFFFFFF);
    P.FPDF_RenderPageBitmap(bmp, page, 0, 0, w, h, 0, 0x01 | 0x10);
    const px = new Uint8ClampedArray(m.HEAPU8.slice(buf, buf + stride * h).buffer);
    P.FPDFBitmap_Destroy(bmp); m.wasmExports.free(buf);
    return { w, h, px };
  });
}
function marksFor(n, quote) {
  if (!quote) return [];
  const t = readChars(n), hit = match(toWords(t.chars), quote);
  return hit ? markRects(t.chars, t.lines, hit).map((r) => [r.x0 / t.w, r.y0 / t.h, (r.x1 - r.x0) / t.w, (r.y1 - r.y0) / t.h]) : [];
}
async function jpeg(n, width) {
  const p = paint(n, width), c = new OffscreenCanvas(p.w, p.h);
  c.getContext('2d').putImageData(new ImageData(p.px, p.w, p.h), 0, 0);
  const b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  return new FileReaderSync().readAsDataURL(b).split(',')[1];
}

const jobs = {
  async add({ file, id }) {
    const d = await dir(), h = await (await d.getFileHandle(nameOf(id), { create: true })).createSyncAccessHandle();
    let at = 0;
    try {
      h.truncate(0);
      while (at < file.size) {
        let buf, tries = 0;
        for (;;) {
          try { buf = new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer()); break; }
          catch (e) { if (++tries > 3) throw new Error('Zapisywanie się przerwało. Otwórz książkę raz w aplikacji Pliki i dodaj ją ponownie.'); await new Promise((r) => setTimeout(r, 400)); }
        }
        let off = 0;
        while (off < buf.length) {
          let n = 0; try { n = h.write(buf.subarray(off), { at: at + off }); } catch { n = 0; }
          if (!n) throw new Error('Na iPadzie zabrakło miejsca na tę książkę.');
          off += n;
        }
        at += buf.length;
        postMessage({ type: 'progress', id, at, size: file.size });
      }
      h.flush();
    } catch (e) { h.close(); await d.removeEntry(nameOf(id)).catch(() => {}); throw e; }
    h.close();
    try { await need(id); } catch (e) { await d.removeEntry(nameOf(id)).catch(() => {}); throw e; }
    return { pages: book.pages, offset: offsetOf() };
  },
  async remove({ id }) { if (book && book.id === id) closeBook(); await (await dir()).removeEntry(nameOf(id)).catch(() => {}); return true; },
  async files() {
    const out = []; for await (const [name, h] of (await dir()).entries()) if (h.kind === 'file') out.push({ name, size: await h.getFile().then((f) => f.size).catch(() => 0) });
    return out;
  },
  async dropTest() { const d = await dir(); await d.removeEntry('ksiazka.pdf').catch(() => {}); await d.removeEntry('ksiazka.json').catch(() => {}); return true; },
  async render({ id, n, width, quote }) { await need(id); const p = paint(n, width); return { ...p, n, pages: book.pages, marks: marksFor(n, quote), kind: quote ? quality(readChars(n).chars) : '' }; },
  async pages({ id, list }) {
    await need(id);
    const out = [];
    for (const n of list) {
      const t = readChars(n), kind = quality(t.chars);
      out.push(kind === 'tekst' ? { n, kind, text: toText(t.chars).slice(0, 20000) } : { n, kind, jpeg: await jpeg(n, 1500) });
    }
    return out;
  },
  async check({ id, items, list }) {
    await need(id);
    const words = new Map(list.map((n) => [n, toWords(readChars(n).chars)])), scan = new Map(list.map((n) => [n, quality(readChars(n).chars) === 'skan']));
    return items.map((it) => {
      const page = list.includes(it.page) ? it.page : list[0];
      if (match(words.get(page), it.quote)) return { page, st: 'ok' };
      for (const n of list) if (n !== page && match(words.get(n), it.quote)) return { page: n, st: 'ok' };
      return { page, st: scan.get(page) ? 'skan' : 'brak' };
    });
  }
};
function offsetOf() {
  const n = book.pages, samples = [];
  for (let k = 0; k < 16; k++) {
    const p = Math.min(n, Math.max(1, Math.round(n * (0.06 + 0.88 * k / 15))));
    if (samples.some((s) => s.n === p)) continue;
    const t = readChars(p), nums = [];
    for (const l of t.lines) if (l.y1 < t.h * 0.11 || l.y0 > t.h * 0.89) for (const x of toText(t.chars.slice(l.from, l.to + 1)).match(/\d{1,4}/g) || []) nums.push(Number(x));
    samples.push({ n: p, nums });
  }
  return findOffset(samples) || 0;
}

let chain = Promise.resolve();
onmessage = ({ data }) => {
  const run = async () => {
    try { const out = await jobs[data.job](data); postMessage({ id: data.id0, out }, out && out.px ? [out.px.buffer] : []); }
    catch (e) { postMessage({ id: data.id0, error: e.message || String(e) }); }
  };
  chain = chain.then(run);
};
