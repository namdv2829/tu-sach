// Trợ lý — app cá nhân chạy offline. Dữ liệu chỉ lưu trên máy (localStorage), không gửi đi đâu.
// Quy ước số liệu: Tiền vào/ra chỉ gồm thu nhập và chi tiêu thật; quỹ tiết kiệm và nợ là chuyển tiền, theo dõi riêng.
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
const uid = () => Date.now() + Math.floor(Math.random() * 1000);
const CHECK = '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.3l2.7 2.7L11 4.5"/></svg>';

const CURS = ['VND', 'USD', 'EUR', 'JPY', 'KRW', 'CNY', 'THB', 'SGD', 'TWD', 'HKD', 'MYR', 'AUD', 'GBP'];
const OUT_CATS = [['an', 'Ăn uống'], ['mua', 'Mua sắm'], ['sieuthi', 'Siêu thị'], ['nha', 'Tiền nhà'], ['hd', 'Hóa đơn, điện nước'], ['ai', 'Dịch vụ AI'], ['dl', 'Du lịch'], ['dc', 'Đi lại'], ['cn', 'Chuyển cho cá nhân'], ['khac', 'Khác']];
const IN_CATS = [['luong', 'Lương'], ['ck', 'Chuyển khoản đến'], ['hoan', 'Hoàn tiền từ thẻ'], ['vao_khac', 'Tiền vào khác']];
const catName = id => ([...OUT_CATS, ...IN_CATS].find(c => c[0] === id) || [, id])[1];
const catFromName = s => { s = String(s || '').toLowerCase().trim(); const c = OUT_CATS.find(([, n]) => n.toLowerCase().startsWith(s) || s && n.toLowerCase().includes(s)); return s && c ? c[0] : 'khac'; };
const DOW = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const DOWS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const DEF_HABITS = [
  { id: 'n5', t: 'Ôn 15 từ N5', s: 'App Sổ từ N5' },
  { id: 'doc', t: 'Đọc sách 30 phút', s: 'App Tủ Sách' },
  { id: 'ban', t: 'Một việc cho bản thân', s: 'Đi bộ, gọi người thân, nghỉ ngơi' },
  { id: 'nghi', t: 'Dừng việc đúng giờ', s: 'Sau giờ làm không mở email công việc' }];
const DEF_PRESETS = [{ t: 'Cà phê', amt: 35000, cat: 'an' }, { t: 'Cơm trưa', amt: 50000, cat: 'an' }, { t: 'Gửi xe', amt: 5000, cat: 'dc' }, { t: 'Đổ xăng', amt: 100000, cat: 'dc' }];

