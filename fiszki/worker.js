// Czyta PDF po kawałku. Cała książka nigdy nie trafia do pamięci.
import { init } from './pdfium.js';

const BLOCK = 256 * 1024, MAX_BLOCKS = 48, CHUNK = 8 * 1024 * 1024;
const BOOK = 'ksiazka.pdf', META = 'ksiazka.json';
let P, book = null;

async function start() {
  if (P) return;
  const bin = await (await fetch(new URL('./pdfium.wasm', import.meta.url))).arrayBuffer();
  P = await init({ wasmBinary: bin });
  P.PDFiumExt_Init();
}

// źródło = { size, read(offset, length) -> Uint8Array, close() }
function fromFile(file) {
  const r = new FileReaderSync();
  return { size: file.size, read: (at, n) => new Uint8Array(r.readAsArrayBuffer(file.slice(at, at + n))), close() {} };
}
function fromHandle(h) {
  return { size: h.getSize(), read: (at, n) => { const b = new Uint8Array(n); const got = h.read(b, { at }); return got === n ? b : b.subarray(0, got); }, close: () => h.close() };
}
function cached(src) {
  const map = new Map();
  let bytes = 0;
  return {
    size: src.size, close: src.close, get bytes() { return bytes; },
    block(i) {
      let b = map.get(i);
      if (b) { map.delete(i); map.set(i, b); return b; }
      b = src.read(i * BLOCK, Math.min(BLOCK, src.size - i * BLOCK));
      bytes += b.length;
      map.set(i, b);
      if (map.size > MAX_BLOCKS) map.delete(map.keys().next().value);
      return b;
    }
  };
}

function closeBook() {
  if (!book) return;
  if (book.doc) P.FPDF_CloseDocument(book.doc);
  P.pdfium.removeFunction(book.fn);
  P.pdfium.wasmExports.free(book.access);
  book.src.close();
  book = null;
}

async function openBook(raw) {
  await start();
  closeBook();
  const m = P.pdfium, src = cached(raw);
  let readError = null;
  const fn = m.addFunction((_, pos, buf, size) => {
    try {
      pos >>>= 0; buf >>>= 0; size >>>= 0;
      let done = 0;
      while (done < size) {
        const at = pos + done, i = Math.floor(at / BLOCK), off = at - i * BLOCK, b = src.block(i);
        const n = Math.min(size - done, b.length - off);
        if (n <= 0) return 0;
        m.HEAPU8.set(b.subarray(off, off + n), buf + done);
        done += n;
      }
      return 1;
    } catch (e) { readError = e; return 0; }
  }, 'iiiii');
  const access = m.wasmExports.malloc(12);
  new DataView(m.HEAPU8.buffer).setUint32(access, src.size, true);
  new DataView(m.HEAPU8.buffer).setUint32(access + 4, fn, true);
  new DataView(m.HEAPU8.buffer).setUint32(access + 8, 0, true);
  book = { src, fn, access, doc: 0, error: () => readError };
  book.doc = P.FPDF_LoadCustomDocument(access, '');
  if (!book.doc) {
    const code = P.FPDF_GetLastError(), why = readError;
    closeBook();
    throw new Error(why ? 'Nie da się odczytać pliku: ' + why.message : code === 4 ? 'Książka jest zabezpieczona hasłem.' : 'To nie wygląda na poprawny PDF (kod ' + code + ').');
  }
  return { pages: P.FPDF_GetPageCount(book.doc) };
}

