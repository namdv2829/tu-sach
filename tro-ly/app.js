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
const pct = v => { const x = num(v); return isFinite(x) ? x : null; };

const CURS = ['VND', 'USD', 'EUR', 'JPY', 'KRW', 'CNY', 'THB', 'SGD', 'TWD', 'HKD', 'MYR', 'AUD', 'GBP'];
const CATS = [['an', 'Ăn uống'], ['mua', 'Mua sắm'], ['nha', 'Tiền nhà'], ['hd', 'Hóa đơn, điện nước'], ['ai', 'Dịch vụ AI'], ['dl', 'Du lịch'], ['dc', 'Đi lại'], ['khac', 'Khác']];
const catName = id => (CATS.find(c => c[0] === id) || [, id])[1];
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
const tr = v => (v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tr';

/* ---------- lưu trữ ---------- */
const KEY = 'troly.v1';
const blank = () => ({ v: 1, cfg: { budgets: {}, cards: [{ n: 'Tiền mặt / chuyển khoản' }], reminders: [], goal: '', exam: '' }, hab: {}, tx: [], les: [], rates: {}, ui: {} });
let S;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch (e) { S = blank(); }
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Không lưu được: bộ nhớ trình duyệt đầy hoặc bị chặn.'); }
}
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

let tt;
function toast(t, ms) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), ms || 2600); }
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
function tick() { const n = new Date(); if (key(n) !== TODAY) { NOW = n; TODAY = key(n); render(); } }
setInterval(tick, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

/* ---------- hoàn tiền ước tính theo tháng ---------- */
const cardOf = n => S.cfg.cards.find(c => c.n === n) || {};
function cashbackMonth(ym, extra) {
  // cộng dồn theo thứ tự ngày để áp trần từng thẻ đúng thứ tự
  const used = {}, per = {};
  S.tx.filter(t => t.date.startsWith(ym)).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id).forEach(t => {
    const c = cardOf(t.card), p = c.cb && c.cb[t.cat];
    if (!(p > 0)) return;
    const r = C.cashback(t.vnd, p, c.cap, used[t.card] || 0);
    used[t.card] = (used[t.card] || 0) + r.value; per[t.id] = r.value;
  });
  return { used, per };
}

/* ---------- Hôm nay ---------- */
function rHome() {
  $('#today').textContent = DOW[NOW.getDay()] + ', ' + NOW.getDate() + '/' + (NOW.getMonth() + 1) + '/' + NOW.getFullYear();
  const h = S.hab[TODAY] || {};
  const n = HABITS.filter(x => h[x.id]).length;
  $('#ring').style.strokeDashoffset = 263.894 * (1 - n / HABITS.length);
  $('#ringtxt').textContent = n + '/' + HABITS.length + ' việc cho bản thân';
  $('#habits').innerHTML = HABITS.map(x => `<div class="hab${h[x.id] ? ' on' : ''}"><button type="button" class="chk${h[x.id] ? ' on' : ''}" data-h="${x.id}" aria-pressed="${!!h[x.id]}" aria-label="${esc(x.t)}">${h[x.id] ? '✓' : ''}</button><div><div class="t">${esc(x.t)}</div><div class="mute small">${esc(x.s)} · chuỗi ${streak(x.id)} ngày</div></div></div>`).join('');

  const ym = TODAY.slice(0, 7), mon = S.tx.filter(t => t.date.startsWith(ym));
  const rows = CATS.filter(([id]) => (S.cfg.budgets[id] || {}).hi > 0).map(([id, nm]) => {
    const spent = mon.filter(t => t.cat === id).reduce((s, t) => s + t.vnd, 0);
    const a = C.dailyAllowance(S.cfg.budgets[id].hi, spent, NOW);
    return `<div class="li row"><span>${esc(nm)}<br><span class="mute small">còn ${money(Math.max(a.remain, 0))} cho ${a.daysLeft} ngày</span></span><b class="${a.remain <= 0 ? 'warn' : ''}">${a.remain <= 0 ? 'Hết ngân sách' : money(a.perDay) + '/ngày'}</b></div>`;
  });
  $('#allow').innerHTML = rows.join('') || '<p class="mute">Đặt ngân sách trong Cài đặt để thấy mỗi ngày còn được tiêu bao nhiêu.</p>';

  const list = [];
  for (let i = 0; i <= 31 && list.length < 8; i++) {
    const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + i);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const ym2 = d.getFullYear() + '-' + pad(d.getMonth() + 1);
    S.cfg.reminders.forEach(r => {
      if (Math.min(r.day, last) !== d.getDate()) return;
      if (r.until && ym2 > r.until) return;
      list.push([i === 0 ? 'Hôm nay' : i === 1 ? 'Mai' : dm(key(d)), r.t]);
    });
  }
  $('#dues').innerHTML = list.length ? list.map(([a, b]) => `<div class="li row"><span>${esc(b)}</span><b>${esc(a)}</b></div>`).join('') : '<p class="mute">Chưa có nhắc nào. Thêm trong Cài đặt.</p>';

  const g = S.cfg.goal ? C.daysBetween(NOW, fromKey(S.cfg.goal)) : null;
  let m = null;
  if (S.cfg.exam) { const [y, mo] = S.cfg.exam.split('-').map(Number); m = (y - NOW.getFullYear()) * 12 + (mo - 1 - NOW.getMonth()); }
  $('#cd').innerHTML = (g === null ? '' : `<div><div class="num big">${Math.max(g, 0)}</div><div class="mute small">ngày tới mốc đạt N5 (${dm(S.cfg.goal)}/${S.cfg.goal.slice(0, 4)})</div></div>`)
    + (m === null ? '' : `<div><div class="num big">${Math.max(m, 0)}</div><div class="mute small">tháng nữa tới kỳ thi ${S.cfg.exam.slice(5)}/${S.cfg.exam.slice(0, 4)}</div></div>`)
    || '<p class="mute full">Đặt mốc học trong Cài đặt.</p>';
}
function streak(id) {
  let c = 0; const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate());
  if (!(S.hab[key(d)] || {})[id]) d.setDate(d.getDate() - 1);
  while ((S.hab[key(d)] || {})[id]) { c++; d.setDate(d.getDate() - 1); }
  return c;
}

