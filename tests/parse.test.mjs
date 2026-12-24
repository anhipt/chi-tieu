// Chạy: node tests/parse.test.mjs
import { parseQuick, parseReceipt, parseAgribankSms, moneyFrom, formatShort } from '../js/parse.js';
import { toLunar } from '../js/lunar.js';
import { parseQuery, runQuery, isQuestion } from '../js/query.js';
import { matchRule } from '../js/parse.js';
import { quickPicks, weekSummary, findDup } from '../js/smart.js';
import { DEFAULT_CATEGORIES } from '../js/categories.js';
import { parseTransfer, accrueInterest, recurringDue, firstRecurringMonth, balanceOf, parseBalanceScreen, matchWallet, parseSaving, goalSaved, parseDebt, debtLeft, debtFlow, runningBalances, parseBankNotice, isNotice, walletFromText, parseNewLoan, parseSplit, splitEqual, findLentDebt } from '../js/money.js';

let fail = 0, pass = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('✗', name, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want));
};
const NOW = '2026-12-16T10:30:00';

// --- Âm lịch (đối chiếu ảnh mẫu: 15/12/2026 = 7/11, 9/12/2026 = 1/11) ---
eq('lunar 15/12/2026', [toLunar(15, 12, 2026).day, toLunar(15, 12, 2026).month], [7, 11]);
eq('lunar 9/12/2026', [toLunar(9, 12, 2026).day, toLunar(9, 12, 2026).month], [1, 11]);
eq('lunar 30/11/2026', [toLunar(30, 11, 2026).day, toLunar(30, 11, 2026).month], [22, 10]);
eq('tet 2027 = 6/2/2027', [toLunar(6, 2, 2027).day, toLunar(6, 2, 2027).month], [1, 1]);
eq('tet 2026 = 17/2/2026', [toLunar(17, 2, 2026).day, toLunar(17, 2, 2026).month], [1, 1]);

// --- Số tiền ---
const q = (s) => parseQuick(s, { now: NOW });
eq('50 ăn trưa', [q('50 ăn trưa').amount, q('50 ăn trưa').note, q('50 ăn trưa').categoryId], [50000, 'Ăn trưa', 'an-uong']);
eq('50k cafe', [q('50k cafe').amount, q('50k cafe').categoryId], [50000, 'an-uong']);
eq('1tr2 tiền nhà', [q('1tr2 tiền nhà').amount, q('1tr2 tiền nhà').categoryId], [1200000, 'nha-o']);
eq('1,5tr', q('1,5tr mua giày').amount, 1500000);
eq('1.5 triệu', q('đổ xăng 1.5 triệu').amount, 1500000);
eq('2 triệu', q('2 triệu gửi mẹ').amount, 2000000);
eq('1tr250', q('1tr250 học phí').amount, 1250000);
eq('120.000', q('120.000 đi chợ').amount, 120000);
eq('35000 trà sữa', [q('35000 trà sữa').amount, q('35000 trà sữa').categoryId], [35000, 'an-uong']);
eq('200 nghìn', q('xăng 200 nghìn').amount, 200000);
eq('ăn 2 tô phở 60k', [q('ăn 2 tô phở 60k').amount, q('ăn 2 tô phở 60k').note], [60000, 'Ăn 2 tô phở']);
eq('+5tr lương', [q('+5tr lương').amount, q('+5tr lương').type, q('+5tr lương').categoryId], [5000000, 'income', 'luong']);
eq('lương 15tr', [q('lương 15tr').type, q('lương 15tr').categoryId], ['income', 'luong']);
eq('hôm qua', q('hôm qua 30 cà phê').date.slice(0, 10), '2026-12-15');
eq('ngày 3/12', [q('3/12 80k grab').date.slice(0, 10), q('3/12 80k grab').amount, q('3/12 80k grab').categoryId], ['2026-12-03', 80000, 'di-lai']);
eq('50 đi chợ (đ không phải đơn vị)', [q('50 đi chợ').amount, q('50 đi chợ').categoryId], [50000, 'di-cho']);
eq('300 tiền điện', q('300 tiền điện').categoryId, 'hoa-don');
eq('moneyFrom 1tr', moneyFrom('1', 'tr', ''), 1000000);
eq('formatShort', [formatShort(863000), formatShort(1130000), formatShort(25180000), formatShort(5000000)], ['863k', '1,13tr', '25,18tr', '5tr']);

// --- Biên lai Agribank (chữ đọc từ ảnh, nhãn và giá trị xen kẽ) ---
const agri1 = `14:26
Agribank E-Mobile Banking
Giao dịch thành công
-500,000 VND
Ngày giao dịch
16/12/2026 14:25:41
Tài khoản nguồn
5300205123456
Tên người hưởng
NGUYEN VAN BINH
Tài khoản hưởng
0071000123456
Ngân hàng hưởng
Vietcombank
Nội dung
LE DIEP AN chuyen tien
Phí giao dịch
0 VND
Mã giao dịch
FT26350123456789`;
const a1 = parseReceipt(agri1, { now: NOW });
eq('agri1', [a1.amount, a1.type, a1.wallet, a1.party, a1.partyAccount, a1.partyBank, a1.content, a1.date, a1.txRef, a1.categoryId],
  [500000, 'expense', 'agribank', 'NGUYEN VAN BINH', '0071000123456', 'Vietcombank', 'LE DIEP AN chuyen tien', '2026-12-16T14:25', 'FT26350123456789', null]);

// --- Agribank Plus, nhãn và giá trị cùng dòng, OCR rớt dấu ---
const agri2 = `Chuyen tien thanh cong
So tien: 1.250.000 VND
Nguoi nhan: CONG TY CP TM BACH HOA XANH
So tai khoan: 9021234567
Ngan hang: VPBank
Noi dung chuyen tien: HP7U12
Thoi gian giao dich: 15/12/2026 17:35:02
So tham chieu: 2026121500012345
Agribank`;
const a2 = parseReceipt(agri2, { now: NOW });
eq('agri2', [a2.amount, a2.wallet, a2.party, a2.partyBank, a2.content, a2.date, a2.categoryId],
  [1250000, 'agribank', 'CONG TY CP TM BACH HOA XANH', 'VPBank', 'HP7U12', '2026-12-15T17:35', 'di-cho']);

