import * as S from './store.js';
import { makeCards, checkKey, AiError } from './ai.js';

/* ---------- drobne narzędzia ---------- */
const $ = (s, r = document) => r.querySelector(s);
const root = $('#app');
function h(tag, props, ...kids) {
  const svg = ['svg', 'path', 'g'].includes(tag), e = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') e.value = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pl = (n, one, few, many) => { const d = n % 10, t = n % 100; return n + ' ' + (n === 1 ? one : d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many); };
const cardsN = (n) => pl(n, 'fiszka', 'fiszki', 'fiszek');
const gb = (b) => b >= 1e9 ? (b / 1e9).toFixed(2).replace('.', ',') + ' GB' : Math.max(0.1, b / 1e6).toFixed(b < 1e7 ? 1 : 0).replace('.', ',') + ' MB';
const icon = (d, size = 24, w = 3.5) => h('svg', { width: size, height: size, viewBox: '0 0 26 26', 'aria-hidden': 'true' }, h('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': w }));
const I = { back: 'M17 2 6 13l11 11', next: 'm9 2 11 11L9 24', plus: 'M13 2v22M2 13h22', minus: 'M2 13h22', x: 'm4 4 18 18M22 4 4 22', undo: 'M10 4 4 10l6 6M4 10h11a6 6 0 0 1 0 12h-5', zoom: 'M11 2a9 9 0 1 0 0 18 9 9 0 0 0 0-18M18 18l7 7M7 11h8M11 7v8', cut: 'M3 9V3h6M17 3h6v6M23 17v6h-6M9 23H3v-6' };
const dots = () => h('svg', { width: 26, height: 26, viewBox: '0 0 26 26', 'aria-hidden': 'true' }, h('path', { d: 'M2 11h5v5H2zM10.500 11h5v5h-5zM19 11h5v5h-5z', fill: 'currentColor' }));
const STAR = 'M64 4 L80 41 L120 46 L90 73 L99 114 L62 93 L27 116 L35 74 L4 48 L45 42 Z';
const SHAPES = {
  heart: ['M14 44 L34 24 L60 36 L86 22 L106 42 L102 72 L62 108 L22 76 Z', 'M12 57 L43 57 L51 38 L64 74 L70 57 L108 57 L107 65 L75 65 L64 94 L51 58 L48 65 L14 65 Z'],
  hex: ['M30 26 L70 14 L100 40 L92 82 L50 98 L18 66 Z', 'M46 44 L68 38 L79 51 L73 68 L53 73 L40 60 Z'],
  shield: ['M60 12 L102 26 L96 72 L60 108 L24 72 L18 26 Z', 'M54 36 L66 35 L67 51 L83 51 L83 63 L67 64 L66 80 L54 80 L53 64 L37 63 L37 52 L54 51 Z'],
  cell: ['M24 40 L52 16 L88 24 L106 56 L90 94 L50 104 L18 78 Z', 'M44 44 L58 40 L62 54 L48 60 Z M70 62 L86 60 L84 76 L70 78 Z M42 72 L54 72 L52 84 L42 82 Z'],
  page: ['M28 16 L88 12 L94 102 L32 108 Z', 'M42 36 L80 33 L80 40 L43 43 Z M43 56 L81 53 L81 60 L44 63 Z']
};
const TINT = { rose: ['#EFE0E3', '#C4929A'], blue: ['#DAE4EE', '#7F9DBE'], sage: ['#DDE8E2', '#88AC9A'], lilac: ['#E3E1EE', '#9D97C0'], teal: ['#D8E6E8', '#7BA7AE'] };
const shapeFor = (name) => { const n = name.toLowerCase(); return /fizjo|anat|kardio|serc/.test(n) ? 'heart' : /chem|farma|lek/.test(n) ? 'hex' : /immun|patol|praw|etyk/.test(n) ? 'shield' : /mikro|histo|bio|gene|cyto|emb/.test(n) ? 'cell' : 'page'; };

let toastT;
function toast(text, undo) {
  clearTimeout(toastT);
  const box = $('#toast');
  box.replaceChildren(h('div', { class: 'tt' }, h('span', null, text), undo && h('button', { onclick: () => { box.replaceChildren(); undo(); } }, 'Cofnij')));
  toastT = setTimeout(() => box.replaceChildren(), undo ? 9000 : 4500);
}
function dialog(build) {
  const d = h('dialog'), close = () => { d.close(); };
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  d.append(h('div', { class: 'dlg' }, build(close)));
  document.body.append(d); d.showModal();
  return close;
}
function ask(title, text, yes, fn) {
  dialog((close) => [h('h2', { class: 'h2' }, title), text && h('p', null, text), h('div', { class: 'row' }, h('button', { class: 'btn main', onclick: () => { close(); fn(); } }, yes), h('button', { class: 'btn quiet', onclick: close }, 'Anuluj'))]);
}
function askText(title, value, fn, label = 'Nazwa') {
  dialog((close) => {
    const i = h('input', { class: 'field', value, 'aria-label': label, maxlength: 120 });
    const ok = () => { const v = i.value.trim(); if (!v) return i.focus(); close(); fn(v); };
    setTimeout(() => { i.focus(); i.select(); }, 60);
    return [h('h2', { class: 'h2' }, title), h('form', { onsubmit: (e) => { e.preventDefault(); ok(); } }, i), h('div', { class: 'row' }, h('button', { class: 'btn main', onclick: ok }, 'Zapisz'), h('button', { class: 'btn quiet', onclick: close }, 'Anuluj'))];
  });
}

/* ---------- czytnik książek ---------- */
const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), wait = new Map();
let wid = 0, onProgress = null;
const call = (job, data = {}) => new Promise((ok, no) => { wait.set(++wid, { ok, no }); w.postMessage({ ...data, job, id0: wid }); });
w.onmessage = ({ data }) => { if (data.type === 'progress') return onProgress?.(data); const q = wait.get(data.id); wait.delete(data.id); if (q) data.error ? q.no(new Error(data.error)) : q.ok(data.out); };
w.onerror = () => { for (const q of wait.values()) q.no(new Error('Czytnik PDF się zatrzymał. Zamknij aplikację i otwórz ją ponownie.')); wait.clear(); };
const nice = (e) => e.message === 'BRAK_PLIKU' ? 'Tej książki nie ma już na tym iPadzie. Dodaj PDF ponownie, a fiszki połączą się z nią same.' : e.message;
let lock = null;
const awake = async (on) => { try { if (on) lock = await navigator.wakeLock.request('screen'); else { await lock?.release(); lock = null; } } catch {} };

/* ---------- dane ---------- */
let M, cards = new Map(), aiKey = '';
const save = () => S.putMeta(M).catch(() => toast('Nie udało się zapisać. Sprawdź wolne miejsce na iPadzie.'));
const saveCards = (l) => { l.forEach((c) => cards.set(c.id, c)); return S.putCards(l).catch(() => toast('Nie udało się zapisać fiszki. Sprawdź wolne miejsce na iPadzie.')); };
const list = (f) => [...cards.values()].filter(f);
const subj = (id) => M.subjects.find((x) => x.id === id), deck = (id) => M.decks.find((x) => x.id === id), bookOf = (id) => M.books.find((x) => x.id === id);
const queueFor = (scope, id, extra) => {
  const d = S.today();
  if (scope === 'talia') return S.pick(list((c) => c.deck === id), d, true);
  const ids = scope === 'przedmiot' ? [id] : M.subjects.map((x) => x.id);
  return ids.flatMap((s) => S.pick(list((c) => c.subj === s), d, extra));
};
const num = (b, n) => n - (b.offset || 0);
const label = (b, n) => num(b, n) >= 1 ? 'strona ' + num(b, n) : 'wstęp, ' + n + '. strona pliku';
const imgs = new Map();
async function imgUrl(id) { if (!imgs.has(id)) { const b = await S.getImg(id); if (!b) return ''; imgs.set(id, URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))); } return imgs.get(id); }