/* ---------- Tiền ---------- */
function rateOf(cur) { return cur === 'VND' ? 1 : (S.rates[cur] || {}).rate; }
function previewTx() {
  const amt = num($('#amt').value), cur = $('#cur').value, card = cardOf($('#card').value);
  if (!$('#amt').value) { $('#fxprev').textContent = ''; return null; }
  if (!(amt > 0)) { $('#fxprev').textContent = 'Chưa đọc được số tiền. Ví dụ: 50k, 1,5tr, 85000, 12.50'; return null; }
  if (cur === 'VND') {
    const p = card.cb && card.cb[$('#cat').value];
    $('#fxprev').textContent = '= ' + money(amt) + (p > 0 ? ' · hoàn tiền dự kiến ' + money(C.cashback(amt, p, card.cap, cashbackMonth(($('#dt').value || TODAY).slice(0, 7)).used[card.n] || 0).value) : '');
    return { amt, cur, rate: 1, base: amt, fee: 0, vnd: amt };
  }
  const rate = rateOf(cur);
  if (!(rate > 0)) { $('#fxprev').textContent = 'Chưa có tỷ giá ' + cur + '. Nhập ở Tính › Đổi tiền.'; return null; }
  const r = C.fx(amt, rate, card.fee || 0);
  $('#fxprev').textContent = money(amt, cur) + ' × ' + rate.toLocaleString('vi-VN') + ' = ' + money(r.base) + (r.fee ? ' + phí ' + card.fee.toLocaleString('vi-VN') + '% ' + money(r.fee) + ' = ' + money(r.total) : '');
  return { amt, cur, rate, base: r.base, fee: r.fee, vnd: r.total };
}
function rMoney() {
  const ym = TODAY.slice(0, 7), mon = S.tx.filter(t => t.date.startsWith(ym));
  const by = {}; mon.forEach(t => by[t.cat] = (by[t.cat] || 0) + t.vnd);
  const tot = mon.reduce((s, t) => s + t.vnd, 0);
  $('#mtitle').textContent = 'Tháng ' + (NOW.getMonth() + 1) + ': đã chi ' + money(tot);
  $('#budgets').innerHTML = CATS.map(([id, nm]) => {
    const b = S.cfg.budgets[id] || {}, v = by[id] || 0;
    if (!(b.hi > 0)) return v ? `<div class="li row"><span>${esc(nm)}</span><b>${money(v)}</b></div>` : '';
    const max = b.hi * 1.25;
    return `<div class="li"><div class="row"><span>${esc(nm)}</span><b>${tr(v)} / ${b.lo > 0 ? tr(b.lo) + '–' : ''}${tr(b.hi)}</b></div><div class="bar${v > b.hi ? ' over' : ''}"><i style="width:${Math.min(v / max, 1) * 100}%"></i>${b.lo > 0 ? `<span class="mk" style="left:${b.lo / max * 100}%"></span>` : ''}<span class="mk" style="left:${b.hi / max * 100}%"></span></div><div class="mute small">${v > b.hi ? '<span class="warn">Vượt ' + money(v - b.hi) + '</span>' : 'Còn ' + money(b.hi - v) + ' tới mức trên'}</div></div>`;
  }).join('') || '<p class="mute">Chưa có khoản chi nào trong tháng.</p>';

  const cb = cashbackMonth(ym);
  const cards = Object.keys(cb.used);
  $('#cbsum').innerHTML = cards.length ? cards.map(n => { const c = cardOf(n); return `<div class="li row"><span>${esc(n)}${c.cap > 0 ? `<br><span class="mute small">trần ${money(c.cap)}/tháng, còn ${money(Math.max(c.cap - cb.used[n], 0))}</span>` : ''}</span><b>${money(cb.used[n])}</b></div>`; }).join('')
    : '<p class="mute">Chưa có khoản nào được hoàn tiền (hoặc chưa nhập tỷ lệ hoàn tiền của thẻ trong Cài đặt).</p>';

  const list = S.tx.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 30);
  $('#txs').innerHTML = list.length ? list.map(t => `<div class="li tx"><div>${esc(t.note || catName(t.cat))}<div class="mute small">${dm(t.date)} · ${esc(catName(t.cat))} · ${esc(t.card)}${t.cur !== 'VND' ? ' · ' + money(t.amt, t.cur) + ' @ ' + t.rate.toLocaleString('vi-VN') : ''}</div></div><span class="r">${money(t.vnd)}</span><button type="button" class="x" data-del="${t.id}" aria-label="Xóa khoản này">✕</button></div>`).join('') : '<p class="mute">Chưa có khoản chi nào.</p>';
}

