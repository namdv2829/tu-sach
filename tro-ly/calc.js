// Lõi tính toán của Trợ lý — hàm thuần, không phụ thuộc giao diện, có kiểm thử ở tests/calc.test.js.
// Quy ước: tiền VND làm tròn đến 1 đồng; ngoại tệ theo số lẻ của từng loại (JPY, KRW: 0; còn lại: 2).
(function (g) {
  'use strict';

  // Làm tròn chuẩn "nửa lên", tránh lỗi số thực kiểu 1.005 → 1.00
  function round(x, d) {
    d = d || 0;
    if (!isFinite(x)) return NaN;
    const f = Math.pow(10, d);
    const y = Number((Math.abs(x) * f).toPrecision(15));
    return (Math.sign(x) * Math.round(y)) / f;
  }
  function floor(x, d) {
    d = d || 0;
    const f = Math.pow(10, d);
    return Math.floor(Number((x * f).toPrecision(15))) / f;
  }

  const DECIMALS = { VND: 0, JPY: 0, KRW: 0, TWD: 0, IDR: 0 };
  const dec = cur => (cur in DECIMALS ? DECIMALS[cur] : 2);

  // Đọc số tiền gõ tay: "50k", "1,5tr", "1.234.567", "12.50", "1,234.5", "2 tr"
  function parseAmount(s) {
    if (typeof s === 'number') return s;
    let t = String(s || '').trim().toLowerCase().replace(/\s+/g, '').replace(/[₫đ]|vnd$/g, '');
    const m = t.match(/^(\d[\d.,]*)(k|tr|m|triệu|nghìn|ngàn)?$/);
    if (!m) return NaN;
    let num = m[1], unit = m[2];
    let v;
    if (unit) {
      // có đơn vị: dấu chấm hoặc phẩy đều là dấu thập phân (1.5tr = 1,5tr)
      if ((num.match(/[.,]/g) || []).length > 1) return NaN;
      v = parseFloat(num.replace(',', '.'));
      v *= (unit === 'k' || unit === 'nghìn' || unit === 'ngàn') ? 1e3 : 1e6;
      return round(v, 6);
    }
    const hasDot = num.includes('.'), hasCom = num.includes(',');
    if (hasDot && hasCom) {
      // dấu xuất hiện sau cùng là dấu thập phân
      const decSep = num.lastIndexOf('.') > num.lastIndexOf(',') ? '.' : ',';
      const thou = decSep === '.' ? ',' : '.';
      const [a, b, ...rest] = num.split(decSep);
      if (rest.length) return NaN;
      if (!new RegExp('^\\d{1,3}(\\' + thou + '\\d{3})*$').test(a)) return NaN;
      v = parseFloat(a.split(thou).join('') + '.' + b);
    } else if (hasDot || hasCom) {
      const sep = hasDot ? '.' : ',';
      // theo cách viết Việt Nam: một dấu phẩy là thập phân (12,5 · 8,875);
      // dấu chấm chia nhóm 3 số (1.234 · 1.234.567) hoặc nhiều dấu phẩy (1,234,567) là phân cách hàng nghìn
      const groups = new RegExp('^\\d{1,3}(\\' + sep + '\\d{3})+$').test(num);
      if (groups && (sep === '.' || num.split(',').length > 2)) v = parseFloat(num.split(sep).join(''));
      else if ((num.split(sep).length) === 2) v = parseFloat(num.replace(sep, '.'));
      else return NaN;
    } else v = parseFloat(num);
    return isFinite(v) ? v : NaN;
  }

  // Quy đổi ngoại tệ → VND, cộng phí giao dịch ngoại tệ của thẻ (% trên số tiền đã quy đổi)
  function fx(amount, rate, feePct) {
    if (!(amount >= 0) || !(rate > 0)) return null;
    const base = round(amount * rate);
    const fee = round(base * (feePct || 0) / 100);
    return { base, fee, total: base + fee };
  }
  // VND → ngoại tệ (để biết ví dụ 1 triệu đổi được bao nhiêu)
  function fxBack(vnd, rate, cur) {
    if (!(vnd >= 0) || !(rate > 0)) return null;
    return round(vnd / rate, dec(cur));
  }

  // Hoàn tiền: % × số tiền, không vượt phần trần còn lại trong kỳ; làm tròn xuống đến đồng (cách tính an toàn)
  function cashback(amount, pct, cap, usedThisPeriod) {
    if (!(amount >= 0) || !(pct >= 0)) return null;
    const raw = amount * pct / 100;
    const left = cap > 0 ? Math.max(cap - (usedThisPeriod || 0), 0) : Infinity;
    const value = floor(Math.min(raw, left));
    return { value, raw: floor(raw), capped: raw > left, left: left === Infinity ? null : left - value };
  }

  // Mỗi ngày còn được tiêu: (ngân sách − đã chi) ÷ số ngày còn lại tính cả hôm nay; làm tròn xuống
  function dailyAllowance(budget, spent, date) {
    const d = date || new Date();
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const daysLeft = last - d.getDate() + 1;
    const remain = budget - spent;
    return { daysLeft, remain, perDay: remain > 0 ? floor(remain / daysLeft) : 0 };
  }

  // Trả góp dư nợ giảm dần (niên kim): tiền trả đều mỗi tháng
  function annuity(P, annualPct, n) {
    if (!(P > 0) || !(n >= 1) || !(annualPct >= 0)) return null;
    n = Math.round(n);
    const r = annualPct / 1200;
    const pmtRaw = r === 0 ? P / n : P * r / (1 - Math.pow(1 + r, -n));
    const pmt = round(pmtRaw);
    const rows = [];
    let bal = P, totI = 0;
    for (let k = 1; k <= n; k++) {
      const i = round(bal * r);
      let pr = pmt - i;
      if (k === n) pr = bal; // tháng cuối trả nốt phần gốc còn lại để dư nợ về đúng 0
      bal = round(bal - pr);
      totI += i;
      rows.push({ k, pay: pr + i, principal: pr, interest: i, balance: bal });
    }
    return { pmt, totalInterest: totI, totalPaid: P + totI, rows };
  }
  // Trả góp lãi phẳng: lãi tính trên dư nợ gốc ban đầu suốt kỳ
  function flat(P, annualPct, n) {
    if (!(P > 0) || !(n >= 1) || !(annualPct >= 0)) return null;
    n = Math.round(n);
    const i = round(P * annualPct / 1200);
    const pr = round(P / n);
    const rows = [];
    let bal = P;
    for (let k = 1; k <= n; k++) {
      const p = k === n ? bal : pr;
      bal = round(bal - p);
      rows.push({ k, pay: p + i, principal: p, interest: i, balance: bal });
    }
    return { pmt: pr + i, totalInterest: i * n, totalPaid: P + i * n, rows };
  }
  // Lãi suất thực tế năm (lãi danh nghĩa tháng × 12) khi tính cả phí chuyển đổi trả trước: tìm r sao cho
  // P − phí = Σ tiền trả_k ÷ (1+r)^k  (chia đôi khoảng, sai số < 1e-10)
  function effectiveRate(P, fee, pays) {
    const net = P - fee;
    if (!(net > 0) || !pays.length) return null;
    const pv = r => pays.reduce((s, p, k) => s + p / Math.pow(1 + r, k + 1), 0);
    if (pv(0) < net) return 0;
    let lo = 0, hi = 1;
    for (let it = 0; it < 200; it++) {
      const mid = (lo + hi) / 2;
      if (pv(mid) > net) lo = mid; else hi = mid;
      if (hi - lo < 1e-12) break;
    }
    return round(((lo + hi) / 2) * 1200, 2);
  }

  // Chia hóa đơn: phí dịch vụ trên tiền món; thuế trên tiền món (+ phí dịch vụ nếu chọn);
  // tip trên tiền món hoặc trên tổng sau thuế. Mỗi phần làm tròn theo số lẻ của loại tiền.
  // Chia người theo "phần dư lớn nhất" để tổng các phần đúng bằng tổng hóa đơn.
  function split(o) {
    const d = dec(o.cur || 'VND');
    const sub = o.subtotal;
    if (!(sub >= 0) || !(o.people >= 1)) return null;
    const sc = round(sub * (o.scPct || 0) / 100, d);
    const tax = round((sub + (o.taxOnSc ? sc : 0)) * (o.taxPct || 0) / 100, d);
    const tipBase = o.tipOnTotal ? sub + sc + tax : sub;
    const tip = round(tipBase * (o.tipPct || 0) / 100, d);
    const total = round(sub + sc + tax + tip, d);
    const n = Math.round(o.people);
    const f = Math.pow(10, d);
    const minor = Math.round(total * f);
    const base = Math.floor(minor / n), extra = minor - base * n;
    const shares = Array.from({ length: n }, (_, i) => (base + (i < extra ? 1 : 0)) / f);
    let roundedUp = null;
    if (o.roundTo > 0) {
      const each = Math.ceil(Number((total / n / o.roundTo).toPrecision(15))) * o.roundTo;
      roundedUp = { each, collected: round(each * n, d), surplus: round(each * n - total, d) };
    }
    return { sc, tax, tip, total, shares, roundedUp };
  }

  // Số ngày giữa hai ngày theo lịch (không lệch vì giờ mùa hè hay múi giờ)
  function daysBetween(a, b) {
    const u = x => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
    return Math.round((u(b) - u(a)) / 864e5);
  }

  // Phần trăm: dấu chấm hay phẩy đều là dấu thập phân (2,5 = 2.5; 8,875 = 8.875)
  function parsePercent(s) {
    const t = String(s ?? '').trim().replace('%', '').replace(/\s/g, '');
    if (!/^\d+([.,]\d+)?$/.test(t)) return NaN;
    return parseFloat(t.replace(',', '.'));
  }

  // Đọc nhanh một dòng lịch hẹn tiếng Việt: "Họp KH Gas One 14h30 mai", "Gặp anh Tuấn thứ 5 9h-10h30 tại VP",
  // "Call đối tác 2/1 15:00", "chiều 3h ngày kia cafe". Trả về {title, date 'YYYY-MM-DD', time 'HH:MM'|'', end, place}.
  function parseQuick(text, now) {
    now = now || new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const p2 = n => String(n).padStart(2, '0');
    const k = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
    let s = ' ' + String(text || '').replace(/\s+/g, ' ').trim() + ' ';
    let date = null, time = '', end = '', place = '';
    const cut = re => { const m = s.match(re); if (m) s = s.replace(m[0], ' '); return m; };
    const add = n => { const d = new Date(base); d.setDate(d.getDate() + n); return d; };

    // địa điểm: "tại ..." / "ở ..." / "@..." đến hết câu
    let m = cut(/\s(?:tại|ở|@)\s*([^,;]+?)\s*$/i);
    if (m) place = m[1].trim();

    // giờ, có thể kèm buổi và khoảng: 9h, 14h30, 9:15, 9 giờ 15, 3h chiều, 9h-10h30
    const T = '(\\d{1,2})\\s*(?:h|g|giờ|:)\\s*(\\d{2})?(?:\\s*(?:p|phút))?';
    const toTime = (hh, mm, part) => {
      let H = +hh; const M = mm ? +mm : 0;
      if (part && /chiều|tối|pm/i.test(part) && H < 12) H += 12;
      if (part && /trưa/i.test(part) && H < 11) H += 12;
      if (part && /sáng|am/i.test(part) && H === 12) H = 0;
      return H <= 23 && M <= 59 ? p2(H) + ':' + p2(M) : '';
    };
    const PART = '(sáng|trưa|chiều|tối|am|pm)';
    m = cut(new RegExp('\\s' + PART + '?\\s*' + T + '\\s*(?:-|–|đến|tới)\\s*' + T + '\\s*' + PART + '?(?=\\s)', 'i'));
    if (m) { const part = m[1] || m[6]; time = toTime(m[2], m[3], part); end = toTime(m[4], m[5], part); }
    else {
      // ưu tiên buổi đứng sau giờ ("7h tối") để không nuốt nhầm chữ phía trước ("Ăn tối 7h")
      if ((m = cut(new RegExp('\\s' + T + '\\s*' + PART + '(?=\\s)', 'i')))) time = toTime(m[1], m[2], m[3]);
      // buổi đứng trước giờ ("Ăn tối 7h", "cafe chiều 3h"): dùng để hiểu giờ nhưng giữ chữ đó trong tiêu đề
      else if ((m = s.match(new RegExp('\\s' + PART + '\\s+(' + T + ')(?=\\s)', 'i')))) { time = toTime(m[3], m[4], m[1]); s = s.replace(m[2], ' '); }
      else if ((m = cut(new RegExp('\\s' + T + '(?=\\s)', 'i')))) time = toTime(m[1], m[2]);
    }
    if (time && end && end <= time) end = '';

    // ngày
    const DOWS = [['chủ nhật|cn', 0], ['thứ hai|thứ 2|t2', 1], ['thứ ba|thứ 3|t3', 2], ['thứ tư|thứ 4|t4', 3], ['thứ năm|thứ 5|t5', 4], ['thứ sáu|thứ 6|t6', 5], ['thứ bảy|thứ 7|t7', 6]];
    if ((m = cut(/\s(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?(?=\s)/))) {
      const d = +m[1], mo = +m[2]; let y = m[3] ? +m[3] : base.getFullYear(); if (y < 100) y += 2000;
      let dt = new Date(y, mo - 1, d);
      // ngày đã qua ≤ 60 ngày thì giữ năm nay (vd việc quá hạn), xa hơn thì hiểu là năm sau
      if (dt.getMonth() === mo - 1 && dt.getDate() === d) { if (!m[3] && dt < base && daysBetween(dt, base) > 60) dt = new Date(y + 1, mo - 1, d); date = dt; }
    } else if (cut(/\s(?:hôm nay|hnay|bữa nay)(?=\s)/i)) date = base;
    else if (cut(/\s(?:ngày kia|ngày mốt|mốt)(?=\s)/)) date = add(2);
    else if (cut(/\s(?:ngày mai|mai)(?=\s)/)) date = add(1);
    else {
      for (const [names, dw] of DOWS) {
        const mm2 = cut(new RegExp('\\s(?:(?:vào\\s)?(' + names + '))(\\s(?:tuần sau|tuần tới))?(?=\\s)', 'i'));
        if (mm2) { const diff = (dw - base.getDay() + 7) % 7; date = add(mm2[2] ? diff + 7 : diff); break; } // cùng thứ với hôm nay → hôm nay
      }
    }
    // "hôm nay" mặc định; nếu chỉ có giờ và giờ đã qua trong ngày thì vẫn để hôm nay (người dùng thấy và sửa)
    const title = s.replace(/\s+(lúc|vào|ngày)(?=\s*$)/i, ' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '').replace(/\s{2,}/g, ' ');
    const out = { title, date: k(date || base), time, end, place };
    Object.defineProperty(out, 'hasDate', { value: !!date }); // không liệt kê, để việc cần làm biết người dùng có gõ hạn hay không
    return out;
  }

  // Tệp .ics để thêm vào Lịch iPhone (giờ địa phương của máy, nhắc trước 15 phút)
  function ics(ev, stamp) {
    const esc = t => String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    const d = ev.date.replace(/-/g, '');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tro ly//VI', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:' + ev.id + '@tro-ly', 'DTSTAMP:' + stamp];
    if (ev.time) {
      const [h, mi] = ev.time.split(':').map(Number);
      const st = d + 'T' + ev.time.replace(':', '') + '00';
      let en;
      if (ev.end) en = d + 'T' + ev.end.replace(':', '') + '00';
      else { const t = h * 60 + mi + 60; en = t < 1440 ? d + 'T' + String(Math.floor(t / 60)).padStart(2, '0') + String(t % 60).padStart(2, '0') + '00' : d + 'T235900'; }
      L.push('DTSTART:' + st, 'DTEND:' + en);
    } else {
      const [y, mo, dd] = ev.date.split('-').map(Number); const n = new Date(y, mo - 1, dd + 1);
      L.push('DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + n.getFullYear() + String(n.getMonth() + 1).padStart(2, '0') + String(n.getDate()).padStart(2, '0'));
    }
    L.push('SUMMARY:' + esc(ev.title));
    if (ev.place) L.push('LOCATION:' + esc(ev.place));
    if (ev.note) L.push('DESCRIPTION:' + esc(ev.note));
    if (ev.time) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(ev.title), 'TRIGGER:-PT15M', 'END:VALARM');
    L.push('END:VEVENT', 'END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }

  // Quỹ tiết kiệm: số tháng còn lại tính cả tháng hiện tại tới hết tháng hạn; số cần để dành mỗi tháng làm tròn LÊN đến 1.000 ₫
  function fundPlan(target, saved, deadlineYM, now) {
    now = now || new Date();
    const left = Math.max(target - saved, 0);
    if (!deadlineYM) return { left, months: null, perMonth: null };
    const [y, m] = deadlineYM.split('-').map(Number);
    const months = (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth()) + 1;
    if (months <= 0) return { left, months: 0, perMonth: left > 0 ? left : 0, late: left > 0 };
    return { left, months, perMonth: left > 0 ? Math.ceil(left / months / 1000) * 1000 : 0 };
  }
  // Lần tới của một ngày hằng năm (29/2 rơi vào 28/2 ở năm không nhuận); trả về {date, days, age}
  function annualNext(d, m, birthYear, now) {
    now = now || new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const at = y => { const last = new Date(y, m, 0).getDate(); return new Date(y, m - 1, Math.min(d, last)); };
    let y = base.getFullYear(), dt = at(y);
    if (dt < base) dt = at(++y);
    return { date: dt, days: daysBetween(base, dt), age: birthYear ? y - birthYear : null };
  }

  // Nhận ra khoản mua hộ trong ghi chú: "mua hộ acb", "Mua giùm cho chị Lan", "trả dùm anh Hùng tiền taxi"
  // → { who } (who rỗng nếu không ghi tên); không phải mua hộ → null
  function buyFor(note) {
    const m = String(note || '').trim().match(/(?:^|\s)(?:mua|trả|ứng|đặt)\s+(?:hộ|giùm|dùm|giúp)(?=\s|$)\s*(.*)$/i);
    if (!m) return null;
    let who = m[1].replace(/^(cho|cho bạn|bạn)\s+/i, '').trim();
    who = who.split(/\s+(?:tiền|món|đơn|cái|ly|hộp)\b/i)[0].trim().slice(0, 40);
    return { who: who ? who.charAt(0).toUpperCase() + who.slice(1) : '' };
  }

  // Phân loại một dòng ghi nhanh: "cà phê 35k" → chi; "+2tr Hùng trả" / "nhận lương 17,8tr" → tiền vào;
  // "mua hộ acb 200k" → nợ; "họp KH 14h mai" → lịch hẹn; còn lại → việc cần làm
  const CAT_WORDS = [['an', /cà phê|cafe|coffee|ăn|cơm|phở|bún|trà|bánh|nước|bia|lẩu|quán|nhậu|sữa chua/i], ['dc', /grab|be |xanh sm|taxi|xăng|gửi xe|vé xe|sửa xe|đi lại|xe ôm/i],
    ['sieuthi', /siêu thị|winmart|co\.?op|bách hóa|king food|circle k|gs25|7-eleven|ministop/i], ['mua', /shopee|lazada|tiki|tiktok shop|mua |quần|áo|giày/i],
    ['hd', /điện|nước sinh hoạt|internet|wifi|cước|hóa đơn/i], ['nha', /tiền nhà|thuê nhà|tiền phòng/i], ['ai', /claude|chatgpt|openai|elevenlabs|gemini/i], ['dl', /du lịch|khách sạn|vé máy bay|homestay/i]];
  function quickEntry(text, now, presets) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    // số tiền: có đơn vị (k, tr, triệu, nghìn, đ) hoặc số ≥ 1.000; không lấy giờ (14h, 9:30) hay ngày (2/1)
    const re = /(^|[\s+])(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tr|triệu|nghìn|ngàn|đ|vnd|₫)?(?=$|[\s,.;])/gi;
    let m, money = null;
    while ((m = re.exec(raw))) {
      const unit = (m[3] || '').toLowerCase(), v = parseAmount(m[2] + (unit === 'triệu' ? 'tr' : unit === 'nghìn' || unit === 'ngàn' ? 'k' : unit === 'đ' || unit === 'vnd' || unit === '₫' ? '' : unit));
      if (!(v > 0)) continue;
      if (!unit && v < 1000) continue;
      money = { v, at: m.index + m[1].length, len: m[0].length - m[1].length }; break;
    }
    if (money) {
      let note = (raw.slice(0, money.at) + ' ' + raw.slice(money.at + money.len)).replace(/\s+/g, ' ').replace(/^[\s+\-:,]+|[\s:,]+$/g, '');
      const bf = buyFor(note);
      if (bf) return { type: 'debt', amt: money.v, who: bf.who, note };
      const isIn = /^\+/.test(raw) || /(^|\s)(nhận|lương|thu|được chuyển|trả lại|hoàn tiền|thưởng)(\s|$)/i.test(note);
      if (isIn) return { type: 'in', amt: money.v, cat: /lương/i.test(note) ? 'luong' : /hoàn tiền/i.test(note) ? 'hoan' : 'ck', note };
      const pre = (presets || []).find(p => note && note.toLowerCase() === String(p.t).toLowerCase());
      const cat = pre ? pre.cat : ((CAT_WORDS.find(([, r]) => r.test(' ' + note + ' ')) || ['khac'])[0]);
      return { type: 'out', amt: money.v, cat, note };
    }
    const q = parseQuick(raw, now);
    if (q.hasDate || q.time) return { type: 'event', title: q.title || raw, date: q.date, time: q.time, end: q.end, place: q.place };
    return { type: 'task', title: raw };
  }

  const Calc = { quickEntry, buyFor, fundPlan, annualNext, parseQuick, ics, parsePercent, round, floor, dec, parseAmount, fx, fxBack, cashback, dailyAllowance, annuity, flat, effectiveRate, split, daysBetween };
  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; else g.Calc = Calc;
})(this);
