// Dane: lata, przedmioty, książki, talie i fiszki. Wszystko zostaje na tym urządzeniu.
let db;
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function open() {
  const r = indexedDB.open('fiszki', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('meta'); d.createObjectStore('cards', { keyPath: 'id' }); d.createObjectStore('img'); };
  db = await req(r);
}
const tx = (s, mode = 'readonly') => db.transaction(s, mode).objectStore(s);
export const getMeta = () => req(tx('meta').get('main'));
export const putMeta = (m) => req(tx('meta', 'readwrite').put(JSON.parse(JSON.stringify(m)), 'main'));
export const getKey = () => req(tx('meta').get('key'));
export const putKey = (k) => req(tx('meta', 'readwrite').put(k, 'key'));
export const allCards = () => req(tx('cards').getAll());
export function putCards(list) { const t = db.transaction('cards', 'readwrite'), s = t.objectStore('cards'); list.forEach((c) => s.put({ ...c })); return new Promise((ok, no) => { t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); }
export function delCards(ids) { const t = db.transaction('cards', 'readwrite'), s = t.objectStore('cards'); ids.forEach((i) => s.delete(i)); return new Promise((ok, no) => { t.oncomplete = ok; t.onerror = () => no(t.error); }); }
export const getImg = (id) => req(tx('img').get(id));
export const putImg = (id, buf) => req(tx('img', 'readwrite').put(buf, id));
export const imgKeys = () => req(tx('img').getAllKeys());
export const delImg = (id) => req(tx('img', 'readwrite').delete(id));
export function replaceAll(meta, cards, imgs) {
  const t = db.transaction(['meta', 'cards', 'img'], 'readwrite');
  t.objectStore('meta').put(meta, 'main'); t.objectStore('cards').clear(); t.objectStore('img').clear();
  cards.forEach((c) => t.objectStore('cards').put(c)); imgs.forEach(([id, b]) => t.objectStore('img').put(b, id));
  return new Promise((ok, no) => { t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
}

// Powtórki: dzień zmienia się o 4 rano.
export const today = (now = Date.now()) => Math.floor((now - new Date(now).getTimezoneOffset() * 60000 - 4 * 3600000) / 86400000);
export function grade(c, ok, day) {
  const n = { ...c, first: c.first ?? day, last: day };
  if (ok) { n.ivl = !c.reps ? 1 : c.reps === 1 ? 3 : Math.min(365, Math.max(c.ivl + 1, Math.round(c.ivl * c.ease))); n.reps = (c.reps || 0) + 1; n.ease = Math.min(2.8, c.ease + 0.05); }
  else { n.ivl = 1; n.reps = 0; n.lapses = (c.lapses || 0) + 1; n.ease = Math.max(1.4, c.ease - 0.2); }
  n.due = day + n.ivl;
  return n;
}
export const NEW_PER_DAY = 20;
export function pick(cards, day, extra = false) {
  const due = cards.filter((c) => c.first != null && c.due <= day).sort((a, b) => a.due - b.due);
  const started = cards.filter((c) => c.first === day).length;
  const fresh = cards.filter((c) => c.first == null).sort((a, b) => a.made - b.made || a.page - b.page).slice(0, extra ? NEW_PER_DAY : Math.max(0, NEW_PER_DAY - started));
  return due.concat(fresh);
}
