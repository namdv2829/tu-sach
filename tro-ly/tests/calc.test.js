// Chạy: node tro-ly/tests/calc.test.js — các kết quả mong đợi được tính tay độc lập.
const assert = require('assert');
const C = require('../calc.js');
let n = 0;
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); n++; };

// làm tròn
eq(C.round(1.005, 2), 1.01, '1.005 → 1.01');
eq(C.round(2.5), 3); eq(C.round(-2.5), -3); eq(C.round(1066185.4708), 1066185);
eq(C.floor(0.29 * 100), 29, 'floor 28.999… vẫn là 29');

// đọc số tiền
eq(C.parseAmount('50k'), 50000);
eq(C.parseAmount('1,5tr'), 1500000);
eq(C.parseAmount('1.5tr'), 1500000);
eq(C.parseAmount('2 tr'), 2000000);
eq(C.parseAmount('1.234.567'), 1234567);
eq(C.parseAmount('85000'), 85000);
eq(C.parseAmount('12.50'), 12.5);
eq(C.parseAmount('12,5'), 12.5);
eq(C.parseAmount('1,234.56'), 1234.56);
eq(C.parseAmount('1.234,56'), 1234.56);
eq(C.parseAmount('1,234'), 1.234, 'một dấu phẩy là thập phân (cách viết VN)');
eq(C.parseAmount('1,234,567'), 1234567);
eq(C.parseAmount('8,875'), 8.875);
eq(C.parsePercent('8,875'), 8.875); eq(C.parsePercent('2.5'), 2.5); eq(C.parsePercent('18'), 18); eq(C.parsePercent('3 %'), 3);
assert(Number.isNaN(C.parsePercent('1.2.3'))); n++;
eq(C.parseAmount('120.000đ'), 120000);
assert(Number.isNaN(C.parseAmount('abc'))); assert(Number.isNaN(C.parseAmount('1.2.3k'))); n += 2;

// quy đổi: 1.000 JPY × 166,5 = 166.500 đ; phí 2,5% = 4.162,5 → 4.163; tổng 170.663
eq(C.fx(1000, 166.5, 2.5), { base: 166500, fee: 4163, total: 170663 });
// 12,99 USD × 25.450 = 330.595,5 → 330.596
eq(C.fx(12.99, 25450, 0), { base: 330596, fee: 0, total: 330596 });
eq(C.fxBack(1000000, 166.5, 'JPY'), 6006, '1 tr ÷ 166,5 = 6006,006 → 6006 yên');
eq(C.fxBack(1000000, 25450, 'USD'), 39.29, '1 tr ÷ 25.450 = 39,2927 → 39,29');

// hoàn tiền: 20% × 600.000 = 120.000; trần 100.000 đã dùng 30.000 → còn 70.000
eq(C.cashback(600000, 20, 0, 0).value, 120000);
eq(C.cashback(600000, 20, 100000, 30000), { value: 70000, raw: 120000, capped: true, left: 0 });
eq(C.cashback(333333, 5).value, 16666, '16.666,65 làm tròn xuống');

// mỗi ngày còn được tiêu: ngày 10/12 (tháng 31 ngày) → còn 22 ngày; (4.000.000 − 1.250.000) ÷ 22 = 125.000
eq(C.dailyAllowance(4000000, 1250000, new Date(2026, 11, 10)), { daysLeft: 22, remain: 2750000, perDay: 125000 });
eq(C.dailyAllowance(2000000, 2100000, new Date(2027, 1, 28)).perDay, 0);
eq(C.dailyAllowance(1, 0, new Date(2028, 1, 1)).daysLeft, 29, 'tháng 2/2028 nhuận');