// --- OCR đọc theo cột: hết nhãn rồi mới tới giá trị ---
const agri3 = `Agribank
Chuyển tiền thành công
Số tiền
Người hưởng
Số tài khoản
Ngân hàng
Nội dung
Thời gian
200,000 VND
TRAN THI MAI
1903456789012
Techcombank
tra tien an
16/12/2026 09:12`;
const a3 = parseReceipt(agri3, { now: NOW });
eq('agri3 columns', [a3.amount, a3.party, a3.partyAccount, a3.partyBank, a3.content, a3.date],
  [200000, 'TRAN THI MAI', '1903456789012', 'Techcombank', 'tra tien an', '2026-12-16T09:12']);

// --- MoMo chuyển tiền cho người khác ---
const momo1 = `9:41
Chuyển tiền thành công
-50.000đ
Người nhận
NGUYEN THI HOA
Số điện thoại
090****321
Thời gian
09:40 - 16/12/2026
Mã giao dịch
41234567890
Tài khoản/thẻ nguồn
Ví MoMo
Tổng phí
Miễn phí
Lời nhắn
tien ca phe
Chia sẻ biên nhận`;
const m1 = parseReceipt(momo1, { now: NOW });
eq('momo1', [m1.amount, m1.type, m1.wallet, m1.party, m1.partyAccount, m1.content, m1.date, m1.txRef, m1.categoryId],
  [50000, 'expense', 'momo', 'NGUYEN THI HOA', '090****321', 'tien ca phe', '2026-12-16T09:40', '41234567890', 'an-uong']);

// --- MoMo thanh toán hoá đơn ---
const momo2 = `Thanh toán thành công
385.600đ
Dịch vụ
Thanh toán hóa đơn điện
Nhà cung cấp
EVN Miền Nam
Mã khách hàng
PB0123456789
Thời gian
08:05 - 12/12/2026
Mã giao dịch
40987654321
Nguồn tiền
Ví MoMo`;
const m2 = parseReceipt(momo2, { now: NOW });
eq('momo2', [m2.amount, m2.wallet, m2.party, m2.date, m2.categoryId],
  [385600, 'momo', 'EVN Miền Nam', '2026-12-12T08:05', 'hoa-don']);

// --- MoMo chuyển sang tài khoản Agribank: ví nguồn vẫn là MoMo ---
const momo3 = `Chuyển tiền thành công
-300.000đ
Tên người nhận
LE VAN TUAN
Ngân hàng nhận
Agribank
Số tài khoản
5300205999999
Thời gian
21:15 - 14/12/2026
Tài khoản/thẻ nguồn
Ví MoMo
Mã giao dịch
41111111111`;
const m3 = parseReceipt(momo3, { now: NOW });
eq('momo3 wallet', [m3.amount, m3.wallet, m3.party, m3.partyBank], [300000, 'momo', 'LE VAN TUAN', 'Agribank']);

// --- Nhận tiền ---
const momo4 = `Nhận tiền thành công
+2.000.000đ
Người chuyển
PHAM QUOC DUNG
Thời gian
10:01 - 16/12/2026
Lời nhắn
tra tien hom truoc
Ví MoMo`;
const m4 = parseReceipt(momo4, { now: NOW });
eq('momo4 income', [m4.amount, m4.type, m4.party, m4.wallet], [2000000, 'income', 'PHAM QUOC DUNG', 'momo']);

// --- Luật đã học: lần sau người nhận này tự vào danh mục ---
const m5 = parseReceipt(momo1, { now: NOW, rules: { 'nguyen thi hoa': 'gia-dinh' } });
eq('learned rule', m5.categoryId, 'gia-dinh');

const ocrAgri = parseReceipt('14:26 5G 80%\nAgribank E-Mobile Banking\nGiao dịch thành công\n-500,000 VND\nNgày giao dịch 16/12/2026 14:25:41\nTên người hưởng NGUYEN VAN BINH\nSố tiền:200.000đ', { now: NOW });
eq('same-line time', [ocrAgri.date, ocrAgri.party], ['2026-12-16T14:25', 'NGUYEN VAN BINH']);
eq('nói cộng', [q('cộng 15 triệu lương').amount, q('cộng 15 triệu lương').type, q('cộng 15 triệu lương').note], [15000000, 'income', 'Lương']);
eq('nói trừ', [q('trừ 50 nghìn ăn sáng').amount, q('trừ 50 nghìn ăn sáng').type], [50000, 'expense']);
eq('1 triệu 2', [q('1 triệu 2 tiền nhà').amount, q('1 triệu 2 tiền nhà').note], [1200000, 'Tiền nhà']);
eq('2 triệu 2 lần', q('2 triệu cho 2 người').amount, 2000000);
eq('dictation 120.000 đồng', q('120.000 đồng đi chợ').amount, 120000);
// --- Số đọc bằng chữ (micro / Siri) ---
eq('năm mươi nghìn', [q('năm mươi nghìn ăn trưa').amount, q('năm mươi nghìn ăn trưa').note, q('năm mươi nghìn ăn trưa').categoryId], [50000, 'Ăn trưa', 'an-uong']);
eq('một trăm hai mươi nghìn', q('một trăm hai mươi nghìn đi chợ').amount, 120000);
eq('một triệu hai', [q('một triệu hai tiền nhà').amount, q('một triệu hai tiền nhà').note], [1200000, 'Tiền nhà']);
eq('ba triệu rưỡi', q('ba triệu rưỡi mua giày').amount, 3500000);
eq('hai trăm rưỡi', q('hai trăm rưỡi đổ xăng').amount, 250000);
eq('năm mươi lăm', q('năm mươi lăm nghìn cà phê').amount, 55000);
eq('năm chục', q('năm chục gửi xe').amount, 50000);
eq('hai ly giữ nguyên', [q('hai ly trà sữa 60k').amount, q('hai ly trà sữa 60k').note], [60000, 'Hai ly trà sữa']);
eq('năm nay giữ nguyên', q('học phí năm nay 5 triệu').note, 'Học phí năm nay');
eq('cộng mười lăm triệu', [q('cộng mười lăm triệu lương').amount, q('cộng mười lăm triệu lương').type], [15000000, 'income']);
eq('dấu chấm cuối câu', q('50 ăn trưa.').note, 'Ăn trưa');
const sms = parseAgribankSms('Agribank: 16/12/2026 14:25 Tai khoan 5300205123456: -500,000VND. SD: 1,234,567VND. ND: tien dien thang 12', { now: NOW });
eq('sms', [sms.amount, sms.type, sms.date, sms.categoryId], [500000, 'expense', '2026-12-16T14:25', 'hoa-don']);

