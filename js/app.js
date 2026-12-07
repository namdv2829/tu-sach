import { parseBook, makeThumb, extOf, SUPPORTED, LATER, esc } from './formats.js';
import { FlowView, PagedView } from './views.js';
import { Store, bookId, idbGet, idbPut } from './store.js';

const $ = s => document.querySelector(s);
const app = $('#app'), side = $('#side');
const store = new Store();
const DEF = { theme: 'giay', fs: 18, font: 'literata', lh: 1.6, measure: 680, justify: true, speed: 1, smooth: true, zoom: 100, side: true, folder: '~/Documents/Tủ Sách' };
const S = () => ({ ...DEF, ...store.settings });

let filter = 'all', query = '', tab = 'toc';
let cur = null;          // { meta, book, view }
let saveT = 0, lastUI = {};

// ---------- tiện ích ----------
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms); }
const pct = x => `${Math.round((x || 0) * 100)}%`;
function hue(s) { let h = 0; for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function coverHTML(m) {
  if (m.cover) return `<div class="cover"><img src="${esc(m.cover)}" alt=""></div>`;
  const h = hue(m.title);
  return `<div class="cover" style="background:linear-gradient(165deg,hsl(${h} 32% 52%),hsl(${(h + 20) % 360} 38% 30%))"><div class="gen">${esc((m.title || '').slice(0, 60))}</div></div>`;
}
function ago(t) {
  if (!t) return '';
  const d = (Date.now() - t) / 864e5;
  if (d < 1 / 24) return 'vừa xong'; if (d < 1) return `${Math.round(d * 24)} giờ trước`; if (d < 2) return 'hôm qua';
  if (d < 30) return `${Math.round(d)} ngày trước`; return new Date(t).toLocaleDateString('vi-VN');
}
const visibleBooks = () => [...store.books.values()].filter(b => !b.hidden && !b.removed);

// ---------- cài đặt hiển thị ----------
function applySettings(relayout = true) {
  const s = S();
  document.body.dataset.theme = s.theme;
  const r = document.documentElement.style;
  const font = s.font === 'bevn' ? "'Be Vietnam Pro',system-ui,sans-serif" : s.font === 'system' ? "'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif" : "var(--serif)";
  const apply = () => {
    r.setProperty('--fs', s.fs + 'px'); r.setProperty('--lh', s.lh); r.setProperty('--measure', s.measure + 'px');
    r.setProperty('--bookfont', font); r.setProperty('--align', s.justify ? 'justify' : 'left');
  };
  if (relayout && cur?.view instanceof FlowView) cur.view.relayout(apply); else apply();
  if (cur?.view) { cur.view.scroller.speed = s.speed; cur.view.scroller.enabled = s.smooth; }
  if (relayout && cur?.view instanceof PagedView && Math.abs(cur.view.zoom - s.zoom / 100) > 0.001) cur.view.setZoom(s.zoom / 100);
  app.classList.toggle('noside', !s.side);
  // bảng Aa
  for (const b of document.querySelectorAll('#themes .th')) b.setAttribute('aria-checked', b.dataset.v === s.theme);
  for (const [id, v] of [['font', s.font], ['lh', String(s.lh)], ['speed', String(s.speed)]])
    for (const b of document.querySelectorAll(`#${id} button`)) b.setAttribute('aria-checked', b.dataset.v === v);
  $('#fs').value = s.fs; $('#fsV').textContent = s.fs + ' px';
  $('#zoom').value = s.zoom; $('#zV').textContent = s.zoom + '%';
  $('#measure').value = s.measure; $('#mV').textContent = `~${Math.round(s.measure / (s.fs * 0.5))} ký tự/dòng`;
  $('#lhV').textContent = String(s.lh).replace('.', ',');
  $('#spV').textContent = { 0.7: 'Chậm', 1: 'Vừa', 1.5: 'Nhanh' }[s.speed] || '';
  $('#smooth').setAttribute('aria-checked', s.smooth); $('#justify').setAttribute('aria-checked', s.justify);
}
function set(patch) { store.saveSettings(patch); applySettings(); }

// ---------- thư viện ----------
function counts() {
  const all = visibleBooks();
  $('#nAll').textContent = all.length || '';
  $('#nReading').textContent = all.filter(b => b.percent > 0 && !b.done).length || '';
  $('#nDone').textContent = all.filter(b => b.done).length || '';
  $('#nMarks').textContent = all.reduce((s, b) => s + (b.bookmarks?.length || 0), 0) || '';
}
function renderLibrary() {
  counts(); status();
  for (const b of document.querySelectorAll('#nav button')) b.setAttribute('aria-current', b.dataset.f === filter);
  const lib = $('#lib');
  let books = visibleBooks();
  const q = query.trim().toLowerCase();
  if (q) books = books.filter(b => `${b.title} ${b.author}`.toLowerCase().includes(q));
  if (filter === 'reading') books = books.filter(b => b.percent > 0 && !b.done);
  if (filter === 'done') books = books.filter(b => b.done);
  books.sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0));

  if (filter === 'marks') { renderMarks(lib); return; }
  if (!visibleBooks().length && !q && filter === 'all') {
    const fs = dir.supported;
    lib.innerHTML = `<div class="drop">
      <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/></svg>
      <h2>Tủ sách đang trống</h2>
      <p>${fs ? 'Kết nối một thư mục chứa ebook trên máy, app sẽ tự nhận mọi cuốn EPUB, PDF, TXT, FB2, CBZ trong đó.' : 'Kéo thả file ebook vào đây, hoặc bấm Thêm sách. Hỗ trợ EPUB, PDF, TXT, FB2 và truyện tranh CBZ.'}</p>
      <div class="row">${fs ? '<button class="btn" data-act="folder">Kết nối thư mục sách</button>' : ''}<button class="btn ${fs ? 'ghost' : ''}" data-act="add">Chọn file sách…</button></div></div>`;
    renderSideList(); return;
  }
  const last = !q && filter === 'all' ? visibleBooks().filter(b => b.lastReadAt && !b.done).sort((a, b) => b.lastReadAt - a.lastReadAt)[0] : null;
  const title = { all: 'Thư viện', reading: 'Đang đọc', done: 'Đã đọc' }[filter];
  lib.innerHTML = `<h1>${title}</h1><p class="sub">${books.length} cuốn${q ? ` khớp “${esc(query)}”` : ''}</p>
    ${last ? `<button class="hero" data-open="${esc(last.id)}">${coverHTML(last)}<div style="flex:1"><div class="k">ĐỌC TIẾP</div><h2>${esc(last.title)}</h2><div class="a">${esc(last.author || '')}</div><div class="bar"><i style="width:${pct(last.percent)}"></i></div><div class="p">${pct(last.percent)} · ${esc(last.chapter || '')} · ${ago(last.lastReadAt)}</div></div><span class="btn go">Đọc tiếp</span></button>` : ''}
    <div class="grid">${books.map(b => `<div class="card">
      <button data-open="${esc(b.id)}" style="display:flex;flex-direction:column;gap:9px;text-align:left">${coverHTML(b)}<span class="t">${esc(b.title)}</span><span class="a">${esc(b.author || ' ')}</span></button>
      <div class="meta"><span class="fmt">${esc((b.format || '').toUpperCase())}</span>${b.done ? 'Đã đọc' : b.percent ? `<div class="bar"><i style="width:${pct(b.percent)}"></i></div>${pct(b.percent)}` : 'Chưa đọc'}</div>
      <button class="x" data-del="${esc(b.id)}" aria-label="Gỡ khỏi thư viện" title="Gỡ khỏi thư viện">✕</button></div>`).join('') || '<p class="empty">Không có cuốn nào.</p>'}</div>`;
  renderSideList();
}
function renderMarks(lib) {
  const items = [];
  for (const b of visibleBooks()) for (const m of b.bookmarks || []) items.push({ b, m });
  items.sort((x, y) => y.m.at - x.m.at);
  lib.innerHTML = `<h1>Bookmark</h1><p class="sub">${items.length} vị trí đã đánh dấu</p><div class="marks">${items.map(({ b, m }) =>
    `<button class="mk" data-open="${esc(b.id)}" data-mark="${esc(m.id)}">${coverHTML(b)}<div><b>${esc(b.title)}</b><span>${esc(m.snippet || m.label || '')}</span><small>${esc(m.label || '')} · ${pct(m.pct)} · ${ago(m.at)}</small></div></button>`).join('') || '<p class="empty">Chưa có bookmark. Khi đọc, bấm biểu tượng bookmark hoặc Ctrl B.</p>'}</div>`;
  renderSideList();
}