/* ---------- ekrany ---------- */
const go = (p) => { location.hash = p; };
let editing = false, leave = null;
const views = { '': home, przedmiot: subjectView, nowe: newView, nauka: studyView, talia: deckView, ksiazka: readerView, ustawienia: settingsView };
function show() {
  leave?.(); leave = null;
  const [v, ...a] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/');
  (views[v] || home)(...a);
  window.scrollTo(0, 0);
}
const back = (to, text) => h('a', { class: 'back', href: '#/' + to }, icon(I.back), text);

function installNote() {
  const ios = /iPad|iPhone/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  if (!ios || navigator.standalone || M.books.length) return null;
  return h('div', { class: 'note' }, h('b', null, 'Zanim dodasz książki'), h('p', null, 'Dodaj aplikację do ekranu początkowego i używaj jej stamtąd. Kliknij w Safari przycisk Udostępnij, potem "Do ekranu początkowego". Dzięki temu iPad nie usunie Twoich książek i fiszek.'));
}

function home() {
  if (!M.years.some((y) => y.id === M.year)) M.year = M.years[0].id;
  const mine = M.subjects.filter((s) => s.year === M.year), total = queueFor('wszystko').length, back0 = () => { const snap = JSON.stringify(M); return () => { M = JSON.parse(snap); save(); show(); }; };
  const yname = M.years.find((y) => y.id === M.year).name;
  const addSubject = () => askText('Nowy przedmiot', '', (name) => {
    const t = Object.keys(TINT), s = { id: uid(), year: M.year, name, shape: shapeFor(name), tint: t[M.subjects.length % t.length] };
    M.subjects.push(s); save(); show();
  });
  const tile = (s) => {
    const [bg, c] = TINT[s.tint], n = queueFor('przedmiot', s.id).length;
    if (!editing) return h('a', { class: 'tile', href: '#/przedmiot/' + s.id, style: { background: bg } },
      h('svg', { width: 112, height: 112, viewBox: '0 0 120 120', 'aria-hidden': 'true' }, h('path', { d: SHAPES[s.shape][0], fill: c }), h('path', { d: SHAPES[s.shape][1], fill: bg })),
      h('span', null, h('span', { class: 'name' }, s.name), n ? n + ' na dziś' : list((x) => x.subj === s.id).length ? 'Nic na dziś' : 'Bez fiszek'));
    return h('div', { class: 'tile', style: { background: bg } },
      h('input', { class: 'field', value: s.name, 'aria-label': 'Nazwa przedmiotu', maxlength: 80, onchange: (e) => { const v = e.target.value.trim(); if (v) { s.name = v; s.shape = shapeFor(v); save(); } else e.target.value = s.name; } }),
      h('div', null, 'Przenieś do', h('div', { class: 'moves' }, M.years.map((y) => h('button', { 'aria-pressed': String(y.id === s.year), onclick: () => { if (y.id === s.year) return; const u = back0(); s.year = y.id; save(); show(); toast(s.name + ': przeniesiono do ' + y.name, u); } }, y.name)))),
      h('button', { class: 'link', style: { textAlign: 'left' }, onclick: () => removeSubject(s) }, 'Usuń'));
  };
  root.replaceChildren(h('main', { class: 'page home' },
    h('div', { class: 'side' },
      h('div', null, h('h1', { class: 'h1' }, 'Fiszki'),
        h('div', { class: 'years' },
          M.years.map((y) => h('button', { class: 'year', 'aria-pressed': String(y.id === M.year), onclick: () => { M.year = y.id; save(); show(); } }, y.name)),
          h('button', { class: 'add', onclick: () => { const u = back0(), y = { id: uid(), name: 'Rok ' + (M.years.length + 1) }; M.years.push(y); M.year = y.id; save(); show(); toast('Dodano: ' + y.name, u); } }, icon(I.plus, 18, 3), 'Dodaj rok'))),
      h('div', { class: 'go' },
        h('p', { style: { fontSize: '21px' } }, total ? 'Na dziś: ' + cardsN(total) : cards.size ? 'Na dziś wszystko zrobione' : 'Nie masz jeszcze fiszek'),
        h('button', { class: 'btn main', disabled: !total, onclick: () => go('nauka/wszystko') }, 'Zacznij naukę'),
        h('a', { class: 'btn quiet', href: '#/ustawienia' }, 'Ustawienia i kopia'))),
    h('div', { class: 'wide' },
      h('div', { class: 'top' },
        editing ? h('input', { class: 'field', style: { maxWidth: '320px', fontSize: '26px', fontWeight: 700 }, value: yname, 'aria-label': 'Nazwa roku', maxlength: 40, onchange: (e) => { const v = e.target.value.trim(); if (v) { M.years.find((y) => y.id === M.year).name = v; save(); show(); } } }) : h('h2', { class: 'h2' }, yname),
        h('div', { class: 'row' },
          editing && !mine.length && M.years.length > 1 && h('button', { class: 'btn', onclick: () => { const u = back0(); M.years = M.years.filter((y) => y.id !== M.year); save(); show(); toast('Usunięto: ' + yname, u); } }, 'Usuń ten rok'),
          (mine.length > 0 || editing || M.years.length > 1) && h('button', { class: 'btn', onclick: () => { editing = !editing; show(); } }, editing ? 'Gotowe' : 'Edytuj'))),
      installNote(),
      h('div', { class: 'grid' }, mine.map(tile), h('button', { class: 'tile new', onclick: addSubject }, icon(I.plus, 42, 2.4), mine.length ? 'Dodaj przedmiot' : 'Dodaj pierwszy przedmiot')))));
}
function removeSubject(s) {
  const c = list((x) => x.subj === s.id), b = M.books.filter((x) => x.subj === s.id);
  const run = () => {
    const snap = JSON.stringify(M), undo = () => { M = JSON.parse(snap); save(); saveCards(c); show(); };
    M.subjects = M.subjects.filter((x) => x.id !== s.id); M.decks = M.decks.filter((x) => x.subj !== s.id); M.books = M.books.filter((x) => x.subj !== s.id);
    c.forEach((x) => cards.delete(x.id)); S.delCards(c.map((x) => x.id)); save(); show();
    toast('Usunięto: ' + s.name, undo); dropFiles(b);
  };
  if (!c.length && !b.length) return run();
  ask('Usunąć ' + s.name + '?', 'Zniknie też: ' + [b.length && pl(b.length, 'książka', 'książki', 'książek'), c.length && cardsN(c.length)].filter(Boolean).join(' i ') + '. Oryginały książek w Plikach zostają.', 'Usuń', run);
}
// Plik znika dopiero po czasie na "Cofnij".
const dropFiles = (books) => setTimeout(() => books.forEach((b) => { if (!bookOf(b.id)) call('remove', { id: b.id }).catch(() => {}); }), 11000);

