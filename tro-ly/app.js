// Trợ lý — app cá nhân chạy offline. Dữ liệu chỉ lưu trên máy (localStorage), không gửi đi đâu.
(function () {
'use strict';
const C = window.Calc;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const dm = k => { const d = fromKey(k); return d.getDate() + '/' + (d.getMonth() + 1); };
const num = v => C.parseAmount(v);
const pct = v => { const x = C.parsePercent(v); return isFinite(x) ? x : null; };
const CHECK = '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.3l2.7 2.7L11 4.5"/></svg>';

const CURS = ['VND', 'USD', 'EUR', 'JPY', 'KRW', 'CNY', 'THB', 'SGD', 'TWD', 'HKD', 'MYR', 'AUD', 'GBP'];
const OUT_CATS = [['an', 'Ăn uống'], ['mua', 'Mua sắm'], ['nha', 'Tiền nhà'], ['hd', 'Hóa đơn, điện nước'], ['ai', 'Dịch vụ AI'], ['dl', 'Du lịch'], ['dc', 'Đi lại'], ['khac', 'Khác']];
const IN_CATS = [['luong', 'Lương'], ['ck', 'Chuyển khoản đến'], ['hoan', 'Hoàn tiền từ thẻ'], ['vao_khac', 'Tiền vào khác']];
const catName = id => ([...OUT_CATS, ...IN_CATS].find(c => c[0] === id) || [, id])[1];
const HABITS = [
  { id: 'n5', t: 'Ôn 15 từ N5', s: 'App Sổ từ N5' },
  { id: 'doc', t: 'Đọc sách 30 phút', s: 'App Tủ Sách' },
  { id: 'ban', t: 'Một việc cho bản thân', s: 'Đi bộ, gọi người thân, nghỉ ngơi' },
  { id: 'nghi', t: 'Dừng việc đúng giờ', s: 'Sau giờ làm không mở email công việc' }];
const DOW = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

function money(v, cur) {
  cur = cur || 'VND';
  if (!isFinite(v)) return '—';
  const d = C.dec(cur);
  const s = v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
  return cur === 'VND' ? s + ' ₫' : s + ' ' + cur;
}
// dạng gọn cho ô lịch: 950, 125,5k, 1,25tr (chỉ để hiển thị; chi tiết luôn là số đầy đủ)
function short(v) {
  if (v >= 1e6) return (Math.floor(v / 1e4) / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + 'tr';
  if (v >= 1e3) return (Math.floor(v / 100) / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + 'k';
  return Math.round(v).toLocaleString('vi-VN');
}
const tr = v => (v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tr';
const isIn = t => t.kind === 'in';

/* ---------- lưu trữ ---------- */
const KEY = 'troly.v1';
const blank = () => ({ v: 3, ev: [], cfg: { budgets: {}, cards: [{ n: 'Tiền mặt / chuyển khoản' }], reminders: [], goal: '', exam: '' }, hab: {}, tx: [], les: [], rates: {}, ui: {} });
let S;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch (e) { S = blank(); }
S.tx.forEach(t => { if (!t.kind) t.kind = 'out'; });
if (!Array.isArray(S.ev)) S.ev = [];
function persist() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Không lưu được: bộ nhớ đầy hoặc bị chặn.'); } }
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

let tt;
function toast(t, ms) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), ms || 2400); }
function ask(text) {
  return new Promise(res => {
    const d = $('#dlg'); $('#dlg-t').textContent = text;
    const done = v => { d.close(); $('#dlg-ok').onclick = $('#dlg-no').onclick = null; res(v); };
    $('#dlg-ok').onclick = () => done(true); $('#dlg-no').onclick = () => done(false);
    d.showModal();
  });
}

/* ---------- ngày ---------- */
let NOW = new Date(), TODAY = key(NOW);
let VIEW = { y: NOW.getFullYear(), m: NOW.getMonth() }, SEL = TODAY;
function tick() { const n = new Date(); if (key(n) !== TODAY) { const wasToday = SEL === TODAY; NOW = n; TODAY = key(n); if (wasToday) SEL = TODAY; render(); } }
setInterval(tick, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
const cardOf = n => S.cfg.cards.find(c => c.n === n) || {};
const rateOf = cur => cur === 'VND' ? 1 : (S.rates[cur] || {}).rate;

/* ---------- Hôm nay ---------- */
function rHome() {
  $('#today').textContent = DOW[NOW.getDay()] + ', ' + NOW.getDate() + ' tháng ' + (NOW.getMonth() + 1);
  const h = S.hab[TODAY] || {}, n = HABITS.filter(x => h[x.id]).length;
  $('#ring').style.strokeDashoffset = 251.327 * (1 - n / HABITS.length);
  $('#ringtxt').textContent = 'Việc cho bản thân · ' + n + '/' + HABITS.length;
  $('#habits').innerHTML = HABITS.map(x => `<div class="row hab${h[x.id] ? ' on' : ''}"><button type="button" class="chk${h[x.id] ? ' on' : ''}" data-h="${x.id}" aria-pressed="${!!h[x.id]}" aria-label="${esc(x.t)}">${CHECK}</button><div class="main"><span>${esc(x.t)}</span><small>${esc(x.s)}</small></div><span class="val">${streak(x.id) ? streak(x.id) + ' ngày' : ''}</span></div>`).join('');

  const ym = TODAY.slice(0, 7), mon = S.tx.filter(t => !isIn(t) && t.date.startsWith(ym));
  const rows = OUT_CATS.filter(([id]) => (S.cfg.budgets[id] || {}).hi > 0).map(([id, nm]) => {
    const spent = mon.filter(t => t.cat === id).reduce((s, t) => s + t.vnd, 0);
    const a = C.dailyAllowance(S.cfg.budgets[id].hi, spent, NOW);
    return `<div class="row"><div class="main">${esc(nm)}<small>còn ${money(Math.max(a.remain, 0))} cho ${a.daysLeft} ngày</small></div><span class="val strong${a.remain <= 0 ? ' red' : ''}">${a.remain <= 0 ? 'Hết ngân sách' : money(a.perDay)}</span></div>`;
  });
  $('#allow').innerHTML = rows.join('') || '<p class="empty">Đặt ngân sách trong Cài đặt để thấy mỗi ngày còn được tiêu bao nhiêu.</p>';

  const nowHM = pad(NOW.getHours()) + ':' + pad(NOW.getMinutes());
  const evs = evOn(TODAY);
  $('#evtoday').innerHTML = (evs.length ? evs.map(e => evRow(e, e.time && (e.end || e.time) < nowHM)).join('') : '<p class="empty">Không có lịch hẹn hôm nay.</p>')
    + '<div class="row tap" data-add-ev="' + TODAY + '" role="button" tabindex="0"><span class="main" style="color:var(--tint);font-weight:500">Thêm lịch hẹn</span><span class="chev">+</span></div>';
  const list = [];
  for (let i = 1; i <= 14; i++) { const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + i); evOn(key(d)).forEach(e => list.push([i === 1 ? 'Ngày mai' : DOW[d.getDay()] + ' ' + dm(key(d)), (e.time ? e.time + ' · ' : '') + e.title, i, e.id])); }
  for (let i = 0; i <= 31 && list.length < 8; i++) {
    const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + i);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), ym2 = d.getFullYear() + '-' + pad(d.getMonth() + 1);
    S.cfg.reminders.forEach(r => { if (Math.min(r.day, last) === d.getDate() && !(r.until && ym2 > r.until)) list.push([i === 0 ? 'Hôm nay' : i === 1 ? 'Ngày mai' : DOW[d.getDay()] + ' ' + dm(key(d)), r.t, i]); });
  }
  list.sort((a, b) => a[2] - b[2]);
  $('#dues').innerHTML = list.length ? list.slice(0, 8).map(([a, b, i, id]) => `<div class="row${id ? ' tap' : ''}"${id ? ` data-ev="${id}" role="button" tabindex="0"` : ''}><span class="main">${esc(b)}</span><span class="val${i === 0 ? ' red' : ''}">${esc(a)}</span></div>`).join('') : '<p class="empty">Chưa có nhắc nào. Thêm trong Cài đặt.</p>';

  const g = S.cfg.goal ? C.daysBetween(NOW, fromKey(S.cfg.goal)) : null;
  let m = null; if (S.cfg.exam) { const [y, mo] = S.cfg.exam.split('-').map(Number); m = (y - NOW.getFullYear()) * 12 + (mo - 1 - NOW.getMonth()); }
  $('#cd').innerHTML = (g === null ? '' : `<div class="group"><b class="num">${Math.max(g, 0)}</b><small>ngày tới mốc N5 (${dm(S.cfg.goal)}/${S.cfg.goal.slice(0, 4)})</small></div>`)
    + (m === null ? '' : `<div class="group"><b class="num">${Math.max(m, 0)}</b><small>tháng tới kỳ thi ${+S.cfg.exam.slice(5)}/${S.cfg.exam.slice(0, 4)}</small></div>`)
    || '<div class="group"><small>Đặt mốc học trong Cài đặt.</small></div>';
}
function streak(id) {
  let c = 0; const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate());
  if (!(S.hab[key(d)] || {})[id]) d.setDate(d.getDate() - 1);
  while ((S.hab[key(d)] || {})[id]) { c++; d.setDate(d.getDate() - 1); }
  return c;
}

