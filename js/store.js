// Lưu trữ:
//  - Thông tin sách, tiến độ, bookmark, cài đặt → kho dữ liệu riêng của bạn trên Claude (db, mục data/users/<id>),
//    kèm bản sao trong máy (localStorage) để mở app là có ngay.
//  - Nội dung file sách:
//      • App đã cài trên Windows + quyền truy cập file → đọc thẳng từ thư mục sách trên ổ cứng.
//      • Mở trong trình duyệt → file được giữ trong bộ nhớ trình duyệt (IndexedDB) của máy này.
const LS_KEY = 'tusach.v1';

function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
export const bookId = key => 'b-' + hash(key);

// ---------- IndexedDB ----------
let idbP;
function idb() {
  if (!idbP) idbP = new Promise((res, rej) => {
    try {
      const r = indexedDB.open('tusach', 2);
      r.onupgradeneeded = () => { for (const n of ['files', 'covers', 'handles']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
  return idbP;
}
async function idbDo(store, mode, fn) {
  const d = await idb();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode); const s = t.objectStore(store);
    const r = fn(s); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
export const idbGet = (store, k) => idbDo(store, 'readonly', s => s.get(k)).catch(() => undefined);
export const idbPut = (store, k, v) => idbDo(store, 'readwrite', s => s.put(v, k));
export const idbDel = (store, k) => idbDo(store, 'readwrite', s => s.delete(k)).catch(() => {});

// ---------- Store ----------
export class Store {
  constructor() {
    this.books = new Map();     // id -> meta
    this.settings = {};
    this.db = null; this.col = null; this.desktop = null;
    this.timers = new Map(); this.writing = new Map(); this.dirty = new Set();
    this.cloud = 'local';       // 'cloud' | 'local'
  }
  async init(onCloud) {
    // bản sao trong máy trước — hiện thư viện ngay lập tức
    try { const j = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); this.settings = j.settings || {}; for (const b of j.books || []) this.books.set(b.id, b); } catch {}
    for (const b of this.books.values()) if (!b.cover) idbGet('covers', b.id).then(c => { if (c) { b.cover = c; onCloud?.(); } });
    this._connect(onCloud);
  }
  async _connect(onCloud) {
    const c = window.claude;
    if (!c?.use) return;
    try { this.desktop = await c.use('desktop'); } catch {}
    onCloud?.('desktop');
    try {
      const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
      const uid = user && await user.id();
      if (!db || !uid) return;
      this.db = db;
      this.col = db.collection('data/users/' + uid);
      const snap = await Promise.race([this.col.get(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 10000))]);
      this.cloud = 'cloud';
      for (const d of snap.docs) {
        const v = d.data(); if (!v) continue;
        if (d.id === 'settings') { this.settings = { ...v, ...pick(this.settings, this.dirty.has('settings')) }; continue; }
        const local = this.books.get(d.id);
        // bản mới hơn thắng (đọc trên máy khác rồi mở lại ở đây)
        if (!local || (v.updatedAt || 0) >= (local.updatedAt || 0)) this.books.set(d.id, { ...v, id: d.id, cover: v.cover || local?.cover || '' });
      }
      // sách chỉ có trong máy (thêm khi chưa kết nối) → đẩy lên
      for (const b of this.books.values()) if (!snap.docs.some(d => d.id === b.id)) this.saveBook(b, 0);
      this._mirror();
      onCloud?.('db');
    } catch (e) { console.warn('db', e); }
  }
  _mirror() {
    try {
      const books = [...this.books.values()].map(({ cover, ...rest }) => rest);
      localStorage.setItem(LS_KEY, JSON.stringify({ settings: this.settings, books }));
    } catch {}
  }
  saveSettings(patch) {
    Object.assign(this.settings, patch);
    this.dirty.add('settings');
    this._mirror();
    this._queue('settings', () => ({ ...this.settings }), 800);
  }
  saveBook(meta, delay = 1500) {
    meta.updatedAt = Date.now();
    this.books.set(meta.id, meta);
    this._mirror();
    if (meta.cover) idbPut('covers', meta.id, meta.cover).catch(() => {});
    this._queue(meta.id, () => { const b = this.books.get(meta.id); return b ? { ...b } : null; }, delay);
  }
  async removeBook(id) {
    this.books.delete(id); this._mirror();
    idbDel('files', id); idbDel('covers', id);
    clearTimeout(this.timers.get(id));
    if (this.col) try { await this.col.doc(id).delete(); } catch {}
  }
  // ghi gộp: mỗi tài liệu một lần ghi tại một thời điểm, chỉ khi có thay đổi
  _queue(id, build, delay) {
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(async () => {
      if (!this.col) return;
      if (this.writing.get(id)) { this._queue(id, build, 400); return; }
      const data = build(); if (!data) return;
      if (data.cover && data.cover.length > 200000) data.cover = '';
      this.writing.set(id, true);
      try { await this.col.doc(id).set(stripUndef(data)); this.dirty.delete(id); }
      catch (e) { console.warn('save', id, e?.code || e); }
      finally { this.writing.set(id, false); }
    }, delay));
  }
  flush() { for (const [id, t] of this.timers) { clearTimeout(t); } }

  // ---------- nội dung file ----------
  get hasFs() { return !!this.desktop?.fs; }
  async readBytes(meta) {
    if (meta.src === 'fs') {
      if (!this.fsRead) throw new Error('Sách này nằm trong thư mục trên máy, trình duyệt này không mở được thư mục.');
      return this.fsRead(meta.path);
    }
    const rec = await idbGet('files', meta.id);
    if (!rec) throw new Error('Không tìm thấy file trong trình duyệt này. Hãy thêm lại sách.');
    return rec.bytes;
  }
  async putFile(id, name, bytes) { await idbPut('files', id, { name, bytes }); }
}
function pick(o, keep) { return keep ? o : {}; }
function stripUndef(o) { return JSON.parse(JSON.stringify(o)); }
