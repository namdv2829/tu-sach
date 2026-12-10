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

  const Calc = { parsePercent, round, floor, dec, parseAmount, fx, fxBack, cashback, dailyAllowance, annuity, flat, effectiveRate, split, daysBetween };
  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; else g.Calc = Calc;
})(this);