// ---------- thanh bên ----------
function renderSide() {
  const c = $('#cur');
  const m = cur?.meta;
  c.hidden = !m;
  $('#tabs').hidden = !cur;
  if (m) c.innerHTML = `${coverHTML(m)}<div style="flex:1"><div class="t">${esc(m.title)}</div><div class="a">${esc(m.author || (m.format || '').toUpperCase())}</div><div class="bar"><i id="curBar" style="width:${pct(m.percent)}"></i></div><div class="p" id="curP">${pct(m.percent)}</div></div>`;
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', b.dataset.t === tab);
  renderSideList();
}
function renderSideList() {
  const list = $('#list'), lbl = $('#listLbl');
  if (!cur) {
    lbl.textContent = 'Đọc gần đây'; lbl.hidden = false;
    const rec = visibleBooks().filter(b => b.lastReadAt).sort((a, b) => b.lastReadAt - a.lastReadAt).slice(0, 8);
    list.innerHTML = rec.map(b => `<button data-open="${esc(b.id)}"><span style="flex:1"><span style="display:block;color:var(--ink)">${esc(b.title)}</span><small style="color:var(--ink3)">${pct(b.percent)} · ${ago(b.lastReadAt)}</small></span></button>`).join('') || '<div class="empty">Sách bạn mở sẽ hiện ở đây.</div>';
    return;
  }
  lbl.hidden = true;
  if (tab === 'toc') {
    const toc = cur.book.toc || [];
    list.innerHTML = toc.length ? toc.map((t, i) => `<button class="d${Math.min(t.depth, 2)}" data-toc="${i}"><span class="num">${t.depth ? '' : i + 1 - toc.slice(0, i).filter(x => x.depth).length}</span><span>${esc(t.label)}</span></button>`).join('')
      : '<div class="empty">Sách này không có mục lục.</div>';
    markToc(true);
  } else {
    const bms = [...(cur.meta.bookmarks || [])].sort((a, b) => a.pct - b.pct);
    list.innerHTML = bms.map(m => `<button class="bm" data-mark="${esc(m.id)}"><span>${esc(m.snippet || m.label || 'Bookmark')}</span><small>${esc(m.label || '')} · ${pct(m.pct)}</small></button>`).join('')
      || '<div class="empty">Chưa có bookmark trong sách này. Bấm biểu tượng bookmark trên thanh công cụ hoặc Ctrl B.</div>';
  }
}
function markToc(scroll) {
  if (!cur || tab !== 'toc') return;
  const toc = cur.book.toc || []; if (!toc.length) return;
  const pos = cur.view.getPos();
  let idx = -1;
  toc.forEach((t, i) => { const at = cur.book.kind === 'flow' ? t.ch <= pos.ch : t.page <= pos.page; if (at) idx = i; });
  if (idx === lastUI.toc && !scroll) return;
  lastUI.toc = idx;
  for (const b of document.querySelectorAll('#list [data-toc]')) b.classList.toggle('on', +b.dataset.toc === idx);
  const on = document.querySelector('#list .on');
  if (on) on.scrollIntoView({ block: scroll ? 'center' : 'nearest' });
}