import { readFileSync } from 'node:fs';
const here = (f) => new URL(f, import.meta.url);
for (const f of ['parse.js', 'categories.js', 'numwords.js']) {
  eq('worker copy ' + f, readFileSync(here('../worker/src/' + f), 'utf8') === readFileSync(here('../js/' + f), 'utf8'), true);
}

// --- Chuyển ví, lãi, định kỳ, quét số dư (bản 1.6) ---
const WL = [{ id: 'tien-mat', name: 'Tiền mặt' }, { id: 'agribank', name: 'Agribank' }, { id: 'momo', name: 'MoMo' }, { id: 'ttt', name: 'Túi Thần Tài', rate: 4.5 }];
const tr = (s) => { const r = parseTransfer(s, WL, { lastWallet: 'agribank', now: NOW }); return r && [r.amount, r.from, r.to]; };
eq('chuyển momo sang TTT', tr('chuyển 2tr từ momo sang túi thần tài'), [2000000, 'momo', 'ttt']);
eq('nạp vào TTT', tr('nạp 2 triệu vào túi thần tài'), [2000000, 'momo', 'ttt']);
eq('rút từ TTT', tr('rút 1tr từ túi thần tài'), [1000000, 'ttt', 'momo']);
eq('rút ATM agribank', tr('rút 2tr từ agribank'), [2000000, 'agribank', 'tien-mat']);
eq('chuyển cho mẹ không phải chuyển ví', tr('chuyển 500k cho mẹ qua momo'), null);
eq('nạp điện thoại không phải chuyển ví', tr('nạp điện thoại 100k momo'), null);
eq('50 ăn trưa không phải chuyển ví', tr('50 ăn trưa'), null);
const wI = { id: 'ttt', opening: 10000000, rate: 3.65, accruedTo: '2026-12-14' };
const acc = accrueInterest(wI, [{ id: 'x', type: 'transfer', walletId: 'momo', toWalletId: 'ttt', amount: 1000000, date: '2026-12-16T09:00' }], '2026-12-17');
eq('lãi 2 ngày, cộng dồn', acc.txs.map((t) => [t.date, t.amount]), [['2026-12-16T06:00', 1000], ['2026-12-17T06:00', 1100]]);
eq('lãi tính tới hôm qua', acc.accruedTo, '2026-12-16');
eq('chuyển ví: số dư 2 đầu', [balanceOf({ id: 'momo', opening: 5000 }, [{ type: 'transfer', walletId: 'momo', toWalletId: 'ttt', amount: 3000, date: '2026-12-16T09:00' }]), balanceOf({ id: 'ttt', opening: 0 }, [{ type: 'transfer', walletId: 'momo', toWalletId: 'ttt', amount: 3000, date: '2026-12-16T09:00' }])], [2000, 3000]);
eq('định kỳ: tháng đầu', [firstRecurringMonth(1, new Date(2026, 11, 17)), firstRecurringMonth(20, new Date(2026, 11, 17))], ['2027-01', '2026-12']);
const due = recurringDue({ id: 'a', type: 'expense', amount: 11000, day: 31, nextMonth: '2026-11' }, new Date(2027, 1, 28));
eq('định kỳ: bù tháng, ngày cuối tháng', [due.txs.map((t) => t.date.slice(0, 10)), due.nextMonth], [['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28'], '2027-03']);
const MOMO_SCREEN = 'Trung Tâm Tài Chính\nTài sản Phải trả\nTổng tài sản hôm nay\n321.500đ ©\nSo với 01/01/2026 ~ 17đ Thu gọn\nTúi Thần Tài 200.150đ >\nT 17đ\nAgribank © 80.000đ >\nVí MoMo 40.600đ >\nCác tài sản còn lại 750đ >\nMỗi ngày, Bạn có cơ hội\nKhoản dự phòng\nVí Trả Sau Vay Nhanh\n10.000.000đ 50.000.000đ';
eq('ảnh MoMo: 4 dòng, bỏ tổng và hạn mức', parseBalanceScreen(MOMO_SCREEN).map((r) => [r.label, r.amount, matchWallet(r.label, WL)]), [['Túi Thần Tài', 200150, 'ttt'], ['Agribank', 80000, 'agribank'], ['Ví MoMo', 40600, 'momo'], ['Các tài sản còn lại', 750, null]]);
eq('ảnh MoMo theo cột', parseBalanceScreen('Tài sản\nTúi Thần Tài\nAgribank\n200.150đ\n↑ 17đ\n80.000đ').map((r) => [r.label, r.amount]), [['Túi Thần Tài', 200150], ['Agribank', 80000]]);
eq('ảnh Agribank: số dư khả dụng, bỏ số TK và giao dịch', parseBalanceScreen('Agribank E-Mobile Banking\nTài khoản thanh toán\n4600205123456\nSố dư khả dụng\n12.345.678 VND\nLịch sử giao dịch\n16/12/2026 -50.000 VND\nCHUYEN TIEN 200.000 VND').map((r) => [r.label, r.amount]), [['Agribank', 12345678]]);
eq('ảnh VCB: bỏ hạn mức thẻ', parseBalanceScreen('VCB Digibank\nTài khoản nguồn 1012345678\nSố dư: 5,432,100 VND\nHạn mức thẻ tín dụng 30,000,000 VND').map((r) => [r.label, r.amount]), [['Vietcombank', 5432100]]);
eq('số dư đang ẩn', parseBalanceScreen('ZaloPay\nSố dư ví\n******'), []);

