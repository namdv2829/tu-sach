// Chuyển mọi định dạng về một mô hình sách chung.
// Sách dạng chữ (EPUB, FB2, TXT): { kind:'flow', title, author, chapters:[{html, len, title}], toc:[{label, ch, anchor, depth}], cover }
// Sách dạng trang (PDF, CBZ):     { kind:'pdf'|'images', title, author, ... } — được dựng bởi paged.js

const JSZip = window.JSZip;

export const SUPPORTED = ['epub', 'pdf', 'txt', 'fb2', 'cbz', 'zip'];
export const LATER = ['mobi', 'azw', 'azw3', 'prc', 'djvu'];

export function extOf(name) { const m = /\.([a-z0-9]+)$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; }

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function cleanName(name) { return name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(); }

// ---------- Làm sạch HTML của sách ----------
const KEEP = new Set(['p', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'i', 'strong', 'b', 'u', 's', 'sub', 'sup', 'small', 'br', 'hr',
  'blockquote', 'pre', 'code', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption',
  'figure', 'figcaption', 'img', 'a', 'section', 'article', 'aside', 'header', 'footer', 'ruby', 'rt', 'rp', 'cite', 'q', 'abbr', 'mark', 'del', 'ins', 'kbd', 'var', 'big']);
const DROP = new Set(['script', 'style', 'link', 'meta', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'audio', 'video', 'canvas', 'noscript', 'template', 'math', 'head', 'title', 'base']);
const RENAME = { nav: 'div', center: 'div', main: 'div', font: 'span', tt: 'code', strike: 's' };

// resolveHref(href) → { ch, frag } | { url } | null ; resolveImg(src) → đường dẫn trong gói (zip) hoặc data URL
function sanitizeInto(src, dst, ctx) {
  for (const node of Array.from(src.childNodes)) {
    if (node.nodeType === 3) { dst.appendChild(dst.ownerDocument.createTextNode(node.nodeValue)); continue; }
    if (node.nodeType !== 1) continue;
    let tag = (node.localName || node.nodeName).toLowerCase();
    if (DROP.has(tag)) continue;
    if (tag === 'svg') {
      const im = node.querySelector('image');
      const href = im && (im.getAttribute('href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || im.getAttribute('xlink:href'));
      if (href) { const img = dst.ownerDocument.createElement('img'); setImg(img, href, ctx); dst.appendChild(img); }
      continue;
    }
    tag = RENAME[tag] || tag;
    if (!KEEP.has(tag)) { sanitizeInto(node, dst, ctx); continue; } // bỏ thẻ lạ, giữ nội dung
    const el = dst.ownerDocument.createElement(tag);
    const id = node.getAttribute('id') || node.getAttribute('name');
    if (id) el.id = `c${ctx.ch}-${id}`;
    if (tag === 'img') { setImg(el, node.getAttribute('src') || '', ctx); const alt = node.getAttribute('alt'); if (alt) el.alt = alt; }
    else if (tag === 'a') {
      const h = node.getAttribute('href');
      const r = h ? ctx.resolveHref(h) : null;
      if (r?.url) { el.href = r.url; el.target = '_blank'; el.rel = 'noopener'; }
      else if (r) { el.setAttribute('data-link', `${r.ch}#${r.frag || ''}`); el.href = '#'; }
    } else if (tag === 'td' || tag === 'th') {
      for (const a of ['colspan', 'rowspan']) { const v = node.getAttribute(a); if (v && /^\d+$/.test(v)) el.setAttribute(a, v); }
    }
    const align = (node.getAttribute('style') || '').match(/text-align\s*:\s*(center|right)/i) || (node.getAttribute('class') || '').match(/\b(center|right)\b/i);
    if (align && /^(p|div|h\d)$/.test(tag)) el.setAttribute('data-align', align[1].toLowerCase());
    sanitizeInto(node, el, ctx);
    dst.appendChild(el);
  }
}
function setImg(img, src, ctx) {
  const r = ctx.resolveImg(src);
  if (!r) return;
  if (r.startsWith('data:image/')) img.setAttribute('src', r);
  else img.setAttribute('data-zip', r);
  img.setAttribute('loading', 'lazy');
  img.setAttribute('decoding', 'async');
}
function textLen(html) { return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').length; }

// ---------- Đường dẫn trong gói ----------
function dirOf(p) { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); }
function joinPath(base, rel) {
  rel = decodeURIComponentSafe(rel.split('#')[0].split('?')[0]);
  if (/^[a-z]+:/i.test(rel)) return rel;
  const parts = (rel.startsWith('/') ? rel.slice(1) : dirOf(base) + rel).split('/');
  const out = [];
  for (const s of parts) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); }
  return out.join('/');
}
function decodeURIComponentSafe(s) { try { return decodeURIComponent(s); } catch { return s; } }
function parseXML(text, type = 'application/xml') {
  const d = new DOMParser().parseFromString(text, type);
  if (d.getElementsByTagName('parsererror').length) return null;
  return d;
}
const byTag = (root, name) => Array.from(root.getElementsByTagNameNS('*', name));
const firstText = (root, name) => (byTag(root, name)[0]?.textContent || '').trim();