/* ---------- Công cụ: đổi tiền ---------- */
function rDoi() {
  const cur = $('#d-cur').value;
  $('#d-ratelab').textContent = '1 ' + cur + ' = ? ₫ (tỷ giá bán của ngân hàng)';
  const amt = num($('#d-amt').value), rate = num($('#d-rate').value), fee = pct($('#d-fee').value) || 0;
  const saved = S.rates[cur];
  $('#d-note').innerHTML = saved ? 'Tỷ giá đã lưu ngày ' + esc(dm(saved.date)) + '/' + esc(saved.date.slice(0, 4)) + (C.daysBetween(fromKey(saved.date), NOW) > 7 ? ' · <span class="warn">đã hơn 7 ngày, nên cập nhật khi có mạng</span>' : '') + '. Ngân hàng quy đổi theo tỷ giá ngày giao dịch được ghi nhận, nên số cuối cùng có thể lệch đôi chút.' : 'Nhập tỷ giá một lần khi có mạng; app lưu lại để dùng offline.';
  if (!(rate > 0)) { $('#d-out').innerHTML = '<p class="mute">Nhập tỷ giá để tính.</p>'; return; }
  const r = amt > 0 ? C.fx(amt, rate, fee) : null;
  $('#d-out').innerHTML = (r ? `<div class="mute small">${money(amt, cur)} quy đổi</div><div class="num big">${money(r.total)}</div>
    <div class="li row" style="margin-top:8px"><span>Tiền gốc (${money(amt, cur)} × ${rate.toLocaleString('vi-VN')})</span><b>${money(r.base)}</b></div>
    <div class="li row"><span>Phí ngoại tệ ${fee.toLocaleString('vi-VN')}%</span><b>${money(r.fee)}</b></div>` : '<p class="mute">Nhập số tiền.</p>')
    + `<div class="li row"><span>1.000.000 ₫ đổi được</span><b>${money(C.fxBack(1e6, rate, cur), cur)}</b></div>`;
}

