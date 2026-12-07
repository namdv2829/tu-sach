// Cuộn dọc mượt cho chuột trên Windows.
// - Lăn chuột (bánh xe có nấc): chặn bước nhảy 100px mặc định, nội suy vị trí theo từng khung hình
//   (giảm dần theo hàm mũ, không phụ thuộc tần số màn hình), có thể đổi hướng giữa chừng.
// - Touchpad / màn cảm ứng: để trình duyệt cuộn native (đã mượt và có quán tính sẵn).
// - Kéo thanh cuộn, nhảy chương, "scroll anchoring" khi chương phía trên vừa dựng xong:
//   phát hiện thay đổi bên ngoài và dời đích theo, nên không bị giật ngược.
export class SmoothScroller {
  constructor(el, opts = {}) {
    this.el = el;
    this.speed = opts.speed ?? 1;        // hệ số quãng đường mỗi nấc
    this.tau = opts.tau ?? 0.085;        // thời hằng làm mượt (giây) — nhỏ hơn = bám tay hơn
    this.enabled = opts.enabled ?? true;
    this.cur = el.scrollTop;
    this.target = this.cur;
    this.written = this.cur;
    this.raf = 0;
    this.last = 0;
    this.vel = 0;                         // px/giây, dùng để biết đang "lướt nhanh"
    this.lastNative = { t: 0, y: el.scrollTop };
    this.onFrame = opts.onFrame || (() => {});
    this._tick = this._tick.bind(this);
    this._max = 0;
    this._measure();
    this._ro = new ResizeObserver(() => this._measure());
    this._ro.observe(el);
    if (el.firstElementChild) this._ro.observe(el.firstElementChild);
    this._onWheel = e => this._wheel(e);
    this._onScroll = () => this._scroll();
    el.addEventListener('wheel', this._onWheel, { passive: false });
    el.addEventListener('scroll', this._onScroll, { passive: true });
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduce = mq.matches;
    mq.addEventListener?.('change', e => (this.reduce = e.matches));
  }
  observeContent(node) { try { this._ro.observe(node); } catch {} }
  _measure() { this._max = Math.max(0, this.el.scrollHeight - this.el.clientHeight); }
  get max() { return this._max; }
  isFast() { return Math.abs(this.vel) > 2600; }
  // Bánh xe chuột cổ điển: wheelDelta là bội số của 120 và không có trục ngang.
  _isMouseWheel(e) {
    if (e.ctrlKey) return false;                      // Ctrl + lăn = phóng to, không đụng tới
    if (e.deltaMode === 1 || e.deltaMode === 2) return true;
    const wd = e.wheelDeltaY;
    if (typeof wd === 'number' && wd !== 0 && wd % 120 === 0 && Math.abs(e.deltaX) < 1) return true;
    return Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY) && e.deltaX === 0;
  }
  _wheel(e) {
    if (!this.enabled || !this._isMouseWheel(e)) return;
    // cho phép cuộn bên trong khung con có thanh cuộn riêng (bảng, khối code)
    let n = e.target;
    while (n && n !== this.el) {
      if (n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return;
      n = n.parentElement;
    }
    e.preventDefault();
    let d = e.deltaY;
    if (e.deltaMode === 1) d *= 40;
    else if (e.deltaMode === 2) d *= this.el.clientHeight * 0.9;
    // nấc chuẩn ~100px; nhân theo tốc độ người dùng chọn
    d = Math.sign(d) * Math.min(Math.abs(d), 400) * 1.2 * this.speed;
    // nếu đang đổi chiều, bỏ phần quãng đường còn lại theo chiều cũ cho phản hồi tức thì
    const rem = this.target - this.cur;
    if (rem && Math.sign(rem) !== Math.sign(d)) this.target = this.cur;
    this.scrollBy(d);
  }
  scrollBy(d, instant = false) { this.scrollTo(this.target + d, instant); }
  scrollTo(y, instant = false) {
    this._measure();
    this.target = Math.max(0, Math.min(this._max, y));
    if (instant || this.reduce && Math.abs(this.target - this.cur) > this.el.clientHeight * 2) {
      this.cur = this.target;
      this._write(this.cur);
      this._stop();
      this.onFrame();
      return;
    }
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this._tick); }
  }
  // Đồng bộ khi vị trí bị đổi từ bên ngoài (kéo thanh cuộn, phím, anchoring, touchpad)
  sync() { this.cur = this.target = this.written = this.el.scrollTop; }
  _write(y) {
    const r = Math.round(y * devicePixelRatio) / devicePixelRatio; // khớp lưới điểm ảnh → chữ không rung
    this.el.scrollTop = r;
    this.written = this.el.scrollTop;
  }
  _tick(now) {
    this.raf = 0;
    const actual = this.el.scrollTop;
    if (Math.abs(actual - this.written) > 1.5) {
      // bị dời từ bên ngoài (vd. chương phía trên dựng xong) → dời cả đích để giữ đúng chuyển động
      const shift = actual - this.written;
      this.cur += shift; this.target += shift;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    const tau = this.reduce ? this.tau * 0.5 : this.tau;
    const k = 1 - Math.exp(-dt / tau);
    const prev = this.cur;
    const diff = this.target - this.cur;
    if (Math.abs(diff) < 0.4) {
      this.cur = this.target;
      this._write(this.cur);
      this.vel = 0;
      this.onFrame();
      return;
    }
    this.cur += diff * k;
    this.vel = (this.cur - prev) / dt;
    this._write(this.cur);
    this.onFrame();
    this.raf = requestAnimationFrame(this._tick);
  }
  _stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; this.vel = 0; }
  _scroll() {
    if (this.raf) return;                 // chính mình đang cuộn
    const y = this.el.scrollTop, t = performance.now();
    const dt = (t - this.lastNative.t) / 1000;
    if (dt > 0 && dt < 0.2) this.vel = (y - this.lastNative.y) / dt; else this.vel = 0;
    this.lastNative = { t, y };
    this.sync();
    this.onFrame();
  }
  destroy() {
    this._stop(); this._ro.disconnect();
    this.el.removeEventListener('wheel', this._onWheel); this.el.removeEventListener('scroll', this._onScroll);
  }
}