function subjectView(id) {
  const s = subj(id); if (!s) return go('');
  const books = M.books.filter((b) => b.subj === id), decks = M.decks.filter((d) => d.subj === id), due = queueFor('przedmiot', id).length, d0 = S.today();
  const status = h('div', { hidden: true, class: 'note' }), file = h('input', { type: 'file', accept: 'application/pdf,.pdf' });
  file.onchange = () => file.files[0] && addBook(id, file.files[0], status);
  const bookMenu = (b) => dialog((close) => [
    h('h2', { class: 'h2' }, b.name), h('p', null, gb(b.size) + ', ' + pl(b.pages, 'strona', 'strony', 'stron')),
    h('div', { class: 'row' },
      h('button', { class: 'btn tint', onclick: () => { close(); askText('Nazwa książki', b.name, (v) => { b.name = v; save(); show(); }); } }, 'Zmień nazwę'),
      h('button', { class: 'btn tint', onclick: () => { close(); fixNumber(b); } }, 'Popraw numery stron'),
      h('button', { class: 'btn', onclick: () => { close(); const n = list((c) => c.book === b.id).length; ask('Usunąć książkę?', n ? 'Fiszki zostaną, ale gwiazdka nie otworzy już książki. Oryginał w Plikach zostaje.' : 'Oryginał w Plikach zostaje.', 'Usuń', () => { const i = M.books.indexOf(b); M.books.splice(i, 1); save(); show(); toast('Usunięto: ' + b.name, () => { M.books.splice(i, 0, b); save(); show(); }); dropFiles([b]); }); } }, 'Usuń'),
      h('button', { class: 'btn quiet', onclick: close }, 'Zamknij'))]);
  const deckMenu = (d) => dialog((close) => [
    h('h2', { class: 'h2' }, d.name),
    h('div', { class: 'row' },
      h('button', { class: 'btn tint', onclick: () => { close(); askText('Nazwa talii', d.name, (v) => { d.name = v; save(); show(); }); } }, 'Zmień nazwę'),
      h('button', { class: 'btn', onclick: () => { close(); const c = list((x) => x.deck === d.id), i = M.decks.indexOf(d); M.decks.splice(i, 1); c.forEach((x) => cards.delete(x.id)); S.delCards(c.map((x) => x.id)); save(); show(); toast('Usunięto: ' + d.name, () => { M.decks.splice(i, 0, d); save(); saveCards(c); show(); }); } }, 'Usuń talię'),
      h('button', { class: 'btn quiet', onclick: close }, 'Zamknij'))]);
  root.replaceChildren(h('main', { class: 'page' },
    h('div', { class: 'top' }, back('', 'Przedmioty')),
    h('div', { class: 'top' }, h('h1', { class: 'h1' }, s.name),
      h('div', { class: 'row' },
        h('button', { class: 'btn main', disabled: !due, onclick: () => go('nauka/przedmiot/' + id) }, due ? 'Zacznij naukę, ' + cardsN(due) : decks.length ? 'Na dziś zrobione' : 'Zacznij naukę'),
        h('button', { class: 'btn', style: { minHeight: '68px' }, disabled: !books.length, onclick: () => go('nowe/' + id) }, 'Zrób nowe fiszki'))),
    h('div', { class: 'two' },
      h('section', null, h('h2', { class: 'h2' }, 'Fiszki'),
        h('div', { class: 'list' }, decks.map((d) => {
          const c = list((x) => x.deck === d.id), n = c.filter((x) => x.first != null && x.due <= d0).length, fresh = c.filter((x) => x.first == null).length;
          return h('div', { class: 'item' }, h('a', { class: 't', href: '#/talia/' + d.id }, h('b', null, d.name), [cardsN(c.length), n && n + ' do powtórki', fresh && pl(fresh, 'nowa', 'nowe', 'nowych')].filter(Boolean).join(', ')),
            h('button', { class: 'dots', 'aria-label': 'Zmień talię ' + d.name, onclick: () => deckMenu(d) }, dots()));
        }), !decks.length && h('p', null, books.length ? 'Kliknij "Zrób nowe fiszki" i wybierz strony z książki.' : 'Najpierw dodaj książkę. Potem zrobisz z niej fiszki.'))),
      h('section', null, h('h2', { class: 'h2' }, 'Pliki'),
        h('div', { class: 'list' }, books.map((b) => h('div', { class: 'item' }, h('a', { class: 't', href: '#/ksiazka/' + b.id + '/' + (b.at || 1) }, h('b', null, b.name), gb(b.size) + ', ' + pl(b.pages, 'strona', 'strony', 'stron')), h('button', { class: 'dots', 'aria-label': 'Zmień książkę ' + b.name, onclick: () => bookMenu(b) }, dots()))),
          status, h('label', { class: 'btn pick' }, icon(I.plus, 20, 3), 'Dodaj PDF', file),
          !books.length && h('p', null, 'Jeśli książka jest w iCloud, otwórz ją raz w aplikacji Pliki, żeby się pobrała.'))))));
}
async function addBook(sid, file, status) {
  const same = M.books.find((b) => b.subj === sid && b.size === file.size && b.lost), id = same ? same.id : uid();
  const t = h('b', null, 'Zapisuję książkę na iPadzie'), i = h('i');
  status.replaceChildren(t, h('div', { class: 'bar' }, i), h('p', null, 'Nie zamykaj aplikacji.')); status.hidden = false;
  onProgress = (p) => { i.style.width = (p.at / p.size * 100).toFixed(1) + '%'; t.textContent = 'Zapisuję książkę: ' + Math.floor(p.at / p.size * 100) + '%'; };
  awake(true); try { navigator.storage.persist?.(); } catch {}
  try {
    const r = await call('add', { file, id });
    if (same) { delete same.lost; same.pages = r.pages; }
    else M.books.push({ id, subj: sid, name: file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').slice(0, 100) || 'Książka', size: file.size, pages: r.pages, offset: r.offset });
    save(); toast('Książka jest gotowa'); if (location.hash.includes(sid)) show();
  } catch (e) { status.replaceChildren(h('b', null, 'Nie udało się dodać książki'), h('p', null, nice(e))); }
  onProgress = null; awake(false);
}
function fixNumber(b, n) {
  const at = n || Math.min(b.pages, 50);
  askText('Jaki numer jest wydrukowany na ' + at + '. stronie pliku?', String(num(b, at)), (v) => { const x = parseInt(v, 10); if (!Number.isFinite(x)) return toast('Wpisz samą liczbę'); const old = b.offset; b.offset = at - x; save(); show(); toast('Numery stron poprawione', () => { b.offset = old; save(); show(); }); }, 'Numer strony');
}

/* ---------- strona książki na ekranie ---------- */
function bookPane(onCut) {
  const canvas = h('canvas'), sheet = h('div', { class: 'sheet' }, canvas), scroll = h('div', { class: 'scroll' }, sheet), msg = h('p', { class: 'msg', hidden: true }), foot = h('div', { class: 'cutbar', hidden: true });
  let b, n, quote, token = 0, marks = [];
  const wait = (text) => { msg.textContent = text; msg.hidden = !text; };
  const draw = async (focus) => {
    const t = ++token, k = sheet.classList.contains('big') ? 1.9 : 1;
    try {
      const r = await call('render', { id: b.id, n, quote, width: Math.min(2400, Math.round(Math.max(300, scroll.clientWidth) * k * Math.min(2, devicePixelRatio || 1))) });
      if (t !== token) return;
      canvas.width = r.w; canvas.height = r.h; canvas.getContext('2d').putImageData(new ImageData(r.px, r.w, r.h), 0, 0);
      sheet.querySelectorAll('b').forEach((x) => x.remove()); marks = r.marks;
      for (const [x, y, a, c] of marks) sheet.append(h('b', { style: { left: x * 100 + '%', top: y * 100 + '%', width: a * 100 + '%', height: c * 100 + '%' } }));
      wait(quote && !marks.length ? (r.kind === 'skan' ? 'Ta strona to skan, więc zdanie nie jest zaznaczone.' : 'Nie udało się zaznaczyć dokładnego zdania. Odpowiedź powinna być na tej stronie.') : '');
      if (focus) { scroll.scrollTop = marks.length ? Math.max(0, marks[0][1] * sheet.clientHeight - scroll.clientHeight * 0.3) : 0; if (marks.length) scroll.scrollLeft = Math.max(0, marks[0][0] * sheet.clientWidth - 20); }
    } catch (e) { if (t === token) { wait(nice(e)); if (e.message === 'BRAK_PLIKU' && !b.lost) { b.lost = true; save(); } } }
  };
  const endCut = () => { sheet.querySelector('.cut')?.remove(); foot.hidden = true; };
  const cut = () => {
    endCut(); wait('');
    const box = h('i', { hidden: true }), layer = h('div', { class: 'cut' }, box); let a = null, r = null;
    const pos = (e) => { const q = layer.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - q.left) / q.width)), Math.min(1, Math.max(0, (e.clientY - q.top) / q.height))]; };
    const ok = h('button', { class: 'btn main', disabled: true, onclick: async () => {
      ok.disabled = true;
      try {
        const p = await call('render', { id: b.id, n, width: 2000 }), c = h('canvas', { width: p.w, height: p.h }); c.getContext('2d').putImageData(new ImageData(p.px, p.w, p.h), 0, 0);
        const W = Math.round(r[2] * p.w), H = Math.round(r[3] * p.h), s = Math.min(1, 1200 / Math.max(W, H)), o = h('canvas', { width: Math.max(1, Math.round(W * s)), height: Math.max(1, Math.round(H * s)) });
        o.getContext('2d').drawImage(c, r[0] * p.w, r[1] * p.h, W, H, 0, 0, o.width, o.height);
        const blob = await new Promise((f) => o.toBlob(f, 'image/jpeg', 0.85)); endCut(); onCut(await blob.arrayBuffer());
      } catch (e) { toast(nice(e)); endCut(); }
    } }, 'Dodaj do fiszki');
    layer.addEventListener('pointerdown', (e) => { e.preventDefault(); layer.setPointerCapture(e.pointerId); a = pos(e); });
    layer.addEventListener('pointermove', (e) => { if (!a) return; const p = pos(e); r = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.abs(a[0] - p[0]), Math.abs(a[1] - p[1])]; Object.assign(box.style, { left: r[0] * 100 + '%', top: r[1] * 100 + '%', width: r[2] * 100 + '%', height: r[3] * 100 + '%' }); box.hidden = false; });
    const up = () => { a = null; ok.disabled = !(r && r[2] > 0.03 && r[3] > 0.02); };
    layer.addEventListener('pointerup', up); layer.addEventListener('pointercancel', up);
    sheet.append(layer); foot.replaceChildren(h('span', { style: { flex: '1 1 180px', fontWeight: 700 } }, 'Zaznacz palcem rysunek'), ok, h('button', { class: 'btn quiet', onclick: endCut }, 'Anuluj')); foot.hidden = false;
  };
  const zoom = () => { sheet.classList.toggle('big'); return draw(true); };
  let rt; const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => b && scroll.clientWidth && Math.abs(canvas.width - scroll.clientWidth * Math.min(2, devicePixelRatio || 1) * (sheet.classList.contains('big') ? 1.9 : 1)) > 60 && canvas.width < 2400 && draw(false), 250); });
  ro.observe(scroll);
  return { parts: [msg, scroll, foot], open(book, page, q, focus = true) { endCut(); b = book; n = page; quote = q; return draw(focus); }, cut, zoom, stop: () => ro.disconnect(), get n() { return n; } };
}
function readerView(id, p) {
  const b = bookOf(id); if (!b) return go('');
  const pane = bookPane(() => {}), at = (x) => Math.min(b.pages, Math.max(1, x || 1)); let n = at(Number(p)), t;
  const inp = h('input', { inputmode: 'numeric', 'aria-label': 'Numer strony', value: '' }), name = h('span', { class: 'ttl' }, b.name);
  const set = (x) => { n = at(x); inp.value = num(b, n) >= 1 ? num(b, n) : ''; inp.placeholder = num(b, n) >= 1 ? '' : 'wstęp'; b.at = n; save(); pane.open(b, n, ''); };
  const typed = () => { clearTimeout(t); const x = parseInt(inp.value, 10); if (x > 0 && at(x + b.offset) !== n) set(x + (b.offset || 0)); };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(typed, 900); }; inp.onchange = typed; inp.onkeydown = (e) => { if (e.key === 'Enter') { typed(); inp.blur(); } };
  root.replaceChildren(h('main', { class: 'reader' },
    h('div', { class: 'bbar' }, h('a', { class: 'ic', href: '#/przedmiot/' + b.subj, 'aria-label': 'Wróć' }, icon(I.back)), name,
      h('div', { class: 'num' }, h('button', { class: 'ic', style: { height: '48px' }, 'aria-label': 'Poprzednia strona', onclick: () => set(n - 1) }, icon(I.back, 20)), inp, h('button', { class: 'ic', style: { height: '48px' }, 'aria-label': 'Następna strona', onclick: () => set(n + 1) }, icon(I.next, 20))),
      h('button', { class: 'link', onclick: () => fixNumber(b, n) }, 'Zły numer?'),
      h('button', { class: 'ic', 'aria-label': 'Powiększ', onclick: () => pane.zoom() }, icon(I.zoom))), pane.parts));
  set(n); leave = () => { clearTimeout(t); pane.stop(); };
}