/* ---------- Tháng ---------- */
function rMonth() {
  const { y, m } = VIEW, ym = y + '-' + pad(m + 1);
  $('#mname').textContent = 'Tháng ' + (m + 1); $('#myear').textContent = 'Năm ' + y;
  const mon = S.tx.filter(t => t.date.startsWith(ym));
  const out = mon.filter(t => !isIn(t)).reduce((s, t) => s + t.vnd, 0), inn = mon.filter(isIn).reduce((s, t) => s + t.vnd, 0), net = inn - out;
  $('#msum').innerHTML = `<div><small>Tiền vào</small><b class="green">+${tr(inn)}</b></div><div><small>Tiền ra</small><b>${tr(out)}</b></div><div><small>Chênh lệch</small><b class="${net < 0 ? 'red' : ''}">${net < 0 ? '−' : '+'}${tr(Math.abs(net))}</b></div>`;

  const byDay = {};
  mon.forEach(t => { const b = byDay[t.date] = byDay[t.date] || { o: 0, i: 0 }; isIn(t) ? b.i += t.vnd : b.o += t.vnd; });
  const first = new Date(y, m, 1), last = new Date(y, m + 1, 0).getDate(), off = (first.getDay() + 6) % 7;
  let html = '';
  for (let i = 0; i < off; i++) html += '<span class="day pad"></span>';
  for (let d = 1; d <= last; d++) {
    const k = ym + '-' + pad(d), b = byDay[k];
    const lab = d + ' tháng ' + (m + 1) + (b ? (b.o ? ', chi ' + money(b.o) : '') + (b.i ? ', vào ' + money(b.i) : '') : '');
    const ne = S.ev.filter(e => e.date === k).length;
    html += `<button type="button" class="day${k === TODAY ? ' today' : ''}${k === SEL ? ' sel' : ''}" data-day="${k}" aria-label="${esc(lab + (ne ? ', ' + ne + ' lịch hẹn' : ''))}"><span class="d">${d}</span>${ne ? '<span class="e"></span>' : ''}${b && b.o ? `<span class="o${b.o > 1e6 ? ' big' : ''}">${short(b.o)}</span>` : ''}${b && b.i ? `<span class="i">+${short(b.i)}</span>` : ''}</button>`;
  }
  $('#days').innerHTML = html;

  if (!SEL.startsWith(ym)) SEL = ym === TODAY.slice(0, 7) ? TODAY : ym + '-01';
  const sd = fromKey(SEL), items = S.tx.filter(t => t.date === SEL).sort((a, b) => a.id - b.id), devs = evOn(SEL);
  $('#dtitle').textContent = DOW[sd.getDay()] + ', ' + sd.getDate() + '/' + (sd.getMonth() + 1) + (items.length || devs.length ? '' : ' · trống');
  $('#dlist').innerHTML = devs.map(e => evRow(e)).join('') + items.map(t => `<div class="row tap" data-edit="${t.id}" role="button" tabindex="0"><div class="main">${esc(t.note || catName(t.cat))}<small>${esc(catName(t.cat))}${isIn(t) ? '' : ' · ' + esc(t.card)}${t.cur !== 'VND' ? ' · ' + money(t.amt, t.cur) + ' × ' + t.rate.toLocaleString('vi-VN') + (t.fee ? ' + phí ' + money(t.fee) : '') : ''}</small></div><span class="val strong${isIn(t) ? ' green' : ''}">${isIn(t) ? '+' : ''}${money(t.vnd)}</span><span class="chev">›</span></div>`).join('')
    + `<div class="row tap" data-add-day="${SEL}" role="button" tabindex="0"><span class="main" style="color:var(--tint);font-weight:500">Thêm khoản hoặc lịch hẹn</span><span class="chev">+</span></div>`;

  const byCat = {}; mon.filter(t => !isIn(t)).forEach(t => byCat[t.cat] = (byCat[t.cat] || 0) + t.vnd);
  $('#budgets').innerHTML = OUT_CATS.map(([id, nm]) => {
    const b = S.cfg.budgets[id] || {}, v = byCat[id] || 0;
    if (!(b.hi > 0)) return v ? `<div class="brow"><div class="t"><span>${esc(nm)}</span><b>${money(v)}</b></div></div>` : '';
    const max = b.hi * 1.25;
    return `<div class="brow"><div class="t"><span>${esc(nm)}</span><b>${tr(v)} / ${b.lo > 0 ? tr(b.lo).replace(' tr', '') + '–' : ''}${tr(b.hi)}</b></div><div class="bar${v > b.hi ? ' over' : ''}"><i style="width:${Math.min(v / max, 1) * 100}%"></i>${b.lo > 0 ? `<span class="mk" style="left:${b.lo / max * 100}%"></span>` : ''}<span class="mk" style="left:${b.hi / max * 100}%"></span></div><small>${v > b.hi ? '<span class="red">Vượt ' + money(v - b.hi) + '</span>' : 'Còn ' + money(b.hi - v) + ' tới mức trên'}</small></div>`;
  }).join('') || '<p class="empty">Chưa có khoản chi nào trong tháng.</p>';

  const days = []; for (let d = 1; d <= last; d++) { const k = ym + '-' + pad(d); if (k <= TODAY) days.push(k); }
  $('#mhab').innerHTML = days.length ? HABITS.map(x => `<div class="row"><span class="main">${esc(x.t)}</span><span class="val">${days.filter(k => (S.hab[k] || {})[x.id]).length}/${days.length} ngày</span></div>`).join('') : '<p class="empty">Tháng này chưa bắt đầu.</p>';

  $('#sum').value = 'Tổng kết tháng ' + (m + 1) + '/' + y + '\n'
    + 'Tiền vào: ' + money(inn) + ' · Tiền ra: ' + money(out) + ' · Chênh lệch: ' + (net < 0 ? '−' : '+') + money(Math.abs(net)) + '\n'
    + (Object.keys(byCat).length ? 'Chi theo nhóm: ' + Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => catName(c) + ' ' + money(v)).join('; ') + '\n' : '')
    + (days.length ? 'Thói quen: ' + HABITS.map(x => x.t + ' ' + days.filter(k => (S.hab[k] || {})[x.id]).length + '/' + days.length).join('; ') + '\n' : '')
    + 'Tiếng Nhật: chắc ' + S.les.length + '/25 bài Minna';
}