/* ---------- Công cụ: chia hóa đơn ---------- */
function rChia() {
  const cur = $('#c-cur').value, sub = num($('#c-sub').value), n = Math.round(num($('#c-n').value));
  if (!(sub > 0) || !(n >= 1)) { $('#c-out').innerHTML = '<p class="mute">Nhập tiền món và số người.</p>'; return; }
  const r = C.split({ subtotal: sub, cur, scPct: pct($('#c-sc').value) || 0, taxPct: pct($('#c-tax').value) || 0, taxOnSc: $('#c-taxsc').checked, tipPct: pct($('#c-tip').value) || 0, tipOnTotal: $('#c-tiptot').checked, people: n, roundTo: num($('#c-rnd').value) > 0 ? num($('#c-rnd').value) : 0 });
  const eq = r.shares.every(x => x === r.shares[0]);
  $('#c-out').innerHTML = `<div class="li row"><span>Tiền món</span><b>${money(sub, cur)}</b></div>
    ${r.sc ? `<div class="li row"><span>Phí dịch vụ</span><b>${money(r.sc, cur)}</b></div>` : ''}
    ${r.tax ? `<div class="li row"><span>Thuế</span><b>${money(r.tax, cur)}</b></div>` : ''}
    ${r.tip ? `<div class="li row"><span>Tip</span><b>${money(r.tip, cur)}</b></div>` : ''}
    <div class="li row"><span><b>Tổng</b></span><b>${money(r.total, cur)}</b></div>
    <div class="mute small" style="margin-top:10px">Mỗi người trả</div>
    <div class="num big">${eq ? money(r.shares[0], cur) : money(r.shares[r.shares.length - 1], cur) + ' – ' + money(r.shares[0], cur)}</div>
    ${eq ? '' : `<p class="mute small">${r.shares.filter(x => x === r.shares[0]).length} người trả ${money(r.shares[0], cur)}, ${r.shares.filter(x => x !== r.shares[0]).length} người trả ${money(r.shares[r.shares.length - 1], cur)} để tổng khớp đúng hóa đơn.</p>`}
    ${r.roundedUp ? `<p class="small" style="margin-top:8px">Làm tròn: mỗi người ${money(r.roundedUp.each, cur)}, thu ${money(r.roundedUp.collected, cur)}, dư ${money(r.roundedUp.surplus, cur)}.</p>` : ''}
    ${cur !== 'VND' && rateOf(cur) > 0 ? `<p class="mute small" style="margin-top:8px">≈ ${money(C.fx(r.shares[0], rateOf(cur), 0).base)}/người theo tỷ giá đã lưu (chưa gồm phí thẻ).</p>` : ''}`;
}

/* ---------- Công cụ: trả góp ---------- */
function rGop() {
  const P = num($('#g-p').value), rr = pct($('#g-r').value) || 0, n = Math.round(num($('#g-n').value)), fp = pct($('#g-fee').value) || 0, m = $('#g-m').value;
  if (!(P > 0) || !(n >= 1)) { $('#g-out').innerHTML = '<p class="mute">Nhập số tiền và số tháng.</p>'; $('#g-tab').innerHTML = ''; return; }
  const r = m === 'flat' ? C.flat(P, rr, n) : C.annuity(P, rr, n);
  const fee = C.round(P * fp / 100);
  const eff = C.effectiveRate(P, fee, r.rows.map(x => x.pay));
  const first = r.rows[0].pay, last = r.rows[r.rows.length - 1].pay;
  $('#g-out').innerHTML = `<div class="mute small">Trả mỗi tháng</div><div class="num big">${money(first)}</div>${first !== last ? `<p class="mute small">Tháng cuối ${money(last)} (gánh phần lẻ làm tròn)</p>` : ''}
    <div class="li row" style="margin-top:8px"><span>Tổng lãi</span><b>${money(r.totalInterest)}</b></div>
    <div class="li row"><span>Phí chuyển đổi ${fp.toLocaleString('vi-VN')}% (trả ngay)</span><b>${money(fee)}</b></div>
    <div class="li row"><span><b>Tổng chi phí vay</b></span><b>${money(r.totalInterest + fee)}</b></div>
    <div class="li row"><span>Tổng phải trả</span><b>${money(P + r.totalInterest + fee)}</b></div>
    <div class="li row"><span>Lãi suất thực tế (tính cả phí)</span><b>${eff === null ? '—' : eff.toLocaleString('vi-VN') + '%/năm'}</b></div>
    ${m === 'flat' && rr > 0 ? '<p class="mute small" style="margin-top:8px">Lãi phẳng tính trên gốc ban đầu nên lãi thực tế cao hơn con số quảng cáo.</p>' : ''}`;
  $('#g-tab').innerHTML = `<table><thead><tr><th>Tháng</th><th>Gốc</th><th>Lãi</th><th>Trả</th><th>Còn nợ</th></tr></thead><tbody>${r.rows.map(x => `<tr><td>${x.k}</td><td>${x.principal.toLocaleString('vi-VN')}</td><td>${x.interest.toLocaleString('vi-VN')}</td><td>${x.pay.toLocaleString('vi-VN')}</td><td>${x.balance.toLocaleString('vi-VN')}</td></tr>`).join('')}</tbody></table>`;
}