/* ---------- nowe fiszki ---------- */
let job = null; // trwające układanie fiszek
function newView(id) {
  const s = subj(id), books = M.books.filter((b) => b.subj === id); if (!s || !books.length) return go(s ? 'przedmiot/' + id : '');
  if (job && job.subj === id) return jobView(s);
  let b = books.find((x) => x.id === s.lastBook) || books[0], from, to, timers = {};
  const start = () => { const last = Math.max(0, ...list((c) => c.book === b.id).map((c) => c.page)); from = Math.min(b.pages, last ? last + 1 : Math.max(1, (b.offset || 0) + 1)); to = Math.min(b.pages, from + 9); };
  start();
  const bookBox = h('div', { class: 'books' }), info = h('p', { class: 'h2' }), err = h('p', { class: 'warn', hidden: true }), make = h('button', { class: 'btn main', style: { minHeight: '80px' } }, 'Zrób fiszki'), ends = {};
  const draw = (k) => { clearTimeout(timers[k]); timers[k] = setTimeout(async () => {
    const e = ends[k], n = k === 'a' ? from : to;
    try { const r = await call('render', { id: b.id, n, width: 620 }); if (n !== (k === 'a' ? from : to)) return; const c = h('canvas', { width: r.w, height: r.h, role: 'img', 'aria-label': 'Podgląd: ' + label(b, n) }); c.getContext('2d').putImageData(new ImageData(r.px, r.w, r.h), 0, 0); e.prev.replaceChildren(c); } catch (x) { e.prev.replaceChildren(h('p', { style: { padding: '16px' } }, nice(x))); }
  }, 200); };
  const refresh = (k) => {
    for (const x of ['a', 'b']) { const n = x === 'a' ? from : to; if (document.activeElement !== ends[x].inp) ends[x].inp.value = num(b, n); }
    const pages = to - from + 1, n = Math.max(1, Math.round(pages * 2));
    err.hidden = pages >= 1 && pages <= 100; err.textContent = pages < 1 ? 'Ostatnia strona musi być dalej niż pierwsza.' : 'Wybierz najwyżej 100 stron naraz. Resztę zrobisz w kolejnej talii.';
    make.disabled = !err.hidden; info.textContent = pages >= 1 ? 'Powstanie około ' + cardsN(n).replace(/fiszki$/, 'fiszek') + ' z ' + pl(pages, 'strony', 'stron', 'stron') : '';
    (k ? [k] : ['a', 'b']).forEach(draw);
  };
  const end = (k, text) => {
    const set = (n) => { n = Math.min(b.pages, Math.max(1, n)); if (k === 'a') { const d = to - from; from = n; if (to < from) to = Math.min(b.pages, from + Math.max(0, d)); refresh(); } else { to = n; refresh('b'); } };
    const inp = h('input', { inputmode: 'numeric', 'aria-label': text }), prev = h('div', { class: 'prev' }); let t;
    const typed = () => { clearTimeout(t); const x = parseInt(inp.value, 10); if (Number.isFinite(x) && x + (b.offset || 0) !== (k === 'a' ? from : to)) set(x + (b.offset || 0)); };
    inp.oninput = () => { clearTimeout(t); t = setTimeout(typed, 700); }; inp.onchange = typed; inp.onblur = () => { typed(); setTimeout(() => refresh(k), 0); }; inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); };
    ends[k] = { inp, prev, typed };
    return h('div', null, h('b', null, text), h('div', { class: 'num' }, h('button', { 'aria-label': text + ': wcześniej', onclick: () => set((k === 'a' ? from : to) - 1) }, icon(I.minus, 20)), inp, h('button', { 'aria-label': text + ': dalej', onclick: () => set((k === 'a' ? from : to) + 1) }, icon(I.plus, 20))), prev);
  };
  const drawBooks = () => bookBox.replaceChildren(...books.map((x) => h('button', { class: 'bookbtn', 'aria-pressed': String(x === b), onclick: () => { b = x; start(); drawBooks(); refresh(); } }, h('b', null, x.name), h('span', { style: { whiteSpace: 'nowrap' } }, gb(x.size)))));
  make.onclick = () => { ends.a.typed(); ends.b.typed(); if (make.disabled) return; if (!aiKey) return keyDialog(() => make.click()); s.lastBook = b.id; generate(s, b, from, to); show(); };
  root.replaceChildren(h('main', { class: 'page' }, h('div', { class: 'top' }, back('przedmiot/' + id, s.name)),
    h('div', { class: 'maker' }, h('div', { style: { display: 'grid', gap: '32px' } }, h('h1', { class: 'h1' }, 'Zrób nowe fiszki'), h('div', null, h('b', null, 'Z której książki?'), bookBox), h('p', null, 'Wpisuj numery wydrukowane na stronach. Treść wybranych stron zostanie wysłana do Google, żeby AI ułożyła fiszki.')),
      h('div', { class: 'panel' }, h('div', { class: 'ends' }, end('a', 'Od strony'), end('b', 'Do strony')), err, info, make))));
  drawBooks(); refresh();
  leave = () => Object.values(timers).forEach(clearTimeout);
}
async function generate(s, b, from, to) {
  const all = Array.from({ length: to - from + 1 }, (_, i) => from + i), groups = []; for (let i = 0; i < all.length; i += 4) groups.push(all.slice(i, i + 4));
  const d = { id: uid(), subj: s.id, name: (M.books.filter((x) => x.subj === s.id).length > 1 ? b.name + ', ' : '') + (num(b, from) >= 1 ? 'strony ' + num(b, from) + '-' + num(b, to) : 'wstęp'), made: Date.now() };
  d.name = d.name[0].toUpperCase() + d.name.slice(1);
  job = { subj: s.id, deck: d, book: b, total: groups.length, done: 0, made: 0, failed: [], error: '', stop: new AbortController(), running: true, todo: groups };
  await work();
}
async function work() {
  const j = job, q = j.todo; j.todo = []; j.running = true; j.error = ''; j.stop = new AbortController(); awake(true); j.view?.();
  const one = async () => {
    while (q.length && !j.stop.signal.aborted) {
      const g = q.shift();
      try {
        const pages = await call('pages', { id: j.book.id, list: g }), r = await makeCards(aiKey, pages, j.stop.signal);
        const mon = new Date().toISOString().slice(0, 7); M.cost ??= {}; M.cost[mon] = (M.cost[mon] || 0) + r.cost;
        const ch = r.cards.length ? await call('check', { id: j.book.id, list: g, items: r.cards.map((c) => ({ page: c.page, quote: c.quote })) }) : [];
        if (!deck(j.deck.id) && r.cards.length) M.decks.push(j.deck);
        await saveCards(r.cards.map((c, i) => ({ id: uid() + i, deck: j.deck.id, subj: j.subj, book: j.book.id, page: ch[i].page, st: ch[i].st, q: c.q, a: c.a, more: c.more, quote: c.quote, ease: 2.3, ivl: 0, reps: 0, due: 0, made: j.deck.made })));
        j.made += r.cards.length; j.done++; save();
      } catch (e) {
        if (e.name === 'AbortError') { q.unshift(g); break; }
        j.failed.push(g); j.error = e instanceof AiError ? e.message : nice(e);
        if (e.stop || e.message === 'BRAK_PLIKU') { j.failed.push(...q.splice(0)); j.stop.abort(); }
      }
      j.view?.();
    }
  };
  await Promise.all([one(), one(), one()]);
  j.failed.push(...q.splice(0)); j.running = false; awake(false);
  if (j.view) j.view(); else toast(j.made ? 'Nowe fiszki są gotowe: ' + j.made : 'Nie udało się ułożyć fiszek');
}
function jobView(s) {
  const j = job, box = h('div', { class: 'note', style: { padding: '36px', gap: '22px', justifyItems: 'stretch', maxWidth: '760px' } });
  const close = (to) => { job = null; go(to); if (location.hash === '#/' + to) show(); };
  const draw = () => {
    if (j.running) return box.replaceChildren(h('h1', { class: 'h1' }, 'Układam fiszki'), h('div', { class: 'bar' }, h('i', { style: { width: Math.max(4, j.done / j.total * 100) + '%' } })), h('p', { class: 'h2' }, j.made ? 'Gotowe: ' + cardsN(j.made) : 'Czytam pierwsze strony'), h('p', null, 'Nie zamykaj aplikacji, dopóki nie skończę.'), h('button', { class: 'btn tint', style: { justifySelf: 'start' }, onclick: () => j.stop.abort() }, 'Zatrzymaj'));
    const miss = j.failed.flat().length;
    box.replaceChildren(...[h('h1', { class: 'h1' }, j.made ? 'Gotowe: ' + cardsN(j.made) : miss ? 'Nie udało się' : 'Brak fiszek z tych stron'),
      j.error && h('p', { class: 'warn' }, j.error), miss > 0 && h('p', null, 'Zostało: ' + pl(miss, 'strona', 'strony', 'stron') + '.'),
      !miss && !j.made && h('p', null, 'Na tych stronach nie było treści do nauki. Wybierz inne.'),
      h('div', { class: 'row' }, j.made > 0 && h('button', { class: 'btn main', onclick: () => close('nauka/talia/' + j.deck.id) }, 'Zacznij naukę'), j.made > 0 && h('button', { class: 'btn tint', onclick: () => close('talia/' + j.deck.id) }, 'Przejrzyj fiszki'),
        miss > 0 && h('button', { class: 'btn tint', onclick: () => { j.todo = j.failed.sort((x, y) => x[0] - y[0]); j.failed = []; work(); } }, 'Dokończ pozostałe strony'), !aiKey || /klucz/i.test(j.error) ? h('button', { class: 'btn tint', onclick: () => keyDialog() }, 'Zmień klucz') : null,
        h('button', { class: 'btn quiet', onclick: () => close('przedmiot/' + s.id) }, 'Zamknij'))].filter(Boolean));
  };
  root.replaceChildren(h('main', { class: 'page' }, h('div', { class: 'top' }, back('przedmiot/' + s.id, s.name)), box));
  j.view = draw; draw(); leave = () => { j.view = null; };
}
function keyDialog(then) {
  dialog((close) => {
    const i = h('input', { class: 'field', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: aiKey, 'aria-label': 'Klucz AI' }), err = h('p', { class: 'warn', hidden: true }), ok = h('button', { class: 'btn main' }, 'Zapisz klucz');
    ok.onclick = async () => {
      const k = i.value.trim(); err.hidden = true;
      if (!k) { aiKey = ''; await S.putKey(''); close(); show(); return; }
      ok.disabled = true; ok.textContent = 'Sprawdzam';
      try { await checkKey(k); aiKey = k; await S.putKey(k); close(); toast('Klucz działa'); then ? then() : show(); } catch (e) { err.textContent = e.message; err.hidden = false; }
      ok.disabled = false; ok.textContent = 'Zapisz klucz';
    };
    return [h('h2', { class: 'h2' }, 'Klucz AI'), h('p', null, 'Żeby układać fiszki, aplikacja potrzebuje klucza Gemini. Wklej go tutaj jeden raz. Zostaje tylko na tym iPadzie.'), i, err, h('div', { class: 'row' }, ok, h('button', { class: 'btn quiet', onclick: close }, 'Anuluj'))];
  });
}