// trả góp dư nợ giảm dần: 12 tr, 12%/năm, 12 tháng → 12.000.000 × 0,01 ÷ (1 − 1,01^−12) = 1.066.185,47 → 1.066.185
const a = C.annuity(12000000, 12, 12);
eq(a.pmt, 1066185);
eq(a.rows[11].balance, 0, 'dư nợ cuối kỳ về 0');
eq(a.rows.reduce((s, r) => s + r.principal, 0), 12000000, 'tổng gốc đúng bằng khoản vay');
eq(a.rows[0].interest, 120000);
assert(Math.abs(a.totalInterest - 794226) <= 12); n++; // 12 × 1.066.185,47 − 12 tr ≈ 794.225,6 (lệch vì làm tròn từng tháng)
// lãi phẳng: lãi tháng 120.000; gốc 1.000.000 → 1.120.000/tháng, tổng lãi 1.440.000
const f = C.flat(12000000, 12, 12);
eq([f.pmt, f.totalInterest, f.rows[11].balance], [1120000, 1440000, 0]);
const f7 = C.flat(10000000, 0, 3);
eq(f7.rows.map(r => r.principal), [3333333, 3333333, 3333334], 'tháng cuối gánh phần lẻ');
// 0% lãi, phí chuyển đổi 3% trên 12 tr, 12 tháng × 1 tr: lãi thực tế ≈ 5,66%/năm (IRR tháng 0,4717%, đối chiếu bằng scipy brentq)
eq(C.effectiveRate(12000000, 360000, Array(12).fill(1000000)), 5.66);
eq(C.effectiveRate(12000000, 0, Array(12).fill(1000000)), 0);
// IRR của khoản niên kim 12%/năm không phí phải ra lại ≈ 12%
assert(Math.abs(C.effectiveRate(12000000, 0, a.rows.map(r => r.pay)) - 12) < 0.01); n++;

// chia hóa đơn: 1.000.000, phí DV 5% = 50.000, VAT 8% trên 1.050.000 = 84.000 → 1.134.000 ÷ 3 = 378.000
const s = C.split({ subtotal: 1000000, scPct: 5, taxPct: 8, taxOnSc: true, people: 3, cur: 'VND' });
eq([s.sc, s.tax, s.tip, s.total], [50000, 84000, 0, 1134000]);
eq(s.shares, [378000, 378000, 378000]);
// 100 USD, thuế 8,875%, tip 18% trên tiền món, 3 người: thuế 8,88; tip 18; tổng 126,88 → 42,30 + 42,29 + 42,29
const u = C.split({ subtotal: 100, taxPct: 8.875, tipPct: 18, people: 3, cur: 'USD' });
eq([u.tax, u.tip, u.total], [8.88, 18, 126.88]);
eq(u.shares, [42.3, 42.29, 42.29]);
eq(Math.round(u.shares.reduce((x, y) => x + y, 0) * 100), 12688, 'tổng các phần = tổng hóa đơn');
// làm tròn mỗi người lên 10.000: 1.000.000 ÷ 3 = 333.333,3 → 340.000; thu 1.020.000, dư 20.000
eq(C.split({ subtotal: 1000000, people: 3, roundTo: 10000 }).roundedUp, { each: 340000, collected: 1020000, surplus: 20000 });
// 10.000 yên chia 3 → 3334 + 3333 + 3333
eq(C.split({ subtotal: 10000, people: 3, cur: 'JPY' }).shares, [3334, 3333, 3333]);

// số ngày: 10/12/2026 → 1/3/2027 = 21 + 31 + 28 + 1 = 81
eq(C.daysBetween(new Date(2026, 11, 10), new Date(2027, 2, 1)), 81);
eq(C.daysBetween(new Date(2027, 2, 27, 23), new Date(2027, 2, 28, 1)), 1);

console.log('OK — ' + n + ' kiểm tra đều đúng');