function money(v, cur) {
  cur = cur || 'VND';
  if (!isFinite(v)) return '—';
  const d = C.dec(cur), s = v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
  return cur === 'VND' ? s + ' ₫' : s + ' ' + cur;
}
function short(v) { // chỉ để hiển thị gọn trong ô lịch và nút; chi tiết luôn là số đầy đủ
  if (v >= 1e6) return (Math.floor(v / 1e4) / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + 'tr';
  if (v >= 1e3) return (Math.floor(v / 100) / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + 'k';
  return Math.round(v).toLocaleString('vi-VN');
}
const tr = v => (v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tr';
const isIn = t => t.kind === 'in';

/* ---------- lưu trữ ---------- */
const KEY = 'troly.v1';
const blank = () => ({ v: 4, cfg: {}, hab: {}, tx: [], ev: [], tasks: [], shop: [], debts: [], funds: [], notes: {}, recDone: {}, rates: {}, ui: {} });
function normalize(o) {
  const s = Object.assign(blank(), o || {});
  for (const k of ['tx', 'ev', 'tasks', 'shop', 'debts', 'funds']) if (!Array.isArray(s[k])) s[k] = [];
  for (const k of ['hab', 'notes', 'recDone', 'rates', 'ui', 'cfg']) if (!s[k] || typeof s[k] !== 'object') s[k] = {};
  const c = s.cfg;
  c.budgets = c.budgets || {};
  if (!Array.isArray(c.cards) || !c.cards.length) c.cards = [{ n: 'Tiền mặt / chuyển khoản' }];
  if (!Array.isArray(c.recurring)) c.recurring = (c.reminders || []).map(r => ({ day: r.day, t: r.t, until: r.until || '' }));
  delete c.reminders; delete c.goal; delete c.exam;
  if (!Array.isArray(c.habits) || !c.habits.length) c.habits = DEF_HABITS;
  if (!Array.isArray(c.presets)) c.presets = DEF_PRESETS;
  if (!Array.isArray(c.annual)) c.annual = [];
  s.tx.forEach(t => { if (!t.kind) t.kind = 'out'; });
  delete s.les; s.v = 4;
  return s;
}
let S;
try { S = normalize(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { S = normalize(null); }
function persist() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Không lưu được: bộ nhớ đầy hoặc bị chặn.'); } }
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

/* ---------- thông báo, hỏi, biểu mẫu ---------- */
let tt;
function toast(t, ms, label, fn) {
  const el = $('#toast'), b = $('#toast-b');
  $('#toast-t').textContent = t; b.hidden = !label; b.textContent = label || ''; b.onclick = label ? () => { el.classList.remove('show'); fn(); } : null;
  el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), ms || (label ? 5000 : 2400));
}
function ask(text, ok, no) {
  return new Promise(res => {
    const d = $('#dlg'); $('#dlg-t').textContent = text; $('#dlg-ok').textContent = ok || 'Đồng ý'; $('#dlg-no').textContent = no || 'Hủy';
    const done = v => { d.close(); $('#dlg-ok').onclick = $('#dlg-no').onclick = null; res(v); };
    $('#dlg-ok').onclick = () => done(true); $('#dlg-no').onclick = () => done(false);
    d.showModal();
  });
}
let FORM = null;
function openForm(f) {
  FORM = f;
  $('#fm-title').textContent = f.title; $('#fm-save').textContent = f.saveLabel || 'Lưu';
  $('#fm-info').textContent = f.info || ''; $('#fm-info').hidden = !f.info;
  $('#fm-foot').textContent = f.foot || ''; $('#fm-foot').hidden = !f.foot;
  $('#fm-body').innerHTML = f.fields.map(x => `<label class="field"><span>${esc(x.label)}</span>${x.type === 'select'
    ? `<select data-f="${x.id}">${x.options.map(([v, n]) => `<option value="${esc(v)}"${v === x.value ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`
    : `<input data-f="${x.id}" type="${x.type === 'date' || x.type === 'month' ? x.type : 'text'}"${x.type === 'amount' ? ' inputmode="decimal"' : ''} value="${esc(x.value ?? '')}" placeholder="${esc(x.ph || '')}" maxlength="100">`}</label>`).join('');
  $('#fm-extra').innerHTML = (f.extras || []).map((x, i) => `<button class="btn ${x.cls || 'plain'}" type="button" data-fx="${i}" style="margin-top:${i ? 10 : 24}px">${esc(x.label)}</button>`).join('');
  if (!$('#form').open) $('#form').showModal();
  const first = $('#fm-body [data-f]'); if (first && f.focus !== false) setTimeout(() => first.focus(), 50);
}
function formVals() { const v = {}; $$('#fm-body [data-f]').forEach(el => { const x = FORM.fields.find(f => f.id === el.dataset.f); v[el.dataset.f] = x.type === 'amount' ? num(el.value) : el.value.trim(); }); return v; }

/* ---------- ngày ---------- */
let NOW = new Date(), TODAY = key(NOW);
let VIEW = { y: NOW.getFullYear(), m: NOW.getMonth() }, SEL = TODAY;
function tick() { const n = new Date(); if (key(n) !== TODAY) { const was = SEL === TODAY; NOW = n; TODAY = key(n); if (was) SEL = TODAY; render(); } else NOW = n; }
setInterval(tick, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); rHome(); } });
const cardOf = n => S.cfg.cards.find(c => c.n === n) || {};
const curCard = () => S.cfg.cards.some(c => c.n === S.ui.card) ? S.ui.card : S.cfg.cards[0].n;
const ymOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const recKey = (ym, r) => ym + '|' + r.day + '|' + r.t;

/* ---------- các nguồn "cần để ý" dùng chung cho Hôm nay, Sắp tới, huy hiệu ---------- */
function recDueNow() { // khoản định kỳ có số tiền, đã tới ngày trong tháng này mà chưa ghi/bỏ qua
  const ym = TODAY.slice(0, 7), last = new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0).getDate();
  return S.cfg.recurring.filter(r => r.amt > 0 && !(r.until && ym > r.until) && Math.min(r.day, last) <= NOW.getDate() && !S.recDone[recKey(ym, r)]);
}
const openTasks = () => S.tasks.filter(t => !t.done);
const dueTasks = () => openTasks().filter(t => t.due && t.due <= TODAY).sort((a, b) => a.due.localeCompare(b.due));
function annualSoon(maxDays) { return S.cfg.annual.map(a => Object.assign({ a }, C.annualNext(a.d, a.m, a.y, NOW))).filter(x => x.days <= maxDays).sort((a, b) => a.days - b.days); }

/* ---------- Hôm nay ---------- */
function rHome() {
  $('#today').textContent = DOW[NOW.getDay()] + ', ' + NOW.getDate() + ' tháng ' + (NOW.getMonth() + 1);
  $('#chips').innerHTML = S.cfg.presets.map((p, i) => `<button type="button" class="chip" data-pre="${i}"><b>${esc(p.t)}</b><small>${short(p.amt)}</small></button>`).join('')
    + '<button type="button" class="chip" data-add><b>Khác…</b><small>tự nhập</small></button>';

  const rows = [], ymNow = TODAY.slice(0, 7);
  recDueNow().forEach(r => rows.push(`<div class="row"><div class="main">${esc(r.t)}<small>Ngày ${r.day} · ${r.kind === 'in' ? '<span class="green">+' + money(r.amt) + '</span>' : money(r.amt)}</small></div><button type="button" class="mini" data-recskip="${esc(recKey(ymNow, r))}">Bỏ qua</button><button type="button" class="mini pri" data-recgo="${esc(recKey(ymNow, r))}">Ghi</button></div>`));
  dueTasks().forEach(t => { const late = C.daysBetween(fromKey(t.due), NOW); rows.push(taskRow(t, late > 0 ? '<span class="tag red">Quá hạn ' + late + ' ngày</span>' : '<span class="tag">Việc</span>')); });
  const last = new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0).getDate();
  S.cfg.recurring.filter(r => !(r.amt > 0) && Math.min(r.day, last) === NOW.getDate() && !(r.until && ymNow > r.until)).forEach(r => rows.push(`<div class="row"><span class="main">${esc(r.t)}</span><span class="tag red">Hôm nay</span></div>`));
  const lb = S.ui.lastBackup || 0, hasData = S.tx.length + S.ev.length + S.tasks.length > 0;
  if (hasData && Date.now() - lb > 7 * 864e5) rows.push(`<div class="row tap" data-go="cai" role="button" tabindex="0"><div class="main">Sao lưu dữ liệu<small>${lb ? 'Lần trước ' + Math.floor((Date.now() - lb) / 864e5) + ' ngày trước' : 'Chưa sao lưu lần nào'} · Cài đặt › Sao chép mã sao lưu</small></div><span class="chev">›</span></div>`);
  annualSoon(3).forEach(x => rows.push(`<div class="row"><div class="main">${esc(x.a.t)}${x.age ? `<small>tròn ${x.age} tuổi</small>` : ''}</div><span class="tag${x.days === 0 ? ' red' : ''}">${x.days === 0 ? 'Hôm nay' : 'Còn ' + x.days + ' ngày'}</span></div>`));
  $('#todo-wrap').hidden = !rows.length; $('#todo').innerHTML = rows.join('');

  const nowHM = pad(NOW.getHours()) + ':' + pad(NOW.getMinutes()), evs = evOn(TODAY);
  $('#evtoday').innerHTML = (evs.length ? evs.map(e => evRow(e, e.time && (e.end || e.time) < nowHM)).join('') : '<p class="empty">Không có lịch hẹn hôm nay.</p>')
    + `<div class="row tap" data-add-ev="${TODAY}" role="button" tabindex="0"><span class="main add">Thêm lịch hẹn</span><span class="chev">+</span></div>`;

  const H = S.cfg.habits, h = S.hab[TODAY] || {}, n = H.filter(x => h[x.id]).length;
  $('#ring').style.strokeDashoffset = 251.327 * (1 - n / H.length);
  $('#ringtxt').textContent = 'Thói quen · ' + n + '/' + H.length;
  $('#habits').innerHTML = H.map(x => { const st = streak(x.id); return `<div class="row${h[x.id] ? ' done' : ''}"><button type="button" class="chk${h[x.id] ? ' on' : ''}" data-h="${esc(x.id)}" aria-pressed="${!!h[x.id]}" aria-label="${esc(x.t)}">${CHECK}</button><div class="main"><span>${esc(x.t)}</span>${x.s ? `<small>${esc(x.s)}</small>` : ''}</div><span class="val">${st > 1 ? st + ' ngày liền' : ''}</span></div>`; }).join('');

  // Sắp tới: 14 ngày tới, không lặp lại những gì đã nằm trong "Cần xử lý"
  const soon = [];
  for (let i = 1; i <= 14; i++) {
    const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + i), k = key(d), lab = i === 1 ? 'Mai' : DOWS[d.getDay()] + ' ' + dm(k);
    const lastD = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), ym = ymOf(d);
    evOn(k).forEach(e => soon.push([i, lab, (e.time ? e.time + ' · ' : '') + e.title, `data-ev="${e.id}"`]));
    openTasks().filter(t => t.due === k).forEach(t => soon.push([i, lab, 'Việc: ' + t.t, `data-task="${t.id}"`]));
    S.cfg.recurring.forEach(r => { if (Math.min(r.day, lastD) === d.getDate() && !(r.until && ym > r.until)) soon.push([i, lab, r.t + (r.amt > 0 ? ' · ' + (r.kind === 'in' ? '+' : '') + short(r.amt) : ''), '']); });
  }
  annualSoon(14).filter(x => x.days > 3).forEach(x => soon.push([x.days, DOWS[x.date.getDay()] + ' ' + dm(key(x.date)), x.a.t + (x.age ? ' · ' + x.age + ' tuổi' : ''), '']));
  soon.sort((a, b) => a[0] - b[0]);
  $('#soon').innerHTML = soon.length ? soon.slice(0, 6).map(([, lab, t, attr]) => `<div class="row${attr ? ' tap' : ''}" ${attr}${attr ? ' role="button" tabindex="0"' : ''}><span class="main">${esc(t)}</span><span class="val">${esc(lab)}</span></div>`).join('') : '<p class="empty">Hai tuần tới chưa có gì.</p>';

  const dn = $('#dnote'); if (document.activeElement !== dn) dn.value = S.notes[TODAY] || '';
  const b = dueTasks().length; $('#vbadge').hidden = !b; $('#vbadge').textContent = b;
}
function streak(id) {
  let c = 0; const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate());
  if (!(S.hab[key(d)] || {})[id]) d.setDate(d.getDate() - 1);
  while ((S.hab[key(d)] || {})[id]) { c++; d.setDate(d.getDate() - 1); }
  return c;
}
function evOn(k) { return S.ev.filter(e => e.date === k).sort((a, b) => (a.time || '99').localeCompare(b.time || '99') || a.id - b.id); }
function evRow(e, past) { const sub = [e.end ? 'đến ' + e.end : '', e.place, e.note].filter(Boolean); return `<div class="row tap${past ? ' past' : ''}" data-ev="${e.id}" role="button" tabindex="0"><span class="time">${e.time ? esc(e.time) : 'Cả ngày'}</span><div class="main">${esc(e.title)}${sub.length ? `<small>${sub.map(esc).join(' · ')}</small>` : ''}</div><span class="chev">›</span></div>`; }
function taskRow(t, tag) {
  return `<div class="row${t.done ? ' done' : ''}"><button type="button" class="chk${t.done ? ' on' : ''}" data-tdone="${t.id}" aria-pressed="${!!t.done}" aria-label="Xong: ${esc(t.t)}">${CHECK}</button><div class="main tap" data-task="${t.id}" role="button" tabindex="0"><span>${esc(t.t)}</span></div>${tag || ''}</div>`;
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
    const k = ym + '-' + pad(d), b = byDay[k], ne = S.ev.filter(e => e.date === k).length;
    const lab = d + ' tháng ' + (m + 1) + (b && b.o ? ', chi ' + money(b.o) : '') + (b && b.i ? ', vào ' + money(b.i) : '') + (ne ? ', ' + ne + ' lịch hẹn' : '');
    html += `<button type="button" class="day${k === TODAY ? ' today' : ''}${k === SEL ? ' sel' : ''}" data-day="${k}" aria-label="${esc(lab)}"><span class="d">${d}</span>${ne ? '<span class="e"></span>' : ''}${b && b.o ? `<span class="o${b.o > 1e6 ? ' big' : ''}">${short(b.o)}</span>` : ''}${b && b.i ? `<span class="i">+${short(b.i)}</span>` : ''}</button>`;
  }
  $('#days').innerHTML = html;

  if (!SEL.startsWith(ym)) SEL = ym === TODAY.slice(0, 7) ? TODAY : ym + '-01';
  const sd = fromKey(SEL), items = S.tx.filter(t => t.date === SEL).sort((a, b) => a.id - b.id), devs = evOn(SEL);
  const lastSel = new Date(sd.getFullYear(), sd.getMonth() + 1, 0).getDate();
  const ann = S.cfg.annual.filter(a => a.m === sd.getMonth() + 1 && Math.min(a.d, lastSel) === sd.getDate());
  const dayOut = items.filter(t => !isIn(t)).reduce((s, t) => s + t.vnd, 0);
  $('#dtitle').innerHTML = esc(DOW[sd.getDay()] + ', ' + sd.getDate() + '/' + (sd.getMonth() + 1)) + (dayOut ? '<b>chi ' + esc(money(dayOut)) + '</b>' : '');
  $('#dlist').innerHTML = ann.map(a => `<div class="row"><span class="main">${esc(a.t)}</span><span class="tag">Hằng năm</span></div>`).join('')
    + devs.map(e => evRow(e)).join('')
    + items.map(t => `<div class="row tap" data-edit="${t.id}" role="button" tabindex="0"><div class="main">${esc(t.note || catName(t.cat))}<small>${esc(catName(t.cat))}${isIn(t) ? '' : ' · ' + esc(t.card)}${t.cur !== 'VND' ? ' · ' + money(t.amt, t.cur) + ' × ' + t.rate.toLocaleString('vi-VN') + (t.fee ? ' + phí ' + money(t.fee) : '') : ''}</small></div><span class="val strong${isIn(t) ? ' green' : ''}">${isIn(t) ? '+' : ''}${money(t.vnd)}</span><span class="chev">›</span></div>`).join('')
    + (S.notes[SEL] ? `<div class="row tap" data-note="${SEL}" role="button" tabindex="0"><div class="main"><small>Ghi chú</small>${esc(S.notes[SEL])}</div><span class="chev">›</span></div>` : '')
    + `<div class="row tap" data-add-day="${SEL}" role="button" tabindex="0"><span class="main add">Thêm khoản hoặc lịch hẹn</span><span class="chev">+</span></div>`
    + (S.notes[SEL] || SEL > TODAY ? '' : `<div class="row tap" data-note="${SEL}" role="button" tabindex="0"><span class="main add">Thêm ghi chú cho ngày này</span><span class="chev">+</span></div>`);

  const days = []; for (let d = 1; d <= last; d++) { const k = ym + '-' + pad(d); if (k <= TODAY) days.push(k); }
  const H = S.cfg.habits, cnt = x => days.filter(k => (S.hab[k] || {})[x.id]).length;
  $('#mhab').innerHTML = days.length ? H.map(x => `<div class="row"><span class="main">${esc(x.t)}</span><span class="val">${cnt(x)}/${days.length} ngày</span></div>`).join('') : '<p class="empty">Tháng này chưa bắt đầu.</p>';
  const byCat = {}; mon.filter(t => !isIn(t)).forEach(t => byCat[t.cat] = (byCat[t.cat] || 0) + t.vnd);
  $('#sum').value = 'Tổng kết tháng ' + (m + 1) + '/' + y + '\n'
    + 'Tiền vào: ' + money(inn) + ' · Tiền ra: ' + money(out) + ' · Chênh lệch: ' + (net < 0 ? '−' : '+') + money(Math.abs(net)) + '\n'
    + (Object.keys(byCat).length ? 'Chi theo nhóm: ' + Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => catName(c) + ' ' + money(v)).join('; ') + '\n' : '')
    + (days.length ? 'Thói quen: ' + H.map(x => x.t + ' ' + cnt(x) + '/' + days.length).join('; ') : '');
}

/* ---------- Tiền ---------- */
function rMoney() {
  const ym = TODAY.slice(0, 7), mon = S.tx.filter(t => !isIn(t) && t.date.startsWith(ym));
  $('#budhdr').textContent = 'Ngân sách tháng ' + (NOW.getMonth() + 1);
  const byCat = {}; mon.forEach(t => byCat[t.cat] = (byCat[t.cat] || 0) + t.vnd);
  $('#budgets').innerHTML = OUT_CATS.map(([id, nm]) => {
    const b = S.cfg.budgets[id] || {}, v = byCat[id] || 0;
    if (!(b.hi > 0)) return v ? `<div class="brow"><div class="t"><span>${esc(nm)}</span><b>${money(v)}</b></div></div>` : '';
    const max = b.hi * 1.25, a = C.dailyAllowance(b.hi, v, NOW);
    return `<div class="brow"><div class="t"><span>${esc(nm)}</span><b>${tr(v)} / ${b.lo > 0 ? tr(b.lo).replace(' tr', '') + '–' : ''}${tr(b.hi)}</b></div><div class="bar${v > b.hi ? ' over' : ''}"><i style="width:${Math.min(v / max, 1) * 100}%"></i>${b.lo > 0 ? `<span class="mk" style="left:${b.lo / max * 100}%"></span>` : ''}<span class="mk" style="left:${b.hi / max * 100}%"></span></div><small>${v > b.hi ? '<span class="red">Vượt ' + money(v - b.hi) + '</span>' : 'Còn ' + money(b.hi - v) + ' · tối đa ' + money(a.perDay) + '/ngày trong ' + a.daysLeft + ' ngày'}</small></div>`;
  }).join('') || '<p class="empty">Đặt ngân sách trong Cài đặt để theo dõi.</p>';

  $('#funds').innerHTML = S.funds.map(f => {
    const p = C.fundPlan(f.target, f.saved, f.deadline, NOW), pv = f.target > 0 ? Math.min(f.saved / f.target, 1) : 0;
    const note = p.left <= 0 ? 'Đã đủ mục tiêu' : p.months === null ? 'Còn thiếu ' + money(p.left) : p.late ? '<span class="red">Đã qua hạn, còn thiếu ' + money(p.left) + '</span>' : 'Cần để dành ' + money(p.perMonth) + '/tháng trong ' + p.months + ' tháng (hạn ' + (+f.deadline.slice(5)) + '/' + f.deadline.slice(0, 4) + ')';
    return `<div class="brow tap" data-fund="${f.id}" role="button" tabindex="0"><div class="t"><span>${esc(f.name)}</span><b>${tr(f.saved)} / ${tr(f.target)}</b></div><div class="bar"><i style="width:${pv * 100}%"></i></div><small>${note}</small></div>`;
  }).join('') + '<div class="row tap" data-newfund role="button" tabindex="0"><span class="main add">Tạo quỹ mới</span><span class="chev">+</span></div>';

  const open = S.debts.filter(d => !d.done), me = open.filter(d => d.dir === 'owe_me'), mine = open.filter(d => d.dir === 'i_owe');
  const sum = a => a.reduce((s, d) => s + d.amt - d.paid, 0), doneN = S.debts.length - open.length;
  $('#debts').innerHTML = (open.length ? `<div class="row">${me.length ? `<div class="main"><small>Người khác nợ bạn</small><b class="green">${money(sum(me))}</b></div>` : ''}${mine.length ? `<div class="main"><small>Bạn đang nợ</small><b>${money(sum(mine))}</b></div>` : ''}</div>` : '')
    + open.sort((a, b) => a.date.localeCompare(b.date)).map(d => `<div class="row tap" data-debt="${d.id}" role="button" tabindex="0"><div class="main">${esc(d.who)}<small>${d.dir === 'owe_me' ? 'Nợ bạn' : 'Bạn nợ'} · từ ${dm(d.date)}${d.paid ? ' · đã trả ' + money(d.paid) : ''}${d.note ? ' · ' + esc(d.note) : ''}</small></div><span class="val strong${d.dir === 'owe_me' ? ' green' : ''}">${money(d.amt - d.paid)}</span><span class="chev">›</span></div>`).join('')
    + (doneN ? `<div class="row"><span class="main" style="color:var(--ink2);font-size:15px">Đã xong ${doneN} khoản</span><button type="button" class="mini" data-cleardebts>Ẩn đi</button></div>` : '')
    + '<div class="row tap" data-newdebt role="button" tabindex="0"><span class="main add">Thêm khoản nợ</span><span class="chev">+</span></div>';
}

/* ---------- Việc ---------- */
let LIST = 'task';
function rTasks() {
  const open = openTasks(), done = S.tasks.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const sec = (title, arr, tagf) => arr.length ? `<p class="hdr">${title}<b>${arr.length}</b></p><div class="group">${arr.map(t => taskRow(t, tagf && tagf(t))).join('')}</div>` : '';
  const over = open.filter(t => t.due && t.due < TODAY).sort((a, b) => a.due.localeCompare(b.due));
  const today = open.filter(t => t.due === TODAY), later = open.filter(t => t.due > TODAY).sort((a, b) => a.due.localeCompare(b.due)), none = open.filter(t => !t.due).sort((a, b) => b.id - a.id);
  $('#tasks').innerHTML = (open.length ? '' : '<p class="foot" style="margin-top:20px">Không còn việc nào. Thêm việc ở ô phía trên.</p>')
    + sec('<span class="red">Quá hạn</span>', over, t => `<span class="tag red">${dm(t.due)}</span>`)
    + sec('Hôm nay', today)
    + sec('Sắp tới', later, t => { const d = fromKey(t.due), n = C.daysBetween(NOW, d); return `<span class="tag">${n === 1 ? 'Mai' : n < 7 ? DOW[d.getDay()] : dm(t.due)}</span>`; })
    + sec('Chưa đặt hạn', none)
    + (done.length ? `<p class="hdr">Đã xong<b>${done.length}</b></p><div class="group">${done.slice(0, 10).map(t => taskRow(t)).join('')}<div class="row tap" data-cleartasks role="button" tabindex="0"><span class="main red">Xóa các việc đã xong</span></div></div>` : '');
}
function rShop() {
  const need = S.shop.filter(x => !x.done), got = S.shop.filter(x => x.done);
  const row = x => `<div class="row${x.done ? ' done' : ''}"><button type="button" class="chk${x.done ? ' on' : ''}" data-shop="${x.id}" aria-pressed="${!!x.done}" aria-label="Đã lấy: ${esc(x.t)}">${CHECK}</button><span class="main"><span>${esc(x.t)}</span></span><button type="button" class="nb" data-shopdel="${x.id}" aria-label="Xóa ${esc(x.t)}" style="width:32px;height:32px;font-size:20px;color:var(--ink3)">×</button></div>`;
  $('#shophdr').innerHTML = S.shop.length ? 'Cần mua<b>còn ' + need.length + ' món</b>' : '';
  $('#shophdr').hidden = !S.shop.length;
  $('#shop').innerHTML = S.shop.length ? need.map(row).join('') + got.map(row).join('') : '<p class="empty">Danh sách trống.</p>';
  $('#shopdone').hidden = !got.length;
  $('#shopdone').textContent = 'Ghi ' + got.length + ' món đã lấy thành khoản chi';
}
function setList(l) { LIST = l; $$('[data-list]').forEach(b => b.setAttribute('aria-pressed', b.dataset.list === l)); $('#l-task').hidden = l !== 'task'; $('#l-shop').hidden = l !== 'shop'; S.ui.list = l; persist(); }

/* ---------- bảng thêm / sửa khoản và lịch hẹn ---------- */
let KIND = 'out', EDIT = null, EDIT_EV = false, PENDING = null;
const rateOf = cur => { if (cur === 'VND') return 1; const r = num($('#rate').value); return r > 0 ? r : (S.rates[cur] || {}).rate; };
function syncRate() {
  const cur = $('#cur').value, s = S.rates[cur];
  $('#f-rate').hidden = cur === 'VND'; $('#ratelab').textContent = '1 ' + cur + ' = ₫';
  $('#rate').value = s ? String(s.rate).replace('.', ',') : '';
  $('#ratenote').textContent = cur !== 'VND' && s ? 'Tỷ giá lưu ngày ' + dm(s.date) + (C.daysBetween(fromKey(s.date), NOW) > 7 ? ' · đã hơn 7 ngày, nên cập nhật' : '') : '';
}
function setKind(k) {
  KIND = k;
  $$('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === k));
  const ev = k === 'ev';
  $('#evbox').hidden = $('#g-ev').hidden = $('#sh-ics').hidden = !ev; $('#amtbox').hidden = $('#g-money').hidden = $('#ratenote').hidden = ev;
  $('#sh-title').textContent = EDIT ? (ev ? 'Sửa lịch hẹn' : 'Sửa khoản') : PENDING ? (PENDING.type === 'shop' ? 'Ghi tiền đi chợ' : 'Ghi khoản định kỳ') : (ev ? 'Lịch hẹn mới' : 'Khoản mới');
  $('#kindseg').hidden = !!EDIT || !!PENDING;
  if (ev) return;
  const cats = k === 'in' ? IN_CATS : OUT_CATS, old = $('#cat').value;
  $('#cat').innerHTML = cats.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
  if (cats.some(c => c[0] === old)) $('#cat').value = old;
  $('#f-card').hidden = k === 'in';
  $('#notelab').textContent = k === 'in' ? 'Từ ai / ghi chú' : 'Ghi chú';
  $('#amtbox').classList.toggle('in', k === 'in');
  previewTx();
}
function openSheet(tx, day, pre) {
  EDIT = tx || null; EDIT_EV = false;
  $('#sh-save').textContent = tx ? 'Lưu' : 'Thêm'; $('#sh-del').hidden = !tx; $('#sh-del').textContent = 'Xóa khoản này';
  $('#ev-date').value = day || TODAY;
  $('#cur').value = tx ? tx.cur : (pre ? 'VND' : S.ui.cur || 'VND');
  $('#card').value = tx && tx.card ? tx.card : curCard(); if ($('#card').selectedIndex < 0) $('#card').selectedIndex = 0;
  setKind(tx ? tx.kind : pre ? pre.kind : 'out');
  $('#cat').value = tx ? tx.cat : pre ? pre.cat : $('#cat').options[0].value; if ($('#cat').selectedIndex < 0) $('#cat').selectedIndex = 0;
  syncRate(); if (tx && tx.cur !== 'VND') $('#rate').value = String(tx.rate).replace('.', ',');
  $('#amt').value = tx ? String(tx.amt).replace('.', ',') : pre && pre.amt ? pre.amt.toLocaleString('vi-VN') : '';
  $('#dt').value = tx ? tx.date : (day || TODAY);
  $('#note').value = tx ? tx.note || '' : pre ? pre.note || '' : '';
  previewTx();
  if (!$('#sheet').open) $('#sheet').showModal();
  if (!tx && !(pre && pre.amt)) setTimeout(() => $('#amt').focus(), 50);
}
function previewTx() {
  const el = $('#fxprev'), raw = $('#amt').value.trim(), amt = num(raw), cur = $('#cur').value;
  if (!raw) { el.textContent = 'Gõ 50k, 1,5tr hoặc 85000'; return null; }
  if (!(amt > 0)) { el.textContent = 'Chưa đọc được số tiền'; return null; }
  const bf = KIND === 'out' && C.buyFor($('#note').value), tag = bf ? ' · mua hộ' + (bf.who ? ' ' + bf.who : '') + ': ghi vào Ai nợ ai, không tính chi tiêu' : '';
  if (cur === 'VND') { el.textContent = money(amt) + tag; return { amt, cur, rate: 1, base: amt, fee: 0, vnd: amt }; }
  const rate = rateOf(cur);
  if (!(rate > 0)) { el.textContent = 'Nhập tỷ giá ' + cur + ' ở ô bên dưới'; return null; }
  const r = C.fx(amt, rate, KIND === 'in' ? 0 : (cardOf($('#card').value).fee || 0));
  el.textContent = money(amt, cur) + ' = ' + money(r.base) + (r.fee ? ' + phí ' + money(r.fee) + ' = ' + money(r.total) : '') + tag;
  return { amt, cur, rate, base: r.base, fee: r.fee, vnd: r.total };
}
function saveSheet() {
  const p = previewTx(); if (!p) { $('#amt').focus(); toast('Kiểm tra lại số tiền'); return; }
  const bf = KIND === 'out' && C.buyFor($('#note').value);
  if (bf) return saveBuyFor(p, bf);
  const t = Object.assign({ id: EDIT ? EDIT.id : uid(), kind: KIND, date: $('#dt').value || TODAY, cat: $('#cat').value, card: KIND === 'in' ? '' : $('#card').value, note: $('#note').value.trim().slice(0, 80) }, p);
  if (p.cur !== 'VND' && (!S.rates[p.cur] || S.rates[p.cur].rate !== p.rate)) S.rates[p.cur] = { rate: p.rate, date: TODAY };
  if (EDIT) S.tx[S.tx.findIndex(x => x.id === EDIT.id)] = t; else S.tx.push(t);
  S.ui.cur = p.cur; if (KIND === 'out') S.ui.card = t.card;
  if (PENDING && PENDING.type === 'rec') S.recDone[PENDING.key] = t.id;
  if (PENDING && PENDING.type === 'shop') S.shop = S.shop.filter(x => !x.done);
  const wasEdit = !!EDIT;
  persist(); $('#sheet').close(); render();
  toast((wasEdit ? 'Đã lưu ' : 'Đã ghi ') + (t.kind === 'in' ? '+' : '') + money(t.vnd));
}
// Mua hộ / trả hộ: là tiền ứng cho người khác, ghi vào "Ai nợ ai" (gộp vào khoản đang mở cùng tên), không tính chi tiêu
function addOwe(who, amt, date, note) { // gộp vào khoản đang mở cùng tên; trả về hàm hoàn tác
  let d = S.debts.find(x => !x.done && x.dir === 'owe_me' && x.who.toLowerCase() === who.toLowerCase()), prev = null;
  if (d) { prev = { amt: d.amt, note: d.note }; d.amt += amt; d.note = ((d.note ? d.note + '; ' : '') + dm(date) + ' ' + money(amt)).slice(-200); }
  else { d = { id: uid(), who, amt, paid: 0, dir: 'owe_me', date, note: note.slice(0, 80), done: false }; S.debts.push(d); }
  return () => { if (prev) Object.assign(d, prev); else S.debts = S.debts.filter(x => x !== d); };
}
function saveBuyFor(p, bf) {
  const who = bf.who || 'Mua hộ', date = $('#dt').value || TODAY, card = $('#card').value, note = $('#note').value.trim();
  if (p.cur !== 'VND' && (!S.rates[p.cur] || S.rates[p.cur].rate !== p.rate)) S.rates[p.cur] = { rate: p.rate, date: TODAY };
  const old = EDIT, undo = addOwe(who, p.vnd, date, note + ' · ' + card);
  if (old) S.tx = S.tx.filter(x => x.id !== old.id);
  S.ui.card = card; persist(); $('#sheet').close(); render();
  toast(who + ' nợ bạn ' + money(p.vnd) + ' · không tính chi tiêu', 6000, 'Hoàn tác', () => { undo(); if (old) S.tx.push(old); persist(); render(); toast('Đã hoàn tác'); });
}

/* ---------- ghi nhanh: ô trên trang Hôm nay và Phím tắt trên màn hình chính (#q=…) ---------- */
function quickAdd(text) {
  const e = C.quickEntry(text, new Date(), S.cfg.presets); if (!e) return;
  let msg, undo, tab = 'hom';
  if (e.type === 'out' || e.type === 'in') {
    const t = { id: uid(), kind: e.type, date: TODAY, cat: e.cat, card: e.type === 'in' ? '' : curCard(), note: e.note.slice(0, 80), amt: e.amt, cur: 'VND', rate: 1, base: e.amt, fee: 0, vnd: e.amt };
    S.tx.push(t); undo = () => { S.tx = S.tx.filter(x => x !== t); };
    msg = (e.type === 'in' ? 'Tiền vào +' : 'Đã ghi ') + money(e.amt) + ' · ' + catName(e.cat) + (e.note ? ' · ' + e.note : '');
  } else if (e.type === 'debt') {
    const who = e.who || 'Mua hộ'; undo = addOwe(who, e.amt, TODAY, e.note + ' · ' + curCard());
    msg = who + ' nợ bạn ' + money(e.amt); tab = 'tien';
  } else if (e.type === 'event') {
    const ev = { id: uid(), date: e.date, time: e.time, end: e.end, title: e.title.slice(0, 100), place: e.place, note: '' };
    S.ev.push(ev); undo = () => { S.ev = S.ev.filter(x => x !== ev); };
    msg = 'Lịch hẹn ' + dm(e.date) + (e.time ? ' ' + e.time : '') + ' · ' + ev.title;
  } else {
    const k = { id: uid(), t: e.title.slice(0, 100), due: '', done: false };
    S.tasks.push(k); undo = () => { S.tasks = S.tasks.filter(x => x !== k); };
    msg = 'Đã thêm việc · ' + k.t; tab = 'viec';
  }
  persist(); render(); go(tab);
  toast(msg, 6000, 'Hoàn tác', () => { undo(); persist(); render(); toast('Đã hoàn tác'); });
}
function checkQuick() {
  if (!location.hash.startsWith('#q=')) return;
  let text = ''; try { text = decodeURIComponent(location.hash.slice(3).replace(/\+/g, ' ')).trim(); } catch (e) {}
  history.replaceState(null, '', location.pathname + location.search);
  if (!text) return;
  const last = S.ui.lastQ; // mở lại cùng một liên kết trong 60 giây thì không ghi trùng
  if (last && last.t === text && Date.now() - last.at < 60000) return;
  S.ui.lastQ = { t: text, at: Date.now() }; quickAdd(text);
}
function openEvent(ev, day) {
  EDIT = ev || null; EDIT_EV = true;
  $('#sh-save').textContent = ev ? 'Lưu' : 'Thêm'; $('#sh-del').hidden = !ev; $('#sh-del').textContent = 'Xóa lịch hẹn';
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
  if (!title) { toast('Nhập tiêu đề lịch hẹn'); $('#qtext').focus(); return; }
  if (!date) { toast('Chọn ngày'); return; }
  const time = $('#ev-time').value, end = time ? $('#ev-end').value : '';
  if (end && end <= time) { toast('Giờ kết thúc phải sau giờ bắt đầu'); return; }
  const e = { id: EDIT ? EDIT.id : uid(), date, time, end, title: title.slice(0, 100), place: $('#ev-place').value.trim().slice(0, 100), note: $('#ev-note').value.trim().slice(0, 200) };
  const wasEdit = !!EDIT;
  if (EDIT) S.ev[S.ev.findIndex(x => x.id === EDIT.id)] = e; else S.ev.push(e);
  SEL = date; const d = fromKey(date); VIEW = { y: d.getFullYear(), m: d.getMonth() };
  persist(); $('#sheet').close(); render();
  toast((wasEdit ? 'Đã lưu ' : 'Đã thêm ') + dm(date) + (time ? ' ' + time : '') + ' · ' + e.title);
  if (thenIcs) exportIcs(e);
}
function exportIcs(e) {
  const n = new Date(), stamp = n.getUTCFullYear() + pad(n.getUTCMonth() + 1) + pad(n.getUTCDate()) + 'T' + pad(n.getUTCHours()) + pad(n.getUTCMinutes()) + pad(n.getUTCSeconds()) + 'Z';
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([C.ics(e, stamp)], { type: 'text/calendar;charset=utf-8' })); a.download = 'lich-hen-' + e.date + '.ics';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}

/* ---------- ghi chi nhanh ---------- */
let TAP = null;
function quickSpend(p, amt) {
  const tx = { id: uid(), kind: 'out', date: TODAY, cat: p.cat, card: curCard(), note: p.t, amt, cur: 'VND', rate: 1, base: amt, fee: 0, vnd: amt };
  S.tx.push(tx); persist(); render();
  toast('Đã ghi ' + p.t + ' ' + money(amt), 5000, 'Hoàn tác', () => { S.tx = S.tx.filter(x => x !== tx); persist(); render(); toast('Đã hoàn tác'); });
}
function presetForm(p) {
  const read = () => num($('#fm-body [data-f=amt]').value);
  openForm({ title: p.t, saveLabel: 'OK', info: 'Giá mặc định ' + money(p.amt) + ' · ' + catName(p.cat) + ' · ' + curCard(),
    fields: [{ id: 'amt', label: 'Số tiền lần này', type: 'amount', value: p.amt.toLocaleString('vi-VN') }],
    save: v => { if (!(v.amt > 0)) { toast('Nhập số tiền'); return false; } quickSpend(p, v.amt); return true; },
    extras: [{ label: 'Ghi và đặt làm giá mặc định', fn: () => { const a = read(); if (!(a > 0)) { toast('Nhập số tiền'); return 'keep'; } p.amt = a; quickSpend(p, a); return true; } }] });
  setTimeout(() => { const el = $('#fm-body [data-f=amt]'); if (el) el.select(); }, 60);
}

/* ---------- biểu mẫu nhỏ: việc, quỹ, nợ, ghi chú ---------- */
function addTask(text) {
  const r = C.parseQuick(text, NOW);
  const t = { id: uid(), t: ((r.hasDate && r.title ? r.title : text.trim()) + (r.hasDate && r.time ? ' ' + r.time : '')).slice(0, 100), due: r.hasDate ? r.date : '', done: false };
  if (!t.t) return;
  S.tasks.push(t); persist(); render();
  toast('Đã thêm việc' + (t.due ? ' · hạn ' + (t.due === TODAY ? 'hôm nay' : dm(t.due)) : ''));
}
function editTask(t) {
  openForm({ title: 'Sửa việc', fields: [{ id: 't', label: 'Việc', type: 'text', value: t.t }, { id: 'due', label: 'Hạn', type: 'date', value: t.due }],
    save: v => { if (!v.t) { toast('Nhập nội dung việc'); return false; } t.t = v.t; t.due = v.due; return true; },
    extras: [{ label: 'Xóa việc', cls: 'danger', fn: () => { S.tasks = S.tasks.filter(x => x !== t); return true; } }] });
}
function fundForm(f) {
  if (!f) return openForm({ title: 'Quỹ mới', fields: [{ id: 'name', label: 'Tên quỹ', type: 'text', ph: 'vd Đi Nhật' }, { id: 'target', label: 'Mục tiêu', type: 'amount', ph: 'vd 30tr' }, { id: 'deadline', label: 'Hạn (tháng)', type: 'month' }, { id: 'saved', label: 'Đã có sẵn', type: 'amount', ph: '0' }],
    foot: 'App tính số cần để dành mỗi tháng, làm tròn lên đến 1.000 ₫.',
    save: v => { if (!v.name || !(v.target > 0)) { toast('Nhập tên và mục tiêu'); return false; } const s = v.saved > 0 ? v.saved : 0; S.funds.push({ id: uid(), name: v.name.slice(0, 40), target: v.target, deadline: v.deadline, saved: s, log: s ? [{ date: TODAY, amt: s }] : [] }); toast('Đã tạo quỹ ' + v.name); return true; } });
  const p = C.fundPlan(f.target, f.saved, f.deadline, NOW), lastLog = f.log[f.log.length - 1];
  openForm({ title: f.name, info: 'Đang có ' + money(f.saved) + ' / ' + money(f.target) + (p.left > 0 ? ' · còn thiếu ' + money(p.left) : ' · đã đủ'), saveLabel: 'Ghi',
    fields: [{ id: 'amt', label: 'Bỏ thêm', type: 'text', ph: p.perMonth ? short(p.perMonth) : '0' }],
    foot: 'Muốn rút ra thì gõ số âm, vd -500k.' + (lastLog ? ' Lần gần nhất: ' + (lastLog.amt < 0 ? 'rút ' : 'bỏ ') + money(Math.abs(lastLog.amt)) + ' ngày ' + dm(lastLog.date) + '.' : ''),
    save: v => {
      const raw = v.amt, neg = /^[-−]/.test(raw), a = num(raw.replace(/^[-−]\s*/, ''));
      if (!(a > 0)) { toast('Nhập số tiền'); return false; }
      const d = neg ? -a : a; if (f.saved + d < 0) { toast('Quỹ chỉ còn ' + money(f.saved)); return false; }
      f.saved += d; f.log.push({ date: TODAY, amt: d }); toast((neg ? 'Đã rút ' : 'Đã bỏ vào ') + money(a)); return true;
    },
    extras: [{ label: 'Sửa quỹ', fn: () => { openForm({ title: 'Sửa quỹ', fields: [{ id: 'name', label: 'Tên quỹ', type: 'text', value: f.name }, { id: 'target', label: 'Mục tiêu', type: 'amount', value: f.target.toLocaleString('vi-VN') }, { id: 'deadline', label: 'Hạn (tháng)', type: 'month', value: f.deadline }],
      save: v => { if (!v.name || !(v.target > 0)) { toast('Nhập tên và mục tiêu'); return false; } Object.assign(f, { name: v.name.slice(0, 40), target: v.target, deadline: v.deadline }); return true; } }); return 'keep'; } },
      { label: 'Xóa quỹ', cls: 'danger', confirm: 'Xóa quỹ "' + f.name + '"? Lịch sử bỏ tiền của quỹ cũng mất.', fn: () => { S.funds = S.funds.filter(x => x !== f); return true; } }] });
}
function debtForm(d) {
  if (!d) return openForm({ title: 'Khoản nợ mới', fields: [{ id: 'who', label: 'Ai', type: 'text', ph: 'Tên người' }, { id: 'amt', label: 'Số tiền', type: 'amount', ph: 'vd 500k' }, { id: 'dir', label: 'Chiều', type: 'select', value: 'owe_me', options: [['owe_me', 'Họ nợ tôi'], ['i_owe', 'Tôi nợ họ']] }, { id: 'date', label: 'Ngày', type: 'date', value: TODAY }, { id: 'note', label: 'Ghi chú', type: 'text', ph: 'Tùy chọn' }],
    save: v => { if (!v.who || !(v.amt > 0)) { toast('Nhập tên và số tiền'); return false; } S.debts.push({ id: uid(), who: v.who.slice(0, 40), amt: v.amt, paid: 0, dir: v.dir, date: v.date || TODAY, note: v.note.slice(0, 80), done: false }); toast('Đã ghi khoản nợ'); return true; } });
  const left = d.amt - d.paid;
  openForm({ title: d.who, info: (d.dir === 'owe_me' ? 'Nợ bạn ' : 'Bạn nợ ') + money(d.amt) + (d.paid ? ', đã trả ' + money(d.paid) : '') + ' · còn ' + money(left), saveLabel: 'Ghi',
    fields: [{ id: 'pay', label: 'Vừa trả', type: 'amount', value: left.toLocaleString('vi-VN') }],
    foot: 'Trả một phần thì sửa số tiền. Khoản trả không cộng vào Tiền vào/ra vì đây là chuyển tiền.',
    save: v => { if (!(v.pay > 0)) { toast('Nhập số tiền'); return false; } if (v.pay > left) { toast('Lớn hơn số còn nợ (' + money(left) + ')'); return false; } d.paid += v.pay; if (d.paid >= d.amt) d.done = true; toast(d.done ? 'Đã xong khoản nợ với ' + d.who : 'Còn ' + money(d.amt - d.paid)); return true; },
    extras: [{ label: 'Xóa khoản nợ', cls: 'danger', confirm: 'Xóa khoản nợ với ' + d.who + '?', fn: () => { S.debts = S.debts.filter(x => x !== d); return true; } }] });
}
function noteForm(k) {
  openForm({ title: 'Ghi chú ' + dm(k), fields: [{ id: 'n', label: 'Ghi chú', type: 'text', value: S.notes[k] || '' }],
    save: v => { if (v.n) S.notes[k] = v.n.slice(0, 140); else delete S.notes[k]; return true; } });
}

/* ---------- Cài đặt ---------- */
function rSettings() {
  $('#s-pre').value = S.cfg.presets.map(p => p.t + ' | ' + short(p.amt) + ' | ' + catName(p.cat)).join('\n');
  $('#s-rec').value = S.cfg.recurring.map(r => r.day + ' | ' + r.t + (r.amt > 0 ? ' | ' + (r.kind === 'in' ? '+' : '') + short(r.amt) : '') + (r.until ? ' | ' + r.until : '')).join('\n');
  $('#s-ann').value = S.cfg.annual.map(a => a.d + '/' + a.m + ' | ' + a.t + (a.y ? ' | ' + a.y : '')).join('\n');
  $('#s-hab').value = S.cfg.habits.map(x => x.t + (x.s ? ' | ' + x.s : '')).join('\n');
  $('#s-bud').innerHTML = OUT_CATS.map(([id, nm]) => { const b = S.cfg.budgets[id] || {}, f = x => x > 0 ? x.toLocaleString('vi-VN') : ''; return `<div class="field"><span>${esc(nm)}</span><input data-b="${id}" data-k="lo" inputmode="decimal" placeholder="Dưới" value="${f(b.lo)}" aria-label="${esc(nm)} mức dưới"><input data-b="${id}" data-k="hi" inputmode="decimal" placeholder="Trên" value="${f(b.hi)}" aria-label="${esc(nm)} mức trên"></div>`; }).join('');
  const v = x => (x === null || x === undefined || x === '') ? '' : String(x).replace('.', ',');
  $('#s-cards').innerHTML = S.cfg.cards.map((c, i) => `<div class="field" data-ci="${i}"><input data-c="n" value="${esc(c.n)}" style="text-align:left;color:var(--ink)" aria-label="Tên thẻ"><input data-c="fee" inputmode="decimal" placeholder="Phí %" value="${v(c.fee)}" style="flex:0 0 70px" aria-label="Phí ngoại tệ %"><button type="button" class="nb" data-rmcard="${i}" aria-label="Xóa thẻ" style="color:var(--red);font-size:22px">−</button></div>`).join('');
}
const lines = id => $(id).value.split('\n').map(s => s.trim()).filter(Boolean);
function readSettings() {
  const bad = (what, l) => { toast(what + ' chưa đúng mẫu: ' + l, 4000); return false; };
  const presets = [];
  for (const l of lines('#s-pre')) { const [t, a, c] = l.split('|').map(s => s.trim()); const amt = num(a); if (!t || !(amt > 0)) return bad('Dòng ghi nhanh', l); presets.push({ t: t.slice(0, 24), amt, cat: catFromName(c) }); }
  const rec = [];
  for (const l of lines('#s-rec')) {
    const [d, t, ...rest] = l.split('|').map(s => s.trim()), day = parseInt(d, 10);
    if (!(day >= 1 && day <= 31) || !t) return bad('Dòng định kỳ', l);
    const r = { day, t: t.slice(0, 60), until: '' };
    for (const x of rest) {
      if (!x) continue;
      if (/^\d{4}-\d{2}$/.test(x)) { r.until = x; continue; }
      const inc = /^\+/.test(x), a = num(x.replace(/^[+\-−]\s*/, ''));
      if (!(a > 0)) return bad('Dòng định kỳ', l);
      r.amt = a; r.kind = inc ? 'in' : 'out';
      r.cat = inc ? (/lương/i.test(t) ? 'luong' : 'ck') : /nhà/i.test(t) ? 'nha' : /điện|nước|internet|mạng|hóa đơn/i.test(t) ? 'hd' : 'khac';
    }
    rec.push(r);
  }
  const ann = [];
  for (const l of lines('#s-ann')) {
    const [dmS, t, y] = l.split('|').map(s => s.trim()), m = (dmS || '').match(/^(\d{1,2})[\/.-](\d{1,2})$/);
    const yy = y ? parseInt(y, 10) : null;
    if (!m || !t || +m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > new Date(2024, +m[2], 0).getDate() || (y && !(yy > 1900 && yy <= NOW.getFullYear()))) return bad('Dòng ngày hằng năm', l);
    ann.push({ d: +m[1], m: +m[2], t: t.slice(0, 60), y: yy });
  }
  const habs = [];
  lines('#s-hab').slice(0, 8).forEach((l, i) => { const [t, s] = l.split('|').map(x => x.trim()); if (!t) return; const old = S.cfg.habits.find(x => x.t === t); habs.push({ id: old ? old.id : 'h' + Date.now().toString(36) + i, t: t.slice(0, 60), s: (s || '').slice(0, 80) }); });
  if (!habs.length) { toast('Cần ít nhất một thói quen'); return false; }
  const budgets = {};
  $$('[data-b]').forEach(el => { const x = num(el.value); (budgets[el.dataset.b] = budgets[el.dataset.b] || {})[el.dataset.k] = x > 0 ? x : 0; });
  for (const id in budgets) if (budgets[id].lo > 0 && budgets[id].hi > 0 && budgets[id].lo > budgets[id].hi) { toast('Mức dưới của ' + catName(id) + ' lớn hơn mức trên'); return false; }
  const cards = $$('#s-cards [data-ci]').map(d => { const old = S.cfg.cards[+d.dataset.ci] || {}; const f = C.parsePercent(d.querySelector('[data-c=fee]').value); return Object.assign({}, old, { n: d.querySelector('[data-c=n]').value.trim() || 'Thẻ', fee: isFinite(f) ? f : null }); });
  if (new Set(cards.map(c => c.n)).size !== cards.length) { toast('Hai thẻ đang trùng tên'); return false; }
  S.cfg.cards.forEach((old, i) => { if (cards[i] && old.n !== cards[i].n) S.tx.forEach(t => { if (t.card === old.n) t.card = cards[i].n; }); });
  Object.assign(S.cfg, { presets, recurring: rec, annual: ann, habits: habs, budgets, cards });
  return true;
}

/* ---------- sao lưu / cấu hình ---------- */
function b64enc(str) { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64dec(t) { t = t.trim().replace(/-/g, '+').replace(/_/g, '/'); const s = atob(t + '==='.slice((t.length + 3) % 4)); return new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0))); }
async function loadConfig(o) {
  if (!(await ask('Nạp cấu hình cá nhân (thẻ, ngân sách, khoản định kỳ, thói quen…)? Dữ liệu đã ghi vẫn giữ nguyên.'))) return false;
  S = normalize(Object.assign({}, S, { cfg: Object.assign({}, o.cfg) }));
  persist(); fillSelects(); render(); toast('Đã nạp cấu hình'); return true;
}
async function checkSetup() {
  if (!location.hash.startsWith('#setup=')) return;
  const code = location.hash.slice(7); history.replaceState(null, '', location.pathname + location.search);
  try { const o = JSON.parse(b64dec(code)); if (o && o.cfg) await loadConfig(o); } catch (e) { toast('Mã cấu hình không đọc được'); }
}

/* ---------- vẽ & điều hướng ---------- */
function fillSelects() {
  const keep = (sel, html) => { const el = $(sel), old = el.value; el.innerHTML = html; el.value = old; if (el.selectedIndex < 0) el.selectedIndex = 0; };
  keep('#cur', CURS.map(c => `<option>${c}</option>`).join('')); keep('#card', S.cfg.cards.map(c => `<option>${esc(c.n)}</option>`).join(''));
}
function render() { rHome(); rMonth(); rMoney(); rTasks(); rShop(); }
function go(v) {
  $$('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('#tabs button').forEach(b => b.toggleAttribute('aria-current', b.dataset.go === v));
  if (v === 'cai') rSettings();
  S.ui.tab = v; persist(); window.scrollTo(0, 0);
}
const view = () => (($$('.view').find(s => !s.hidden) || {}).id || '').slice(2);

/* ---------- sự kiện ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('button,[role=button]'); if (!t || t.closest('#toast')) return;
  const ds = t.dataset;
  if (ds.go) return go(ds.go);
  if (ds.add !== undefined) { const v = view(); if (v === 'viec') { $(LIST === 'shop' ? '#shopin' : '#taskin').focus(); return; } return openSheet(null, v === 'thang' ? SEL : TODAY); }
  if (ds.pre) { // chạm 1 lần: ghi ngay theo giá mặc định · chạm 2 lần: sửa giá rồi bấm OK
    const i = +ds.pre, p = S.cfg.presets[i]; if (!p) return;
    if (TAP && TAP.i === i) { clearTimeout(TAP.t); TAP = null; return presetForm(p); }
    if (TAP) clearTimeout(TAP.t);
    TAP = { i, t: setTimeout(() => { TAP = null; quickSpend(p, p.amt); }, 300) };
    return;
  }
  if (ds.recgo || ds.recskip) {
    const k = ds.recgo || ds.recskip, r = S.cfg.recurring.find(x => recKey(TODAY.slice(0, 7), x) === k); if (!r) return;
    if (ds.recskip) { S.recDone[k] = 'skip'; persist(); render(); toast('Đã bỏ qua tháng này', 5000, 'Hoàn tác', () => { delete S.recDone[k]; persist(); render(); }); return; }
    const last = new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0).getDate();
    PENDING = { type: 'rec', key: k }; return openSheet(null, TODAY.slice(0, 8) + pad(Math.min(r.day, last)), { kind: r.kind, amt: r.amt, cat: r.cat, note: r.t });
  }
  if (ds.addEv) return openEvent(null, ds.addEv);
  if (ds.ev) { const ev = S.ev.find(x => String(x.id) === ds.ev); if (ev) openEvent(ev); return; }
  if (ds.addDay) return openSheet(null, ds.addDay);
  if (ds.edit) { const tx = S.tx.find(x => String(x.id) === ds.edit); if (tx) openSheet(tx); return; }
  if (ds.note) return noteForm(ds.note);
  if (ds.kind) { if (EDIT || PENDING) return; if (ds.kind === 'ev' && KIND !== 'ev') return openEvent(null, $('#dt').value || TODAY); if (ds.kind !== 'ev' && KIND === 'ev') openSheet(null, $('#ev-date').value); setKind(ds.kind); syncRate(); previewTx(); return; }
  if (ds.day) { SEL = ds.day; rMonth(); return; }
  if (ds.h) { const h = Object.assign({}, S.hab[TODAY]); h[ds.h] = !h[ds.h]; S.hab[TODAY] = h; persist(); rHome(); rMonth(); return; }
  if (ds.tdone) { const k = S.tasks.find(x => String(x.id) === ds.tdone); if (!k) return; k.done = !k.done; k.doneAt = k.done ? Date.now() : null; persist(); render(); if (k.done) toast('Đã xong: ' + k.t, 4000, 'Hoàn tác', () => { k.done = false; k.doneAt = null; persist(); render(); }); return; }
  if (ds.task) { const k = S.tasks.find(x => String(x.id) === ds.task); if (k) editTask(k); return; }
  if (ds.cleartasks !== undefined) { const n = S.tasks.filter(x => x.done).length; if (await ask('Xóa ' + n + ' việc đã xong?', 'Xóa')) { S.tasks = S.tasks.filter(x => !x.done); persist(); render(); } return; }
  if (ds.list) return setList(ds.list);
  if (ds.shop) { const x = S.shop.find(i => String(i.id) === ds.shop); if (x) { x.done = !x.done; persist(); rShop(); } return; }
  if (ds.shopdel) { const x = S.shop.find(i => String(i.id) === ds.shopdel); if (!x) return; S.shop = S.shop.filter(i => i !== x); persist(); rShop(); toast('Đã xóa ' + x.t, 4000, 'Hoàn tác', () => { S.shop.push(x); persist(); rShop(); }); return; }
  if (ds.fund) { const f = S.funds.find(x => String(x.id) === ds.fund); if (f) fundForm(f); return; }
  if (ds.newfund !== undefined) return fundForm(null);
  if (ds.debt) { const d = S.debts.find(x => String(x.id) === ds.debt); if (d) debtForm(d); return; }
  if (ds.newdebt !== undefined) return debtForm(null);
  if (ds.cleardebts !== undefined) { S.debts = S.debts.filter(d => !d.done); persist(); rMoney(); return; }
  if (ds.fx !== undefined) {
    const x = FORM.extras[+ds.fx]; if (x.confirm && !(await ask(x.confirm, 'Xóa'))) return;
    const r = x.fn(); if (r === 'keep') return; $('#form').close(); persist(); render(); return;
  }
  if (ds.rmcard !== undefined) { if (!readSettings()) return; if (S.cfg.cards.length < 2) return toast('Cần giữ ít nhất một thẻ / nguồn'); const c = S.cfg.cards[+ds.rmcard]; if (await ask('Xóa "' + c.n + '"? Các khoản chi cũ vẫn giữ tên này.', 'Xóa')) { S.cfg.cards.splice(+ds.rmcard, 1); persist(); rSettings(); fillSelects(); } return; }
  switch (t.id) {
    case 'mprev': case 'mnext': { const d = new Date(VIEW.y, VIEW.m + (t.id === 'mnext' ? 1 : -1), 1); VIEW = { y: d.getFullYear(), m: d.getMonth() }; SEL = ymOf(d) === TODAY.slice(0, 7) ? TODAY : key(d); rMonth(); return; }
    case 'sh-cancel': return $('#sheet').close();
    case 'sh-save': return KIND === 'ev' ? saveEvent(false) : saveSheet();
    case 'sh-ics': return saveEvent(true);
    case 'sh-del':
      if (EDIT && EDIT_EV) { if (await ask('Xóa lịch hẹn "' + EDIT.title + '" ngày ' + dm(EDIT.date) + '?', 'Xóa')) { S.ev = S.ev.filter(x => x.id !== EDIT.id); persist(); $('#sheet').close(); render(); toast('Đã xóa'); } return; }
      if (EDIT && await ask('Xóa khoản ' + money(EDIT.vnd) + ' ngày ' + dm(EDIT.date) + '?', 'Xóa')) { const id = EDIT.id; S.tx = S.tx.filter(x => x.id !== id); for (const k in S.recDone) if (S.recDone[k] === id) delete S.recDone[k]; persist(); $('#sheet').close(); render(); toast('Đã xóa'); }
      return;
    case 'fm-cancel': return $('#form').close();
    case 'fm-save': if (FORM && FORM.save(formVals()) !== false) { $('#form').close(); persist(); render(); } return;
    case 'shopdone': { const got = S.shop.filter(x => x.done); PENDING = { type: 'shop' }; return openSheet(null, TODAY, { kind: 'out', cat: 'an', note: got.map(x => x.t).join(', ').slice(0, 80) }); }
    case 'addcard': if (!readSettings()) return; S.cfg.cards.push({ n: 'Thẻ mới ' + (S.cfg.cards.length + 1) }); rSettings(); return;
    case 's-save': if (readSettings()) { persist(); fillSelects(); render(); rSettings(); toast('Đã lưu cài đặt'); } return;
    case 'copy': try { await navigator.clipboard.writeText($('#sum').value); toast('Đã sao chép'); } catch (er) { $('#sum').select(); toast('Giữ để chọn rồi sao chép'); } return;
    case 'b-exp': { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' })); a.download = 'tro-ly-sao-luu-' + TODAY + '.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); S.ui.lastBackup = Date.now(); persist(); rHome(); return; }
    case 'b-copy': try { await navigator.clipboard.writeText(b64enc(JSON.stringify(S))); S.ui.lastBackup = Date.now(); persist(); rHome(); toast('Đã sao chép mã sao lưu. Dán vào Ghi chú để cất.'); } catch (er) { toast('Không sao chép được'); } return;
    case 'b-imp': {
      const raw = $('#b-in').value.trim(); if (!raw) return toast('Dán mã trước');
      let o; try { o = JSON.parse(raw.startsWith('{') ? raw : b64dec(raw)); } catch (er) { return toast('Mã không đọc được'); }
      if (o && o.merge === true && Array.isArray(o.tx)) { // gói bổ sung: thêm khoản chưa có, gỡ khoản được chỉ định, thêm khoản nợ chưa có
        const rm = new Set((o.remove || []).map(String)), rmN = S.tx.filter(x => rm.has(String(x.id))).length;
        const have = new Set(S.tx.map(x => String(x.id))), add = o.tx.filter(x => x && x.id && x.date && x.vnd > 0 && !have.has(String(x.id)) && !rm.has(String(x.id)));
        const haveD = new Set(S.debts.map(x => String(x.id))), addD = (o.debts || []).filter(x => x && x.id && x.amt > 0 && !haveD.has(String(x.id)));
        const inn = add.filter(x => x.kind === 'in').reduce((s, x) => s + x.vnd, 0), out = add.filter(x => x.kind !== 'in').reduce((s, x) => s + x.vnd, 0);
        if (!add.length && !rmN && !addD.length) return toast('Dữ liệu này đã có trong app');
        const msg = [add.length ? 'thêm ' + add.length + ' giao dịch (vào ' + money(inn) + ', ra ' + money(out) + ')' : '', rmN ? 'gỡ ' + rmN + ' giao dịch không phải chi tiêu' : '', addD.length ? 'thêm ' + addD.length + ' khoản nợ' : ''].filter(Boolean).join('; ');
        if (await ask((o.label ? o.label + ': ' : '') + msg + '. Dữ liệu đã có sẽ không bị lặp.', 'Đồng ý')) {
          S.tx = S.tx.filter(x => !rm.has(String(x.id))); add.forEach(x => { if (!x.kind) x.kind = 'out'; S.tx.push(x); });
          addD.forEach(x => S.debts.push(Object.assign({ paid: 0, done: false, note: '', dir: 'owe_me' }, x)));
          persist(); render(); $('#b-in').value = ''; toast('Đã cập nhật dữ liệu');
        }
        return;
      }
      if (o && o.cfg && !Array.isArray(o.tx)) { if (await loadConfig(o)) { $('#b-in').value = ''; rSettings(); } return; }
      if (!(o && o.cfg && Array.isArray(o.tx))) return toast('Mã không đúng định dạng');
      if (await ask('Khôi phục sẽ thay toàn bộ dữ liệu trên máy này bằng bản sao lưu (' + o.tx.length + ' khoản thu chi). Tiếp tục?')) { S = normalize(o); persist(); fillSelects(); render(); rSettings(); $('#b-in').value = ''; toast('Đã khôi phục'); }
    }
  }
});
$('#b-file').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; try { $('#b-in').value = (await f.text()).trim(); $('#b-imp').click(); } catch (er) { toast('Không đọc được file'); } e.target.value = ''; });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); } });
for (const d of ['#sheet', '#form']) $(d).addEventListener('click', e => { if (e.target === $(d)) $(d).close(); });
$('#sheet').addEventListener('close', () => { PENDING = null; EDIT = null; $('#kindseg').hidden = false; });
$('#form').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); $('#fm-save').click(); } });
$('#qtext').addEventListener('input', quick);
$('#qtext').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveEvent(false); } });
$('#amt').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveSheet(); } });
['#amt', '#card', '#rate', '#note'].forEach(s => $(s).addEventListener('input', previewTx));
$('#cur').addEventListener('change', () => { syncRate(); previewTx(); });
$('#taskf').addEventListener('submit', e => { e.preventDefault(); const v = $('#taskin').value.trim(); if (!v) return; addTask(v); $('#taskin').value = ''; $('#taskprev').textContent = 'Gõ kèm hạn nếu có: mai, thứ 6, 20/12…'; });
$('#taskin').addEventListener('input', () => { const v = $('#taskin').value.trim(), r = v ? C.parseQuick(v, NOW) : null; $('#taskprev').textContent = r && r.hasDate ? 'Hạn: ' + DOW[fromKey(r.date).getDay()] + ' ' + dm(r.date) + ' · ' + r.title : 'Gõ kèm hạn nếu có: mai, thứ 6, 20/12…'; });
$('#shopf').addEventListener('submit', e => { e.preventDefault(); const v = $('#shopin').value.trim(); if (!v) return; S.shop.push({ id: uid(), t: v.slice(0, 60), done: false }); $('#shopin').value = ''; persist(); rShop(); });
$('#quickf').addEventListener('submit', e => { e.preventDefault(); const v = $('#quickin').value.trim(); if (!v) return; $('#quickin').value = ''; $('#quickin').blur(); quickAdd(v); });
$('#dnote').addEventListener('change', () => { const v = $('#dnote').value.trim(); if (v) S.notes[TODAY] = v.slice(0, 140); else delete S.notes[TODAY]; persist(); rMonth(); toast(v ? 'Đã lưu ghi chú' : 'Đã xóa ghi chú'); });
$('#dnote').addEventListener('keydown', e => { if (e.key === 'Enter') $('#dnote').blur(); });
window.addEventListener('storage', e => { if (e.key === KEY) { try { S = normalize(JSON.parse(e.newValue)); render(); } catch (er) {} } });

if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  // có bản mới: tự tải lại một lần để dùng ngay, không phải đóng mở app; mỗi lần quay lại app thì kiểm tra cập nhật
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded && !$('#sheet').open && !$('#form').open) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then(reg => { document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); }); }).catch(() => {});
}
$('#ver').textContent = 'Phiên bản 4.0 · chạy offline · dữ liệu chỉ lưu trên máy này';

fillSelects(); render();
setList(S.ui.list === 'shop' ? 'shop' : 'task');
go(S.ui.tab && S.ui.tab !== 'cai' && $('#v-' + S.ui.tab) ? S.ui.tab : 'hom');
checkSetup(); checkQuick();
window.addEventListener('hashchange', () => { checkSetup(); checkQuick(); });
})();