/* ---------- lista fiszek ---------- */
function editCard(c, after) {
  dialog((close) => {
    const f = (label, v, area) => { const e = h(area ? 'textarea' : 'input', { class: 'field', value: v }); return [h('label', { class: 'lab' }, label, e), e]; };
    const [l1, q] = f('Pytanie', c.q, true), [l2, a] = f('Odpowiedź', c.a, true), [l3, m] = f('Wyjaśnienie', c.more || '', true);
    return [h('h2', { class: 'h2' }, c.fresh ? 'Nowa fiszka' : 'Popraw fiszkę'), l1, l2, l3, h('div', { class: 'row' },
      h('button', { class: 'btn main', onclick: () => { if (!q.value.trim() || !a.value.trim()) return (q.value.trim() ? a : q).focus(); const n = { ...c, q: q.value.trim(), a: a.value.trim(), more: m.value.trim() }; delete n.fresh; saveCards([n]); close(); after(n); } }, 'Zapisz'),
      c.img && h('button', { class: 'btn tint', onclick: () => { const n = { ...c, img: null }; saveCards([n]); close(); after(n); } }, 'Usuń rysunek'),
      !c.fresh && h('button', { class: 'btn', onclick: () => { cards.delete(c.id); S.delCards([c.id]); close(); after(null); toast('Usunięto fiszkę', () => { saveCards([c]); after(c, true); }); } }, 'Usuń'),
      h('button', { class: 'btn quiet', onclick: close }, 'Anuluj'))];
  });
}
function deckView(id) {
  const d = deck(id); if (!d) return go('');
  const c = list((x) => x.deck === id).sort((a, b) => a.page - b.page), n = queueFor('talia', id).length;
  root.replaceChildren(h('main', { class: 'page' }, h('div', { class: 'top' }, back('przedmiot/' + d.subj, subj(d.subj).name)),
    h('div', { class: 'top' }, h('h1', { class: 'h1' }, d.name), h('button', { class: 'btn main', disabled: !n, onclick: () => go('nauka/talia/' + id) }, n ? 'Ucz się tej talii' : 'Na dziś zrobione')),
    h('div', { class: 'list', style: { marginTop: 0 } }, c.map((x) => { const b = bookOf(x.book); return h('button', { class: 'rowcard', onclick: () => editCard(x, show) }, h('span', { class: 'qq' }, x.q), h('span', null, x.a), x.st === 'brak' && h('span', { class: 'tag' }, 'Sprawdź w książce'), b && x.page && h('span', { style: { fontSize: '18px' } }, label(b, x.page))); }),
      h('button', { class: 'btn', onclick: () => editCard({ fresh: true, id: uid(), deck: id, subj: d.subj, book: null, page: 0, st: 'ok', q: '', a: '', more: '', quote: '', ease: 2.3, ivl: 0, reps: 0, due: 0, made: Date.now() }, show) }, icon(I.plus, 20, 3), 'Dodaj własną fiszkę'))));
}