// ---- lịch hẹn: hôm nay là thứ năm 10/12/2026 ----
const NOWQ = new Date(2026, 11, 10, 9, 0);
const q = s => C.parseQuick(s, NOWQ);
eq(q('Họp KH Gas One 14h30 mai'), { title: 'Họp KH Gas One', date: '2026-12-11', time: '14:30', end: '', place: '' });
eq(q('Gặp anh Tuấn thứ 2 9h-10h30 tại VP Q7'), { title: 'Gặp anh Tuấn', date: '2026-12-14', time: '09:00', end: '10:30', place: 'VP Q7' });
eq(q('Call đối tác 2/1 15:00'), { title: 'Call đối tác', date: '2027-01-02', time: '15:00', end: '', place: '' }, 'ngày đã qua trong năm → năm sau');
eq(q('cafe chiều 3h ngày kia'), { title: 'cafe chiều', date: '2026-12-12', time: '15:00', end: '', place: '' });
eq(q('Họp team thứ 5'), { title: 'Họp team', date: '2026-12-10', time: '', end: '', place: '' }, 'cùng thứ → hôm nay');
eq(q('Họp team thứ 5 tuần sau 8h'), { title: 'Họp team', date: '2026-12-17', time: '08:00', end: '', place: '' });
eq(q('Ăn tối 7h tối CN @ nhà hàng Hoa'), { title: 'Ăn tối', date: '2026-12-13', time: '19:00', end: '', place: 'nhà hàng Hoa' });
eq(q('Gia hạn bảo hiểm 8/12').date, '2026-12-08', 'ngày vừa qua giữ năm nay');
eq(q('Gửi báo giá 25/12/2026'), { title: 'Gửi báo giá', date: '2026-12-25', time: '', end: '', place: '' });
eq(q('Gặp chị Mai 10 giờ 15'), { title: 'Gặp chị Mai', date: '2026-12-10', time: '10:15', end: '', place: '' }, 'tên Mai viết hoa không bị hiểu là ngày mai');
eq(q('Họp 31/2').date, '2026-12-10', 'ngày không tồn tại thì bỏ qua');
eq(q('Ăn tối 7h'), { title: 'Ăn tối', date: '2026-12-10', time: '19:00', end: '', place: '' });
eq(q('Ăn tối 19h30 mai'), { title: 'Ăn tối', date: '2026-12-11', time: '19:30', end: '', place: '' });
const I = C.ics({ id: 1, date: '2026-12-11', time: '14:30', end: '', title: 'Họp, KH', place: 'VP' }, '20261210T020000Z');
assert(I.includes('DTSTART:20261211T143000') && I.includes('DTEND:20261211T153000') && I.includes('SUMMARY:Họp\\, KH') && I.includes('TRIGGER:-PT15M')); n++;
const I2 = C.ics({ id: 2, date: '2026-12-31', time: '', title: 'Cả ngày' }, '20261210T020000Z');
assert(I2.includes('DTSTART;VALUE=DATE:20261231') && I2.includes('DTEND;VALUE=DATE:20270101')); n++;
console.log('Lịch hẹn: OK — tổng ' + n + ' kiểm tra');

// ---- quỹ tiết kiệm (hôm nay 10/12/2026) ----
// 30 tr, đã có 6 tr, hạn 6/2027 → tháng 12,1,2,3,4,5,6 = 7 tháng; 24 tr ÷ 7 = 3.428.571,4 → làm tròn lên 3.429.000
eq(C.fundPlan(30e6, 6e6, '2027-06', NOWQ), { left: 24e6, months: 7, perMonth: 3429000 });
eq(C.fundPlan(30e6, 31e6, '2027-06', NOWQ).perMonth, 0);
eq(C.fundPlan(10e6, 4e6, '2026-12', NOWQ), { left: 6e6, months: 1, perMonth: 6e6 });
eq(C.fundPlan(10e6, 4e6, '2026-11', NOWQ), { left: 6e6, months: 0, perMonth: 6e6, late: true });
eq(C.fundPlan(10e6, 4e6, '', NOWQ), { left: 6e6, months: null, perMonth: null });
// ---- ngày hằng năm ----
let an = C.annualNext(12, 12, 1967, NOWQ); eq([an.days, an.age], [2, 59]);
an = C.annualNext(10, 12, null, NOWQ); eq(an.days, 0, 'hôm nay');
an = C.annualNext(5, 12, 1990, NOWQ); eq([C.daysBetween(NOWQ, an.date), an.age, an.date.getFullYear()], [360, 37, 2027]);
an = C.annualNext(29, 2, 2000, NOWQ); eq([an.date.getMonth(), an.date.getDate()], [1, 28], '29/2 → 28/2/2027');
an = C.annualNext(29, 2, null, new Date(2027, 2, 1)); eq([an.date.getFullYear(), an.date.getDate()], [2028, 29], '2028 nhuận');
console.log('Quỹ & ngày hằng năm: OK — tổng ' + n + ' kiểm tra');