// ---------- thêm sách ----------
async function addFiles(files) {
  files = [...files];
  if (!files.length) return;
  let ok = 0;
  for (const f of files) {
    const ext = extOf(f.name);
    if (LATER.includes(ext)) { toast(`.${ext.toUpperCase()} sẽ có ở bản sau — tạm thời chuyển sang EPUB bằng Calibre.`, 4200); continue; }
    if (!SUPPORTED.includes(ext)) { toast(`Bỏ qua ${f.name}: chưa hỗ trợ định dạng này.`); continue; }
    toast(`Đang thêm “${f.name}”…`, 8000);
    try {
      const bytes = await f.arrayBuffer();
      if (dir.ready) {
        // đã kết nối thư mục: chép sách vào thư mục để sách luôn nằm trên ổ cứng
        const path = await dir.write(f.name, bytes);
        await indexFile(path, path.split('/').pop(), bytes.byteLength, bytes);
      } else {
        const id = bookId(`${f.name}|${f.size}`);
        await store.putFile(id, f.name, bytes);
        await indexBytes({ id, src: 'idb', name: f.name, size: f.size }, bytes);
      }
      ok++;
    } catch (e) { console.error(e); toast(`Không mở được ${f.name}: ${e.message || e}`, 5000); }
  }
  if (ok) toast(`Đã thêm ${ok} cuốn vào thư viện.`);
  renderLibrary();
}
async function indexBytes(base, bytes) {
  const old = store.books.get(base.id);
  const book = await parseBook(bytes.slice ? bytes.slice(0) : bytes, base.name);
  const cover = await makeThumb(await book.coverBlob?.().catch(() => null));
  book.dispose?.();
  store.saveBook({ percent: 0, bookmarks: [], addedAt: Date.now(), ...old, ...base, hidden: false, removed: false, title: book.title, author: book.author || '', format: book.format, cover: cover || old?.cover || '' }, 300);
}
async function indexFile(path, name, size, bytes) {
  const id = bookId('dir:' + path.toLowerCase());
  const old = store.books.get(id);
  if (old && old.size === size && old.title) { if (old.hidden || old.removed) store.saveBook({ ...old, hidden: false, removed: false }); return; }
  bytes = bytes || await dir.read(path);
  await indexBytes({ id, src: 'fs', path, name, size }, bytes);
}