function render(n, width) {
  const m = P.pdfium, t0 = performance.now(), before = book.src.bytes;
  const page = P.FPDF_LoadPage(book.doc, n - 1);
  if (!page) throw new Error('Nie da się otworzyć strony ' + n + '.');
  const pw = P.FPDF_GetPageWidthF(page), ph = P.FPDF_GetPageHeightF(page);
  const scale = Math.min(width / pw, 4096 / ph), w = Math.round(pw * scale), h = Math.round(ph * scale), stride = w * 4;
  const buf = m.wasmExports.malloc(stride * h);
  const bmp = P.FPDFBitmap_CreateEx(w, h, 4, buf, stride);
  P.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xFFFFFFFF);
  P.FPDF_RenderPageBitmap(bmp, page, 0, 0, w, h, 0, 0x01 | 0x10);
  const px = new Uint8ClampedArray(m.HEAPU8.slice(buf, buf + stride * h).buffer);
  P.FPDFBitmap_Destroy(bmp);
  m.wasmExports.free(buf);

  const tp = P.FPDFText_LoadPage(page), count = P.FPDFText_CountChars(tp);
  let marks = [], sentence = '';
  if (count > 0) {
    const tb = m.wasmExports.malloc((count + 1) * 2);
    P.FPDFText_GetText(tp, 0, count, tb);
    const chars = new Uint16Array(m.HEAPU8.slice(tb, tb + count * 2).buffer);
    m.wasmExports.free(tb);
    const text = Array.from(chars, (c) => String.fromCharCode(c)).join('');
    // najdłuższe zdanie ze strony, żeby sprawdzić zaznaczanie
    const re = /[^.!?]{40,400}[.!?]/g;
    let best = null, x;
    while ((x = re.exec(text))) if (!best || x[0].length > best[0].length) best = x;
    if (best) {
      const lead = best[0].length - best[0].trimStart().length, from = best.index + lead, len = best[0].length - lead;
      sentence = best[0].trim().replace(/\s+/g, ' ');
      const k = P.FPDFText_CountRects(tp, from, len), r = m.wasmExports.malloc(32), pt = m.wasmExports.malloc(8);
      for (let i = 0; i < k; i++) {
        P.FPDFText_GetRect(tp, i, r, r + 8, r + 16, r + 24);
        const d = new DataView(m.HEAPU8.buffer, r, 32), L = d.getFloat64(0, true), T = d.getFloat64(8, true), R = d.getFloat64(16, true), B = d.getFloat64(24, true);
        const dev = (X, Y) => { P.FPDF_PageToDevice(page, 0, 0, w, h, 0, X, Y, pt, pt + 4); const q = new DataView(m.HEAPU8.buffer, pt, 8); return [q.getInt32(0, true), q.getInt32(4, true)]; };
        const a = dev(L, T), b = dev(R, B);
        marks.push([Math.min(a[0], b[0]) / w, Math.min(a[1], b[1]) / h, Math.abs(b[0] - a[0]) / w, Math.abs(b[1] - a[1]) / h]);
      }
      m.wasmExports.free(r); m.wasmExports.free(pt);
    }
  }
  P.FPDFText_ClosePage(tp);
  P.FPDF_ClosePage(page);
  const err = book.error();
  if (err) throw new Error('Odczyt pliku się przerwał: ' + err.message);
  return { n, w, h, px, chars: count, marks, sentence, ms: Math.round(performance.now() - t0), read: book.src.bytes - before, memory: m.HEAPU8.length };
}

const dir = () => navigator.storage.getDirectory();
async function writeMeta(o) {
  const h = await (await (await dir()).getFileHandle(META, { create: true })).createSyncAccessHandle();
  const b = new TextEncoder().encode(JSON.stringify(o));
  h.truncate(0); h.write(b, { at: 0 }); h.flush(); h.close();
}
async function saved() {
  try {
    const d = await dir(), meta = JSON.parse(await (await (await d.getFileHandle(META)).getFile()).text());
    const size = (await (await d.getFileHandle(BOOK)).getFile()).size;
    return size === meta.size ? meta : null;
  } catch { return null; }
}
async function save(file) {
  const d = await dir(), t0 = performance.now();
  await d.removeEntry(META).catch(() => {});
  const h = await (await d.getFileHandle(BOOK, { create: true })).createSyncAccessHandle();
  let at = 0;
  try {
    h.truncate(0);
    while (at < file.size) {
      let buf, tries = 0;
      for (;;) {
        try { buf = new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer()); break; }
        catch (e) { if (++tries > 3) throw new Error('Kopiowanie przerwało się po ' + Math.round((performance.now() - t0) / 1000) + ' s: ' + e.message); await new Promise((r) => setTimeout(r, 400)); }
      }
      let off = 0;
      while (off < buf.length) {
        const n = h.write(buf.subarray(off), { at: at + off });
        if (!n) throw new Error('Na iPadzie zabrakło miejsca.');
        off += n;
      }
      at += buf.length;
      postMessage({ type: 'progress', at, size: file.size });
    }
    h.flush();
  } finally { h.close(); }
  const meta = { name: file.name, size: file.size };
  await writeMeta(meta);
  return { ...meta, ms: Math.round(performance.now() - t0) };
}

const jobs = {
  saved,
  openFile: ({ file }) => openBook(fromFile(file)),
  openSaved: async () => { closeBookSafe(); return openBook(fromHandle(await (await (await dir()).getFileHandle(BOOK)).createSyncAccessHandle())); },
  render: ({ n, width }) => render(n, width),
  save: ({ file }) => save(file),
  remove: async () => { closeBookSafe(); const d = await dir(); await d.removeEntry(META).catch(() => {}); await d.removeEntry(BOOK).catch(() => {}); return true; }
};
function closeBookSafe() { if (P) closeBook(); }

onmessage = async ({ data }) => {
  try {
    const out = await jobs[data.job](data);
    postMessage({ id: data.id, out }, out && out.px ? [out.px.buffer] : []);
  } catch (e) { postMessage({ id: data.id, error: e.message || String(e) }); }
};