// ---- nhận ra mua hộ ----
eq(C.buyFor('mua hộ acb'), { who: 'Acb' });
eq(C.buyFor('Mua giùm cho chị Lan'), { who: 'Chị Lan' });
eq(C.buyFor('mua dùm'), { who: '' });
eq(C.buyFor('Shopee mua hộ Hùng'), { who: 'Hùng' });
eq(C.buyFor('trả hộ anh Tuấn tiền taxi'), { who: 'Anh Tuấn' });
eq(C.buyFor('đặt giúp em Mai'), { who: 'Em Mai' });
eq(C.buyFor('Cà phê'), null);
eq(C.buyFor('mua hộp sữa'), null, '"hộp" không phải "hộ"');
eq(C.buyFor('thợ mua'), null);
console.log('Mua hộ: OK — tổng ' + n + ' kiểm tra');

// ---- ghi nhanh từ widget ----
const Q = s => C.quickEntry(s, NOWQ, [{ t: 'Gửi xe', amt: 5000, cat: 'dc' }]);
eq(Q('cà phê 35k'), { type: 'out', amt: 35000, cat: 'an', note: 'cà phê' });
eq(Q('35k cà phê'), { type: 'out', amt: 35000, cat: 'an', note: 'cà phê' });
eq(Q('Grab 74.000'), { type: 'out', amt: 74000, cat: 'dc', note: 'Grab' });
eq(Q('Shopee 1,2tr'), { type: 'out', amt: 1200000, cat: 'mua', note: 'Shopee' });
eq(Q('gửi xe 5000'), { type: 'out', amt: 5000, cat: 'dc', note: 'gửi xe' });
eq(Q('winmart 186.500đ'), { type: 'out', amt: 186500, cat: 'sieuthi', note: 'winmart' });
eq(Q('tiền điện 600k'), { type: 'out', amt: 600000, cat: 'hd', note: 'tiền điện' });
eq(Q('quà sinh nhật 500k'), { type: 'out', amt: 500000, cat: 'khac', note: 'quà sinh nhật' });
eq(Q('+2tr Hùng trả'), { type: 'in', amt: 2000000, cat: 'ck', note: 'Hùng trả' });
eq(Q('nhận lương 17,8tr'), { type: 'in', amt: 17800000, cat: 'luong', note: 'nhận lương' });
eq(Q('mua hộ acb 200k'), { type: 'debt', amt: 200000, who: 'Acb', note: 'mua hộ acb' });
eq(Q('Họp KH Gas One 14h30 mai'), { type: 'event', title: 'Họp KH Gas One', date: '2026-12-11', time: '14:30', end: '', place: '' });
eq(Q('họp team 9h'), { type: 'event', title: 'họp team', date: '2026-12-10', time: '09:00', end: '', place: '' }, '14h/9h không bị hiểu là tiền');
eq(Q('Sinh nhật mẹ 12/12'), { type: 'event', title: 'Sinh nhật mẹ', date: '2026-12-12', time: '', end: '', place: '' }, '12/12 không bị hiểu là tiền');
eq(Q('Gọi lại cho anh Tuấn'), { type: 'task', title: 'Gọi lại cho anh Tuấn' });
eq(Q('mua 2 hộp sữa'), { type: 'task', title: 'mua 2 hộp sữa' }, 'số nhỏ không đơn vị không phải tiền');
eq(Q(''), null);
console.log('Ghi nhanh: OK — tổng ' + n + ' kiểm tra');