// ---------- thư mục sách trên máy (Edge/Chrome: File System Access) ----------
const dir = {
  supported: 'showDirectoryPicker' in window,
  root: null, ready: false,
  async load() { if (!this.root) this.root = (await idbGet('handles', 'root')) || null; return this.root; },
  async perm(ask, mode = 'readwrite') {
    if (!this.root) return false;
    const o = { mode };
    if ((await this.root.queryPermission(o)) === 'granted') return true;
    if (!ask) return false;
    return (await this.root.requestPermission(o)) === 'granted';
  },
  async pick() {
    const h = await window.showDirectoryPicker({ id: 'tusach', mode: 'readwrite', startIn: 'documents' });
    this.root = h; await idbPut('handles', 'root', h); return h;
  },
  async list() {
    const out = [];
    const walk = async (d, pre, depth) => {
      for await (const [name, h] of d.entries()) {
        if (name.startsWith('.')) continue;
        if (h.kind === 'directory') { if (depth < 3) await walk(h, pre + name + '/', depth + 1); }
        else if (SUPPORTED.includes(extOf(name))) { const f = await h.getFile(); out.push({ path: pre + name, name, size: f.size }); }
      }
    };
    await walk(this.root, '', 0);
    return out;
  },
  async handle(path, create = false) {
    const parts = path.split('/'); let d = this.root;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
    return d.getFileHandle(parts[parts.length - 1], { create });
  },
  async read(path) {
    if (!(await this.load()) || !(await this.perm(true, 'read'))) throw new Error('Cần cho phép app đọc thư mục sách — bấm “Mở lại thư mục” rồi chọn Cho phép.');
    return (await (await this.handle(path)).getFile()).arrayBuffer();
  },
  // chép sách mới vào thư mục; trùng tên mà khác nội dung thì thêm số (2), (3)…
  async write(name, bytes) {
    let n = name, k = 1;
    for (;;) {
      let f = null; try { f = await (await this.handle(n)).getFile(); } catch {}
      if (!f || f.size === bytes.byteLength) break;
      n = name.replace(/(\.[^.]+)?$/, m => ` (${++k})${m}`);
    }
    const w = await (await this.handle(n, true)).createWritable();
    await w.write(bytes); await w.close();
    return n;
  },
};
store.fsRead = p => dir.read(p);

async function connectFolder(fromClick, pickNew) {
  if (!dir.supported) { toast('Trình duyệt này chưa mở được thư mục. Hãy dùng Microsoft Edge hoặc Chrome trên máy tính, hoặc bấm Thêm sách.', 4500); return; }
  try {
    if (pickNew || !(await dir.load())) { if (!fromClick) return; await dir.pick(); }
    if (!(await dir.perm(fromClick))) { dir.ready = false; setFolderUI(); return; }
    dir.ready = true;
    store.saveSettings({ folderOk: true, folder: dir.root.name });
    setFolderUI();
    await scanFolder();
  } catch (e) {
    if (e?.name === 'AbortError') return;
    console.error(e); toast(`Không mở được thư mục: ${e.message || e}`, 5000);
  }
}
function setFolderUI() {
  const has = !!dir.root;
  $('#rescan').hidden = !has;
  $('#rescan').lastChild.textContent = dir.ready ? 'Quét lại thư mục' : 'Mở lại thư mục';
  $('#folderName').textContent = has ? dir.root.name : '';
  $('#folderGo').textContent = has ? 'Đổi thư mục khác…' : 'Chọn thư mục sách…';
  status();
}
async function scanFolder() {
  const found = await dir.list();
  let i = 0;
  for (const f of found) {
    i++;
    const old = store.books.get(bookId('dir:' + f.path.toLowerCase()));
    if (old?.removed) continue;                       // bạn đã gỡ khỏi thư viện thì không thêm lại
    if (old && old.size === f.size && old.title) { if (old.hidden) store.saveBook({ ...old, hidden: false }); continue; }
    $('#st').textContent = `Đang đọc thông tin sách ${i}/${found.length}…`;
    try { await indexFile(f.path, f.name, f.size); } catch (e) { console.warn(f.path, e); }
    renderLibrary();
  }
  // sách đã bị xoá/chuyển khỏi thư mục → ẩn khỏi thư viện (hiện lại nếu chép vào lại)
  const paths = new Set(found.map(f => f.path.toLowerCase()));
  for (const b of store.books.values()) if (b.src === 'fs' && !b.hidden && !paths.has((b.path || '').toLowerCase())) store.saveBook({ ...b, hidden: true });
  status(); renderLibrary();
  toast(found.length ? `Thư mục “${dir.root.name}” có ${found.length} cuốn sách.` : `Thư mục “${dir.root.name}” chưa có sách. Chép ebook vào đó rồi bấm Quét lại.`, 3800);
}

