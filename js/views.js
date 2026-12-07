// Hai kiểu hiển thị trong chế độ cuộn dọc:
//  FlowView  – sách chữ (EPUB/FB2/TXT): các chương xếp nối nhau, chỉ dựng chương ở gần màn hình.
//  PagedView – sách trang (PDF/CBZ): mỗi trang một khung đúng tỉ lệ, chỉ vẽ trang gần màn hình,
//              trang ở xa được giải phóng để máy nhẹ.
import { SmoothScroller } from './scroller.js';

const CHARS_PER_MIN = 1000; // ~200–250 từ tiếng Việt mỗi phút

// ======================= FlowView =======================
export class FlowView {
  constructor(scrollEl, book, opts) {
    this.el = scrollEl; this.book = book; this.opts = opts;
    this.inner = document.createElement('div');
    this.inner.className = 'flow';
    this.el.replaceChildren(this.inner);
    this.k = 0;           // px trên mỗi ký tự, học dần từ các chương đã dựng
    this.secs = book.chapters.map((c, i) => {
      const s = document.createElement('section');
      s.className = 'ch pending'; s.dataset.i = i;
      this.inner.appendChild(s);
      return s;
    });
    this.rendered = new Set();
    this.scroller = new SmoothScroller(scrollEl, { onFrame: () => opts.onScroll?.(), speed: opts.speed, enabled: opts.smooth });
    this.scroller.observeContent(this.inner);
    this.io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) this.render(+e.target.dataset.i); },
      { root: scrollEl, rootMargin: '150% 0px 150% 0px' });
    this.estimate();
    for (const s of this.secs) this.io.observe(s);
    this.inner.addEventListener('click', e => {
      const a = e.target.closest('a[data-link]');
      if (!a) return;
      e.preventDefault();
      const [ch, frag] = a.dataset.link.split('#');
      this.goToAnchor(+ch, frag);
    });
  }
  // ước lượng chiều cao chương chưa dựng để thanh cuộn và % luôn đúng
  estimate() {
    const cs = getComputedStyle(this.inner);
    const fs = parseFloat(cs.fontSize) || 18, lh = (parseFloat(cs.lineHeight) || fs * 1.6);
    const w = this.inner.clientWidth || 640;
    const guess = (lh / (w / (fs * 0.47))) * 1.12;
    const k = this.k || guess;
    for (let i = 0; i < this.secs.length; i++) {
      if (this.rendered.has(i)) continue;
      this.secs[i].style.height = Math.max(120, Math.round(this.book.chapters[i].len * k + 160)) + 'px';
    }
  }
  render(i) {
    if (this.rendered.has(i) || i < 0 || i >= this.secs.length) return;
    this.rendered.add(i);
    const s = this.secs[i];
    s.innerHTML = this.book.chapters[i].html;
    s.style.height = '';
    s.classList.remove('pending');
    for (const img of s.querySelectorAll('img[data-zip]')) {
      const p = img.getAttribute('data-zip'); img.removeAttribute('data-zip');
      this.book.imageURL?.(p).then(u => { if (u) img.src = u; });
    }
    // học tỉ lệ px/ký tự sau khi trình duyệt dàn trang xong
    requestAnimationFrame(() => {
      const len = this.book.chapters[i].len;
      if (len > 2000) {
        const k = (s.offsetHeight - 160) / len;
        if (k > 0) this.k = this.k ? this.k * 0.7 + k * 0.3 : k;
      }
      s.style.containIntrinsicSize = `auto ${s.offsetHeight}px`;
    });
  }
  // vị trí hiện tại: chương + tỉ lệ đã đọc trong chương
  getPos() {
    const y = this.el.scrollTop + 12;
    let lo = 0, hi = this.secs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.secs[mid].offsetTop <= y) lo = mid; else hi = mid - 1; }
    const s = this.secs[lo];
    const frac = Math.max(0, Math.min(1, (y - s.offsetTop) / Math.max(1, s.offsetHeight)));
    return { ch: lo, frac };
  }
  percent(pos = this.getPos()) {
    let before = 0;
    for (let i = 0; i < pos.ch; i++) before += this.book.chapters[i].len;
    if (this.el.scrollTop >= this.scroller.max - 2 && this.scroller.max > 0) return 1;
    return Math.min(1, (before + pos.frac * this.book.chapters[pos.ch].len) / this.book.total);
  }
  status(pos = this.getPos()) {
    const left = Math.ceil((1 - pos.frac) * this.book.chapters[pos.ch].len / CHARS_PER_MIN);
    return { chapter: this.book.chapterNames[pos.ch] || '', left: left <= 1 ? 'Sắp hết chương' : `Còn ${left} phút trong chương` };
  }
  goTo(pos, instant = true) {
    const ch = Math.max(0, Math.min(this.secs.length - 1, pos.ch | 0));
    for (const j of [ch - 1, ch, ch + 1]) this.render(j);
    const s = this.secs[ch];
    this.scroller.scrollTo(s.offsetTop + (pos.frac || 0) * s.offsetHeight - 12, instant);
  }
  goToPercent(p) {
    let target = p * this.book.total, acc = 0;
    for (let i = 0; i < this.book.chapters.length; i++) {
      const l = this.book.chapters[i].len;
      if (acc + l >= target || i === this.book.chapters.length - 1) return this.goTo({ ch: i, frac: l ? (target - acc) / l : 0 });
      acc += l;
    }
  }
  goToAnchor(ch, frag) {
    this.render(ch - 1); this.render(ch); this.render(ch + 1);
    const t = frag && document.getElementById(`c${ch}-${frag}`);
    if (t) this.scroller.scrollTo(t.getBoundingClientRect().top - this.el.getBoundingClientRect().top + this.el.scrollTop - 24, true);
    else this.goTo({ ch, frac: 0 });
  }
  // đổi cỡ chữ / phông / lề: giữ nguyên đoạn đang đọc
  relayout(apply) {
    const pos = this.getPos();
    apply();
    this.k = 0;
    for (const i of this.rendered) this.secs[i].style.containIntrinsicSize = '';
    this.estimate();
    requestAnimationFrame(() => { this.goTo(pos); });
  }
  page(dir) { this.scroller.scrollBy(dir * this.el.clientHeight * 0.88); }
  destroy() { this.io.disconnect(); this.scroller.destroy(); this.book.dispose?.(); }
}