/* ---------- nauka ---------- */
function studyView(scope, id, extra) {
  const q0 = queueFor(scope, id, extra === 'wiecej'), home0 = scope === 'talia' ? 'talia/' + id : scope === 'przedmiot' ? 'przedmiot/' + id : '';
  const backName = scope === 'talia' ? deck(id)?.name : scope === 'przedmiot' ? subj(id)?.name : 'Przedmioty';
  if (!q0.length) return go(home0);
  const day = S.today(), total = q0.length; let queue = q0.map((c) => c.id), first = new Map(), log = [], flipped = false, open = false, flying = false;
  const bar = h('i'), count = h('span'), undoBtn = h('button', { class: 'btn quiet', disabled: true }, icon(I.undo, 22, 3), 'Cofnij');
  const card = h('div', { class: 'card' }), ans = h('div', { class: 'ans' }, h('button', { class: 'n', onclick: () => answer(false) }, 'NIE WIEM'), h('button', { class: 'y', onclick: () => answer(true) }, 'WIEM'));
  const left = h('div', { class: 'cardside' }, card, ans), ttl = h('span', { class: 'ttl' });
  const pane = bookPane(async (buf) => { const c = cards.get(queue[0]), i = uid(); await S.putImg(i, buf); const old = c.img, n = { ...c, img: i }; await saveCards([n]); flipped = true; if (matchMedia('(max-width:900px)').matches) setOpen(false); draw(); toast('Rysunek jest na fiszce', () => { saveCards([{ ...cards.get(c.id), img: old || null }]); draw(); }); });
  const step = (k) => { const c = cards.get(queue[0]), b = bookOf(c.book), n = Math.min(b.pages, Math.max(1, pane.n + k)); ttl.textContent = b.name + ', ' + label(b, n); pane.open(b, n, n === c.page ? c.quote : ''); };
  const book = h('section', { class: 'book', hidden: true, 'aria-label': 'Książka' }, h('div', { class: 'bbar' }, ttl,
    h('button', { class: 'ic', 'aria-label': 'Poprzednia strona', onclick: () => step(-1) }, icon(I.back, 20)), h('button', { class: 'ic', 'aria-label': 'Następna strona', onclick: () => step(1) }, icon(I.next, 20)),
    h('button', { class: 'ic', 'aria-label': 'Powiększ', onclick: () => pane.zoom() }, icon(I.zoom)), h('button', { class: 'link', style: { padding: '0 8px' }, onclick: () => pane.cut() }, 'Dodaj rysunek'), h('button', { class: 'ic', 'aria-label': 'Zamknij książkę', onclick: () => setOpen(false) }, icon(I.x))), pane.parts);
  const setOpen = (v) => { open = v; book.hidden = !v; if (v) { const c = cards.get(queue[0]), b = bookOf(c.book); ttl.textContent = b.name + ', ' + label(b, c.page); pane.open(b, c.page, c.quote); } };
  const star = () => { const c = cards.get(queue[0]); if (!bookOf(c.book)) return toast('Tej książki nie ma już w aplikacji'); setOpen(!open); };

  function draw() {
    const c = cards.get(queue[0]), b = bookOf(c.book); flying = false;
    Object.assign(card.style, { transform: '', transition: 'none', opacity: '' });
    const done = total - new Set(queue).size; bar.style.width = done / total * 100 + '%'; count.textContent = Math.min(total, done + 1) + ' z ' + total; undoBtn.disabled = !log.length;
    const long = c.q.length > 95, inn = h('div', { class: 'in' });
    if (!flipped) inn.append(h('p', { class: 'q' + (long ? ' s' : '') }, c.q), h('button', { class: 'btn', style: { background: 'var(--bg)', alignSelf: 'flex-start', minHeight: '64px' }, onclick: flip }, 'Pokaż odpowiedź'));
    else {
      const box = h('div', { class: 'back-in' }, h('p', { class: 'q small' }, c.q), h('p', { class: 'a' + (c.a.length > 42 ? ' s' : '') }, c.a), c.more && h('p', { class: 'more' }, c.more));
      if (c.img) { const im = h('img', { alt: 'Rysunek z książki' }); box.append(im); imgUrl(c.img).then((u) => { if (u) im.src = u; else im.remove(); }); }
      if (c.st === 'brak') box.append(h('p', { class: 'warn' }, 'Tego cytatu nie ma dokładnie w książce. Kliknij gwiazdkę i sprawdź odpowiedź.'));
      inn.append(box, h('div', { class: 'foot' }, h('span', null, b && c.page ? label(b, c.page)[0].toUpperCase() + label(b, c.page).slice(1) : ''), h('button', { class: 'link', onclick: () => editCard(c, (n, restored) => { if (!n) { queue = queue.filter((x) => x !== c.id); log = []; if (!queue.length) return finish(); flipped = false; setOpen(false); } else if (restored && !queue.includes(c.id)) queue.unshift(c.id); draw(); }) }, 'Popraw')));
    }
    card.replaceChildren(inn, h('div', { class: 'stamp y', 'aria-hidden': 'true' }, 'WIEM'), h('div', { class: 'stamp n', 'aria-hidden': 'true' }, 'NIE WIEM'),
      b && c.page ? h('button', { class: 'starbtn', 'aria-label': 'Pokaż to miejsce w książce', onclick: star }, h('svg', { width: 58, height: 58, viewBox: '0 0 124 124', 'aria-hidden': 'true' }, h('path', { d: STAR, fill: '#F3DC8E', stroke: '#1E2636', 'stroke-width': 6, 'stroke-linejoin': 'round' }))) : '');
  }
  function flip() { flipped = true; draw(); }
  function answer(ok) {
    if (flying) return; flying = true;
    const c = cards.get(queue[0]), rep = first.has(c.id);
    log.push({ c: { ...c }, queue: [...queue], first: new Map(first) }); if (log.length > 60) log.shift();
    if (!rep) { first.set(c.id, ok); saveCards([S.grade(c, ok, day)]); }
    const next = () => { queue.shift(); if (!ok) queue.splice(Math.min(queue.length, 5), 0, c.id); flipped = false; if (open) setOpen(false); queue.length ? draw() : finish(); };
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return next();
    Object.assign(card.style, { transition: 'transform .2s ease-in, opacity .2s', transform: 'translateX(' + (ok ? 60 : -60) + 'vw) rotate(' + (ok ? 6 : -6) + 'deg)', opacity: 0.2 });
    setTimeout(next, 200);
  }
  undoBtn.onclick = () => { const l = log.pop(); if (!l || flying) return; saveCards([l.c]); queue = l.queue; first = l.first; flipped = true; if (open) setOpen(false); draw(); };
  function finish() { document.removeEventListener('keydown', keys); pane.stop(); leave = null; endView(scope, id, home0, backName, [...first.values()]); }

  let g = null;
  card.addEventListener('pointerdown', (e) => { if (!flying && e.isPrimary) g = { x: e.clientX, y: e.clientY, dx: 0, on: false }; });
  card.addEventListener('pointermove', (e) => {
    if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.on) { if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy)) return; g.on = true; try { card.setPointerCapture(e.pointerId); } catch {} }
    g.dx = dx; card.style.transition = 'none'; card.style.transform = 'translateX(' + dx + 'px) rotate(' + dx / 40 + 'deg)';
    const p = Math.min(1, Math.abs(dx) / 120); $('.stamp.y', card).style.opacity = dx > 0 ? p : 0; $('.stamp.n', card).style.opacity = dx < 0 ? p : 0;
  });
  const up = (e) => {
    if (!g) return; const { on, dx } = g; g = null; if (!on) return;
    card.addEventListener('click', (x) => { x.stopPropagation(); x.preventDefault(); }, { capture: true, once: true }); setTimeout(() => card.dispatchEvent(new Event('click')), 0);
    if (e.type === 'pointerup' && Math.abs(dx) > 110) return answer(dx > 0);
    Object.assign(card.style, { transition: 'transform .2s ease-out', transform: '' }); card.querySelectorAll('.stamp').forEach((x) => { x.style.opacity = 0; });
  };
  card.addEventListener('pointerup', up); card.addEventListener('pointercancel', up);
  const keys = (e) => { if ($('dialog') || /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === ' ') { e.preventDefault(); if (!flipped) flip(); } else if (e.key === 'ArrowRight') answer(true); else if (e.key === 'ArrowLeft') answer(false); };
  document.addEventListener('keydown', keys);
  root.replaceChildren(h('main', { class: 'study' }, h('div', { class: 'stop' }, back(home0, backName), h('div', { class: 'mid' }, h('div', { class: 'bar' }, bar), count), undoBtn), h('div', { class: 'stage' }, left, book)));
  draw(); leave = () => { document.removeEventListener('keydown', keys); pane.stop(); };
}
function endView(scope, id, home0, backName, res) {
  const known = res.filter(Boolean).length, miss = res.length - known, n = Math.min(60, res.length), red = res.length ? Math.round(miss / res.length * n) : 0, outer = n <= 14 ? n : Math.ceil(n * 0.58), bad = new Set(Array.from({ length: red }, (_, i) => Math.floor((i + 0.5) * n / red)));
  const petals = Array.from({ length: n }, (_, i) => { const out = i < outer, k = out ? i : i - outer, m = out ? outer : n - outer, j = (i * 7) % 5 - 2, tip = (out ? 14 : 126) + (i * 11) % 17, wd = Math.min(70, (out ? 900 : 560) / Math.max(6, m)), mid = tip + (out ? 78 : 56);
    return h('path', { d: `M${380 + j * 3} ${tip} L${380 + wd + j} ${mid} L394 330 L367 330 L${380 - wd + j * 2} ${mid + 14} Z`, fill: bad.has(i) ? '#C4929A' : out ? '#A9BFD6' : '#D5E1EC', transform: `rotate(${(k * 360 / m + (out ? 0 : 180 / m)).toFixed(1)} 380 380)` }); });
  const leaf = (c) => h('svg', { width: 24, height: 42, viewBox: '0 0 26 44', 'aria-hidden': 'true' }, h('path', { d: 'M12 0 L26 18 L16 44 L4 42 L0 16 Z', fill: c }));
  const more = scope !== 'talia' && queueFor(scope, id, true).length, rest = scope === 'talia' ? queueFor('talia', id).length : 0;
  root.replaceChildren(h('main', { class: 'page' }, h('div', { class: 'end' },
    h('div', { style: { display: 'grid', gap: '34px' } }, h('h1', { class: 'h1' }, 'Koniec na dziś'), h('div', { style: { display: 'grid', gap: '12px' } }, known > 0 && h('div', { class: 'leg' }, leaf('#A9BFD6'), pl(known, 'umiesz', 'umiesz', 'umiesz')), miss > 0 && h('div', { class: 'leg' }, leaf('#C4929A'), pl(miss, 'wróci jutro', 'wrócą jutro', 'wróci jutro'))),
      h('div', { style: { display: 'grid', gap: '12px', justifyItems: 'start' } }, h('a', { class: 'btn main', href: '#/' + home0 }, 'Wróć: ' + backName), (more || rest) ? h('button', { class: 'btn', onclick: () => studyView(scope, id, 'wiecej') }, 'Weź kolejne nowe') : null)),
    h('svg', { class: 'flower', viewBox: '0 0 760 760', role: 'img', 'aria-label': `Kwiat: ${known} umiesz, ${miss} wróci jutro` }, petals, h('path', { d: 'M386 262 L418 340 L502 350 L440 406 L459 490 L382 447 L309 494 L325 408 L261 354 L346 342 Z', fill: '#F3DC8E' })))));
}