// ---------- mở sách ----------
async function openBook(id, markId) {
  const meta = store.books.get(id);
  if (!meta) return;
  closeBook();
  app.dataset.view = 'reader';
  $('#cTitle').textContent = meta.title; $('#cSub').textContent = meta.author || '';
  const scroll = $('#scroll');
  scroll.innerHTML = `<div class="loading"><div><div class="spin"></div>Đang mở sách…</div></div>`;
  try {
    const bytes = await store.readBytes(meta);
    const book = await parseBook(bytes, meta.name || meta.path || meta.title);
    const s = S();
    const opts = { onScroll: onScroll, speed: s.speed, smooth: s.smooth, zoom: s.zoom / 100 };
    const view = book.kind === 'flow' ? new FlowView(scroll, book, opts) : new PagedView(scroll, book, opts);
    cur = { meta: { ...meta }, book, view };
    $('#panel').dataset.kind = book.kind === 'flow' ? 'flow' : 'paged';
    applySettings(false);
    if (book.kind === 'flow') view.estimate();
    buildTicks();
    renderSide();
    const mark = markId && meta.bookmarks?.find(m => m.id === markId);
    const pos = mark?.pos || meta.pos;
    requestAnimationFrame(() => {
      if (pos) view.goTo(pos); else view.goTo(book.kind === 'flow' ? { ch: 0, frac: 0 } : { page: 0, frac: 0 });
      // lần dựng đầu có thể đổi chiều cao các chương lân cận → căn lại một lần nữa
      setTimeout(() => { if (cur?.view === view && pos) view.goTo(pos); onScroll(); }, 120);
      scroll.focus({ preventScroll: true });
    });
    if (!meta.lastReadAt || !meta.title) store.saveBook({ ...store.books.get(id), lastReadAt: Date.now() });
  } catch (e) {
    console.error(e);
    scroll.innerHTML = `<div class="loading"><div class="err"><b>Không mở được sách này</b>${esc(e.message || String(e))}<p><button class="btn ghost" data-act="back">Về thư viện</button></p></div></div>`;
  }
}
function closeBook() {
  if (!cur) return;
  saveProgress(true);
  cur.view.destroy();
  cur = null;
  lastUI = {};
  $('#panel').dataset.kind = '';
}
function backToLibrary() {
  closeBook();
  app.dataset.view = 'library';
  $('#cTitle').textContent = 'Thư viện'; $('#cSub').textContent = '';
  renderSide(); renderLibrary();
}

// ---------- tiến độ, mỗi khung hình khi cuộn ----------
let uiRaf = 0;
function onScroll() {
  if (!cur || uiRaf) return;
  uiRaf = requestAnimationFrame(() => {
    uiRaf = 0;
    if (!cur) return;
    const v = cur.view, pos = v.getPos(), p = v.percent(pos);
    $('#fill').style.transform = `scaleX(${p})`;
    $('#knob').style.left = `${p * 100}%`;
    const st = v.status(pos);
    const txt = pct(p);
    if (txt !== lastUI.p) {
      lastUI.p = txt;
      $('#bLeft').innerHTML = `<b>${txt}</b>`;
      $('#scrub').setAttribute('aria-valuenow', Math.round(p * 100));
      const cb = $('#curBar'), cp = $('#curP'); if (cb) cb.style.width = txt; if (cp) cp.textContent = txt;
    }
    if (st.left !== lastUI.left) { lastUI.left = st.left; $('#bRight').textContent = st.left; }
    if (st.chapter !== lastUI.ch) { lastUI.ch = st.chapter; $('#cSub').textContent = [cur.meta.author, st.chapter].filter(Boolean).join(' · '); }
    const near = nearMark(p);
    if (!!near !== lastUI.bm) { lastUI.bm = !!near; $('#bmBtn').classList.toggle('bmon', !!near); $('#bmBtn').setAttribute('aria-pressed', !!near); }
    markToc(false);
    clearTimeout(saveT); saveT = setTimeout(() => saveProgress(), 1200);
  });
}
function saveProgress(now) {
  if (!cur) return;
  const v = cur.view, pos = v.getPos(), p = v.percent(pos);
  const m = store.books.get(cur.meta.id); if (!m) return;
  const st = v.status(pos);
  const next = { ...m, pos, percent: p, chapter: st.chapter, lastReadAt: Date.now(), done: p >= 0.995 || m.done && p > 0.9 };
  cur.meta = next;
  store.saveBook(next, now ? 0 : 1500);
}
function nearMark(p) { return (cur?.meta.bookmarks || []).find(m => Math.abs(m.pct - p) < 0.0025); }