eq('ảnh MoMo thật (chữ OCR đã lưu)', parseBalanceScreen(readFileSync(here('./momo-tttc.ocr.txt'), 'utf8')).map((r) => [r.amount, matchWallet(r.label, WL)]), [[200150, 'ttt'], [80000, 'agribank'], [40600, 'momo'], [750, null]]);
// --- Quỹ tiết kiệm (bản 1.7) ---
const GL = [{ id: 'g1', name: 'IELTS', saved: 300000 }, { id: 'g2', name: 'Ống heo' }];
const sv = (s) => { const r = parseSaving(s, GL, WL, { lastWallet: 'agribank', now: NOW }); return r && [r.amount, r.goalId, r.walletId, r.dir]; };
eq('bỏ vào quỹ từ momo', sv('bỏ 500k vào quỹ ielts từ momo'), [500000, 'g1', 'momo', 'in']);
eq('rút quỹ về tiền mặt', sv('rút 1tr quỹ ielts về tiền mặt'), [1000000, 'g1', 'tien-mat', 'out']);
eq('gửi ống heo, ví mặc định', sv('gửi 200k ống heo'), [200000, 'g2', 'agribank', 'in']);
eq('không phải quỹ', [sv('50 ăn trưa'), sv('chuyển 2tr từ momo sang agribank')], [null, null]);
eq('quỹ cũ giữ số đã có, cộng trừ theo lần bỏ/rút', goalSaved(GL[0], [{ type: 'saving', goalId: 'g1', dir: 'in', amount: 500000 }, { type: 'saving', goalId: 'g1', dir: 'out', amount: 100000 }]), 700000);
eq('bỏ vào quỹ trừ ví', balanceOf({ id: 'momo', opening: 1000000 }, [{ type: 'saving', walletId: 'momo', goalId: 'g1', dir: 'in', amount: 300000, date: '2026-12-17T10:00' }, { type: 'saving', walletId: 'momo', goalId: 'g1', dir: 'out', amount: 100000, date: '2026-12-17T11:00' }]), 800000);
// --- Bản 2.1: tự nhớ danh mục, ghi một chạm, tóm tắt tuần, khoản trùng ---
const RL = { 'ca phe': 'cafe', 'nguyen van a': 'gia-dinh', 'xang': 'di-lai' };
eq('nhớ cụm nằm trong câu', matchRule('Cà phê sáng với Nam', RL), 'cafe');
eq('không khớp nửa chữ', matchRule('cà phêđen', { 'ca phe den da': 'cafe' }), null);
eq('khớp nguyên câu', matchRule('NGUYEN VAN A', RL), 'gia-dinh');
eq('quy tắc sai loại thu/chi thì bỏ', matchRule('xăng', { xang: 'luong' }, 'expense', DEFAULT_CATEGORIES), null);
eq('parseQuick dùng quy tắc đã nhớ', parseQuick('25k cà phê sáng', { now: NOW, rules: { 'ca phe sang': 'an-uong' } }).categoryId, 'an-uong');
const mk = (day, h, amount, cat, note, w = 'momo') => ({ id: Math.random().toString(36), type: 'expense', amount, categoryId: cat, walletId: w, note, date: `2026-12-${String(day).padStart(2, '0')}T${String(h).padStart(2, '0')}:10` });
const QT = [mk(10, 8, 25000, 'an-uong', 'Cà phê'), mk(11, 8, 25000, 'an-uong', 'cà phê'), mk(12, 7, 25000, 'an-uong', 'Cà phê'), mk(13, 8, 25000, 'an-uong', 'Cà phê'),
  mk(9, 18, 70000, 'di-lai', 'Xăng', 'tien-mat'), mk(12, 18, 70000, 'di-lai', 'Xăng', 'tien-mat'), mk(15, 19, 70000, 'di-lai', 'Xăng', 'tien-mat'), mk(14, 12, 50000, 'an-uong', 'Cơm trưa')];