// ======================= PagedView =======================
export class PagedView {
  constructor(scrollEl, book, opts) {
    this.el = scrollEl; this.book = book; this.opts = opts;
    this.zoom = opts.zoom || 1;
    this.inner = document.createElement('div');
    this.inner.className = 'pages';
    this.el.replaceChildren(this.inner);
    this.n = book.count;
    this.aspect = new Array(this.n).fill(book.aspect || 1.414);
    this.pages = [];
    for (let i = 0; i < this.n; i++) {
      const d = document.createElement('div');
      d.className = 'pg'; d.dataset.i = i;
      d.innerHTML = `<span class="pgn">${i + 1}</span>`;
      this.inner.appendChild(d); this.pages.push(d);
    }
    this.near = new Set();     // trang đang ở gần màn hình
    this.state = new Map();    // i -> {w (độ rộng đã vẽ), task, url}
    this.scroller = new SmoothScroller(scrollEl, { onFrame: () => opts.onScroll?.(), speed: opts.speed, enabled: opts.smooth });
    this.scroller.observeContent(this.inner);
    this.io = new IntersectionObserver(es => {
      for (const e of es) { const i = +e.target.dataset.i; if (e.isIntersecting) this.near.add(i); else { this.near.delete(i); this.evict(i); } }
      this.pump();
    }, { root: scrollEl, rootMargin: '120% 0px 120% 0px' });
    this.layout();
    for (const p of this.pages) this.io.observe(p);
    this.ro = new ResizeObserver(() => { const w = this.width(); if (Math.abs(w - this.w) > 2) this.relayout(() => {}); });
    this.ro.observe(scrollEl);
    if (book.kind === 'pdf') this.loadSizes();
  }
  width() { const avail = this.el.clientWidth - 48; return Math.max(240, Math.min(avail, 860 * this.zoom)); }
  layout() {
    this.w = this.width();
    this.inner.style.setProperty('--pw', this.w + 'px');
    for (let i = 0; i < this.n; i++) this.pages[i].style.height = Math.round(this.w * this.aspect[i]) + 'px';
  }
  async loadSizes() {
    // lấy kích thước thật của từng trang (khổ ngang/dọc lẫn lộn) — chạy nền, không chặn cuộn
    const doc = this.book.doc;
    for (let i = 0; i < this.n && !this.dead; i++) {
      try {
        const pg = await doc.getPage(i + 1);
        const v = pg.getViewport({ scale: 1 });
        const a = v.height / v.width;
        if (Math.abs(a - this.aspect[i]) > 0.01) { this.aspect[i] = a; this.pages[i].style.height = Math.round(this.w * a) + 'px'; }
      } catch {}
      if (i % 20 === 19) await new Promise(r => setTimeout(r, 30));
    }
  }
  pump() {
    if (this.busy || this.dead) return;
    // ưu tiên trang gần giữa màn hình nhất, chưa vẽ hoặc vẽ ở độ rộng cũ
    const mid = this.el.scrollTop + this.el.clientHeight / 2;
    let best = -1, bd = Infinity;
    for (const i of this.near) {
      const st = this.state.get(i);
      if (st && st.w === this.w) continue;
      const p = this.pages[i]; const d = Math.abs(p.offsetTop + p.offsetHeight / 2 - mid);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return;
    // đang lướt rất nhanh: chờ chậm lại rồi mới vẽ trang xa, để khung hình không bị trễ
    const visible = bd < this.el.clientHeight;
    if (this.scroller.isFast() && !visible) { setTimeout(() => this.pump(), 90); return; }
    this.busy = true;
    this.draw(best).catch(e => console.warn('page', best, e)).finally(() => { this.busy = false; this.pump(); });
  }
  async draw(i) {
    const w = this.w;
    const p = this.pages[i];
    if (this.book.kind === 'pdf') {
      const pg = await this.book.doc.getPage(i + 1);
      const v1 = pg.getViewport({ scale: 1 });
      const dpr = Math.min(devicePixelRatio || 1, 2);
      let scale = (w * dpr) / v1.width;
      const maxPx = 4096;
      if (v1.width * scale > maxPx || v1.height * scale > maxPx) scale = maxPx / Math.max(v1.width, v1.height);
      const vp = pg.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const task = pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp });
      // pdf.js vẽ theo từng lát ~15ms; mỗi lát nhường một khung hình cho thao tác cuộn
      task.onContinue = cont => requestAnimationFrame(() => (this.near.has(i) && !this.dead ? cont() : task.cancel()));
      this.state.set(i, { w, task });
      try { await task.promise; } catch { this.state.delete(i); return; }
      if (!this.near.has(i) || this.dead) { this.state.delete(i); return; }
      c.className = 'pgc';
      p.querySelector('.pgc')?.remove();
      p.appendChild(c);
      this.state.set(i, { w });
      pg.cleanup();
    } else {
      const st = this.state.get(i);
      let url = st?.url;
      if (!url) url = URL.createObjectURL(await this.book.pageBlob(i));
      const img = new Image();
      img.decoding = 'async'; img.src = url; img.className = 'pgc';
      try { await img.decode(); } catch {}
      if (!this.near.has(i) || this.dead) { URL.revokeObjectURL(url); this.state.delete(i); return; }
      const a = img.naturalHeight / img.naturalWidth;
      if (a && Math.abs(a - this.aspect[i]) > 0.01) { this.aspect[i] = a; p.style.height = Math.round(this.w * a) + 'px'; }
      p.querySelector('.pgc')?.remove();
      p.appendChild(img);
      this.state.set(i, { w, url });
    }
  }
  evict(i) {
    const st = this.state.get(i);
    if (!st) return;
    st.task?.cancel?.();
    if (st.url) URL.revokeObjectURL(st.url);
    this.pages[i].querySelector('.pgc')?.remove();
    this.state.delete(i);
  }
  getPos() {
    const y = this.el.scrollTop + 12;
    let lo = 0, hi = this.n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.pages[mid].offsetTop <= y) lo = mid; else hi = mid - 1; }
    const p = this.pages[lo];
    return { page: lo, frac: Math.max(0, Math.min(1, (y - p.offsetTop) / Math.max(1, p.offsetHeight))) };
  }
  percent(pos = this.getPos()) {
    if (this.el.scrollTop >= this.scroller.max - 2 && this.scroller.max > 0) return 1;
    return Math.min(1, (pos.page + pos.frac) / this.n);
  }
  status(pos = this.getPos()) {
    let chapter = '';
    for (const t of this.book.toc || []) if (t.page <= pos.page && t.depth === 0) chapter = t.label;
    return { chapter, left: `Trang ${pos.page + 1} / ${this.n}` };
  }
  goTo(pos, instant = true) {
    const i = Math.max(0, Math.min(this.n - 1, pos.page | 0));
    const p = this.pages[i];
    this.scroller.scrollTo(p.offsetTop + (pos.frac || 0) * p.offsetHeight - 12, instant);
  }
  goToPercent(x) { const t = x * this.n; this.goTo({ page: Math.floor(t), frac: t % 1 }); }
  setZoom(z) { this.relayout(() => { this.zoom = z; }); }
  relayout(apply) {
    const pos = this.getPos();
    apply();
    this.layout();
    requestAnimationFrame(() => { this.goTo(pos); this.pump(); });
  }
  page(dir) { this.scroller.scrollBy(dir * this.el.clientHeight * 0.88); }
  destroy() {
    this.dead = true; this.io.disconnect(); this.ro.disconnect(); this.scroller.destroy();
    for (const i of [...this.state.keys()]) this.evict(i);
    this.book.dispose?.();
  }
}