// ---------- bookmark ----------
function snippetAt() {
  const r = $('#scroll').getBoundingClientRect();
  for (const dy of [30, 60, 100, 160]) {
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + dy);
    const blk = el?.closest?.('p,h1,h2,h3,h4,li,blockquote,div');
    const t = blk && $('#scroll').contains(blk) ? blk.textContent.replace(/\s+/g, ' ').trim() : '';
    if (t.length > 12) return t.length > 110 ? t.slice(0, 108) + '…' : t;
  }
  return '';
}
function toggleBookmark() {
  if (!cur) return;
  const v = cur.view, pos = v.getPos(), p = v.percent(pos);
  const m = { ...store.books.get(cur.meta.id) };
  const near = nearMark(p);
  if (near) { m.bookmarks = m.bookmarks.filter(b => b !== near); toast('Đã bỏ bookmark'); }
  else {
    const st = v.status(pos);
    const label = cur.book.kind === 'flow' ? st.chapter || 'Bookmark' : `Trang ${pos.page + 1}${st.chapter ? ' · ' + st.chapter : ''}`;
    m.bookmarks = [...(m.bookmarks || []), { id: Date.now().toString(36), pos, pct: p, label, snippet: cur.book.kind === 'flow' ? snippetAt() : '', at: Date.now() }];
    toast('Đã bookmark vị trí này');
  }
  cur.meta = m; store.saveBook(m, 300);
  lastUI.bm = null; buildTicks(); onScroll(); counts();
  if (tab === 'marks') renderSideList();
}