/* ---------- ustawienia i kopia ---------- */
const b64 = (buf) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(new Blob([buf])); });
const unb64 = async (s) => (await fetch('data:image/jpeg;base64,' + s)).arrayBuffer();
async function backup() {
  const out = { app: 'fiszki', v: 1, date: new Date().toISOString(), meta: M, cards: [...cards.values()], img: {} };
  for (const c of out.cards) if (c.img) { const b = await S.getImg(c.img); if (b) out.img[c.img] = await b64(b); }
  const f = new File([JSON.stringify(out)], 'fiszki-kopia-' + new Date().toLocaleDateString('sv') + '.json', { type: 'application/json' });
  try { if (navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] }); else { const a = h('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); } }
  catch (e) { if (e.name === 'AbortError') return; return toast('Nie udało się zapisać kopii'); }
  M.backup = Date.now(); save(); show(); toast('Kopia jest gotowa');
}
async function restore(file) {
  let j; try { j = JSON.parse(await file.text()); if (j.app !== 'fiszki' || !j.meta?.years?.length || !Array.isArray(j.cards)) throw 0; } catch { return toast('To nie jest kopia z tej aplikacji'); }
  ask('Wczytać tę kopię?', 'Kopia z ' + new Date(j.date).toLocaleDateString('pl') + ': ' + cardsN(j.cards.length) + '. Zastąpi wszystko, co jest teraz w aplikacji.', 'Wczytaj', async () => {
    const have = new Set((await call('files')).map((f) => f.name)); j.meta.books.forEach((b) => { if (have.has('ksiazka-' + b.id + '.pdf')) delete b.lost; else b.lost = true; });
    const im = []; for (const [k, v] of Object.entries(j.img || {})) im.push([k, await unb64(v)]);
    await S.replaceAll(j.meta, j.cards, im); location.hash = ''; location.reload();
  });
}
async function settingsView() {
  const file = h('input', { type: 'file', accept: 'application/json,.json' }); file.onchange = () => file.files[0] && restore(file.files[0]);
  const old = h('div'), mon = new Date().toISOString().slice(0, 7), cost = M.cost?.[mon] || 0;
  root.replaceChildren(h('main', { class: 'page', style: { maxWidth: '860px' } }, h('div', { class: 'top' }, back('', 'Przedmioty')), h('h1', { class: 'h1' }, 'Ustawienia'),
    h('div', { class: 'note' }, h('b', null, 'Kopia zapasowa'), h('p', null, 'Fiszki są tylko na tym iPadzie. Zapisz czasem kopię w Plikach. Książek nie ma w kopii.'), h('p', null, M.backup ? 'Ostatnia kopia: ' + new Date(M.backup).toLocaleDateString('pl') : 'Nie ma jeszcze żadnej kopii.'),
      h('div', { class: 'row' }, h('button', { class: 'btn main', disabled: !cards.size, onclick: backup }, 'Zapisz kopię'), h('label', { class: 'btn tint pick' }, 'Wczytaj kopię', file))),
    h('div', { class: 'note' }, h('b', null, 'Klucz AI'), h('p', null, aiKey ? 'Klucz jest zapisany na tym iPadzie.' : 'Nie ma jeszcze klucza. Bez niego aplikacja nie ułoży fiszek.'), aiKey && h('p', null, 'Układanie fiszek w tym miesiącu: około ' + cost.toFixed(2).replace('.', ',') + ' USD'), h('button', { class: 'btn tint', onclick: () => keyDialog() }, aiKey ? 'Zmień klucz' : 'Wklej klucz')), old));
  const t = (await call('files').catch(() => [])).find((f) => f.name === 'ksiazka.pdf');
  if (t) old.replaceChildren(h('div', { class: 'note' }, h('b', null, 'Książka z testu'), h('p', null, 'Po teście została kopia książki, ' + gb(t.size) + '. Możesz ją usunąć.'), h('button', { class: 'btn tint', onclick: async () => { await call('dropTest'); old.replaceChildren(); toast('Usunięto książkę z testu'); } }, 'Usuń')));
}

/* ---------- start ---------- */
(async () => {
  if (!navigator.storage?.getDirectory || !window.indexedDB) return root.replaceChildren(h('main', { class: 'page' }, h('h1', { class: 'h1' }, 'Fiszki'), h('p', null, 'Ta przeglądarka jest za stara. Zaktualizuj iPadOS i otwórz aplikację w Safari.')));
  try {
    await S.open(); M = await S.getMeta(); aiKey = (await S.getKey()) || '';
    for (const c of await S.allCards()) cards.set(c.id, c);
  } catch (e) { return root.replaceChildren(h('main', { class: 'page' }, h('h1', { class: 'h1' }, 'Fiszki'), h('p', null, 'Nie udało się otworzyć zapisanych danych. Wyłącz tryb prywatny i spróbuj ponownie.'))); }
  if (!M) { M = { years: [1, 2, 3].map((n) => ({ id: 'r' + n, name: 'Rok ' + n })), year: 'r1', subjects: [], books: [], decks: [], cost: {} }; save(); }
  navigator.serviceWorker?.register('sw.js').catch(() => {});
  window.addEventListener('hashchange', show); show();
  call('files').then((l) => l.forEach((f) => { const m = /^ksiazka-(.+)\.pdf$/.exec(f.name); if (m && !bookOf(m[1]) && !onProgress) call('remove', { id: m[1] }); })).catch(() => {});
  const used = new Set([...cards.values()].map((c) => c.img).filter(Boolean)); S.imgKeys().then((k) => k.forEach((i) => { if (!used.has(i)) S.delImg(i); })).catch(() => {});
})();