eq('một chạm: sáng ra cà phê trước', quickPicks(QT, new Date(2026, 11, 16, 8, 0)).map((g) => [g.note, g.amount, g.count]), [['Cà phê', 25000, 4], ['Xăng', 70000, 3]]);
eq('một chạm: chiều ra xăng trước', quickPicks(QT, new Date(2026, 11, 16, 18, 30)).map((g) => g.note), ['Xăng', 'Cà phê']);
eq('một chạm: vừa ghi thì ẩn', quickPicks([...QT, mk(16, 7, 25000, 'an-uong', 'Cà phê')], new Date(2026, 11, 16, 8, 0)).map((g) => g.note), ['Xăng']);
eq('một chạm: bỏ khoản app tự tạo', quickPicks([1, 2, 3].map((d) => ({ ...mk(d + 10, 8, 11000, 'phi', ''), id: 'dk-r1-2026-1' + d })), new Date(2026, 11, 16, 8)), []);
const WT = [mk(14, 9, 100000, 'an-uong', ''), mk(19, 9, 300000, 'mua-sam', ''), mk(20, 9, 50000, 'an-uong', ''), mk(8, 9, 200000, 'an-uong', ''), mk(5, 9, 999000, 'an-uong', '')];
eq('tuần: chủ nhật tóm tắt tuần này', (({ label, start, end, total, prevTotal, top }) => [label, start, end, total, prevTotal, top.categoryId])(weekSummary(WT, new Date(2026, 11, 20, 20))), ['Tuần này', '2026-12-14', '2026-12-21', 450000, 200000, 'mua-sam']);
eq('tuần: thứ 2 tóm tắt tuần trước', (({ label, start, total }) => [label, start, total])(weekSummary(WT, new Date(2026, 11, 21, 8))), ['Tuần trước', '2026-12-14', 450000]);
eq('tuần: giữa tuần không hiện', weekSummary(WT, new Date(2026, 11, 17)), null);
eq('trùng theo mã giao dịch', !!findDup({ type: 'expense', amount: 5, txRef: 'FT123', date: '2026-12-01T10:00' }, [{ type: 'expense', amount: 9, txRef: 'FT123', date: '2026-11-01T10:00' }]), true);
eq('trùng theo số tiền và giờ lệch 2 phút', !!findDup({ type: 'expense', amount: 50000, date: '2026-12-01T10:00' }, [{ type: 'expense', amount: 50000, date: '2026-12-01T10:02' }]), true);
eq('khác giờ nhiều thì không trùng', !!findDup({ type: 'expense', amount: 50000, date: '2026-12-01T10:00' }, [{ type: 'expense', amount: 50000, date: '2026-12-01T12:00' }]), false);
// --- Bản 2.2: khoản nợ ---
const DL = [{ id: 'd1', name: 'Anh Tuấn', dir: 'owe', base: 2000000 }, { id: 'd2', name: 'Lan', dir: 'lent', base: 500000 }, { id: 'd3', name: 'Thẻ tín dụng', dir: 'owe', base: 5000000 }];
const dv = (s) => { const r = parseDebt(s, DL, WL, { lastWallet: 'tien-mat', now: NOW }); return r && [r.amount, r.debtId, r.walletId, r.dir, r.flow]; };
eq('trả nợ anh Tuấn từ momo', dv('trả nợ anh Tuấn 500k từ momo'), [500000, 'd1', 'momo', 'pay', 'out']);
eq('trả Tuấn, ví mặc định', dv('trả Tuấn 300k'), [300000, 'd1', 'tien-mat', 'pay', 'out']);
eq('người nợ mình trả vào agribank', dv('Lan trả 200k vào agribank'), [200000, 'd2', 'agribank', 'pay', 'in']);
eq('vay thêm cộng ví', dv('vay thêm Tuấn 1tr'), [1000000, 'd1', 'tien-mat', 'add', 'in']);
eq('cho vay thêm trừ ví', dv('cho Lan vay thêm 100k'), [100000, 'd2', 'tien-mat', 'add', 'out']);
eq('trả nợ thẻ tín dụng', dv('trả nợ thẻ tín dụng 2tr từ agribank'), [2000000, 'd3', 'agribank', 'pay', 'out']);
eq('không phải nợ', [dv('50 ăn trưa'), dv('trả tiền điện 300k'), dv('Tuấn 50k')], [null, null, null]);
const DT = [{ type: 'debt', debtId: 'd1', dir: 'pay', flow: 'out', amount: 500000, walletId: 'momo', date: '2026-12-18T10:00' }, { type: 'debt', debtId: 'd1', dir: 'add', flow: 'in', amount: 200000, walletId: 'momo', date: '2026-12-18T11:00' }];
eq('còn nợ = gốc − trả + vay thêm', debtLeft(DL[0], DT), 1700000);
eq('trả nợ trừ ví, vay thêm cộng ví', balanceOf({ id: 'momo', opening: 1000000 }, DT), 700000);
eq('chiều tiền theo loại nợ', [debtFlow('owe', 'pay'), debtFlow('owe', 'add'), debtFlow('lent', 'pay'), debtFlow('lent', 'add')], ['out', 'in', 'in', 'out']);
// --- Bản 2.3: số dư trước/sau ---
const RB = runningBalances([{ id: 'tm', opening: 0 }, { id: 'mm', opening: 1000 }], [
  { id: 'b', type: 'income', walletId: 'tm', amount: 35000, date: '2026-12-18T22:00' },
  { id: 'a', type: 'income', walletId: 'tm', amount: 24000, date: '2026-12-18T21:58' },
  { id: 'c', type: 'transfer', walletId: 'mm', toWalletId: 'tm', amount: 500, date: '2026-12-18T23:00' },
  { id: 'd', type: 'expense', walletId: 'tm', amount: 9000, date: '2026-12-17T08:00' }]);
eq('số dư trước/sau theo thời gian, khoản cũ ghi sau vẫn đúng chỗ', [RB.get('d'), RB.get('a'), RB.get('b')].map((r) => [r[0].before, r[0].after]), [[0, -9000], [-9000, 15000], [15000, 50000]]);
eq('chuyển ví có số dư cả hai ví', RB.get('c').map((r) => [r.walletId, r.before, r.after]), [['mm', 1000, 500], ['tm', 50000, 50500]]);

// Bản 2.7: thông báo Agribank, MoMo
const BN = (t) => { const r = parseBankNotice(t, { now: '2026-12-19T10:00' }); return r && (r.ok ? [r.app.toLowerCase(), r.dir, r.amount, r.balance, r.content, r.party, !!r.ttt] : [r.app.toLowerCase(), r.skip]); };
eq('TB Agribank dạng SMS', BN('TB Agribank: Agribank: 16/12/2026 14:25 Tai khoan 5300205123456: -500,000VND. SD: 1,234,567VND. ND: chuyen tien MOMO'), ['agribank', 'out', 500000, 1234567, 'chuyen tien MOMO', '', false]);
eq('TB Agribank có dấu, Số dư, Nội dung', BN('TB Agribank: Biến động số dư TK 5300xxx456: +2.000.000 VND lúc 09:10 19/12/2026. Số dư: 3.250.000 VND. Nội dung: luong thang 12'), ['agribank', 'in', 2000000, 3250000, 'luong thang 12', '', false]);
eq('TB MoMo nhận tiền', BN('TB MoMo: Bạn vừa nhận được 50.000đ từ NGUYEN VAN A. Lời nhắn: tra tien com'), ['momo', 'in', 50000, null, 'tra tien com', 'NGUYEN VAN A', false]);
eq('TB MoMo thanh toán', BN('TB MoMo: Thanh toán thành công 35.000đ cho Highlands Coffee'), ['momo', 'out', 35000, null, '', 'Highlands Coffee', false]);
eq('TB MoMo nạp vào ví', BN('TB MoMo: Nạp tiền thành công 500.000đ vào ví từ Agribank'), ['momo', 'in', 500000, null, '', 'Agribank', false]);
eq('TB MoMo nạp Túi Thần Tài', BN('TB MoMo: Bạn đã nạp 200.000đ vào Túi Thần Tài'), ['momo', 'out', 200000, null, '', '', true]);
eq('TB quảng cáo bỏ qua', BN('TB MoMo: Ưu đãi 50% hôm nay, mở MoMo ngay'), ['momo', 'noamount']);
eq('TB OTP không giữ chữ', BN('TB Agribank: Ma OTP cua quy khach la 123456'), ['agribank', 'otp']);
eq('câu Siri thường không phải thông báo', [isNotice('50k ăn trưa'), isNotice('tb momo: x')], [false, true]);