// ---------- thanh tiến độ: mốc chương, bookmark, kéo để nhảy ----------
function buildTicks() {
  if (!cur) return;
  const b = cur.book, out = [];
  if (b.kind === 'flow') {
    let acc = 0; const at = [];
    b.chapters.forEach((c, i) => { at[i] = acc / b.total; acc += c.len; });
    const tops = (b.toc || []).filter(t => t.depth === 0);
    const chs = tops.length ? [...new Set(tops.map(t => t.ch))] : b.chapters.map((_, i) => i);
    if (chs.length <= 80) for (const ch of chs) if (ch > 0) out.push(`<i class="tick" style="left:${at[ch] * 100}%"></i>`);
  } else {
    const tops = (b.toc || []).filter(t => t.depth === 0);
    if (tops.length <= 80) for (const t of tops) if (t.page > 0) out.push(`<i class="tick" style="left:${t.page / b.count * 100}%"></i>`);
  }
  for (const m of cur.meta.bookmarks || []) out.push(`<i class="bmk" style="left:${m.pct * 100}%"></i>`);
  $('#ticks').innerHTML = out.join('');
}
function scrubInit() {
  const sc = $('#scrub'), tip = $('#tip');
  const frac = e => { const r = sc.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const label = f => {
    if (!cur) return '';
    const b = cur.book;
    if (b.kind === 'flow') { let t = f * b.total, acc = 0, i = 0; for (; i < b.chapters.length - 1; i++) { if (acc + b.chapters[i].len >= t) break; acc += b.chapters[i].len; } return `${pct(f)} · ${b.chapterNames[i] || ''}`; }
    return `Trang ${Math.min(b.count, Math.floor(f * b.count) + 1)}`;
  };
  sc.addEventListener('pointermove', e => { tip.textContent = label(frac(e)); tip.style.left = `${frac(e) * 100}%`; if (sc.classList.contains('drag')) cur?.view.goToPercent(frac(e)); });
  sc.addEventListener('pointerdown', e => { if (!cur) return; sc.setPointerCapture(e.pointerId); sc.classList.add('drag'); cur.view.goToPercent(frac(e)); });
  const end = () => { sc.classList.remove('drag'); onScroll(); };
  sc.addEventListener('pointerup', end); sc.addEventListener('pointercancel', end);
  sc.addEventListener('keydown', e => {
    if (!cur) return;
    const p = cur.view.percent();
    if (e.key === 'ArrowRight') { cur.view.goToPercent(Math.min(1, p + 0.01)); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { cur.view.goToPercent(Math.max(0, p - 0.01)); e.preventDefault(); }
  });
}

// ---------- trạng thái, cài app, chạy offline ----------
function status() {
  const n = visibleBooks().length;
  const needPerm = dir.root && !dir.ready;
  $('#dot').classList.toggle('off', !!needPerm);
  $('#st').textContent = dir.ready ? `${n} cuốn · thư mục “${dir.root.name}”` : needPerm ? `${n} cuốn · cần mở lại thư mục` : `${n} cuốn · lưu trong máy này`;
  $('#st').title = navigator.onLine ? 'Đang có mạng' : 'Đang offline — app vẫn dùng bình thường';
}
let installEvt = null;
async function setupApp() {
  // giữ dữ liệu bền: trình duyệt không tự xoá sách khi máy đầy
  try { await navigator.storage?.persist?.(); } catch {}
  if (dir.supported) {
    $('#folderRow').hidden = false;
    if (await dir.load()) { dir.ready = await dir.perm(false); setFolderUI(); if (dir.ready) scanFolder(); }
    else setFolderUI();
  }
  // nút "Cài thành app" khi trình duyệt cho phép
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#install').hidden = false; });
  addEventListener('appinstalled', () => { $('#install').hidden = true; toast('Đã cài Tủ Sách. Từ giờ mở từ menu Start, kể cả khi không có mạng.', 4500); });
  $('#install').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#install').hidden = true; };
  // mở file sách bằng "Open with → Tủ Sách" trong File Explorer
  if ('launchQueue' in window) launchQueue.setConsumer(async p => {
    if (!p.files?.length) return;
    const files = await Promise.all(p.files.map(h => h.getFile()));
    await addFiles(files);
  });
  // service worker: chạy offline + tự cập nhật
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'activated' && hadController) toast('Đã tải bản cập nhật mới — sẽ dùng từ lần mở app sau.', 4200); });
      });
    } catch (e) { console.warn('sw', e); }
  }
  addEventListener('online', status); addEventListener('offline', status);
}
const hadController = !!navigator.serviceWorker?.controller;