/* ---------- Công cụ: hoàn tiền ---------- */
function rHoan() {
  const amt = num($('#h-amt').value), cat = $('#h-cat').value;
  if (!(amt > 0)) { $('#h-out').innerHTML = '<p class="mute">Nhập số tiền để so sánh các thẻ.</p>'; return; }
  const used = cashbackMonth(TODAY.slice(0, 7)).used;
  const rows = S.cfg.cards.filter(c => c.cb && c.cb[cat] > 0).map(c => ({ c, r: C.cashback(amt, c.cb[cat], c.cap, used[c.n] || 0) })).sort((a, b) => b.r.value - a.r.value);
  const unknown = S.cfg.cards.filter(c => !(c.cb && c.cb[cat] > 0)).map(c => c.n);
  $('#h-out').innerHTML = (rows.length ? rows.map((x, i) => `<div class="li row"><span>${i === 0 ? '<b>' + esc(x.c.n) + '</b>' : esc(x.c.n)}<br><span class="mute small">${x.c.cb[cat].toLocaleString('vi-VN')}%${x.r.capped ? ' · <span class="warn">chạm trần, chỉ còn ' + money(x.r.value) + '</span>' : ''}${x.r.left !== null ? ' · trần còn ' + money(x.r.left) + ' sau khoản này' : ''}</span></span><b>${money(x.r.value)}</b></div>`).join('') : '<p class="mute">Chưa có thẻ nào có tỷ lệ hoàn tiền cho nhóm này.</p>')
    + (unknown.length ? `<p class="mute small" style="margin-top:8px">Chưa có tỷ lệ: ${unknown.map(esc).join(', ')}</p>` : '');
}

/* ---------- Học ---------- */
function rStudy() {
  const sol = S.les;
  $('#les').innerHTML = Array.from({ length: 25 }, (_, i) => i + 1).map(n => `<button type="button" class="${sol.includes(n) ? 'on' : ''}" data-l="${n}" aria-pressed="${sol.includes(n)}">${n}</button>`).join('');
  $('#lcount').textContent = sol.length + '/25'; $('#lbar').style.width = sol.length / 25 * 100 + '%';
  const left = 25 - sol.length;
  if (!S.cfg.goal) { $('#pace').textContent = 'Đặt ngày mốc trong Cài đặt để tính nhịp học.'; return; }
  const days = C.daysBetween(NOW, fromKey(S.cfg.goal)), wk = days / 7;
  $('#pace').textContent = left === 0 ? 'Đã chắc cả 25 bài. Chuyển sang luyện đề N5.' : days > 0 ? 'Còn ' + left + ' bài trong ' + days + ' ngày (' + wk.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tuần) tới ' + dm(S.cfg.goal) + ': khoảng ' + (left / wk).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' bài mỗi tuần.' : 'Đã qua ngày mốc.';
}