/* ---------- Thêm / sửa khoản ---------- */
let KIND = 'out', EDIT = null, EDIT_EV = false;
function setKind(k) {
  KIND = k;
  $$('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === k));
  const ev = k === 'ev';
  $('#evbox').hidden = $('#g-ev').hidden = $('#sh-ics').hidden = !ev; $('#amtbox').hidden = $('#g-money').hidden = ev;
  $('#sh-title').textContent = EDIT ? (ev ? 'Sửa lịch hẹn' : 'Sửa khoản') : (ev ? 'Lịch hẹn mới' : 'Khoản mới');
  if (ev) return;
  const cats = k === 'in' ? IN_CATS : OUT_CATS, old = $('#cat').value;
  $('#cat').innerHTML = cats.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
  if (cats.some(c => c[0] === old)) $('#cat').value = old;
  $('#f-card').hidden = k === 'in';
  $('#notelab').textContent = k === 'in' ? 'Từ ai / ghi chú' : 'Ghi chú';
  $('#amtbox').classList.toggle('in', k === 'in');
  previewTx();
}
function evOn(k) { return S.ev.filter(e => e.date === k).sort((a, b) => (a.time || '99').localeCompare(b.time || '99') || a.id - b.id); }
function evRow(e, past) {
  return `<div class="row tap${past ? ' past' : ''}" data-ev="${e.id}" role="button" tabindex="0"><span class="time">${e.time ? esc(e.time) : 'Cả ngày'}</span><div class="main">${esc(e.title)}<small>${[e.end ? 'đến ' + e.end : '', e.place, e.note].filter(Boolean).map(esc).join(' · ')}</small></div><span class="chev">›</span></div>`;
}
function openEvent(ev, day) {
  EDIT = ev || null; EDIT_EV = true;
  $('#sh-save').textContent = ev ? 'Lưu' : 'Thêm'; $('#sh-del').hidden = !ev;
  $('#sh-del').textContent = 'Xóa lịch hẹn';
  $('#qtext').value = ''; $('#qprev').textContent = 'Gõ tự nhiên: “Gặp anh Tuấn thứ 2 9h-10h tại VP”';
  $('#ev-title').value = ev ? ev.title : ''; $('#ev-date').value = ev ? ev.date : (day || TODAY);
  $('#ev-time').value = ev ? ev.time || '' : ''; $('#ev-end').value = ev ? ev.end || '' : '';
  $('#ev-place').value = ev ? ev.place || '' : ''; $('#ev-note').value = ev ? ev.note || '' : '';
  setKind('ev'); if (!$('#sheet').open) $('#sheet').showModal();
  if (!ev) setTimeout(() => $('#qtext').focus(), 50);
}
function quick() {
  const t = $('#qtext').value.trim(); if (!t) return;
  const r = C.parseQuick(t, new Date());
  $('#ev-title').value = r.title; $('#ev-date').value = r.date; $('#ev-time').value = r.time; $('#ev-end').value = r.end; if (r.place) $('#ev-place').value = r.place;
  const d = fromKey(r.date), diff = C.daysBetween(NOW, d);
  $('#qprev').textContent = (diff === 0 ? 'Hôm nay' : diff === 1 ? 'Ngày mai' : DOW[d.getDay()]) + ', ' + dm(r.date) + (d.getFullYear() !== NOW.getFullYear() ? '/' + d.getFullYear() : '') + (r.time ? ' · ' + r.time + (r.end ? '–' + r.end : '') : ' · cả ngày') + (r.place ? ' · ' + r.place : '');
}
function saveEvent(thenIcs) {
  const title = $('#ev-title').value.trim(), date = $('#ev-date').value;
  if (!title) { toast('Nhập tiêu đề lịch hẹn'); $('#qtext').focus(); return null; }
  if (!date) { toast('Chọn ngày'); return null; }
  const time = $('#ev-time').value, end = time ? $('#ev-end').value : '';
  if (end && end <= time) { toast('Giờ kết thúc phải sau giờ bắt đầu'); return null; }
  const e = { id: EDIT ? EDIT.id : Date.now(), date, time, end, title: title.slice(0, 100), place: $('#ev-place').value.trim().slice(0, 100), note: $('#ev-note').value.trim().slice(0, 200) };
  if (EDIT) S.ev[S.ev.findIndex(x => x.id === EDIT.id)] = e; else S.ev.push(e);
  SEL = date; const d = fromKey(date); VIEW = { y: d.getFullYear(), m: d.getMonth() };
  persist(); $('#sheet').close(); render();
  toast((EDIT ? 'Đã lưu ' : 'Đã thêm ') + dm(date) + (time ? ' ' + time : '') + ' · ' + e.title);
  if (thenIcs) exportIcs(e);
  return e;
}
function exportIcs(e) {
  const n = new Date(), stamp = n.getUTCFullYear() + pad(n.getUTCMonth() + 1) + pad(n.getUTCDate()) + 'T' + pad(n.getUTCHours()) + pad(n.getUTCMinutes()) + pad(n.getUTCSeconds()) + 'Z';
  const blob = new Blob([C.ics(e, stamp)], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'lich-hen-' + e.date + '.ics';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
function openSheet(tx, day) {
  EDIT = tx || null; EDIT_EV = false;
  $('#sh-save').textContent = tx ? 'Lưu' : 'Thêm';
  $('#sh-del').hidden = !tx; $('#sh-del').textContent = 'Xóa khoản này';
  $('#ev-date').value = day || TODAY;
  $('#cur').value = tx ? tx.cur : (S.ui.cur || 'VND');
  $('#card').value = tx && tx.card ? tx.card : (S.ui.card || S.cfg.cards[0].n); if ($('#card').selectedIndex < 0) $('#card').selectedIndex = 0;
  setKind(tx ? tx.kind : 'out');
  $('#cat').value = tx ? tx.cat : $('#cat').options[0].value;
  $('#amt').value = tx ? String(tx.amt).replace('.', ',') : '';
  $('#dt').value = tx ? tx.date : (day || TODAY);
  $('#note').value = tx ? tx.note || '' : '';
  previewTx();
  if (!$('#sheet').open) $('#sheet').showModal();
  if (!tx) setTimeout(() => $('#amt').focus(), 50);
}
function previewTx() {
  const el = $('#fxprev'), raw = $('#amt').value.trim(), amt = num(raw), cur = $('#cur').value;
  if (!raw) { el.textContent = 'Gõ 50k, 1,5tr hoặc 85000'; return null; }
  if (!(amt > 0)) { el.textContent = 'Chưa đọc được số tiền'; return null; }
  if (cur === 'VND') { el.textContent = money(amt); return { amt, cur, rate: 1, base: amt, fee: 0, vnd: amt }; }
  const rate = rateOf(cur);
  if (!(rate > 0)) { el.textContent = 'Chưa có tỷ giá ' + cur + ' · nhập ở Công cụ › Đổi tiền'; return null; }
  const fp = KIND === 'in' ? 0 : (cardOf($('#card').value).fee || 0);
  const r = C.fx(amt, rate, fp);
  el.textContent = money(amt, cur) + ' = ' + money(r.base) + (r.fee ? ' + phí ' + money(r.fee) + ' = ' + money(r.total) : '');
  return { amt, cur, rate, base: r.base, fee: r.fee, vnd: r.total };
}
function saveSheet() {
  const p = previewTx(); if (!p) { $('#amt').focus(); toast('Kiểm tra lại số tiền'); return; }
  const t = Object.assign({ id: EDIT ? EDIT.id : Date.now(), kind: KIND, date: $('#dt').value || TODAY, cat: $('#cat').value, card: KIND === 'in' ? '' : $('#card').value, note: $('#note').value.trim().slice(0, 80) }, p);
  if (EDIT) S.tx[S.tx.findIndex(x => x.id === EDIT.id)] = t; else S.tx.push(t);
  S.ui.cur = p.cur; if (KIND === 'out') S.ui.card = t.card;
  SEL = t.date; const d = fromKey(t.date); VIEW = { y: d.getFullYear(), m: d.getMonth() };
  persist(); $('#sheet').close(); render();
  toast((EDIT ? 'Đã lưu ' : 'Đã thêm ') + (KIND === 'in' ? '+' : '') + money(t.vnd));
}

/* ---------- Công cụ ---------- */
function rDoi() {
  const cur = $('#d-cur').value;
  $('#d-ratelab').textContent = '1 ' + cur + ' = ₫';
  const amt = num($('#d-amt').value), rate = num($('#d-rate').value), fee = pct($('#d-fee').value) || 0, saved = S.rates[cur];
  $('#d-note').innerHTML = saved ? 'Tỷ giá lưu ngày ' + esc(dm(saved.date)) + '/' + esc(saved.date.slice(0, 4)) + (C.daysBetween(fromKey(saved.date), NOW) > 7 ? ' · <span class="red">đã hơn 7 ngày, nên cập nhật khi có mạng</span>' : '') + '. Ngân hàng quy đổi theo tỷ giá ngày ghi nhận giao dịch nên số cuối có thể lệch đôi chút.' : 'Nhập tỷ giá bán của ngân hàng một lần khi có mạng; app lưu lại để dùng offline.';
  if (!(rate > 0)) { $('#d-out').innerHTML = '<p class="empty">Nhập tỷ giá để tính.</p>'; return; }
  const r = amt > 0 ? C.fx(amt, rate, fee) : null;
  $('#d-out').innerHTML = (r ? `<div class="res"><small>${money(amt, cur)} quy đổi, gồm phí</small><div class="big num">${money(r.total)}</div></div>
    <div class="row"><span class="main">Tiền gốc</span><span class="val">${money(r.base)}</span></div>
    <div class="row"><span class="main">Phí ngoại tệ ${fee.toLocaleString('vi-VN')}%</span><span class="val">${money(r.fee)}</span></div>` : '')
    + `<div class="row"><span class="main">1.000.000 ₫ đổi được</span><span class="val">${money(C.fxBack(1e6, rate, cur), cur)}</span></div>`;
}
function rChia() {
  const cur = $('#c-cur').value, sub = num($('#c-sub').value), n = Math.round(num($('#c-n').value));
  if (!(sub > 0) || !(n >= 1)) { $('#c-out').innerHTML = '<p class="empty">Nhập tiền món và số người.</p>'; return; }
  const r = C.split({ subtotal: sub, cur, scPct: pct($('#c-sc').value) || 0, taxPct: pct($('#c-tax').value) || 0, taxOnSc: $('#c-taxsc').checked, tipPct: pct($('#c-tip').value) || 0, tipOnTotal: $('#c-tiptot').checked, people: n, roundTo: num($('#c-rnd').value) > 0 ? num($('#c-rnd').value) : 0 });
  const hi = r.shares[0], lo = r.shares[r.shares.length - 1], nHi = r.shares.filter(x => x === hi).length;
  const each = r.roundedUp ? r.roundedUp.each : hi;
  const vnd = cur !== 'VND' && rateOf(cur) > 0 ? ' ≈ ' + money(C.fx(each, rateOf(cur), 0).base) : '';
  $('#c-out').innerHTML = `<div class="res"><small>Mỗi người trả</small><div class="big num">${money(each, cur)}</div><small>${r.roundedUp ? 'Đã làm tròn lên; thu ' + money(r.roundedUp.collected, cur) + ', dư ' + money(r.roundedUp.surplus, cur) : hi !== lo ? nHi + ' người trả ' + money(hi, cur) + ', ' + (n - nHi) + ' người trả ' + money(lo, cur) + ' để tổng khớp hóa đơn' : ''}${vnd}</small></div>
    <div class="row"><span class="main">Tiền món</span><span class="val">${money(sub, cur)}</span></div>
    ${r.sc ? `<div class="row"><span class="main">Phí dịch vụ</span><span class="val">${money(r.sc, cur)}</span></div>` : ''}
    ${r.tax ? `<div class="row"><span class="main">Thuế</span><span class="val">${money(r.tax, cur)}</span></div>` : ''}
    ${r.tip ? `<div class="row"><span class="main">Tip</span><span class="val">${money(r.tip, cur)}</span></div>` : ''}
    <div class="row"><span class="main"><b>Tổng hóa đơn</b></span><span class="val strong">${money(r.total, cur)}</span></div>`;
}

/* ---------- Học ---------- */
function rStudy() {
  const sol = S.les;
  $('#les').innerHTML = Array.from({ length: 25 }, (_, i) => i + 1).map(n => `<button type="button" class="${sol.includes(n) ? 'on' : ''}" data-l="${n}" aria-pressed="${sol.includes(n)}">${n}</button>`).join('');
  $('#lcount').textContent = sol.length + '/25'; $('#lbar').style.width = sol.length / 25 * 100 + '%';
  const left = 25 - sol.length;
  if (!S.cfg.goal) { $('#pace').textContent = 'Đặt ngày mốc trong Cài đặt để tính nhịp học.'; return; }
  const days = C.daysBetween(NOW, fromKey(S.cfg.goal)), wk = days / 7;
  $('#pace').textContent = left === 0 ? 'Đã chắc cả 25 bài. Chuyển sang luyện đề N5.' : days > 0 ? 'Còn ' + left + ' bài trong ' + days + ' ngày tới ' + dm(S.cfg.goal) + ': khoảng ' + (left / wk).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' bài mỗi tuần.' : 'Đã qua ngày mốc.';
}

/* ---------- Cài đặt ---------- */
function rSettings() {
  $('#s-bud').innerHTML = OUT_CATS.map(([id, nm]) => { const b = S.cfg.budgets[id] || {}; const f = x => x > 0 ? x.toLocaleString('vi-VN') : ''; return `<div class="field"><span>${esc(nm)}</span><input data-b="${id}" data-k="lo" inputmode="decimal" placeholder="Dưới" value="${f(b.lo)}" aria-label="${esc(nm)} mức dưới"><input data-b="${id}" data-k="hi" inputmode="decimal" placeholder="Trên" value="${f(b.hi)}" aria-label="${esc(nm)} mức trên"></div>`; }).join('');
  const v = x => (x === null || x === undefined || x === '') ? '' : String(x).replace('.', ',');
  $('#s-cards').innerHTML = S.cfg.cards.map((c, i) => `<div class="field" data-ci="${i}"><input data-c="n" value="${esc(c.n)}" style="text-align:left;color:var(--ink)" aria-label="Tên thẻ"><input data-c="fee" inputmode="decimal" placeholder="Phí %" value="${v(c.fee)}" style="flex:0 0 70px" aria-label="Phí ngoại tệ %"><button type="button" class="nb" data-rmcard="${i}" aria-label="Xóa thẻ" style="color:var(--red);font-size:22px">−</button></div>`).join('');
  $('#s-rem').value = S.cfg.reminders.map(r => r.day + ' | ' + r.t + (r.until ? ' | ' + r.until : '')).join('\n');
  $('#s-goal').value = S.cfg.goal || ''; $('#s-exam').value = S.cfg.exam || '';
}
function readSettings() {
  const budgets = {};
  $$('[data-b]').forEach(el => { const x = num(el.value); (budgets[el.dataset.b] = budgets[el.dataset.b] || {})[el.dataset.k] = x > 0 ? x : 0; });
  for (const id in budgets) if (budgets[id].lo > 0 && budgets[id].hi > 0 && budgets[id].lo > budgets[id].hi) { toast('Mức dưới của ' + catName(id) + ' lớn hơn mức trên'); return false; }
  const cards = $$('#s-cards [data-ci]').map(d => { const old = S.cfg.cards[+d.dataset.ci] || {}; return Object.assign({}, old, { n: d.querySelector('[data-c=n]').value.trim() || 'Thẻ', fee: pct(d.querySelector('[data-c=fee]').value) }); });
  const names = cards.map(c => c.n);
  if (new Set(names).size !== names.length) { toast('Hai thẻ đang trùng tên'); return false; }
  const rem = [];
  for (const line of $('#s-rem').value.split('\n').map(s => s.trim()).filter(Boolean)) {
    const [d, t, u] = line.split('|').map(s => s.trim()); const day = parseInt(d, 10);
    if (!(day >= 1 && day <= 31) || !t || (u && !/^\d{4}-\d{2}$/.test(u))) { toast('Dòng nhắc chưa đúng mẫu: ' + line, 3500); return false; }
    rem.push(u ? { day, t, until: u } : { day, t });
  }
  S.cfg.cards.forEach((old, i) => { if (cards[i] && old.n !== cards[i].n) S.tx.forEach(t => { if (t.card === old.n) t.card = cards[i].n; }); });
  Object.assign(S.cfg, { budgets, cards, reminders: rem, goal: $('#s-goal').value, exam: $('#s-exam').value });
  return true;
}

/* ---------- sao lưu / cấu hình ---------- */
function b64enc(str) { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64dec(t) { t = t.trim().replace(/-/g, '+').replace(/_/g, '/'); const s = atob(t + '==='.slice((t.length + 3) % 4)); return new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0))); }
async function loadConfig(o) {
  if (!(await ask('Nạp cấu hình cá nhân (ngân sách, thẻ, nhắc lịch, mốc học)? Các khoản thu chi và thói quen đã ghi vẫn giữ nguyên.'))) return false;
  S.cfg = Object.assign(blank().cfg, o.cfg);
  if (Array.isArray(o.les) && !S.les.length) S.les = o.les.filter(n => n >= 1 && n <= 25);
  persist(); fillSelects(); render(); toast('Đã nạp cấu hình'); return true;
}
async function checkSetup() {
  if (!location.hash.startsWith('#setup=')) return;
  const code = location.hash.slice(7); history.replaceState(null, '', location.pathname + location.search);
  try { const o = JSON.parse(b64dec(code)); if (o && o.cfg) await loadConfig(o); } catch (e) { toast('Mã cấu hình không đọc được'); }
}

/* ---------- vẽ & điều hướng ---------- */
function fillSelects() {
  const curOpt = CURS.map(c => `<option>${c}</option>`).join(''), cardOpt = S.cfg.cards.map(c => `<option>${esc(c.n)}</option>`).join('');
  const keep = (sel, html, val) => { const el = $(sel), old = el.value; el.innerHTML = html; el.value = val || old; if (el.selectedIndex < 0) el.selectedIndex = 0; };
  keep('#cur', curOpt); keep('#c-cur', curOpt, S.ui.ccur); keep('#d-cur', CURS.slice(1).map(c => `<option>${c}</option>`).join(''), S.ui.dcur);
  keep('#card', cardOpt); keep('#d-card', cardOpt);
}
function syncDoi() { const s = S.rates[$('#d-cur').value]; $('#d-rate').value = s ? String(s.rate).replace('.', ',') : ''; const c = cardOf($('#d-card').value); $('#d-fee').value = c.fee !== null && c.fee !== undefined ? String(c.fee).replace('.', ',') : ''; }
function render() { rHome(); rMonth(); rStudy(); rDoi(); rChia(); }
function go(v) {
  $$('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('#tabs button').forEach(b => b.toggleAttribute('aria-current', b.dataset.go === v));
  if (v === 'cai') rSettings();
  if (v === 'thang') rMonth();
  S.ui.tab = v; persist(); window.scrollTo(0, 0);
}
function tool(t) { $$('.tool').forEach(s => s.hidden = s.id !== 't-' + t); $$('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t)); S.ui.tool = t; persist(); }

/* ---------- sự kiện ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('button,[role=button]'); if (!t) return;
  const ds = t.dataset;
  if (ds.go) return go(ds.go);
  if (ds.add !== undefined) return openSheet(null, $('#v-thang').hidden ? TODAY : SEL);
  if (ds.addDay) return openSheet(null, ds.addDay);
  if (ds.addEv) return openEvent(null, ds.addEv);
  if (ds.ev) { const ev = S.ev.find(x => String(x.id) === ds.ev); if (ev) openEvent(ev); return; }
  if (ds.edit) { const tx = S.tx.find(x => String(x.id) === ds.edit); if (tx) openSheet(tx); return; }
  if (ds.kind) { if (EDIT) return; if (ds.kind === 'ev' && KIND !== 'ev') { openEvent(null, KIND === 'ev' ? $('#ev-date').value : ($('#dt').value || TODAY)); return; } if (ds.kind !== 'ev' && KIND === 'ev') openSheet(null, $('#ev-date').value); setKind(ds.kind); return; }
  if (ds.tool) return tool(ds.tool);
  if (ds.day) { SEL = ds.day; rMonth(); return; }
  if (ds.h) { const h = Object.assign({}, S.hab[TODAY]); h[ds.h] = !h[ds.h]; S.hab[TODAY] = h; persist(); rHome(); rMonth(); return; }
  if (ds.l) { const n = +ds.l, i = S.les.indexOf(n); i < 0 ? S.les.push(n) : S.les.splice(i, 1); S.les.sort((a, b) => a - b); persist(); rStudy(); rMonth(); return; }
  if (ds.rmcard !== undefined) { if (!readSettings()) return; if (S.cfg.cards.length < 2) return toast('Cần giữ ít nhất một thẻ / nguồn'); const c = S.cfg.cards[+ds.rmcard]; if (await ask('Xóa "' + c.n + '"? Các khoản chi cũ vẫn giữ tên này.')) { S.cfg.cards.splice(+ds.rmcard, 1); persist(); rSettings(); fillSelects(); } return; }
  switch (t.id) {
    case 'mprev': case 'mnext': { const d = new Date(VIEW.y, VIEW.m + (t.id === 'mnext' ? 1 : -1), 1); VIEW = { y: d.getFullYear(), m: d.getMonth() }; SEL = key(d).slice(0, 7) === TODAY.slice(0, 7) ? TODAY : key(d); rMonth(); return; }
    case 'sh-cancel': return $('#sheet').close();
    case 'sh-save': return KIND === 'ev' ? saveEvent(false) : saveSheet();
    case 'sh-ics': return saveEvent(true);
    case 'sh-del': if (EDIT && EDIT_EV) { if (await ask('Xóa lịch hẹn "' + EDIT.title + '" ngày ' + dm(EDIT.date) + '?')) { S.ev = S.ev.filter(x => x.id !== EDIT.id); persist(); $('#sheet').close(); render(); toast('Đã xóa'); } return; }
      if (EDIT && await ask('Xóa khoản ' + money(EDIT.vnd) + ' ngày ' + dm(EDIT.date) + '?')) { S.tx = S.tx.filter(x => x.id !== EDIT.id); persist(); $('#sheet').close(); render(); toast('Đã xóa'); } return;
    case 'addcard': if (!readSettings()) return; S.cfg.cards.push({ n: 'Thẻ mới ' + (S.cfg.cards.length + 1) }); rSettings(); return;
    case 's-save': if (readSettings()) { persist(); fillSelects(); render(); rSettings(); toast('Đã lưu cài đặt'); } return;
    case 'copy': try { await navigator.clipboard.writeText($('#sum').value); toast('Đã sao chép'); } catch (er) { $('#sum').select(); toast('Giữ để chọn rồi sao chép'); } return;
    case 'b-exp': { const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tro-ly-sao-luu-' + TODAY + '.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); return; }
    case 'b-copy': try { await navigator.clipboard.writeText(b64enc(JSON.stringify(S))); toast('Đã sao chép mã sao lưu'); } catch (er) { toast('Không sao chép được'); } return;
    case 'b-imp': {
      const raw = $('#b-in').value.trim(); if (!raw) return toast('Dán mã trước');
      let o; try { o = JSON.parse(raw.startsWith('{') ? raw : b64dec(raw)); } catch (er) { return toast('Mã không đọc được'); }
      if (o && o.cfg && !Array.isArray(o.tx)) { if (await loadConfig(o)) { $('#b-in').value = ''; rSettings(); } return; }
      if (!(o && o.cfg && Array.isArray(o.tx) && Array.isArray(o.les))) return toast('Mã không đúng định dạng');
      if (await ask('Khôi phục sẽ thay toàn bộ dữ liệu trên máy này bằng bản sao lưu (' + o.tx.length + ' khoản). Tiếp tục?')) { S = Object.assign(blank(), o); S.tx.forEach(x => { if (!x.kind) x.kind = 'out'; }); persist(); fillSelects(); render(); rSettings(); $('#b-in').value = ''; toast('Đã khôi phục'); }
    }
  }
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); } });
$('#sheet').addEventListener('click', e => { if (e.target === $('#sheet')) $('#sheet').close(); });
$('#qtext').addEventListener('input', quick);
$('#qtext').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveEvent(false); } });
$('#amt').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveSheet(); } });
['#amt', '#cur', '#card'].forEach(s => $(s).addEventListener('input', previewTx));
$('#d-cur').addEventListener('change', () => { S.ui.dcur = $('#d-cur').value; persist(); syncDoi(); rDoi(); });
$('#d-card').addEventListener('change', () => { syncDoi(); rDoi(); });
$('#d-rate').addEventListener('change', () => { const r = num($('#d-rate').value), cur = $('#d-cur').value; if (r > 0) { S.rates[cur] = { rate: r, date: TODAY }; persist(); toast('Đã lưu tỷ giá ' + cur); } rDoi(); });
['#d-amt', '#d-rate', '#d-fee'].forEach(s => $(s).addEventListener('input', rDoi));
$('#c-cur').addEventListener('change', () => { S.ui.ccur = $('#c-cur').value; persist(); });
['#c-sub', '#c-cur', '#c-sc', '#c-tax', '#c-tip', '#c-n', '#c-taxsc', '#c-tiptot', '#c-rnd'].forEach(s => $(s).addEventListener('input', rChia));
window.addEventListener('storage', e => { if (e.key === KEY) { try { S = Object.assign(blank(), JSON.parse(e.newValue)); render(); } catch (er) {} } });

if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => { reg.addEventListener('updatefound', () => { const w = reg.installing; w && w.addEventListener('statechange', () => { if (w.state === 'activated' && had) toast('Đã có bản mới, dùng từ lần mở sau', 4000); }); }); }).catch(() => {});
}
$('#ver').textContent = 'Phiên bản 2.1 · chạy offline · dữ liệu chỉ lưu trên máy này';

fillSelects(); syncDoi(); render();
go(S.ui.tab && S.ui.tab !== 'cai' && $('#v-' + S.ui.tab) ? S.ui.tab : 'hom');
tool(S.ui.tool === 'chia' ? 'chia' : 'doi');
checkSetup();
})();
