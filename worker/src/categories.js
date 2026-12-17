// Danh mục mặc định. kw = từ khoá (không dấu, chữ thường) để tự đoán.
export const DEFAULT_CATEGORIES = [
  // Chi
  { id: 'an-uong', type: 'expense', name: 'Ăn uống', icon: '🍜', color: '#ff7a45',
    kw: ['an sang', 'an trua', 'an toi', 'an vat', 'com', 'pho', 'bun', 'banh mi', 'cafe', 'ca phe', 'cf', 'tra sua', 'nuoc ngot', 'nhau', 'bia', 'lau', 'nuong', 'highlands', 'phuc long', 'starbucks', 'trung nguyen', 'kfc', 'lotteria', 'jollibee', 'mcdonald', 'pizza', 'shopeefood', 'grabfood', 'be food', 'baemin', 'quan an', 'nha hang', 'kem', 'sinh to', 'trua', 'an com', 'di an', 'tien an'] },
  { id: 'di-cho', type: 'expense', name: 'Đi chợ', icon: '🛒', color: '#34c759',
    kw: ['di cho', 'cho ', 'sieu thi', 'bach hoa xanh', 'bhx', 'winmart', 'vinmart', 'coopmart', 'co.op', 'co op', 'lotte mart', 'go!', 'big c', 'aeon', 'circle k', 'family mart', 'familymart', 'ministop', 'gs25', '7-eleven', 'rau', 'thit', 'gao', 'mi goi'] },
  { id: 'di-lai', type: 'expense', name: 'Đi lại', icon: '🛵', color: '#0a84ff',
    kw: ['xang', 'do xang', 'grab', 'be ', 'xanh sm', 'gojek', 'taxi', 'gui xe', 've xe', 've may bay', 'vietjet', 'vietnam airlines', 'bamboo', 'tau', 'phi duong', 'cau duong', 'vetc', 'epass', 'rua xe', 'sua xe', 'thay nhot', 'petrolimex', 'xe om'] },
  { id: 'mua-sam', type: 'expense', name: 'Mua sắm', icon: '🛍️', color: '#d84aa6',
    kw: ['mua ', 'shopee', 'lazada', 'tiki', 'tiktok shop', 'sendo', 'quan ', 'ao ', 'giay', 'dep', 'tui', 'my pham', 'dien may xanh', 'the gioi di dong', 'tgdd', 'fpt shop', 'cellphones', 'uniqlo', 'guardian', 'hasaki'] },
  { id: 'hoa-don', type: 'expense', name: 'Hoá đơn', icon: '⚡', color: '#ffb020',
    kw: ['tien dien', 'evn', 'tien nuoc', 'internet', 'wifi', 'cap quang', 'fpt telecom', 'viettel', 'vnpt', 'mobifone', 'vinaphone', 'nap dien thoai', 'nap the', '4g', '5g', 'cuoc', 'hoa don', 'truyen hinh', 'k+'] },
  { id: 'nha-o', type: 'expense', name: 'Nhà ở', icon: '🏠', color: '#8e6bf5',
    kw: ['tien nha', 'thue nha', 'tien phong', 'thue phong', 'phi quan ly', 'chung cu', 'sua nha', 'noi that'] },
  { id: 'suc-khoe', type: 'expense', name: 'Sức khoẻ', icon: '💊', color: '#ff453a',
    kw: ['thuoc', 'nha thuoc', 'kham', 'benh vien', 'phong kham', 'nha khoa', 'long chau', 'pharmacity', 'an khang', 'bao hiem y te', 'gym', 'yoga', 'spa'] },
  { id: 'giao-duc', type: 'expense', name: 'Học tập', icon: '📚', color: '#2bb3a3',
    kw: ['hoc phi', 'hoc ', 'khoa hoc', 'sach', 'fahasa', 'udemy', 'coursera', 'lop '] },
  { id: 'giai-tri', type: 'expense', name: 'Giải trí', icon: '🎮', color: '#ff5a8a',
    kw: ['phim', 'cgv', 'lotte cinema', 'galaxy', 'bhd', 'game', 'netflix', 'spotify', 'youtube', 'apple.com', 'icloud', 'karaoke', 'du lich', 'khach san', 'agoda', 'booking', 'traveloka', 've xem'] },
  { id: 'gia-dinh', type: 'expense', name: 'Gia đình', icon: '👨‍👩‍👧', color: '#b5835a',
    kw: ['bo me', 'gui me', 'gui bo', 'cho me', 'cho bo', 'bieu', 'tien sua', 'bim', 'con hoc', 'hieu', 'dam cuoi', 'mung cuoi', 'dam gio', 'phong bi'] },
  { id: 'chuyen-tien', type: 'expense', name: 'Chuyển cho người khác', icon: '↔️', color: '#7c8a9e', kw: [] },
  { id: 'tra-no', type: 'expense', name: 'Trả nợ', icon: '↩️', color: '#e5484d', kw: ['tra no', 'tra gop', 'the tin dung', 'home credit', 'fe credit', 'tra tien'] },
  { id: 'cong-viec', type: 'expense', name: 'Công việc', icon: '💼', color: '#9c7c5a', kw: ['quang cao', 'ads', 'facebook ads', 'tiktok ads', 'hosting', 'domain', 'ten mien', 'phan mem', 'van phong'] },
  { id: 'phi', type: 'expense', name: 'Phí ngân hàng', icon: '🏧', color: '#6e7c91', kw: ['phi quan ly tai khoan', 'phi duy tri', 'phi thuong nien', 'phi sms', 'phi sms banking', 'phi ngan hang', 'phi chuyen tien', 'phi rut tien'] },
  { id: 'khac', type: 'expense', name: 'Khác', icon: '🔹', color: '#8e8e93', kw: [] },
  // Thu
  { id: 'luong', type: 'income', name: 'Lương', icon: '💰', color: '#30d158', kw: ['luong', 'salary'] },
  { id: 'thuong', type: 'income', name: 'Thưởng', icon: '🎁', color: '#64d2ff', kw: ['thuong', 'bonus', 'hoa hong', 'rebate', 'backcom', 'commission'] },
  { id: 'kinh-doanh', type: 'income', name: 'Kinh doanh', icon: '📈', color: '#ffd60a', kw: ['ban hang', 'doanh thu', 'khach tra', 'loi nhuan'] },
  { id: 'duoc-cho', type: 'income', name: 'Được cho', icon: '🧧', color: '#ff9f0a', kw: ['li xi', 'mung tuoi', 'duoc cho', 'duoc tang'] },
  { id: 'lai', type: 'income', name: 'Lãi', icon: '🌱', color: '#4cc38a', kw: ['tien lai', 'lai suat', 'lai tui than tai', 'lai tiet kiem', 'lai ngay'] },
  { id: 'thu-khac', type: 'income', name: 'Thu khác', icon: '➕', color: '#8e8e93', kw: ['hoan tien', 'refund', 'cashback'] },
];

export const DEFAULT_WALLETS = [
  { id: 'tien-mat', name: 'Tiền mặt', icon: '💵', color: '#2f9e44', opening: 0, order: 0 },
  { id: 'agribank', name: 'Agribank', icon: '🏦', color: '#a4123f', opening: 0, order: 1 },
  { id: 'momo', name: 'MoMo', icon: '🟪', color: '#a50064', opening: 0, order: 2 },
];