// Bản 2.8: "nạp tiền điện thoại ... từ túi thần tài" là khoản chi từ Túi Thần Tài, không phải nạp vào Túi Thần Tài
const W8 = [{ id: 'tien-mat', name: 'Tiền mặt' }, { id: 'agribank', name: 'Agribank' }, { id: 'momo', name: 'MoMo' }, { id: 'ttt', name: 'Túi Thần Tài', rate: 4.5 }];
const S8 = 'nạp tiền điện thoại 100k cho thằng cháu từ túi thần tài';
eq('nạp điện thoại không phải chuyển ví', parseTransfer(S8, W8, { lastWallet: 'momo' }), null);
eq('nạp điện thoại lấy ví từ câu', walletFromText(S8, W8), { walletId: 'ttt', text: 'nạp tiền điện thoại 100k cho thằng cháu' });
eq('nạp điện thoại là chi 100k hoá đơn', (({ amount, type, categoryId }) => ({ amount, type, categoryId }))(parseQuick(walletFromText(S8, W8).text, { now: NOW })), { amount: 100000, type: 'expense', categoryId: 'hoa-don' });
eq('nạp vào túi thần tài vẫn là chuyển ví', parseTransfer('nạp 2tr vào túi thần tài', W8, { lastWallet: 'momo' }).to, 'ttt');
eq('chi bằng momo', walletFromText('50k ăn trưa bằng momo', W8), { walletId: 'momo', text: '50k ăn trưa' });
eq('câu không nhắc ví', walletFromText('cafe 30k', W8), null);

// Bản 2.9: cho mượn, mượn mới bằng câu gõ
const NL = (x) => { const r = parseNewLoan(x, W8, { lastWallet: 'momo', now: NOW }); return r && [r.dir, r.name, r.amount, r.walletId, r.note]; };
eq('cho thằng boi mượn từ túi thần tài', NL('cho thằng boi mượn 100k tiền điện thoại từ túi thần tài'), ['lent', 'Boi', 100000, 'ttt', 'Tiền điện thoại']);
eq('Tuấn mượn tao bằng momo', NL('tuấn mượn tao 200k bằng momo'), ['lent', 'Tuấn', 200000, 'momo', '']);
eq('mượn anh Tuấn vào momo', NL('mượn anh Tuấn 500k vào momo'), ['owe', 'Anh Tuấn', 500000, 'momo', '']);
eq('vay của chị Lan', NL('vay của chị Lan 2tr'), ['owe', 'Chị Lan', 2000000, 'momo', '']);
eq('câu chi thường không phải cho mượn', [NL('50k ăn trưa'), NL('cho mẹ 200k'), NL(S8)], [null, null, null]);

// Bản 3.0: hỏi sổ
const QN = new Date('2026-12-21T21:00:00');
const QW = W8, QD = [{ id: 'd1', name: 'Boi', dir: 'lent', base: 0 }];
const PQ = (x) => { const q = parseQuery(x, { cats: DEFAULT_CATEGORIES, wallets: QW, debts: QD, now: QN }); return [q.from, q.to, q.type, q.walletId, q.catIds.join(','), q.keyword, q.min, q.debtId]; };
eq('hỏi ăn uống tháng này', PQ('ăn uống tháng này bao nhiêu'), ['2026-12-01', '2026-12-31', 'expense', null, 'an-uong', '', null, null]);
eq('hỏi cà phê tuần trước', PQ('cà phê tuần trước'), ['2026-12-14', '2026-12-20', 'expense', null, '', 'ca phe', null, null]);
eq('hỏi thu tháng 11', PQ('thu tháng 11'), ['2026-11-01', '2026-11-30', 'income', null, '', '', null, null]);
eq('hỏi momo hôm qua', PQ('momo hôm qua chi bao nhiêu'), ['2026-12-20', '2026-12-20', 'expense', 'momo', '', '', null, null]);
eq('hỏi trên 500k', PQ('trên 500k tháng này'), ['2026-12-01', '2026-12-31', 'expense', null, '', '', 500000, null]);
eq('hỏi nợ boi', PQ('boi nợ bao nhiêu')[7], 'd1');
eq('hỏi lương năm nay', PQ('lương năm nay').slice(0, 5), ['2026-01-01', '2026-12-31', 'income', null, 'luong']);
eq('hỏi đi chợ khoảng ngày', PQ('từ 1/12 đến 15/12 đi chợ').slice(0, 5), ['2026-12-01', '2026-12-15', 'expense', null, 'di-cho']);
eq('câu hỏi hay câu ghi', [isQuestion('ăn uống tháng này bao nhiêu'), isQuestion('tháng này chi?'), isQuestion('50k ăn trưa'), isQuestion('cho boi mượn 100k')], [true, true, false, false]);
const QX = [
  { id: 'a', type: 'expense', amount: 35000, categoryId: 'an-uong', walletId: 'momo', note: 'Highlands Coffee', date: '2026-12-15T08:00' },
  { id: 'b', type: 'expense', amount: 600000, categoryId: 'mua-sam', walletId: 'agribank', note: 'Giày', date: '2026-12-16T10:00' },
  { id: 'c', type: 'income', amount: 2000000, categoryId: 'luong', walletId: 'agribank', note: 'Lương', date: '2026-12-10T09:00' },
  { id: 'd', type: 'transfer', amount: 500000, walletId: 'agribank', toWalletId: 'momo', date: '2026-12-16T11:00' },
  { id: 'e', type: 'expense', amount: 40000, categoryId: 'an-uong', walletId: 'tien-mat', note: 'cafe sáng', date: '2026-11-30T07:00' }];
const RQ = (x) => { const q = parseQuery(x, { cats: DEFAULT_CATEGORIES, wallets: QW, debts: QD, now: QN }); const r = runQuery(QX, q, { cats: DEFAULT_CATEGORIES }); return [r.count, r.total]; };
eq('chạy: cà phê tuần trước (Highlands là cà phê)', RQ('cà phê tuần trước'), [1, 35000]);
eq('chạy: tháng này chi, bỏ chuyển ví', RQ('tháng này chi bao nhiêu'), [2, 635000]);
eq('chạy: trên 500k', RQ('trên 500k tháng này'), [1, 600000]);
eq('chạy: thu chi tháng này còn', RQ('thu chi tháng này'), [3, 1365000]);
eq('chạy: cafe tháng trước', RQ('cà phê tháng trước'), [1, 40000]);