/* ---------- Tuần ---------- */
function rWeek() {
  const d0 = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()); d0.setDate(d0.getDate() - (d0.getDay() + 6) % 7);
  const days = Array.from({ length: 7 }, (_, i) => { const x = new Date(d0); x.setDate(d0.getDate() + i); return key(x); });
  const past = days.filter(k => k <= TODAY);
  const range = 'Thứ hai ' + dm(days[0]) + ' đến Chủ nhật ' + dm(days[6]);
  $('#wrange').textContent = range;
  const wt = S.tx.filter(t => days.includes(t.date)), spend = wt.reduce((s, t) => s + t.vnd, 0);
  const done = past.reduce((s, k) => s + HABITS.filter(x => (S.hab[k] || {})[x.id]).length, 0);
  const p = Math.round(done / (past.length * HABITS.length) * 100);
  $('#wk').innerHTML = `<div><div class="num big">${p}%</div><div class="mute small">thói quen đã làm</div></div><div><div class="num big">${tr(spend)}</div><div class="mute small">đã chi trong tuần</div></div>`;
  $('#whab').innerHTML = HABITS.map(x => `<div class="li row"><span>${esc(x.t)}</span><b>${past.filter(k => (S.hab[k] || {})[x.id]).length}/${past.length} ngày</b></div>`).join('');
  const by = {}; wt.forEach(t => by[t.cat] = (by[t.cat] || 0) + t.vnd);
  $('#wcat').innerHTML = Object.keys(by).length ? Object.entries(by).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<div class="li row"><span>${esc(catName(c))}</span><b>${money(v)}</b></div>`).join('') : '<p class="mute">Chưa có khoản chi trong tuần.</p>';
  $('#sum').value = 'Tổng kết tuần (' + range + ')\n'
    + 'Thói quen: ' + p + '% — ' + HABITS.map(x => x.t + ' ' + past.filter(k => (S.hab[k] || {})[x.id]).length + '/' + past.length).join('; ') + '\n'
    + 'Chi tiêu: ' + money(spend) + (Object.keys(by).length ? ' — ' + Object.entries(by).map(([c, v]) => catName(c) + ' ' + money(v)).join('; ') : '') + '\n'
    + 'Tiếng Nhật: chắc ' + S.les.length + '/25 bài Minna';
}

/* ---------- Cài đặt ---------- */
function rSettings() {
  $('#s-bud').innerHTML = CATS.map(([id, nm]) => { const b = S.cfg.budgets[id] || {}; return `<div class="full row" style="align-items:center"><span>${esc(nm)}</span></div><label><span class="mute small">Mức dưới</span><input data-b="${id}" data-k="lo" inputmode="decimal" value="${b.lo > 0 ? b.lo.toLocaleString('vi-VN') : ''}"></label><label><span class="mute small">Mức trên</span><input data-b="${id}" data-k="hi" inputmode="decimal" value="${b.hi > 0 ? b.hi.toLocaleString('vi-VN') : ''}"></label>`; }).join('');
  const v = x => (x === null || x === undefined || x === '') ? '' : String(x).replace('.', ',');
  $('#s-cards').innerHTML = S.cfg.cards.map((c, i) => `<details class="li" data-ci="${i}"><summary>${esc(c.n)}</summary><div class="grid2" style="margin-top:8px">
    <label class="full"><span class="mute small">Tên thẻ</span><input data-c="n" value="${esc(c.n)}"></label>
    <label><span class="mute small">Phí ngoại tệ (%)</span><input data-c="fee" inputmode="decimal" value="${v(c.fee)}"></label>
    <label><span class="mute small">Trần hoàn tiền/tháng (₫)</span><input data-c="cap" inputmode="decimal" value="${c.cap > 0 ? c.cap.toLocaleString('vi-VN') : ''}"></label>
    ${CATS.map(([id, nm]) => `<label><span class="mute small">Hoàn % · ${esc(nm)}</span><input data-cb="${id}" inputmode="decimal" value="${v((c.cb || {})[id])}"></label>`).join('')}
    <label class="full"><span class="mute small">Ghi chú</span><input data-c="note" value="${esc(c.note || '')}"></label>
    <button type="button" class="full" data-rmcard="${i}">Xóa thẻ này</button></div></details>`).join('') + '<button type="button" id="addcard" style="margin-top:10px;width:100%">Thêm thẻ</button>';
  $('#s-rem').value = S.cfg.reminders.map(r => r.day + ' | ' + r.t + (r.until ? ' | ' + r.until : '')).join('\n');
  $('#s-goal').value = S.cfg.goal || ''; $('#s-exam').value = S.cfg.exam || '';
}
function readSettings() {
  const budgets = {};
  $$('[data-b]').forEach(el => { const x = num(el.value); (budgets[el.dataset.b] = budgets[el.dataset.b] || {})[el.dataset.k] = x > 0 ? x : 0; });
  for (const id in budgets) if (budgets[id].lo > 0 && budgets[id].hi > 0 && budgets[id].lo > budgets[id].hi) { toast('Mức dưới của ' + catName(id) + ' đang lớn hơn mức trên.'); return false; }
  const cards = $$('#s-cards details').map(d => {
    const g = s => d.querySelector(s).value.trim();
    const c = { n: g('[data-c=n]') || 'Thẻ', fee: pct(g('[data-c=fee]')), cap: num(g('[data-c=cap]')) > 0 ? num(g('[data-c=cap]')) : null, note: g('[data-c=note]'), cb: {} };
    d.querySelectorAll('[data-cb]').forEach(el => { const x = pct(el.value); if (x !== null && x >= 0 && el.value.trim()) c.cb[el.dataset.cb] = x; });
    return c;
  });
  const names = cards.map(c => c.n);
  if (new Set(names).size !== names.length) { toast('Hai thẻ đang trùng tên.'); return false; }
  const rem = [];
  for (const line of $('#s-rem').value.split('\n').map(s => s.trim()).filter(Boolean)) {
    const [d, t, u] = line.split('|').map(s => s.trim());
    const day = parseInt(d, 10);
    if (!(day >= 1 && day <= 31) || !t || (u && !/^\d{4}-\d{2}$/.test(u))) { toast('Dòng nhắc chưa đúng mẫu: ' + line); return false; }
    rem.push(u ? { day, t, until: u } : { day, t });
  }
  // đổi tên thẻ thì cập nhật các khoản chi cũ cho khớp
  S.cfg.cards.forEach((old, i) => { if (cards[i] && old.n !== cards[i].n) S.tx.forEach(t => { if (t.card === old.n) t.card = cards[i].n; }); });
  S.cfg = Object.assign(S.cfg, { budgets, cards, reminders: rem, goal: $('#s-goal').value, exam: $('#s-exam').value });
  return true;
}

/* ---------- sao lưu / nạp cấu hình ---------- */
function b64enc(str) { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64dec(t) { t = t.trim().replace(/-/g, '+').replace(/_/g, '/'); const s = atob(t + '==='.slice((t.length + 3) % 4)); return new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0))); }
function validData(o) { return o && typeof o === 'object' && o.cfg && Array.isArray(o.tx) && Array.isArray(o.les); }
async function checkSetup() {
  const h = location.hash;
  if (!h.startsWith('#setup=')) return;
  history.replaceState(null, '', location.pathname + location.search);
  let o; try { o = JSON.parse(b64dec(h.slice(7))); } catch (e) { toast('Mã cấu hình không đọc được.'); return; }
  if (!o || !o.cfg) { toast('Mã cấu hình không hợp lệ.'); return; }
  if (!(await ask('Nạp cấu hình cá nhân (ngân sách, thẻ, nhắc lịch, mốc học)? Khoản chi và thói quen đã ghi vẫn giữ nguyên.'))) return;
  S.cfg = Object.assign(blank().cfg, o.cfg);
  if (Array.isArray(o.les) && !S.les.length) S.les = o.les.filter(n => n >= 1 && n <= 25);
  persist(); fillSelects(); render(); toast('Đã nạp cấu hình.');
}

/* ---------- vẽ ---------- */
function fillSelects() {
  const curOpt = CURS.map(c => `<option>${c}</option>`).join('');
  const cardOpt = S.cfg.cards.map(c => `<option>${esc(c.n)}</option>`).join('');
  const catOpt = CATS.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
  const keep = (sel, html, val) => { const el = $(sel), old = el.value; el.innerHTML = html; el.value = val || old; if (el.selectedIndex < 0) el.selectedIndex = 0; };
  keep('#cur', curOpt, S.ui.cur); keep('#d-cur', CURS.slice(1).map(c => `<option>${c}</option>`).join(''), S.ui.dcur); keep('#c-cur', curOpt, S.ui.cur);
  keep('#card', cardOpt, S.ui.card); keep('#d-card', cardOpt, S.ui.card);
  keep('#cat', catOpt); keep('#h-cat', catOpt);
}
function syncDoiRate() { const s = S.rates[$('#d-cur').value]; $('#d-rate').value = s ? String(s.rate).replace('.', ',') : ''; }
function syncDoiFee() { const c = cardOf($('#d-card').value); $('#d-fee').value = c.fee !== null && c.fee !== undefined ? String(c.fee).replace('.', ',') : ''; }
function render() { rHome(); rMoney(); rStudy(); rWeek(); rDoi(); rChia(); rGop(); rHoan(); }
function go(v) {
  $$('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('nav button').forEach(b => b.toggleAttribute('aria-current', b.dataset.go === v));
  if (v === 'cai') rSettings();
  S.ui.tab = v; persist(); window.scrollTo(0, 0);
}
function tool(t) {
  $$('.tool').forEach(s => s.hidden = s.id !== 't-' + t);
  $$('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  S.ui.tool = t; persist();
}

/* ---------- sự kiện ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.tool) return tool(t.dataset.tool);
  if (t.dataset.h) { const h = Object.assign({}, S.hab[TODAY]); h[t.dataset.h] = !h[t.dataset.h]; S.hab[TODAY] = h; persist(); rHome(); rWeek(); return; }
  if (t.dataset.l) { const n = +t.dataset.l, i = S.les.indexOf(n); i < 0 ? S.les.push(n) : S.les.splice(i, 1); S.les.sort((a, b) => a - b); persist(); rStudy(); rWeek(); return; }
  if (t.dataset.del) { const tx = S.tx.find(x => String(x.id) === t.dataset.del); if (tx && await ask('Xóa khoản ' + money(tx.vnd) + ' ngày ' + dm(tx.date) + '?')) { S.tx = S.tx.filter(x => x !== tx); persist(); render(); } return; }
  if (t.dataset.rmcard !== undefined) { if (!readSettings()) return; const c = S.cfg.cards[+t.dataset.rmcard]; if (S.cfg.cards.length > 1 && await ask('Xóa thẻ ' + c.n + '? Các khoản chi cũ vẫn giữ tên thẻ.')) { S.cfg.cards.splice(+t.dataset.rmcard, 1); persist(); rSettings(); fillSelects(); } return; }
  if (t.id === 'addcard') { if (!readSettings()) return; S.cfg.cards.push({ n: 'Thẻ mới ' + (S.cfg.cards.length + 1), cb: {} }); rSettings(); const ds = $$('#s-cards details'); ds[ds.length - 1].open = true; return; }
  if (t.id === 's-save') { if (readSettings()) { persist(); fillSelects(); render(); rSettings(); toast('Đã lưu cài đặt.'); } return; }
  if (t.id === 'copy') { try { await navigator.clipboard.writeText($('#sum').value); toast('Đã sao chép.'); } catch (er) { $('#sum').select(); toast('Hãy giữ chọn chữ rồi sao chép.'); } return; }
  if (t.id === 'b-exp') { const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tro-ly-sao-luu-' + TODAY + '.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); return; }
  if (t.id === 'b-copy') { try { await navigator.clipboard.writeText(b64enc(JSON.stringify(S))); toast('Đã sao chép mã sao lưu. Dán vào Ghi chú để cất.'); } catch (er) { toast('Không sao chép được.'); } return; }
  if (t.id === 'b-imp') {
    const raw = $('#b-in').value.trim(); if (!raw) return toast('Dán mã sao lưu trước.');
    let o; try { o = JSON.parse(raw.startsWith('{') ? raw : b64dec(raw)); } catch (er) { return toast('Mã sao lưu không đọc được.'); }
    if (o && o.cfg && !Array.isArray(o.tx)) { // mã cấu hình (không có khoản chi): chỉ nạp cài đặt, giữ dữ liệu đã ghi
      if (await ask('Nạp cấu hình cá nhân (ngân sách, thẻ, nhắc lịch, mốc học)? Khoản chi và thói quen đã ghi vẫn giữ nguyên.')) { S.cfg = Object.assign(blank().cfg, o.cfg); if (Array.isArray(o.les) && !S.les.length) S.les = o.les.filter(n => n >= 1 && n <= 25); persist(); fillSelects(); render(); rSettings(); $('#b-in').value = ''; toast('Đã nạp cấu hình.'); }
      return;
    }
    if (!validData(o)) return toast('Mã sao lưu không đúng định dạng.');
    if (await ask('Khôi phục sẽ thay toàn bộ dữ liệu hiện tại trên máy này bằng bản sao lưu (' + o.tx.length + ' khoản chi). Tiếp tục?')) { S = Object.assign(blank(), o); persist(); fillSelects(); render(); rSettings(); $('#b-in').value = ''; toast('Đã khôi phục.'); }
  }
});
$('#fx').addEventListener('submit', e => {
  e.preventDefault();
  const p = previewTx(); if (!p) { $('#amt').focus(); return; }
  const date = $('#dt').value || TODAY;
  S.tx.push(Object.assign({ id: Date.now(), date, cat: $('#cat').value, card: $('#card').value, note: $('#note').value.trim().slice(0, 80) }, p));
  S.ui.cur = p.cur; S.ui.card = $('#card').value;
  persist(); render(); toast('Đã thêm ' + money(p.vnd) + '.');
  $('#amt').value = ''; $('#note').value = ''; $('#fxprev').textContent = '';
});
['#amt', '#cur', '#card', '#cat', '#dt'].forEach(s => $(s).addEventListener('input', previewTx));
$('#d-cur').addEventListener('change', () => { S.ui.dcur = $('#d-cur').value; persist(); syncDoiRate(); rDoi(); });
$('#d-card').addEventListener('change', () => { syncDoiFee(); rDoi(); });
$('#d-rate').addEventListener('change', () => {
  const r = num($('#d-rate').value), cur = $('#d-cur').value;
  if (r > 0) { S.rates[cur] = { rate: r, date: TODAY }; persist(); toast('Đã lưu tỷ giá ' + cur + ' để dùng offline.'); rMoney(); previewTx(); }
  rDoi();
});
['#d-amt', '#d-rate', '#d-fee'].forEach(s => $(s).addEventListener('input', rDoi));
['#c-sub', '#c-cur', '#c-sc', '#c-tax', '#c-tip', '#c-n', '#c-taxsc', '#c-tiptot', '#c-rnd'].forEach(s => $(s).addEventListener('input', rChia));
['#g-p', '#g-r', '#g-n', '#g-m', '#g-fee'].forEach(s => $(s).addEventListener('input', rGop));
['#h-amt', '#h-cat'].forEach(s => $(s).addEventListener('input', rHoan));
window.addEventListener('storage', e => { if (e.key === KEY) { try { S = Object.assign(blank(), JSON.parse(e.newValue)); render(); } catch (er) {} } });

/* ---------- mạng & cập nhật ---------- */
function net() { $('#net').textContent = navigator.onLine ? 'Sẵn sàng offline' : 'Đang offline · mọi thứ vẫn chạy'; }
addEventListener('online', net); addEventListener('offline', net); net();
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => { const w = reg.installing; w && w.addEventListener('statechange', () => { if (w.state === 'activated' && had) toast('Đã tải bản mới, sẽ dùng từ lần mở sau.', 4000); }); });
  }).catch(() => {});
}
$('#ver').textContent = 'Phiên bản 1.0.1 · dữ liệu chỉ lưu trên máy này';

/* ---------- khởi động ---------- */
fillSelects();
$('#dt').value = TODAY;
syncDoiRate(); syncDoiFee();
render();
go(S.ui.tab && S.ui.tab !== 'cai' ? S.ui.tab : 'hom');
tool(S.ui.tool || 'doi');
checkSetup();
})();