// ---------- sự kiện ----------
function bind() {
  document.addEventListener('click', e => {
    const t = e.target.closest('button,[data-open]');
    if (!t) { if (!e.target.closest('#panel')) closePanel(); return; }
    if (!t.closest('#panel') && t.id !== 'aaBtn') closePanel();
    if (t.dataset.del) {
      e.stopPropagation();
      if (!t.classList.contains('ask')) { t.classList.add('ask'); t.textContent = 'Gỡ?'; setTimeout(() => { t.classList.remove('ask'); t.textContent = '✕'; }, 3000); return; }
      const b = store.books.get(t.dataset.del);
      if (b?.src === 'fs') store.saveBook({ ...b, removed: true }); else store.removeBook(t.dataset.del);
      toast(b?.src === 'fs' ? 'Đã ẩn khỏi thư viện (file vẫn nằm trong thư mục).' : 'Đã gỡ khỏi thư viện.');
      renderLibrary(); status(); return;
    }
    if (t.dataset.open) { openBook(t.dataset.open, t.dataset.mark); return; }
    if (t.dataset.toc != null && cur) {
      const it = cur.book.toc[+t.dataset.toc];
      if (cur.book.kind === 'flow') cur.view.goToAnchor(it.ch, it.anchor); else cur.view.goTo({ page: it.page, frac: 0 });
      return;
    }
    if (t.dataset.mark && cur) { const m = cur.meta.bookmarks.find(x => x.id === t.dataset.mark); if (m) cur.view.goTo(m.pos); return; }
    if (t.dataset.f) { filter = t.dataset.f; if (cur) backToLibrary(); else renderLibrary(); return; }
    if (t.dataset.t) { tab = t.dataset.t; renderSide(); return; }
    if (t.dataset.act === 'add') $('#file').click();
    if (t.dataset.act === 'folder') connectFolder(true);
    if (t.dataset.act === 'back') backToLibrary();
  });
  $('#file').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  $('#add').onclick = () => $('#file').click();
  $('#rescan').onclick = () => connectFolder(true);
  $('#back').onclick = backToLibrary;
  $('#cur').onclick = () => { if (cur) cur.view.goTo(cur.view.getPos()); };
  $('#toggleSide').onclick = () => { const on = !S().side; store.saveSettings({ side: on }); app.classList.toggle('noside', !on); if (cur?.view instanceof FlowView) setTimeout(() => cur?.view.relayout(() => {}), 340); };
  $('#q').addEventListener('input', e => { query = e.target.value; if (cur && query) backToLibrary(); else renderLibrary(); });
  $('#bmBtn').onclick = toggleBookmark;
  $('#fsBtn').onclick = () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : app.requestFullscreen()).catch(() => toast('Không bật được toàn màn hình ở đây.')); };
  $('#aaBtn').onclick = () => { const p = $('#panel'); p.hidden ? openPanel() : closePanel(); };
  $('#gear').onclick = () => openPanel();
  for (const id of ['themes', 'font', 'lh', 'speed']) $('#' + id).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const key = { themes: 'theme', font: 'font', lh: 'lh', speed: 'speed' }[id];
    set({ [key]: key === 'lh' || key === 'speed' ? +b.dataset.v : b.dataset.v });
  });
  let rT;
  for (const id of ['fs', 'measure', 'zoom']) $('#' + id).addEventListener('input', e => {
    const v = +e.target.value;
    // cập nhật số ngay, dàn lại trang sau khi kéo xong một chút để không giật
    if (id === 'fs') $('#fsV').textContent = v + ' px'; if (id === 'zoom') $('#zV').textContent = v + '%';
    clearTimeout(rT); rT = setTimeout(() => set({ [id]: v }), 90);
  });
  $('#smooth').onclick = () => set({ smooth: !S().smooth });
  $('#justify').onclick = () => set({ justify: !S().justify });
  $('#reset').onclick = () => { set({ theme: DEF.theme, fs: DEF.fs, font: DEF.font, lh: DEF.lh, measure: DEF.measure, justify: DEF.justify, speed: DEF.speed, smooth: DEF.smooth, zoom: DEF.zoom }); };
  $('#folderGo').onclick = () => connectFolder(true, true);
  scrubInit();

  // kéo thả file
  let dragN = 0;
  addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { dragN++; app.classList.add('dropping'); } });
  addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; app.classList.remove('dropping'); } });
  addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  addEventListener('drop', e => { e.preventDefault(); dragN = 0; app.classList.remove('dropping'); if (e.dataTransfer?.files?.length) { if (cur) backToLibrary(); addFiles(e.dataTransfer.files); } });

  // bàn phím
  addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
    if (e.key === 'Escape') { if (!$('#panel').hidden) closePanel(); else if (typing) document.activeElement.blur(); return; }
    if (!cur || typing) return;
    const v = cur.view, sc = v.scroller;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleBookmark(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+' || e.key === '-')) {
      e.preventDefault();
      const d = e.key === '-' ? -1 : 1;
      if (cur.book.kind === 'flow') set({ fs: Math.max(14, Math.min(30, S().fs + d)) }); else set({ zoom: Math.max(60, Math.min(220, S().zoom + d * 10)) });
      return;
    }
    if (e.target.closest?.('#scrub') || e.altKey || e.ctrlKey) return;
    const k = e.key;
    if (k === 'ArrowDown') sc.scrollBy(90); else if (k === 'ArrowUp') sc.scrollBy(-90);
    else if (k === 'PageDown' || k === 'ArrowRight' || (k === ' ' && !e.shiftKey)) v.page(1);
    else if (k === 'PageUp' || k === 'ArrowLeft' || (k === ' ' && e.shiftKey)) v.page(-1);
    else if (k === 'Home') sc.scrollTo(0); else if (k === 'End') sc.scrollTo(1e9);
    else return;
    e.preventDefault();
  });
  addEventListener('pagehide', () => saveProgress(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(true); });
}
function openPanel() { const p = $('#panel'); p.hidden = false; $('#aaBtn').setAttribute('aria-expanded', 'true'); $('#aaBtn').setAttribute('aria-pressed', 'true'); }
function closePanel() { const p = $('#panel'); if (p.hidden) return; p.hidden = true; $('#aaBtn').setAttribute('aria-expanded', 'false'); $('#aaBtn').setAttribute('aria-pressed', 'false'); }

// ---------- khởi động ----------
bind();
store.init(() => {
  applySettings(false); status();
  if (!cur) renderLibrary(); else renderSide();
});
applySettings(false);
status();
renderLibrary();
renderSide();
setupApp();