// Bản 3.1: chia hoá đơn
const SP = (x) => { const r = parseSplit(x, W8, { now: NOW }); return r && [r.amount, r.note, r.walletId, r.names.join('|'), r.n]; };
eq('chia 4 với 3 người từ momo', SP('ăn nhậu 1tr chia 4 với Tuấn, Nam, Hùng từ momo'), [1000000, 'Ăn nhậu', 'momo', 'Tuấn|Nam|Hùng', 4]);
eq('chia đều với Nam và Hùng', SP('karaoke 800k chia đều với Nam và Hùng'), [800000, 'Karaoke', null, 'Nam|Hùng', null]);
eq('chia 3 chưa có tên', SP('lẩu 600k chia 3'), [600000, 'Lẩu', null, '', 3]);
eq('chia với thằng Boi', SP('cà phê 90k chia với thằng Boi'), [90000, 'Cà phê', null, 'Boi', null]);
eq('câu không chia', [SP('50k ăn trưa'), SP('chia tiền điện 400k')], [null, null]);
eq('chia đều tròn nghìn, mình gánh lẻ', splitEqual(1000000, 3), [334000, 333000, 333000]);
eq('chia đều 4', splitEqual(1000000, 4), [250000, 250000, 250000, 250000]);
eq('tìm khoản nợ cũ theo tên', [findLentDebt('anh Tuấn', [{ id: 'x', name: 'Tuấn', dir: 'lent' }])?.id, findLentDebt('Tuấn', [{ id: 'y', name: 'Tuấn', dir: 'owe' }])], ['x', null]);

// Bản 3.2: ví của người dùng mới (mã ví ngẫu nhiên, tên tự đặt)
const NW = [{ id: 'tien-mat', name: 'Tiền mặt' }, { id: 'w1', name: 'Vietcombank' }, { id: 'w2', name: 'ZaloPay' }, { id: 'w3', name: 'MoMo' }];
eq('ví mới: "vcb" là Vietcombank', walletFromText('50k ăn trưa bằng vcb', NW), { walletId: 'w1', text: '50k ăn trưa' });
eq('ví mới: chuyển zalopay sang vietcombank', (({ from, to }) => [from, to])(parseTransfer('chuyển 200k từ zalopay sang vietcombank', NW, { lastWallet: 'w1' })), ['w2', 'w1']);
eq('ví mới: ảnh MoMo tìm ví theo tên', matchWallet('Ví MoMo', NW), 'w3');
eq('thông báo theo tên ví bất kỳ', BN('TB Vietcombank: TK 0071xxx: -150,000VND luc 10:00. SD 2,000,000VND. ND: tien dien'), ['vietcombank', 'out', 150000, 2000000, 'tien dien', '', false]);
eq('thông báo ví ZaloPay nạp vào ví', BN('TB ZaloPay: Nạp tiền thành công 300.000đ vào ví').slice(0, 3), ['zalopay', 'in', 300000]);

// Bản 3.3: đơn vị tiền kiểu nói (xị, lít = 100k; chai, củ = 1 triệu)
const QA = (t) => { const q = parseQuick(t, { now: NOW }); return [q.amount, q.note]; };
eq('2 xị = 200k', QA('nhậu 2 xị'), [200000, 'Nhậu']);
eq('1 lít = 100k', QA('1 lít tiền điện'), [100000, 'Tiền điện']);
eq('1 chai = 1 triệu', QA('ăn cưới 1 chai'), [1000000, 'Ăn cưới']);
eq('nửa chai = 500k', QA('nửa chai sinh nhật Nam'), [500000, 'Sinh nhật Nam']);
eq('1 chai rưỡi', QA('1 chai rưỡi tiền nhà'), [1500000, 'Tiền nhà']);
eq('2 lít 5 = 250k', QA('2 lít 5 đổ xăng'), [250000, 'Đổ xăng']);
eq('2 xị rưỡi', QA('2 xị rưỡi')[0], 250000);
eq('hai xị bằng chữ', QA('hai xị cà phê'), [200000, 'Cà phê']);
eq('một chai hai = 1,2 triệu', QA('một chai hai tiền phòng')[0], 1200000);
eq('nửa củ, 1 củ rưỡi', [QA('nửa củ tiền điện')[0], QA('1 củ rưỡi')[0]], [500000, 1500000]);
eq('1,5 chai', QA('1,5 chai tiền cọc')[0], 1500000);
eq('+5 chai là thu', (({ amount, type }) => [amount, type])(parseQuick('+5 chai lương', { now: NOW })), [5000000, 'income']);
eq('có số tiền thật thì lít là số lượng', QA('đổ 1 lít xăng 25k'), [25000, 'Đổ 1 lít xăng']);
eq('có số tiền thật thì chai là số lượng', QA('2 chai bia 40k'), [40000, '2 chai bia']);
eq('chai đi liền tên món, không có tiền', [QA('mua 2 chai bia')[0], QA('1 xị rượu')[0], QA('đổ 2 lít xăng')[0]], [0, 0, 0]);
eq('3 xị và 2 ly', QA('3 xị 2 ly cà phê'), [300000, '2 ly cà phê']);
eq('số trước ly không lấn số tiền', QA('2 ly cà phê 50')[0], 50000);
eq('chia hoá đơn 1 chai', (({ amount, n }) => [amount, n])(parseSplit('ăn nhậu 1 chai chia 4 với Tuấn, Nam, Hùng', NW)), [1000000, 4]);