// ---------- EPUB ----------
export async function parseEPUB(bytes, fileName) {
  const zip = await JSZip.loadAsync(bytes);
  const files = {};
  zip.forEach((p, f) => { if (!f.dir) files[p] = f; });
  const findFile = p => files[p] || files[Object.keys(files).find(k => k.toLowerCase() === p.toLowerCase())];
  const container = parseXML(await findFile('META-INF/container.xml').async('string'));
  const opfPath = byTag(container, 'rootfile')[0].getAttribute('full-path');
  const opf = parseXML(await findFile(opfPath).async('string'));
  const manifest = {};
  for (const it of byTag(opf, 'item')) manifest[it.getAttribute('id')] = { href: joinPath(opfPath, it.getAttribute('href')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' };
  const title = firstText(opf, 'title') || cleanName(fileName);
  const author = byTag(opf, 'creator').map(n => n.textContent.trim()).filter(Boolean).join(', ');
  const spine = byTag(opf, 'itemref').filter(i => i.getAttribute('linear') !== 'no' || true).map(i => manifest[i.getAttribute('idref')]).filter(Boolean)
    .filter(m => /html|xml/.test(m.type) || /\.x?html?$/i.test(m.href));
  const chIndex = {}; spine.forEach((m, i) => (chIndex[m.href] = i));

  // bìa
  let coverPath = Object.values(manifest).find(m => /cover-image/.test(m.props))?.href;
  if (!coverPath) {
    const metaCover = byTag(opf, 'meta').find(m => m.getAttribute('name') === 'cover');
    const id = metaCover?.getAttribute('content');
    if (id && manifest[id]) coverPath = manifest[id].href;
  }
  if (!coverPath) coverPath = Object.values(manifest).find(m => /image/.test(m.type) && /cover/i.test(m.href))?.href;

  const imgCache = {};
  const book = {
    kind: 'flow', format: 'epub', title, author, chapters: [], toc: [],
    async imageURL(p) {
      if (imgCache[p]) return imgCache[p];
      const f = findFile(p); if (!f) return '';
      const blob = await f.async('blob');
      const type = manifest[Object.keys(manifest).find(k => manifest[k].href === p)]?.type || (/\.svg$/i.test(p) ? 'image/svg+xml' : '');
      return (imgCache[p] = URL.createObjectURL(type ? new Blob([blob], { type }) : blob));
    },
    async coverBlob() { const f = coverPath && findFile(coverPath); return f ? f.async('blob') : null; },
    dispose() { for (const u of Object.values(imgCache)) URL.revokeObjectURL(u); },
  };

  for (let i = 0; i < spine.length; i++) {
    const m = spine[i];
    const f = findFile(m.href);
    if (!f) { book.chapters.push({ html: '', len: 0 }); continue; }
    const raw = await f.async('string');
    let doc = parseXML(raw, 'application/xhtml+xml') || new DOMParser().parseFromString(raw, 'text/html');
    const body = doc.body || byTag(doc, 'body')[0] || doc.documentElement;
    const holder = document.implementation.createHTMLDocument('').createElement('div');
    const ctx = {
      ch: i,
      resolveHref(h) {
        if (/^(https?:)/i.test(h)) return { url: h };
        if (/^[a-z]+:/i.test(h)) return null;
        const [p, frag = ''] = h.split('#');
        const target = p ? joinPath(m.href, p) : m.href;
        const ch = chIndex[target];
        return ch === undefined ? null : { ch, frag };
      },
      resolveImg(s) { if (!s) return null; if (/^data:image\//i.test(s)) return s; return /^[a-z]+:/i.test(s) ? null : joinPath(m.href, s); },
    };
    sanitizeInto(body, holder, ctx);
    const html = holder.innerHTML;
    book.chapters.push({ html, len: textLen(html) });
  }

  // mục lục: EPUB3 nav hoặc EPUB2 ncx
  const navItem = Object.values(manifest).find(m => /\bnav\b/.test(m.props));
  const ncxItem = Object.values(manifest).find(m => /ncx/.test(m.type));
  const addToc = (label, href, base, depth) => {
    if (!label) return;
    const [p, frag = ''] = href.split('#');
    const ch = chIndex[p ? joinPath(base, p) : base];
    if (ch !== undefined) book.toc.push({ label: label.replace(/\s+/g, ' ').trim(), ch, anchor: frag, depth });
  };
  try {
    if (navItem && findFile(navItem.href)) {
      const nd = parseXML(await findFile(navItem.href).async('string'), 'application/xhtml+xml') || new DOMParser().parseFromString(await findFile(navItem.href).async('string'), 'text/html');
      const navs = byTag(nd, 'nav');
      const nav = navs.find(n => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '')) || navs[0];
      const walk = (ol, depth) => { for (const li of Array.from(ol.children).filter(c => c.localName === 'li')) {
        const a = Array.from(li.children).find(c => c.localName === 'a' || c.localName === 'span');
        if (a && a.getAttribute('href')) addToc(a.textContent, a.getAttribute('href'), navItem.href, depth);
        const sub = Array.from(li.children).find(c => c.localName === 'ol'); if (sub) walk(sub, depth + 1);
      } };
      const ol = nav && byTag(nav, 'ol')[0]; if (ol) walk(ol, 0);
    }
    if (!book.toc.length && ncxItem && findFile(ncxItem.href)) {
      const nd = parseXML(await findFile(ncxItem.href).async('string'));
      const walk = (parent, depth) => { for (const np of Array.from(parent.children).filter(c => c.localName === 'navPoint')) {
        addToc(firstText(np, 'text'), byTag(np, 'content')[0]?.getAttribute('src') || '', ncxItem.href, depth);
        walk(np, depth + 1);
      } };
      const map = nd && byTag(nd, 'navMap')[0]; if (map) walk(map, 0);
    }
  } catch (e) { console.warn('toc', e); }
  finishFlow(book);
  return book;
}

// ---------- FB2 ----------
export async function parseFB2(bytes, fileName) {
  const text = decodeText(bytes, true);
  const doc = parseXML(text);
  if (!doc) throw new Error('File FB2 bị lỗi cấu trúc');
  const info = byTag(doc, 'title-info')[0] || doc;
  const title = firstText(info, 'book-title') || cleanName(fileName);
  const au = byTag(info, 'author')[0];
  const author = au ? ['first-name', 'middle-name', 'last-name'].map(n => firstText(au, n)).filter(Boolean).join(' ') : '';
  const bins = {};
  for (const b of byTag(doc, 'binary')) bins[b.getAttribute('id')] = `data:${b.getAttribute('content-type') || 'image/jpeg'};base64,${b.textContent.replace(/\s+/g, '')}`;
  const imgHref = el => (el.getAttribute('l:href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || el.getAttribute('href') || '').replace(/^#/, '');
  const book = { kind: 'flow', format: 'fb2', title, author, chapters: [], toc: [] };
  const conv = (node) => {
    let out = '';
    for (const n of Array.from(node.childNodes)) {
      if (n.nodeType === 3) { out += esc(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.localName;
      const inner = () => conv(n);
      switch (t) {
        case 'p': out += `<p>${inner()}</p>`; break;
        case 'title': out += `<h2>${Array.from(n.children).map(c => conv(c)).join('<br>') || inner()}</h2>`; break;
        case 'subtitle': out += `<h3>${inner()}</h3>`; break;
        case 'emphasis': out += `<em>${inner()}</em>`; break;
        case 'strong': out += `<strong>${inner()}</strong>`; break;
        case 'strikethrough': out += `<s>${inner()}</s>`; break;
        case 'sup': case 'sub': case 'code': out += `<${t}>${inner()}</${t}>`; break;
        case 'epigraph': case 'cite': out += `<blockquote>${inner()}</blockquote>`; break;
        case 'text-author': out += `<p data-align="right"><em>${inner()}</em></p>`; break;
        case 'poem': case 'stanza': out += `<div class="poem">${inner()}</div>`; break;
        case 'v': out += `<p class="v">${inner()}</p>`; break;
        case 'empty-line': out += '<br>'; break;
        case 'image': { const b = bins[imgHref(n)]; if (b) out += `<img src="${esc(b)}" loading="lazy" decoding="async">`; break; }
        case 'a': out += inner(); break;
        case 'section': out += `<section>${inner()}</section>`; break;
        case 'table': out += `<table>${inner()}</table>`; break;
        case 'tr': out += `<tr>${inner()}</tr>`; break;
        case 'td': case 'th': out += `<${t}>${inner()}</${t}>`; break;
        default: out += inner();
      }
    }
    return out;
  };
  const bodies = byTag(doc, 'body').filter(b => b.getAttribute('name') !== 'notes');
  for (const body of bodies) {
    const secs = Array.from(body.children).filter(c => c.localName === 'section');
    const pre = Array.from(body.children).filter(c => c.localName !== 'section');
    if (pre.length) { const html = pre.map(conv1 => conv({ childNodes: [conv1] })).join(''); if (textLen(html) > 0 || /<img/.test(html)) book.chapters.push({ html, len: textLen(html) }); }
    for (const s of (secs.length ? secs : [body])) {
      const ch = book.chapters.length;
      const ttl = Array.from(s.children).find(c => c.localName === 'title');
      if (ttl) book.toc.push({ label: ttl.textContent.replace(/\s+/g, ' ').trim(), ch, anchor: '', depth: 0 });
      const html = conv(s);
      book.chapters.push({ html, len: textLen(html) });
    }
  }
  const coverImg = byTag(doc, 'coverpage')[0]?.getElementsByTagNameNS('*', 'image')[0];
  const coverData = coverImg && bins[imgHref(coverImg)];
  book.coverBlob = async () => coverData ? (await fetch(coverData)).blob() : null;
  finishFlow(book);
  return book;
}

// ---------- TXT ----------
export function decodeText(bytes, xml = false) {
  const u8 = new Uint8Array(bytes);
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8);
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8);
  if (xml) {
    const head = new TextDecoder('latin1').decode(u8.slice(0, 200));
    const m = /encoding=["']([\w-]+)["']/i.exec(head);
    if (m && !/utf-?8/i.test(m[1])) { try { return new TextDecoder(m[1]).decode(u8); } catch {} }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); }
  catch { return new TextDecoder('windows-1258').decode(u8); } // bảng mã tiếng Việt cũ
}
const HEAD_RE = /^\s*(chương|chuong|chapter|hồi|hoi|phần|phan|quyển|quyen|tập|tap|part|mục)\s+([0-9]+|[ivxlcdm]+|[a-zà-ỹ]+)\b.{0,80}$/i;
export async function parseTXT(bytes, fileName) {
  const text = decodeText(bytes).replace(/\r\n?/g, '\n');
  const blankRatio = (text.match(/\n\s*\n/g) || []).length / Math.max(1, (text.match(/\n/g) || []).length);
  const paras = (blankRatio > 0.15 ? text.split(/\n\s*\n/) : text.split('\n')).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const book = { kind: 'flow', format: 'txt', title: cleanName(fileName), author: '', chapters: [], toc: [] };
  let cur = null;
  const push = () => { if (cur && cur.parts.length) { const html = cur.parts.join(''); book.chapters.push({ html, len: textLen(html) }); } };
  const start = label => { push(); cur = { parts: [] }; if (label) { book.toc.push({ label, ch: book.chapters.length, anchor: '', depth: 0 }); cur.parts.push(`<h2>${esc(label)}</h2>`); } };
  const hasHeads = paras.some(p => HEAD_RE.test(p));
  start(null);
  let n = 0, part = 1;
  for (const p of paras) {
    if (hasHeads && p.length < 120 && HEAD_RE.test(p)) { start(p); n = 0; continue; }
    if (!hasHeads && n >= 120) { part++; start(`Phần ${part}`); n = 0; }
    cur.parts.push(`<p>${esc(p)}</p>`); n++;
  }
  push();
  if (!hasHeads && book.chapters.length > 1) book.toc.unshift({ label: 'Phần 1', ch: 0, anchor: '', depth: 0 });
  finishFlow(book);
  return book;
}

function finishFlow(book) {
  if (!book.chapters.length) book.chapters.push({ html: '<p><em>Sách không có nội dung đọc được.</em></p>', len: 30 });
  book.total = book.chapters.reduce((s, c) => s + c.len, 0) || 1;
  // tên chương cho từng vị trí (lấy mục lục gần nhất phía trước)
  const names = new Array(book.chapters.length).fill('');
  const tops = book.toc.filter(t => !t.anchor || t.depth === 0);
  for (const t of tops) if (!names[t.ch]) names[t.ch] = t.label;
  let last = '';
  for (let i = 0; i < names.length; i++) { if (names[i]) last = names[i]; else names[i] = last; }
  book.chapterNames = names;
}

// ---------- CBZ (truyện tranh) ----------
export async function parseCBZ(bytes, fileName) {
  const zip = await JSZip.loadAsync(bytes);
  const pages = [];
  zip.forEach((p, f) => { if (!f.dir && /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(p) && !/__MACOSX/.test(p)) pages.push(p); });
  pages.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  if (!pages.length) throw new Error('File không có ảnh trang nào');
  return {
    kind: 'images', format: 'cbz', title: cleanName(fileName), author: '', count: pages.length,
    async pageBlob(i) { return zip.file(pages[i]).async('blob'); },
    async coverBlob() { return zip.file(pages[0]).async('blob'); },
  };
}

// ---------- PDF ----------
let pdfjsPromise;
export function loadPdfjs() {
  if (!pdfjsPromise) pdfjsPromise = import(new URL('../vendor/pdf.min.mjs', import.meta.url).href).then(m => {
    m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
    return m;
  });
  return pdfjsPromise;
}
export async function parsePDF(bytes, fileName) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: false }).promise;
  let title = '', author = '';
  try { const md = await doc.getMetadata(); title = (md.info?.Title || '').trim(); author = (md.info?.Author || '').trim(); } catch {}
  if (!title || /^untitled|microsoft word|^\s*$/i.test(title)) title = cleanName(fileName);
  let toc = [];
  try {
    const outline = await doc.getOutline();
    const walk = async (items, depth) => { for (const it of items || []) {
      let page = null;
      try {
        let dest = it.dest; if (typeof dest === 'string') dest = await doc.getDestination(dest);
        if (Array.isArray(dest)) page = await doc.getPageIndex(dest[0]);
      } catch {}
      if (page !== null) toc.push({ label: it.title.trim(), page, depth });
      if (depth < 2) await walk(it.items, depth + 1);
    } };
    await walk(outline, 0);
  } catch {}
  const first = await doc.getPage(1);
  const vp = first.getViewport({ scale: 1 });
  return {
    kind: 'pdf', format: 'pdf', title, author, count: doc.numPages, doc, toc, aspect: vp.height / vp.width,
    async coverBlob() {
      const v = first.getViewport({ scale: 360 / vp.width });
      const c = document.createElement('canvas'); c.width = v.width; c.height = v.height;
      await first.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
      return new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    },
    dispose() { doc.destroy(); },
  };
}

export async function parseBook(bytes, fileName) {
  const ext = extOf(fileName);
  if (ext === 'epub') return parseEPUB(bytes, fileName);
  if (ext === 'pdf') return parsePDF(bytes, fileName);
  if (ext === 'fb2') return parseFB2(bytes, fileName);
  if (ext === 'txt') return parseTXT(bytes, fileName);
  if (ext === 'cbz' || ext === 'zip') return parseCBZ(bytes, fileName);
  if (LATER.includes(ext)) throw new Error(`Định dạng .${ext} sẽ có ở bản sau. Tạm thời hãy chuyển sang EPUB bằng Calibre (miễn phí).`);
  throw new Error(`Chưa hỗ trợ định dạng .${ext || '?'}`);
}

// Ảnh bìa nhỏ (data URL JPEG ~ 240px) để lưu kèm thông tin sách
export async function makeThumb(blob, w = 240) {
  if (!blob) return '';
  try {
    const bmp = await createImageBitmap(blob);
    const h = Math.round(w * bmp.height / bmp.width);
    const c = document.createElement('canvas'); c.width = w; c.height = Math.min(h, w * 1.8);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return c.toDataURL('image/jpeg', 0.78);
  } catch { return ''; }
}