// Bản 3.4: thông báo quảng cáo không ghi vào sổ
const SK = (t) => { const r = parseBankNotice(t, { now: '2026-12-22T10:00' }); return r.ok ? r.dir + ' ' + r.amount : r.skip; };
eq('QC giảm khi thanh toán', SK('TB MoMo: Giảm ngay 50.000đ khi thanh toán hoá đơn điện từ 200.000đ. Mở MoMo ngay!'), 'promo');
eq('QC hoàn tiền tới', SK('TB MoMo: Hoàn tiền tới 100.000đ cho giao dịch đầu tiên tại Circle K'), 'promo');
eq('QC voucher', SK('TB ZaloPay: Tặng bạn voucher 30.000đ, hạn dùng đến 31/12'), 'promo');
eq('QC lãi suất ngân hàng', SK('TB Vietcombank: Gửi tiết kiệm online lãi suất hấp dẫn, chỉ từ 1.000.000đ'), 'promo');
eq('QC vay hạn mức', SK('TB Agribank: Vay tiêu dùng hạn mức tới 50.000.000đ, duyệt nhanh'), 'promo');
eq('QC mở tài khoản', SK('TB MB: Mở TK số đẹp nhận ngay 50.000đ'), 'promo');
eq('tin không giống giao dịch', SK('TB MoMo: Hoá đơn điện tháng 12 của bạn là 450.000đ, hạn 25/12'), 'weak');
eq('giao dịch thật vẫn ghi dù có chữ ưu đãi', SK('TB MoMo: Bạn vừa thanh toán thành công 120.000đ cho Grab. Nhận ưu đãi 10% lần sau'), 'out 120000');
eq('biến động số dư vẫn ghi', SK('TB Agribank: Biến động số dư TK 5300xxx: -80.000 VND. SD 1.200.000 VND. ND: an sang'), 'out 80000');
eq('nhận tiền vẫn ghi', SK('TB ZaloPay: Bạn đã nhận 200.000đ từ TRAN B'), 'in 200000');

// Mẫu thật (số tài khoản, tên đã thay): phím tắt gửi tiêu đề và nội dung trên hai dòng
const BN2 = (t) => { const r = parseBankNotice(t, { now: '2026-12-23T00:45' }); return r.ok ? [r.dir, r.amount, r.content, r.party] : r.skip; };
eq('MoMo nhận chuyển khoản (tiêu đề + nội dung)', BN2('TB MoMo: Nhận tiền chuyển khoản từ TRAN VAN BINH\nSố tiền 18.000 ₫, kèm lời nhắn: "TRAN VAN BINH chuyen tien".'), ['in', 18000, 'TRAN VAN BINH chuyen tien', 'TRAN VAN BINH']);
eq('Agribank biến động +18,000VND', BN2('TB Agribank: Agribank thông báo\nAgribank: 00:39 23/12/2026 Tài khoản 1234567890123: +18,000VND. Nội dung giao dịch: OL_1111111111_261223_CH_222222222222'), ['in', 18000, '', '']);
eq('Agribank trừ tiền có nội dung', BN2('TB Agribank: Agribank thông báo\nAgribank: 08:10 23/12/2026 Tài khoản 1234567890123: -250,000VND. Nội dung giao dịch: tien dien thang 12'), ['out', 250000, 'tien dien thang 12', '']);

// Bản 3.4.2: tiền chi từ thông báo
const OUT = (t) => { const r = parseBankNotice(t, { now: '2026-12-23T08:00' }); return r.ok ? [r.dir, r.amount, r.content || r.party || r.desc] : r.skip; };
eq('MoMo thanh toán (tiêu đề + nội dung)', OUT('TB MoMo: Thanh toán thành công\nBạn đã thanh toán 35.000 ₫ cho Highlands Coffee'), ['out', 35000, 'Highlands Coffee']);
eq('MoMo chuyển tiền đi', OUT('TB MoMo: Chuyển tiền thành công\nSố tiền 100.000 ₫ đã được chuyển tới TRAN VAN B, kèm lời nhắn: "tra tien com".'), ['out', 100000, 'tra tien com']);
eq('MoMo nạp điện thoại lấy mô tả', OUT('TB MoMo: Giao dịch thành công\nSố tiền -50.000 ₫. Nạp tiền điện thoại Viettel 0912xxx'), ['out', 50000, 'Nạp tiền điện thoại Viettel']);
eq('MoMo hoá đơn điện', OUT('TB MoMo: Thanh toán thành công\nSố tiền 450.000 ₫ thanh toán hoá đơn điện EVN'), ['out', 450000, 'Thanh toán hoá đơn điện EVN']);
eq('MoMo rút về ngân hàng là tiền ra ở MoMo', OUT('TB MoMo: Rút tiền thành công\nSố tiền 300.000 ₫ về Agribank').slice(0, 2), ['out', 300000]);
eq('Agribank trừ tiền -250,000VND', OUT('TB Agribank: Agribank thông báo\nAgribank: 08:10 23/12/2026 Tài khoản 1234567890123: -250,000VND. Nội dung giao dịch: thanh toan tien dien'), ['out', 250000, 'thanh toan tien dien']);
eq('Agribank chỉ có mã giao dịch: không đặt tên rác', parseBankNotice('TB Agribank: Agribank thông báo\nAgribank: 00:39 23/12/2026 Tài khoản 1234567890123: +18,000VND. Nội dung giao dịch: OL_1111111111_261223_CH_222222222222').desc, '');

// Bản 3.4.3: trả nợ từng phần
const DB1 = [{ id: 'd1', name: 'Anh Tuấn', dir: 'owe', base: 3000000 }];
const DW = [{ id: 'tien-mat', name: 'Tiền mặt' }, { id: 'momo', name: 'MoMo' }];
eq('trả một phần thì còn nợ giảm', debtLeft(DB1[0], [{ type: 'debt', debtId: 'd1', dir: 'pay', amount: 500000 }]), 2500000);
eq('trả hai lần', debtLeft(DB1[0], [{ type: 'debt', debtId: 'd1', dir: 'pay', amount: 500000 }, { type: 'debt', debtId: 'd1', dir: 'pay', amount: 1000000 }]), 1500000);
eq('trả nợ không nói tên, chỉ một khoản nợ', (({ debtId, amount, dir }) => [debtId, amount, dir])(parseDebt('trả nợ 500k từ momo', DB1, DW, { lastWallet: 'tien-mat', openIds: new Set(['d1']) })), ['d1', 500000, 'pay']);
eq('trả nợ không tên, hai khoản: không đoán', parseDebt('trả nợ 500k', [...DB1, { id: 'd2', name: 'Chị Lan', dir: 'owe', base: 1000000 }], DW, { openIds: new Set(['d1', 'd2']) }), null);
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
