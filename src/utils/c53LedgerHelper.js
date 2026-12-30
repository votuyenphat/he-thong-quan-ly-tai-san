// src/utils/c53LedgerHelper.js
// Bộ tính toán Sổ Kiểm Kê Tài Sản Cố Định hằng năm & Kết xuất Biên bản Mẫu số: C53-HD
// (Trường Cao Đẳng Bách Khoa Nam Sài Gòn)

import { cleanText, canonicalStatus, canonicalAssetCategory, isKhoaDepartment, removeVietnameseDiacritics, resolveValidYear } from './normalize.js';
import { formatShortLocation } from './inventorySlipHelper.js';

const VI_COLLATOR = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

export const DEFAULT_C53_COMMITTEE = [
  { prefix: 'Ông:', name: 'Nguyễn Trí Dũng', positionLabel: 'Chức vụ', position: 'Hiệu trưởng', role: 'Trưởng ban' },
  { prefix: 'Bà:', name: 'Bùi Thị Mai Châu', positionLabel: 'Chức vụ', position: 'Phó Hiệu trưởng', role: 'Phó trưởng ban' },
  { prefix: 'Ông:', name: 'Lê Quang Trung', positionLabel: 'Chức vụ', position: 'Trưởng phòng QTTB-CSVC', role: 'Thành viên TT' },
  { prefix: 'Ông:', name: 'Lê Quang Bình', positionLabel: 'Chức vụ', position: 'Trưởng Phòng KH -TC', role: 'Thành viên' },
  { prefix: 'Bà:', name: 'Trần Thị Bạch Đào', positionLabel: 'Chức vụ', position: 'Trưởng Phòng TC - HC', role: 'Thành viên' },
  { prefix: 'Bà:', name: 'Thân Thị Thục Đoan', positionLabel: 'Chức vụ', position: 'Phó Trưởng phòng P.KH -TC.', role: 'Thành viên' },
  { prefix: 'Bà:', name: 'Huỳnh Phương Thảo', positionLabel: 'Chức vụ', position: 'Chuyên viên P.KH -TC.', role: 'Thành viên' },
  { prefix: 'Bà:', name: 'Trần Ngọc Linh', positionLabel: 'Chức vụ', position: 'Nhân viên - P.QTTB-CSVC', role: 'Thành viên' },
  { prefix: 'Ông:', name: 'Võ Tuyến Phát', positionLabel: 'Chức vụ', position: 'Nhân viên - P.QTTB-CSVC', role: 'Thành viên' }
];

/**
 * Kiểm tra tài sản có còn đang hiện diện trong Danh mục tài sản hoạt động của Phòng/Khoa hay không.
 * Khi tài sản đã Thanh lý hết, Thu hồi hết hoặc Giảm hết (quantity <= 0) thì không còn nằm trong Danh mục tài sản của phòng đó,
 * nhưng vẫn được giữ trên Form C53-HD năm hiện tại (Theo kiểm kê = 0) nhờ lịch sử biến động c53Events.
 */
export function isAssetActiveInCatalog(asset) {
  if (!asset) return false;
  const qty = Number(asset.quantity ?? 1);
  if (qty <= 0) return false;
  if (asset.hiddenFromCatalog === true) return false;
  if (cleanText(asset.departmentId).toUpperCase() === 'KHO_TONG') return false;
  const st = canonicalStatus(asset.status);
  if (st === 'Đã thanh lý' || st === 'Đã thu hồi') return false;
  if (cleanText(asset.status) === 'Đã giảm') return false;
  return true;
}

/**
 * Kiểm tra tài sản có hiển thị trong Danh mục tài sản & bộ lọc hay không.
 * Bao gồm toàn bộ tài sản đang hoạt động bình thường VÀ tài sản đang lưu tại Kho
 * (Kho Tổng Quản Lý / KHO_TONG / đơn vị Kho / Trong kho).
 */
export function isAssetVisibleInCatalog(asset) {
  if (isAssetActiveInCatalog(asset)) return true;
  if (!asset) return false;
  const qty = Number(asset.quantity ?? 1);
  if (qty <= 0) return false;
  if (asset.hiddenFromCatalog === true) return false;
  const st = canonicalStatus(asset.status);
  if (st === 'Đã thanh lý' || cleanText(asset.status) === 'Đã giảm') return false;
  return isWarehouseAsset(asset);
}

export function formatDateVN(dateStr) {
  const s = cleanText(dateStr);
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

export function getTodayISO() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function extractYearFromDate(dateStr, fallbackYear = new Date().getFullYear()) {
  if (!dateStr) return fallbackYear;
  const m = String(dateStr).match(/\b(19\d{2}|20\d{2}|2100)\b/);
  if (m) return Number(m[1]);
  return fallbackYear;
}

export function toRoman(num) {
  const n = Math.max(1, Math.floor(Number(num) || 1));
  const lookup = [
    ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400],
    ['C', 100], ['XC', 90], ['L', 50], ['XL', 40],
    ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]
  ];
  let val = n;
  let res = '';
  for (const [roman, intVal] of lookup) {
    while (val >= intVal) {
      res += roman;
      val -= intVal;
    }
  }
  return res;
}

export function defaultInspectionTimeText(year) {
  const y = Number(year) || new Date().getFullYear();
  return `Thời điểm kiểm kê 13 giờ 00 phút, ngày 09 tháng 12 năm ${y}`;
}

export function getDefaultRepresentative(dept) {
  const deptName = cleanText(dept?.name) || 'Đơn vị';
  const isKhoa = isKhoaDepartment(deptName);
  const rawManager = cleanText(dept?.manager) || '';
  let prefix = 'Ông/Bà:';
  let cleanManager = rawManager;
  if (/^(ông|ong)\s*:?\s+/i.test(rawManager)) {
    prefix = 'Ông:';
    cleanManager = rawManager.replace(/^(ông|ong)\s*:?\s+/i, '');
  } else if (/^(bà|ba)\s*:?\s+/i.test(rawManager)) {
    prefix = 'Bà:';
    cleanManager = rawManager.replace(/^(bà|ba)\s*:?\s+/i, '');
  } else if (rawManager) {
    prefix = 'Ông/Bà:';
  }
  return {
    repPrefix: prefix,
    repName: cleanManager || '........................................',
    repPosition: isKhoa ? 'Trưởng khoa' : 'Trưởng phòng',
    signatureTitle: isKhoa ? 'TRƯỞNG KHOA' : 'TRƯỞNG PHÒNG'
  };
}

/**
 * Nhận diện đơn vị là Phòng Quản trị Thiết bị (P.QTTB / Phòng QTTB - CSVC / Phòng Quản trị - Thiết bị)
 */
export function isQttbDepartment(deptOrName) {
  if (!deptOrName) return false;
  const rawName = typeof deptOrName === 'string'
    ? deptOrName
    : cleanText(deptOrName?.name);
  const rawCode = typeof deptOrName === 'object' ? cleanText(deptOrName?.code) : '';
  const noDau = removeVietnameseDiacritics(rawName).toLowerCase();
  const codeNoDau = removeVietnameseDiacritics(rawCode).toLowerCase();
  if (!noDau && !codeNoDau) return false;
  return (
    noDau.includes('qttb') ||
    noDau.includes('qt-tb') ||
    noDau.includes('qt tb') ||
    noDau.includes('quan tri thiet bi') ||
    noDau.includes('quan tri - thiet bi') ||
    codeNoDau === 'qttb' ||
    codeNoDau === 'qttb-csvc' ||
    codeNoDau === 'qt-tb'
  );
}

/**
 * Nhận diện đơn vị là Kho (Kho Tổng Quản Lý, KHO_TONG, hoặc Phòng/Ban tên "Kho...")
 * Lưu ý: không khớp nhầm chữ "Khoa" (Khoa CNTT, Khoa Y Dược...).
 */
export function isWarehouseDepartment(deptId, deptName) {
  const idUpper = cleanText(deptId).toUpperCase();
  if (idUpper === 'KHO_TONG' || idUpper === 'KHO') return true;
  const noDau = removeVietnameseDiacritics(cleanText(deptName)).toLowerCase();
  if (!noDau) return false;
  return /^kho(\s|$|-)/.test(noDau) || noDau === 'nha kho';
}

/**
 * Kiểm tra tài sản có thuộc Kho (Kho Tổng Quản Lý / đơn vị Kho / tài sản Trong kho chưa phân bổ đơn vị) hay không
 */
export function isWarehouseAsset(asset) {
  if (!asset) return false;
  if (isWarehouseDepartment(asset.departmentId, asset.departmentName)) return true;
  const st = canonicalStatus(asset.status);
  const dName = cleanText(asset.departmentName).toLowerCase();
  if (st === 'Trong kho' && (!dName || dName === 'chưa phân bổ')) return true;
  return false;
}

/**
 * Kiểm tra xem 1 tài sản / sự kiện có thuộc Phòng/Khoa đang xét hay không
 */
export function matchesDepartment(itemDeptId, itemDeptName, targetDept) {
  if (!targetDept) return false;
  const targetId = cleanText(targetDept.id).toLowerCase();
  const targetName = cleanText(targetDept.name).toLowerCase();
  const iId = cleanText(itemDeptId).toLowerCase();
  const iName = cleanText(itemDeptName).toLowerCase();

  if (targetId && iId && targetId === iId) return true;
  if (targetName && iName && targetName === iName) return true;
  return false;
}

/**
 * Tạo khóa định danh ổn định cho 1 dòng theo dõi (placement) trên Form C53-HD của 1 Phòng/Khoa.
 * Dùng placementId (mỗi lần điều chuyển sang vị trí/phòng mới sẽ sinh placementId mới, còn sửa tên phòng trên Cây vị trí giữ nguyên placementId).
 */
export function makeTrackKey(assetOrEvent) {
  if (!assetOrEvent) return 'unknown';
  const pid = cleanText(assetOrEvent.placementId);
  if (pid) return pid;
  return cleanText(assetOrEvent.assetId || assetOrEvent.id) || 'unknown';
}

/**
 * Trích xuất thứ tự Cơ sở (1, 2, ..., 7...) từ chuỗi văn bản (ghi chú, tiêu đề mục, đường dẫn vị trí).
 * Hỗ trợ: "Cơ sở 1".."Cơ sở 7", "CS1".."CS7", "Cơ sở chính" (= 1).
 * Trả về Infinity nếu không chứa thông tin cơ sở.
 */
export function extractCampusOrderNumber(text = '') {
  const noDau = removeVietnameseDiacritics(cleanText(text)).toLowerCase();
  if (!noDau) return Infinity;
  const coSoMatch = noDau.match(/\bco\s*so\s*(\d+)\b/);
  if (coSoMatch) return Number(coSoMatch[1]);
  const csMatch = noDau.match(/\bcs\s*(\d+)\b/);
  if (csMatch) return Number(csMatch[1]);
  if (/\bco\s*so\s*chinh\b/.test(noDau)) return 1;
  return Infinity;
}

/**
 * Trích xuất tên Phòng / Khu vực kèm Cơ sở trong ngoặc (...) hiển thị ở tiêu đề mục I, II, III...
 * VD: "Cơ sở 4 > KHU A > KHOA CƠ KHÍ > XƯỞNG Ô TÔ" -> "XƯỞNG Ô TÔ (CƠ SỞ 4)"
 */
export function extractRoomSectionLabel(locationPath = '') {
  const cleaned = cleanText(locationPath);
  if (!cleaned || /chưa phân/i.test(cleaned)) return 'TRANG THIẾT BỊ';
  const parts = cleaned.split(/\s*>\s*/).map(p => cleanText(p)).filter(Boolean);
  if (parts.length === 0) return 'TRANG THIẾT BỊ';
  const leaf = parts[parts.length - 1];
  if (!leaf) return 'TRANG THIẾT BỊ';
  const leafUpper = leaf.toUpperCase();
  if (parts.length > 1) {
    const campusUpper = parts[0].toUpperCase();
    if (campusUpper && campusUpper !== leafUpper && !leafUpper.includes(`(${campusUpper})`)) {
      return `${leafUpper} (${campusUpper})`;
    }
  }
  return leafUpper;
}

/**
 * Kiểm tra tài sản có đang trong thời hạn 1 năm hiển thị nguồn gốc điều chuyển trên Mã QR hay không
 * Quy tắc (A3): Chuyển trong năm Y (VD: 2026) -> trong suốt năm Y hiển thị "Đã chuyển từ...",
 * bước sang năm Y + 1 (VD: 2027) hoặc khi đã chốt sổ sang năm mới -> hoàn toàn cố định ở vị trí mới.
 */
export function getActiveTransferOriginInfo(asset, referenceYear = new Date().getFullYear()) {
  if (!asset || !asset.transferOrigin) return null;
  const origin = asset.transferOrigin;
  if (origin.settled === true) return null;

  const tfYear = Number(origin.transferYear) || extractYearFromDate(origin.transferDate, referenceYear);
  const settledYear = Number(origin.settledYear) || (tfYear + 1);
  const refY = Number(referenceYear) || new Date().getFullYear();

  if (refY >= settledYear) {
    return null;
  }

  return {
    fromDepartmentName: cleanText(origin.fromDepartmentName) || 'Đơn vị trước',
    fromLocation: cleanText(origin.fromLocation) || '---',
    shortFromLocation: formatShortLocation(origin.fromLocation || ''),
    transferDate: origin.transferDate || '',
    transferDateVN: formatDateVN(origin.transferDate) || `Năm ${tfYear}`,
    transferYear: tfYear,
    settledYear,
    quantity: origin.quantity || asset.quantity || 1,
    unit: cleanText(origin.unit || asset.unit) || 'Cái',
    note: cleanText(origin.note) || ''
  };
}

/**
 * Tính toán đầy đủ dữ liệu Form Biên bản Kiểm kê Mẫu C53-HD cho 1 Phòng/Khoa tại Năm `year`
 *
 * Quy tắc nghiệp vụ cốt lõi:
 * - Cột `Chênh lệch` = `Theo kiểm kê` - `Theo sổ kế toán` (áp dụng chung cho mọi tài sản).
 * - Thêm tài sản mới (ADD) trong năm Y:
 *     `Theo sổ kế toán = 0`, `Theo kiểm kê = SL nhập` -> `Chênh lệch = +SL nhập` (dương).
 * - Nhận điều chuyển đến (TRANSFER_IN) trong năm Y:
 *     `Theo sổ kế toán` và `Theo kiểm kê` bằng nhau (Chênh lệch = 0).
 * - Thay đổi số lượng / Điều chuyển đi / Thanh lý / Thu hồi / Giảm trong năm Y:
 *     Cập nhật cột `Theo kiểm kê`; nếu chuyển hết 100% (VD: có 1 chuyển 1) thì `Theo sổ kế toán = 1`,
 *     `Theo kiểm kê = 0`, `Chênh lệch = -1`, ghi rõ lý do ở cột `GHI CHÚ`.
 * - Sang năm Y + 1:
 *     Cột `Theo kiểm kê` của năm Y chuyển thành cột `Theo sổ kế toán` của năm Y + 1.
 *     Tài sản có `Theo kiểm kê = 0` ở năm Y sẽ tự động biến mất trên Form năm Y + 1 (nhưng xem lại lịch sử năm Y vẫn còn đầy đủ).
 */
export function computeDepartmentC53Form({
  dept,
  year,
  assets = [],
  c53Events = [],
  c53Meta = {},
  groupMode = 'auto' // 'auto' | 'single' | 'by_room'
}) {
  const targetYear = Number(year) || new Date().getFullYear();
  if (!dept) {
    return {
      year: targetYear,
      sections: [],
      flatRows: [],
      personalRows: [],
      totals: { bookQty: 0, bookValue: 0, actualQty: 0, actualValue: 0, diffQty: 0, diffValue: 0, changedCount: 0 }
    };
  }

  // 1. Gom toàn bộ các dòng theo dõi (tracks) của Phòng/Khoa này từ:
  //    (a) Tài sản đang hiện diện thực tế trong Danh mục tài sản của phòng (không gộp tài sản Trong kho / Kho Tổng vào P.QTTB)
  //    (b) Lịch sử sự kiện biến động c53Events thuộc phòng này (bao gồm cả tài sản đã rời đi / thanh lý / thu hồi)
  const tracksMap = new Map();
  const isTargetWarehouse = isWarehouseDepartment(dept.id, dept.name);

  // (a) Tài sản hiện hành của phòng
  (assets || []).forEach(asset => {
    if (!asset) return;
    const qty = Number(asset.quantity ?? 1);
    if (qty <= 0 || asset.hiddenFromCatalog === true) return;
    const st = canonicalStatus(asset.status);
    if (st === 'Đã thanh lý' || cleanText(asset.status) === 'Đã giảm') return;

    const matchesNormal = isAssetActiveInCatalog(asset) && matchesDepartment(asset.departmentId, asset.departmentName, dept);
    const matchesDirectWarehouse = isTargetWarehouse && isWarehouseAsset(asset);
    if (!matchesNormal && !matchesDirectWarehouse) return;

    const key = makeTrackKey(asset);
    tracksMap.set(key, {
      trackKey: key,
      assetId: asset.id,
      liveAsset: asset,
      liveQty: Math.max(0, Number(asset.quantity) || 0),
      departmentId: cleanText(asset.departmentId),
      departmentName: cleanText(asset.departmentName),
      locationPath: cleanText(asset.locationPath),
      snapshot: {
        code: cleanText(asset.code),
        name: cleanText(asset.name),
        unit: cleanText(asset.unit) || 'Cái',
        assetCategory: canonicalAssetCategory(asset.assetCategory),
        currentUser: cleanText(asset.currentUser),
        responsiblePerson: cleanText(asset.responsiblePerson),
        c53UseYear: resolveValidYear(asset.c53UseYear) ? String(resolveValidYear(asset.c53UseYear)) : '',
        importYear: asset.importYear || asset.purchaseYear || null,
        cost: Number(asset.cost) || 0,
        remainingPercent: asset.remainingPercent ?? '',
        notes: cleanText(asset.notes)
      },
      events: []
    });
  });

  // (b) Ghép các sự kiện c53Events thuộc phòng này
  (c53Events || []).forEach(ev => {
    if (!ev) return;
    const matchesEvDept =
      matchesDepartment(ev.departmentId, ev.departmentName, dept) ||
      (isTargetWarehouse && isWarehouseDepartment(ev.departmentId, ev.departmentName));
    if (!matchesEvDept) return;

    const key = makeTrackKey(ev);
    if (!tracksMap.has(key)) {
      const snap = ev.assetSnapshot || {};
      tracksMap.set(key, {
        trackKey: key,
        assetId: ev.assetId,
        liveAsset: null,
        liveQty: 0, // Đã không còn nằm ở vị trí/phòng này trong Danh mục hiện hành
        departmentId: cleanText(ev.departmentId),
        departmentName: cleanText(ev.departmentName),
        locationPath: cleanText(ev.locationPath),
        snapshot: {
          code: cleanText(snap.code),
          name: cleanText(snap.name) || 'Tài sản',
          unit: cleanText(snap.unit) || 'Cái',
          assetCategory: canonicalAssetCategory(snap.assetCategory),
          currentUser: cleanText(snap.currentUser),
          responsiblePerson: cleanText(snap.responsiblePerson),
          c53UseYear: resolveValidYear(snap.c53UseYear) ? String(resolveValidYear(snap.c53UseYear)) : '',
          importYear: snap.importYear || null,
          cost: Number(snap.cost) || 0,
          remainingPercent: snap.remainingPercent ?? '',
          notes: cleanText(snap.notes)
        },
        events: []
      });
    }
    tracksMap.get(key).events.push(ev);
  });

  const customNotes = c53Meta?.customNotesByRowKey || {};
  const customRemainingPct = c53Meta?.customRemainingPctByRowKey || {};
  const customUseYear = c53Meta?.customUseYearByRowKey || {};

  // 2. Tính số lượng Theo sổ kế toán, Theo kiểm kê, Chênh lệch và Ghi chú cho từng track tại `targetYear`
  const computedRows = [];

  tracksMap.forEach(track => {
    const sortedEvents = [...track.events].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const hasOriginCreationEvent = sortedEvents.some(e => e.type === 'ADD' || e.type === 'TRANSFER_IN');

    // Đối với tài sản có sẵn từ trước (không qua sự kiện ADD/TRANSFER_IN), nếu năm nhập kho lớn hơn năm đang xem thì chưa xuất hiện
    if (!hasOriginCreationEvent && track.snapshot.importYear) {
      const impY = Number(track.snapshot.importYear);
      if (!isNaN(impY) && impY > targetYear && sortedEvents.length === 0) {
        return;
      }
    }

    // Hàm tính số lượng cuối năm `y` (= cột Theo kiểm kê của năm `y`)
    // Dựa trên liveQty hiện tại trừ ngược các biến động xảy ra sau năm `y`
    const getEndOfYearQty = (y) => {
      let deltaAfterY = 0;
      for (let i = 0; i < sortedEvents.length; i++) {
        const ev = sortedEvents[i];
        const evYear = Number(ev.year) || extractYearFromDate(ev.date, targetYear);
        if (evYear > y) {
          deltaAfterY += Number(ev.deltaQty) || 0;
        }
      }
      return Math.max(0, track.liveQty - deltaAfterY);
    };

    const endPrevYearQty = getEndOfYearQty(targetYear - 1);
    const actualQty = getEndOfYearQty(targetYear);

    // Các sự kiện diễn ra đúng trong năm `targetYear`
    const eventsInYear = sortedEvents.filter(ev => {
      const evYear = Number(ev.year) || extractYearFromDate(ev.date, targetYear);
      return evYear === targetYear;
    });

    // Số lượng nhận điều chuyển đến (TRANSFER_IN) hoặc điều chỉnh cân bằng sổ sách (syncBookQty, VD: Trùng/lặp lại)
    // trong năm `targetYear`:
    // - Riêng tài sản nhập mới (ADD) giữ Theo sổ kế toán = 0 trong năm nhập để Chênh lệch = +SL nhập;
    //   sang năm Y + 1 sẽ tự động chuyển sang Theo sổ kế toán (Chênh lệch = 0).
    // - Khi phát sinh điều chỉnh cân bằng sổ sách (syncBookQty / Trùng/lặp lại), đồng bộ Theo sổ kế toán = Theo kiểm kê
    //   tại đúng thời điểm điều chỉnh (tránh lệch khi tài sản vừa ADD trong năm hoặc đã có tăng/giảm trước đó).
    let bookQty = endPrevYearQty;
    let runningActualQty = endPrevYearQty;
    for (let i = 0; i < eventsInYear.length; i++) {
      const ev = eventsInYear[i];
      const delta = Number(ev.deltaQty) || 0;
      runningActualQty = Math.max(0, runningActualQty + delta);
      if (ev.type === 'TRANSFER_IN') {
        bookQty = Math.max(0, bookQty + delta);
      } else if (ev.syncBookQty === true || cleanText(ev.subReason) === 'Trùng/lặp lại') {
        bookQty = runningActualQty;
      }
    }

    bookQty = Math.max(0, bookQty);
    const diffQty = actualQty - bookQty; // Công thức chuẩn: Theo kiểm kê - Theo sổ kế toán

    // Nếu cả Theo sổ kế toán = 0 và Theo kiểm kê = 0 (ví dụ sang năm sau tài sản đã chuyển/thanh lý hết từ năm trước) -> Biến mất khỏi Form!
    if (bookQty <= 0 && actualQty <= 0) {
      return;
    }

    // Bản chụp thông tin gốc trước khi có thay đổi ở các năm sau `targetYear`
    // giúp Biên bản năm cũ (VD: 2026) giữ nguyên tên/ĐVT/nguyên giá/năm sử dụng/% còn lại
    const firstLaterSnapEvent = sortedEvents.find(ev => {
      const evYear = Number(ev.year) || extractYearFromDate(ev.date, targetYear);
      return evYear > targetYear && ev.prevAssetSnapshot;
    });
    const historicalSnapshot = firstLaterSnapEvent?.prevAssetSnapshot || null;

    // Tổng hợp cột GHI CHÚ: mặc định để trống, chỉ hiển thị khi có chỉnh sửa / biến động trong năm `targetYear` hoặc ghi chú thủ công trên Form
    const reasonNotesInYear = eventsInYear
      .filter(ev => ev.type !== 'ADD' && !ev.suppressC53Note && cleanText(ev.noteText))
      .map(ev => cleanText(ev.noteText));

    const autoCombinedNote = reasonNotesInYear.join('; ');
    const finalNote = customNotes[track.trackKey] !== undefined
      ? customNotes[track.trackKey]
      : autoCombinedNote;

    const remainingPct = customRemainingPct[track.trackKey] !== undefined
      ? customRemainingPct[track.trackKey]
      : (historicalSnapshot ? (historicalSnapshot.remainingPercent ?? '') : (track.snapshot.remainingPercent || ''));

    const unitCost = Number(historicalSnapshot ? historicalSnapshot.cost : (track.liveAsset?.cost ?? track.snapshot.cost)) || 0;
    const bookValue = unitCost > 0 ? bookQty * unitCost : 0;
    const actualValue = unitCost > 0 ? actualQty * unitCost : 0;
    const diffValue = actualValue - bookValue;

    // Đánh dấu vàng dòng có thay đổi so với năm trước (khi người dùng bật tùy chọn tô vàng):
    // - Tài sản mới trong năm (ADD)
    // - Hoặc có biến động / chỉnh sửa trong năm (điều chuyển, thanh lý, thu hồi, tăng/giảm SL, chỉnh sửa thông tin)
    // - Hoặc có chênh lệch != 0
    const hasNewOrMovementInYear = eventsInYear.some(ev => !ev.suppressC53Note);
    const isHighlighted = diffQty !== 0 || hasNewOrMovementInYear;

    // Cột MÃ SỐ TSCĐ trên Biên bản kiểm kê C53-HD để trống theo mẫu
    const displayName = cleanText(historicalSnapshot ? historicalSnapshot.name : (track.liveAsset?.name || track.snapshot.name)) || '---';
    const assetCode = cleanText(historicalSnapshot ? historicalSnapshot.code : (track.liveAsset?.code || track.snapshot.code)) || '';
    const displayUnit = cleanText(historicalSnapshot ? historicalSnapshot.unit : (track.liveAsset?.unit || track.snapshot.unit)) || 'Cái';

    // Cột NĂM SỬ DỤNG: mặc định để trống (không lấy đồng loạt năm nhập/xuất cũ);
    // chỉ hiển thị khi nhập tài sản mới có điền năm (c53UseYear) hoặc người dùng tự nhập trên Form
    const autoUseYearVal = resolveValidYear(
      historicalSnapshot ? historicalSnapshot.c53UseYear : (track.liveAsset?.c53UseYear ?? track.snapshot.c53UseYear)
    );
    const autoUseYear = autoUseYearVal ? String(autoUseYearVal) : '';
    const finalUseYear = customUseYear[track.trackKey] !== undefined
      ? cleanText(customUseYear[track.trackKey])
      : autoUseYear;

    const rowAssetCategory = canonicalAssetCategory(
      (historicalSnapshot && historicalSnapshot.assetCategory) ||
      track.liveAsset?.assetCategory ||
      track.snapshot.assetCategory
    );

      const isFromWarehouse =
        isWarehouseDepartment(track.departmentId, track.departmentName) ||
        (track.liveAsset && isWarehouseAsset(track.liveAsset));
      const rawRoomLabel = extractRoomSectionLabel(track.locationPath);
      const resolvedRoomLabel =
        isFromWarehouse && rawRoomLabel === 'TRANG THIẾT BỊ'
          ? (cleanText(track.departmentName).toUpperCase() || 'KHO TỔNG QUẢN LÝ')
          : rawRoomLabel;

      computedRows.push({
      rowKey: track.trackKey,
      assetId: track.assetId,
      assetCode,
      assetCategory: rowAssetCategory,
      currentUser: cleanText(track.liveAsset?.currentUser || track.snapshot.currentUser),
      responsiblePerson: cleanText(track.liveAsset?.responsiblePerson || track.snapshot.responsiblePerson),
      name: displayName,
      useYear: finalUseYear,
      autoUseYear,
      code: '',
      unit: displayUnit,
      unitCost,
      bookQty,
      bookValue,
      bookRemainingPct: remainingPct,
      actualQty,
      actualValue,
      actualRemainingPct: remainingPct,
      diffQty,
      diffValue,
      diffRemainingPct: '',
      note: finalNote,
      autoNote: autoCombinedNote,
      locationPath: track.locationPath,
      roomLabel: resolvedRoomLabel,
      isHighlighted,
      eventsInYear
    });
  });

  // Sắp xếp danh mục tài sản: ưu tiên thứ tự Cơ sở 1 -> 7 (theo GHI CHÚ / Vị trí), sau đó theo bảng chữ cái tiếng Việt
  const getRowCampusOrder = (row) => {
    const noteOrder = extractCampusOrderNumber(row?.note);
    if (Number.isFinite(noteOrder)) return noteOrder;
    const locOrder = extractCampusOrderNumber(row?.locationPath);
    if (Number.isFinite(locOrder)) return locOrder;
    return extractCampusOrderNumber(row?.roomLabel);
  };

  computedRows.sort((a, b) => {
    const campA = getRowCampusOrder(a);
    const campB = getRowCampusOrder(b);
    if (campA !== campB) return campA - campB;
    return VI_COLLATOR.compare(a.name, b.name);
  });

  // 3. Chia nhóm mục La Mã (I, II, III...):
  // - Các tài sản phân loại "Tài sản cá nhân" được tách khỏi bảng chính C53-HD để xuất riêng ở khung Tài sản cá nhân
  // - Các tài sản phân loại "Công cụ dụng cụ" của Phòng/Khoa được tách thành 1 mục riêng: "CÔNG CỤ DỤNG CỤ:"
  // - Các tài sản còn lại:
  //   + Nếu chỉ có <= 1 phòng vị trí hoặc chọn chế độ 'single' -> gom chung vào "I. TRANG THIẾT BỊ:"
  //   + Nếu đơn vị có nhiều phòng / xưởng khác nhau -> tự động chia mục I, II, III... theo từng phòng
  const personalRows = computedRows
    .filter(r => r.assetCategory === 'Tài sản cá nhân')
    .map((r, idx) => ({ ...r, stt: idx + 1 }));
  const ccdcRows = computedRows.filter(r => r.assetCategory === 'Công cụ dụng cụ');
  const regularRows = computedRows.filter(
    r => r.assetCategory !== 'Công cụ dụng cụ' && r.assetCategory !== 'Tài sản cá nhân'
  );

  let sections = [];
  if (regularRows.length > 0) {
    const distinctRooms = Array.from(new Set(regularRows.map(r => r.roomLabel)));
    const shouldSplitByRoom =
      groupMode === 'by_room' ||
      (groupMode === 'auto' && distinctRooms.length > 1);

    if (!shouldSplitByRoom) {
      sections = [
        {
          roman: 'I',
          title: 'I. TRANG THIẾT BỊ:',
          rows: regularRows.map((r, idx) => ({ ...r, stt: idx + 1 }))
        }
      ];
    } else {
      const roomMap = new Map();
      regularRows.forEach(r => {
        const rKey = r.roomLabel || 'TRANG THIẾT BỊ';
        if (!roomMap.has(rKey)) roomMap.set(rKey, []);
        roomMap.get(rKey).push(r);
      });
      const getSectionCampusOrder = ([roomTitle, items]) => {
        const titleOrder = extractCampusOrderNumber(roomTitle);
        if (Number.isFinite(titleOrder)) return titleOrder;
        let minItemOrder = Infinity;
        for (const item of items) {
          const o = getRowCampusOrder(item);
          if (o < minItemOrder) minItemOrder = o;
        }
        return minItemOrder;
      };
      const sortedRoomEntries = Array.from(roomMap.entries()).sort((a, b) => {
        const campA = getSectionCampusOrder(a);
        const campB = getSectionCampusOrder(b);
        if (campA !== campB) return campA - campB;
        return VI_COLLATOR.compare(a[0], b[0]);
      });
      sections = sortedRoomEntries.map(([roomTitle, items], sIdx) => {
        const roman = toRoman(sIdx + 1);
        return {
          roman,
          title: `${roman}. ${roomTitle}:`,
          rows: items.map((r, idx) => ({ ...r, stt: idx + 1 }))
        };
      });
    }
  }

  if (ccdcRows.length > 0) {
    const ccdcRoman = toRoman(sections.length + 1);
    sections.push({
      roman: ccdcRoman,
      title: `${ccdcRoman}. CÔNG CỤ DỤNG CỤ:`,
      isCcdcSection: true,
      rows: ccdcRows.map((r, idx) => ({ ...r, stt: idx + 1 }))
    });
  }

  const flatRows = sections.flatMap(s => s.rows);
  const totals = flatRows.reduce(
    (acc, r) => ({
      bookQty: acc.bookQty + r.bookQty,
      bookValue: acc.bookValue + r.bookValue,
      actualQty: acc.actualQty + r.actualQty,
      actualValue: acc.actualValue + r.actualValue,
      diffQty: acc.diffQty + r.diffQty,
      diffValue: acc.diffValue + r.diffValue,
      changedCount: acc.changedCount + (r.isHighlighted ? 1 : 0)
    }),
    { bookQty: 0, bookValue: 0, actualQty: 0, actualValue: 0, diffQty: 0, diffValue: 0, changedCount: 0 }
  );

  return {
    year: targetYear,
    sections,
    flatRows,
    personalRows,
    totals
  };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatCurrencyPlain(val, showCost = true) {
  if (!showCost) return '';
  const n = Number(val) || 0;
  if (n === 0) return '';
  return new Intl.NumberFormat('vi-VN').format(n);
}

/**
 * Sinh mã HTML chuẩn cho In A4 / Xuất PDF / Xuất Word Mẫu số C53-HD
 */
export function buildC53PrintableHtml({
  dept,
  year,
  sections = [],
  committee = DEFAULT_C53_COMMITTEE,
  timeText = '',
  repInfo = null,
  highlightChanges = false,
  showCostValues = true,
  reportTitle = 'BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH',
  introSentence = ''
}) {
  const deptName = cleanText(dept?.name) || 'Phòng / Khoa';
  const effectiveTimeText = cleanText(timeText) || defaultInspectionTimeText(year);
  const effectiveRep = repInfo || getDefaultRepresentative(dept);
  const effectiveIntro = cleanText(introSentence) || `Đã tiến hành kiểm kê tài sản cố định ${deptName} và kết quả như sau:`;

  const committeeRowsHtml = (committee || []).map(m => `
    <tr>
      <td style="border:none; padding: 1.5px 4px 1.5px 18px; width: 34%;">${escapeHtml(m.prefix)} ${escapeHtml(m.name)}</td>
      <td style="border:none; padding: 1.5px 4px; width: 12%;">${escapeHtml(m.positionLabel || 'Chức vụ')}</td>
      <td style="border:none; padding: 1.5px 4px; width: 34%;">${escapeHtml(m.position)}</td>
      <td style="border:none; padding: 1.5px 4px; width: 20%;">${escapeHtml(m.role)}</td>
    </tr>
  `).join('');

  const bodyRowsHtml = (sections || []).map(sec => {
    const secHeader = `
      <tr>
        <td colspan="15" style="font-weight: bold; text-align: left; padding: 5px 6px; background: #ffffff;">
          ${escapeHtml(sec.title)}
        </td>
      </tr>
    `;
    const itemRows = (sec.rows || []).map(r => {
      const bgStyle = highlightChanges && r.isHighlighted ? 'background-color: #fef08a;' : '';
      return `
        <tr style="${bgStyle}">
          <td style="${bgStyle} text-align: center;">${r.stt}</td>
          <td style="${bgStyle} text-align: left;">${escapeHtml(r.name)}</td>
          <td style="${bgStyle} text-align: center;">${escapeHtml(r.useYear)}</td>
          <td style="${bgStyle} text-align: center;">${escapeHtml(r.code)}</td>
          <td style="${bgStyle} text-align: center;">${escapeHtml(r.unit)}</td>
          <td style="${bgStyle} text-align: center;">${r.bookQty}</td>
          <td style="${bgStyle} text-align: right;">${formatCurrencyPlain(r.bookValue, showCostValues)}</td>
          <td style="${bgStyle} text-align: center;">${escapeHtml(r.bookRemainingPct)}</td>
          <td style="${bgStyle} text-align: center;">${r.actualQty}</td>
          <td style="${bgStyle} text-align: right;">${formatCurrencyPlain(r.actualValue, showCostValues)}</td>
          <td style="${bgStyle} text-align: center;">${escapeHtml(r.actualRemainingPct)}</td>
          <td style="${bgStyle} text-align: center; font-weight: ${r.diffQty !== 0 ? 'bold' : 'normal'};">${r.diffQty}</td>
          <td style="${bgStyle} text-align: right;">${r.diffValue !== 0 ? formatCurrencyPlain(r.diffValue, showCostValues) : ''}</td>
          <td style="${bgStyle} text-align: center;">${escapeHtml(r.diffRemainingPct)}</td>
          <td style="${bgStyle} text-align: left;">${escapeHtml(r.note)}</td>
        </tr>
      `;
    }).join('');
    return secHeader + itemRows;
  }).join('');

  return `
    <div class="c53-print-root" style="font-family: 'Times New Roman', Times, serif; color: #000; font-size: 11pt; line-height: 1.35;">
      <table style="width: 100%; border-collapse: collapse; border: none; margin-bottom: 6px;">
        <tr>
          <td style="border: none; width: 55%; text-align: center; vertical-align: top; padding: 0;">
            <div style="font-size: 11pt;">TRƯỜNG CAO ĐẲNG BÁCH KHOA</div>
            <div style="font-size: 11pt;">NAM SÀI GÒN</div>
            <div style="font-size: 11pt; font-weight: bold;">PHÒNG QTTB - CSVC</div>
          </td>
          <td style="border: none; width: 45%; text-align: right; vertical-align: top; padding: 0; font-weight: bold; font-size: 11pt;">
            Mẫu số: C53-HD
          </td>
        </tr>
      </table>

      <div style="text-align: center; margin: 10px 0 8px;">
        <div style="font-size: 14pt; font-weight: bold; text-transform: uppercase;">${escapeHtml(reportTitle)}</div>
        <div style="font-size: 11pt; margin-top: 2px;">${escapeHtml(effectiveTimeText)}</div>
      </div>

      <div style="margin-bottom: 8px; font-size: 11pt;">
        <div style="font-weight: bold; margin-left: 12px;">Ban kiểm kê gồm:</div>
        <table style="width: 100%; border-collapse: collapse; border: none;">
          ${committeeRowsHtml}
        </table>
        <div style="font-weight: bold; margin-left: 12px; margin-top: 4px;">Đại diện ${escapeHtml(deptName)}</div>
        <table style="width: 100%; border-collapse: collapse; border: none;">
          <tr>
            <td style="border:none; padding: 1.5px 4px 1.5px 18px; width: 34%;">${escapeHtml(effectiveRep.repPrefix)} ${escapeHtml(effectiveRep.repName)}</td>
            <td style="border:none; padding: 1.5px 4px; width: 12%;">Chức vụ</td>
            <td style="border:none; padding: 1.5px 4px; width: 54%;">${escapeHtml(effectiveRep.repPosition)}</td>
          </tr>
        </table>
        <div style="margin-left: 12px; margin-top: 3px;">
          ${escapeHtml(effectiveIntro)}
        </div>
      </div>

      <table class="c53-grid-table" style="width: 100%; border-collapse: collapse; font-size: 10pt;">
        <thead>
          <tr>
            <th rowspan="2" style="width: 34px;">STT</th>
            <th rowspan="2" style="min-width: 210px;">DANH MỤC TÀI SẢN</th>
            <th rowspan="2" style="width: 54px;">NĂM<br/>SỬ<br/>DỤNG</th>
            <th rowspan="2" style="width: 78px;">MÃ SỐ<br/>TSCĐ</th>
            <th rowspan="2" style="width: 44px;">ĐVT</th>
            <th colspan="3">Theo sổ kế toán</th>
            <th colspan="3">Theo kiểm kê</th>
            <th colspan="3">Chênh lệch</th>
            <th rowspan="2" style="min-width: 140px;">GHI CHÚ</th>
          </tr>
          <tr>
            <th style="width: 42px;">Số<br/>lượng</th>
            <th style="width: 68px;">Nguyên<br/>giá</th>
            <th style="width: 48px;">Giá trị<br/>còn lại<br/>%</th>
            <th style="width: 42px;">Số<br/>lượng</th>
            <th style="width: 68px;">Nguyên<br/>giá</th>
            <th style="width: 48px;">Giá trị<br/>còn lại<br/>%</th>
            <th style="width: 42px;">Số<br/>lượng</th>
            <th style="width: 68px;">Nguyên<br/>giá</th>
            <th style="width: 48px;">Giá trị<br/>còn lại<br/>%</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
      </table>

      <table style="width: 100%; border-collapse: collapse; border: none; margin-top: 18px; text-align: center; font-weight: bold; font-size: 11pt;">
        <tr>
          <td style="border: none; width: 25%; vertical-align: top;">BAN KIỂM KÊ</td>
          <td style="border: none; width: 25%; vertical-align: top;">P.KH-TC</td>
          <td style="border: none; width: 25%; vertical-align: top;">P.QTTB - CSVC</td>
          <td style="border: none; width: 25%; vertical-align: top;">${escapeHtml(effectiveRep.signatureTitle)}</td>
        </tr>
        <tr>
          <td style="border: none; height: 75px;"></td>
          <td style="border: none; height: 75px;"></td>
          <td style="border: none; height: 75px;"></td>
          <td style="border: none; height: 75px;"></td>
        </tr>
      </table>
    </div>
  `;
}

/**
 * Mở cửa sổ In trực tiếp / Lưu PDF khổ A4 ngang (landscape) cho Biên bản Kiểm kê C53-HD
 */
export function printC53Form(params) {
  const htmlBody = buildC53PrintableHtml(params);
  const deptName = cleanText(params?.dept?.name) || 'Don_Vi';
  const year = params?.year || new Date().getFullYear();
  const titlePrefix = cleanText(params?.titlePrefix) || 'Biên bản kiểm kê C53-HD';

  const win = window.open('', '_blank');
  if (!win) {
    window.print();
    return;
  }

  win.document.write(`
    <!DOCTYPE html>
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(titlePrefix)} - ${escapeHtml(deptName)} - Năm ${year}</title>
        <style>
          @page {
            size: A4 landscape;
            margin: 10mm 10mm;
          }
          body {
            margin: 0;
            padding: 8px;
            font-family: 'Times New Roman', Times, serif;
            color: #000;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .c53-grid-table th,
          .c53-grid-table td {
            border: 1px solid #000;
            padding: 4px 5px;
            vertical-align: middle;
          }
          .c53-grid-table thead th {
            font-weight: bold;
            text-align: center;
            background: #ffffff;
          }
          .c53-grid-table tr {
            page-break-inside: avoid;
          }
        </style>
      </head>
      <body>
        ${htmlBody}
      </body>
    </html>
  `);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 300);
}

/**
 * Xuất file Excel (.xls) giữ nguyên chuẩn biểu mẫu C53-HD (15 cột, viền đen, phông Times New Roman)
 * VÀ nhúng công thức sống Excel `=I{row}-F{row}` (Theo kiểm kê - Theo sổ kế toán) cho TẤT CẢ các dòng tài sản!
 */
export function exportC53ToExcel({
  dept,
  year,
  sections = [],
  committee = DEFAULT_C53_COMMITTEE,
  timeText = '',
  repInfo = null,
  highlightChanges = false,
  showCostValues = true,
  reportTitle = 'BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH',
  introSentence = '',
  fileNamePrefix = 'Bien_Ban_Kiem_Ke_C53_HD',
  sheetNamePrefix = 'C53-HD'
}) {
  const deptName = cleanText(dept?.name) || 'Phòng / Khoa';
  const effectiveTimeText = cleanText(timeText) || defaultInspectionTimeText(year);
  const effectiveRep = repInfo || getDefaultRepresentative(dept);
  const effectiveIntro = cleanText(introSentence) || `Đã tiến hành kiểm kê tài sản cố định ${deptName} và kết quả như sau:`;

  // Đếm chính xác số dòng Excel (1-indexed) để công thức =I{r}-F{r} và SUM() khớp tuyệt đối 100%
  let currentExcelRow = 0;
  const excelTrList = [];

  const pushTr = (trHtml) => {
    currentExcelRow += 1;
    excelTrList.push(trHtml);
    return currentExcelRow;
  };

  // Dòng 1-3: Quốc hiệu / Tên trường + Mẫu số C53-HD
  pushTr(`
    <tr>
      <td colspan="6" style="border:none; text-align:center; font-size:11pt;">TRƯỜNG CAO ĐẲNG BÁCH KHOA</td>
      <td colspan="5" style="border:none;"></td>
      <td colspan="4" style="border:none; text-align:right; font-weight:bold; font-size:11pt;">Mẫu số: C53-HD</td>
    </tr>
  `);
  pushTr(`
    <tr>
      <td colspan="6" style="border:none; text-align:center; font-size:11pt;">NAM SÀI GÒN</td>
      <td colspan="9" style="border:none;"></td>
    </tr>
  `);
  pushTr(`
    <tr>
      <td colspan="6" style="border:none; text-align:center; font-weight:bold; font-size:11pt;">PHÒNG QTTB - CSVC</td>
      <td colspan="9" style="border:none;"></td>
    </tr>
  `);
  pushTr(`<tr><td colspan="15" style="border:none; height:8px;"></td></tr>`);

  // Tiêu đề chính & Thời điểm kiểm kê
  pushTr(`
    <tr>
      <td colspan="15" style="border:none; text-align:center; font-size:14pt; font-weight:bold;">${escapeHtml(reportTitle)}</td>
    </tr>
  `);
  pushTr(`
    <tr>
      <td colspan="15" style="border:none; text-align:center; font-size:11pt;">${escapeHtml(effectiveTimeText)}</td>
    </tr>
  `);
  pushTr(`<tr><td colspan="15" style="border:none; height:6px;"></td></tr>`);

  // Ban kiểm kê
  pushTr(`
    <tr>
      <td colspan="15" style="border:none; font-weight:bold; font-size:11pt;">Ban kiểm kê gồm:</td>
    </tr>
  `);
  (committee || []).forEach(m => {
    pushTr(`
      <tr>
        <td colspan="4" style="border:none; font-size:11pt;">${escapeHtml(m.prefix)} ${escapeHtml(m.name)}</td>
        <td colspan="2" style="border:none; font-size:11pt;">${escapeHtml(m.positionLabel || 'Chức vụ')}</td>
        <td colspan="5" style="border:none; font-size:11pt;">${escapeHtml(m.position)}</td>
        <td colspan="4" style="border:none; font-size:11pt;">${escapeHtml(m.role)}</td>
      </tr>
    `);
  });

  // Đại diện đơn vị
  pushTr(`
    <tr>
      <td colspan="15" style="border:none; font-weight:bold; font-size:11pt;">Đại diện ${escapeHtml(deptName)}</td>
    </tr>
  `);
  pushTr(`
    <tr>
      <td colspan="4" style="border:none; font-size:11pt;">${escapeHtml(effectiveRep.repPrefix)} ${escapeHtml(effectiveRep.repName)}</td>
      <td colspan="2" style="border:none; font-size:11pt;">Chức vụ</td>
      <td colspan="9" style="border:none; font-size:11pt;">${escapeHtml(effectiveRep.repPosition)}</td>
    </tr>
  `);
  pushTr(`
    <tr>
      <td colspan="15" style="border:none; font-size:11pt;">${escapeHtml(effectiveIntro)}</td>
    </tr>
  `);
  pushTr(`<tr><td colspan="15" style="border:none; height:6px;"></td></tr>`);

  // Header bảng 2 dòng (Cột A..O = 1..15:
  // A: STT, B: DANH MỤC, C: NĂM SD, D: MÃ SỐ, E: ĐVT,
  // F: Sổ KT - SL, G: Sổ KT - Nguyên giá, H: Sổ KT - % CL,
  // I: Kiểm kê - SL, J: Kiểm kê - Nguyên giá, K: Kiểm kê - % CL,
  // L: Chênh lệch - SL (=I{r}-F{r}), M: Chênh lệch - Nguyên giá (=J{r}-G{r}), N: Chênh lệch - % CL,
  // O: GHI CHÚ)
  const bdr = 'border:0.5pt solid #000000;';
  pushTr(`
    <tr style="font-weight:bold; text-align:center;">
      <td rowspan="2" style="${bdr}">STT</td>
      <td rowspan="2" style="${bdr}">DANH MỤC TÀI SẢN</td>
      <td rowspan="2" style="${bdr}">NĂM SỬ DỤNG</td>
      <td rowspan="2" style="${bdr}">MÃ SỐ TSCĐ</td>
      <td rowspan="2" style="${bdr}">ĐVT</td>
      <td colspan="3" style="${bdr}">Theo sổ kế toán</td>
      <td colspan="3" style="${bdr}">Theo kiểm kê</td>
      <td colspan="3" style="${bdr}">Chênh lệch</td>
      <td rowspan="2" style="${bdr}">GHI CHÚ</td>
    </tr>
  `);
  pushTr(`
    <tr style="font-weight:bold; text-align:center;">
      <td style="${bdr}">Số lượng</td>
      <td style="${bdr}">Nguyên giá</td>
      <td style="${bdr}">Giá trị còn lại %</td>
      <td style="${bdr}">Số lượng</td>
      <td style="${bdr}">Nguyên giá</td>
      <td style="${bdr}">Giá trị còn lại %</td>
      <td style="${bdr}">Số lượng</td>
      <td style="${bdr}">Nguyên giá</td>
      <td style="${bdr}">Giá trị còn lại %</td>
    </tr>
  `);

  (sections || []).forEach(sec => {
    pushTr(`
      <tr>
        <td colspan="15" style="${bdr} font-weight:bold; text-align:left;">${escapeHtml(sec.title)}</td>
      </tr>
    `);

    (sec.rows || []).forEach(r => {
      const rowNum = currentExcelRow + 1;
      const bg = highlightChanges && r.isHighlighted ? 'background:#ffff00;' : '';
      const hasCost = showCostValues && r.unitCost > 0;

      const bookValCell = hasCost
        ? `<td x:num="${r.bookValue}" style="${bdr}${bg} text-align:right; mso-number-format:'\\#\\,\\#\\#0';">${r.bookValue}</td>`
        : `<td style="${bdr}${bg}"></td>`;
      const actualValCell = hasCost
        ? `<td x:num="${r.actualValue}" style="${bdr}${bg} text-align:right; mso-number-format:'\\#\\,\\#\\#0';">${r.actualValue}</td>`
        : `<td style="${bdr}${bg}"></td>`;
      const diffValCell = hasCost
        ? `<td x:num="${r.diffValue}" x:fmla="=J${rowNum}-G${rowNum}" style="${bdr}${bg} text-align:right; mso-number-format:'\\#\\,\\#\\#0';">${r.diffValue}</td>`
        : `<td style="${bdr}${bg}"></td>`;

      pushTr(`
        <tr>
          <td x:num="${r.stt}" style="${bdr}${bg} text-align:center;">${r.stt}</td>
          <td style="${bdr}${bg} text-align:left;">${escapeHtml(r.name)}</td>
          <td style="${bdr}${bg} text-align:center; mso-number-format:'\\@';">${escapeHtml(r.useYear)}</td>
          <td style="${bdr}${bg} text-align:center; mso-number-format:'\\@';">${escapeHtml(r.code)}</td>
          <td style="${bdr}${bg} text-align:center;">${escapeHtml(r.unit)}</td>
          <td x:num="${r.bookQty}" style="${bdr}${bg} text-align:center;">${r.bookQty}</td>
          ${bookValCell}
          <td style="${bdr}${bg} text-align:center;">${escapeHtml(r.bookRemainingPct)}</td>
          <td x:num="${r.actualQty}" style="${bdr}${bg} text-align:center;">${r.actualQty}</td>
          ${actualValCell}
          <td style="${bdr}${bg} text-align:center;">${escapeHtml(r.actualRemainingPct)}</td>
          <td x:num="${r.diffQty}" x:fmla="=I${rowNum}-F${rowNum}" style="${bdr}${bg} text-align:center; font-weight:${r.diffQty !== 0 ? 'bold' : 'normal'};">${r.diffQty}</td>
          ${diffValCell}
          <td style="${bdr}${bg} text-align:center;">${escapeHtml(r.diffRemainingPct)}</td>
          <td style="${bdr}${bg} text-align:left;">${escapeHtml(r.note)}</td>
        </tr>
      `);
    });
  });

  pushTr(`<tr><td colspan="15" style="border:none; height:12px;"></td></tr>`);
  pushTr(`
    <tr style="font-weight:bold; text-align:center; font-size:11pt;">
      <td colspan="3" style="border:none;">BAN KIỂM KÊ</td>
      <td colspan="4" style="border:none;">P.KH-TC</td>
      <td colspan="4" style="border:none;">P.QTTB - CSVC</td>
      <td colspan="4" style="border:none;">${escapeHtml(effectiveRep.signatureTitle)}</td>
    </tr>
  `);

  const slug = removeVietnameseDiacritics(deptName).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const safePrefix = cleanText(fileNamePrefix) || 'Bien_Ban_Kiem_Ke_C53_HD';
  const fileName = `${safePrefix}_${slug}_Nam_${year}.xls`;
  const sheetTitle = `${cleanText(sheetNamePrefix) || 'C53-HD'} ${year}`.slice(0, 31);

  const fullExcelHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>${escapeHtml(sheetTitle)}</x:Name>
                <x:WorksheetOptions>
                  <x:PageSetup>
                    <x:Layout x:Orientation="Landscape"/>
                    <x:PageMargins x:Bottom="0.4" x:Left="0.35" x:Right="0.35" x:Top="0.4"/>
                  </x:PageSetup>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <style>
          @page {
            mso-page-orientation: landscape;
          }
          td, th {
            font-family: 'Times New Roman', Times, serif;
            font-size: 11pt;
            vertical-align: middle;
          }
        </style>
      </head>
      <body>
        <table>
          ${excelTrList.join('\n')}
        </table>
      </body>
    </html>
  `;

  return triggerBlobDownload(fullExcelHtml, 'application/vnd.ms-excel;charset=utf-8', fileName);
}

function triggerBlobDownload(content, mimeType, fileName) {
  const blob = new Blob(['\ufeff', content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return fileName;
}

/**
 * Xuất file Microsoft Word (.doc) chuẩn Mẫu C53-HD
 */
export function exportC53ToWord(params) {
  const htmlBody = buildC53PrintableHtml(params);
  const deptName = cleanText(params?.dept?.name) || 'Don_Vi';
  const year = params?.year || new Date().getFullYear();
  const slug = removeVietnameseDiacritics(deptName).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const safePrefix = cleanText(params?.fileNamePrefix) || 'Bien_Ban_Kiem_Ke_C53_HD';
  const fileName = `${safePrefix}_${slug}_Nam_${year}.doc`;

  const wordDoc = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <title>C53-HD ${escapeHtml(deptName)} ${year}</title>
        <style>
          @page Section1 {
            size: 29.7cm 21cm;
            mso-page-orientation: landscape;
            margin: 1.0cm 1.0cm 1.0cm 1.0cm;
          }
          div.Section1 { page: Section1; }
          .c53-grid-table {
            width: 100%;
            border-collapse: collapse;
          }
          .c53-grid-table th,
          .c53-grid-table td {
            border: 1px solid #000000;
            padding: 4px 5px;
          }
        </style>
      </head>
      <body>
        <div class="Section1">
          ${htmlBody}
        </div>
      </body>
    </html>
  `;

  return triggerBlobDownload(wordDoc, 'application/msword;charset=utf-8', fileName);
}

/**
 * Sinh mã HTML chuẩn cho Bảng Tài Sản Cá Nhân (4 cột: STT | TÊN TÀI SẢN | SỐ LƯỢNG | GHI CHÚ)
 * Trình bày trang nhã đồng bộ phong cách Mẫu C53-HD; phần chữ ký gồm P.QTTB và Phòng/Khoa.
 */
export function buildPersonalAssetsPrintableHtml({
  dept,
  rows = [],
  highlightChanges = false
}) {
  const deptName = cleanText(dept?.name) || 'PHÒNG / KHOA';
  const deptUpper = deptName.toUpperCase();

  const bodyRowsHtml = (rows || []).length === 0
    ? `
      <tr>
        <td colspan="4" style="text-align: center; font-style: italic; padding: 16px; color: #475569;">
          Không có tài sản cá nhân nào.
        </td>
      </tr>
    `
    : (rows || []).map(r => {
        const bgStyle = highlightChanges && r.isHighlighted ? 'background-color: #fef08a;' : '';
        return `
          <tr style="${bgStyle}">
            <td style="${bgStyle} text-align: center;">${r.stt}</td>
            <td style="${bgStyle} text-align: left;">${escapeHtml(r.name)}</td>
            <td style="${bgStyle} text-align: center; font-weight: ${r.diffQty !== 0 ? 'bold' : 'normal'}; color: ${r.actualQty === 0 ? '#b91c1c' : '#000'};">${r.actualQty}</td>
            <td style="${bgStyle} text-align: left;">${escapeHtml(r.note)}</td>
          </tr>
        `;
      }).join('');

  return `
    <div class="c53-print-root" style="font-family: 'Times New Roman', Times, serif; color: #000; font-size: 11.5pt; line-height: 1.38;">
      <table style="width: 100%; border-collapse: collapse; border: none; margin-bottom: 10px;">
        <tr>
          <td style="border: none; width: 55%; text-align: center; vertical-align: top; padding: 0;">
            <div style="font-size: 11pt;">TRƯỜNG CAO ĐẲNG BÁCH KHOA</div>
            <div style="font-size: 11pt;">NAM SÀI GÒN</div>
            <div style="font-size: 11pt; font-weight: bold;">PHÒNG QTTB - CSVC</div>
          </td>
          <td style="border: none; width: 45%;"></td>
        </tr>
      </table>

      <div style="text-align: center; margin: 12px 0 14px;">
        <div style="font-size: 14pt; font-weight: bold; text-transform: uppercase;">
          BẢNG TÀI SẢN CÁ NHÂN CỦA ${escapeHtml(deptUpper)}
        </div>
      </div>

      <table class="c53-grid-table" style="width: 100%; border-collapse: collapse; font-size: 11pt;">
        <thead>
          <tr>
            <th style="width: 52px;">STT</th>
            <th style="min-width: 240px;">TÊN TÀI SẢN</th>
            <th style="width: 105px;">SỐ LƯỢNG</th>
            <th style="min-width: 180px;">GHI CHÚ</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
      </table>

      <table style="width: 100%; border-collapse: collapse; border: none; margin-top: 24px; text-align: center; font-weight: bold; font-size: 11.5pt;">
        <tr>
          <td style="border: none; width: 50%; vertical-align: top;">P.QTTB</td>
          <td style="border: none; width: 50%; vertical-align: top;">${escapeHtml(deptUpper)}</td>
        </tr>
        <tr>
          <td style="border: none; height: 80px;"></td>
          <td style="border: none; height: 80px;"></td>
        </tr>
      </table>
    </div>
  `;
}

/**
 * In A4 / Lưu PDF Bảng Tài Sản Cá Nhân
 */
export function printPersonalAssetsForm(params) {
  const htmlBody = buildPersonalAssetsPrintableHtml(params);
  const deptName = cleanText(params?.dept?.name) || 'Don_Vi';
  const year = params?.year || new Date().getFullYear();

  const win = window.open('', '_blank');
  if (!win) {
    window.print();
    return;
  }

  win.document.write(`
    <!DOCTYPE html>
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <title>Bảng Tài Sản Cá Nhân - ${escapeHtml(deptName)} - Năm ${year}</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 14mm 12mm;
          }
          body {
            margin: 0;
            padding: 8px;
            font-family: 'Times New Roman', Times, serif;
            color: #000;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .c53-grid-table th,
          .c53-grid-table td {
            border: 1px solid #000;
            padding: 6px 8px;
            vertical-align: middle;
          }
          .c53-grid-table thead th {
            font-weight: bold;
            text-align: center;
            background: #ffffff;
          }
          .c53-grid-table tr {
            page-break-inside: avoid;
          }
        </style>
      </head>
      <body>
        ${htmlBody}
      </body>
    </html>
  `);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 300);
}

/**
 * Xuất file Excel (.xls) Bảng Tài Sản Cá Nhân đúng mẫu 4 cột
 */
export function exportPersonalAssetsToExcel({
  dept,
  year,
  rows = [],
  highlightChanges = false
}) {
  const deptName = cleanText(dept?.name) || 'PHÒNG / KHOA';
  const deptUpper = deptName.toUpperCase();
  const y = year || new Date().getFullYear();
  const bdr = 'border:0.5pt solid #000000;';

  const excelTrList = [
    `<tr><td colspan="2" style="border:none; text-align:center; font-size:11pt;">TRƯỜNG CAO ĐẲNG BÁCH KHOA</td><td colspan="2" style="border:none;"></td></tr>`,
    `<tr><td colspan="2" style="border:none; text-align:center; font-size:11pt;">NAM SÀI GÒN</td><td colspan="2" style="border:none;"></td></tr>`,
    `<tr><td colspan="2" style="border:none; text-align:center; font-weight:bold; font-size:11pt;">PHÒNG QTTB - CSVC</td><td colspan="2" style="border:none;"></td></tr>`,
    `<tr><td colspan="4" style="border:none; height:10px;"></td></tr>`,
    `<tr><td colspan="4" style="border:none; text-align:center; font-size:14pt; font-weight:bold;">BẢNG TÀI SẢN CÁ NHÂN CỦA ${escapeHtml(deptUpper)}</td></tr>`,
    `<tr><td colspan="4" style="border:none; height:8px;"></td></tr>`,
    `<tr style="font-weight:bold; text-align:center;">
      <td style="${bdr} width:55px;">STT</td>
      <td style="${bdr} width:280px;">TÊN TÀI SẢN</td>
      <td style="${bdr} width:100px;">SỐ LƯỢNG</td>
      <td style="${bdr} width:240px;">GHI CHÚ</td>
    </tr>`
  ];

  (rows || []).forEach(r => {
    const bg = highlightChanges && r.isHighlighted ? 'background:#ffff00;' : '';
    excelTrList.push(`
      <tr>
        <td x:num="${r.stt}" style="${bdr}${bg} text-align:center;">${r.stt}</td>
        <td style="${bdr}${bg} text-align:left;">${escapeHtml(r.name)}</td>
        <td x:num="${r.actualQty}" style="${bdr}${bg} text-align:center;">${r.actualQty}</td>
        <td style="${bdr}${bg} text-align:left;">${escapeHtml(r.note)}</td>
      </tr>
    `);
  });

  excelTrList.push(`<tr><td colspan="4" style="border:none; height:18px;"></td></tr>`);
  excelTrList.push(`
    <tr style="font-weight:bold; text-align:center; font-size:11pt;">
      <td colspan="2" style="border:none;">P.QTTB</td>
      <td colspan="2" style="border:none;">${escapeHtml(deptUpper)}</td>
    </tr>
  `);

  const slug = removeVietnameseDiacritics(deptName).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const fileName = `Bang_Tai_San_Ca_Nhan_${slug}_Nam_${y}.xls`;
  const sheetTitle = `TS_CaNhan ${y}`.slice(0, 31);

  const fullExcelHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>${escapeHtml(sheetTitle)}</x:Name>
                <x:WorksheetOptions>
                  <x:PageSetup>
                    <x:Layout x:Orientation="Landscape"/>
                    <x:PageMargins x:Bottom="0.4" x:Left="0.35" x:Right="0.35" x:Top="0.4"/>
                  </x:PageSetup>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <style>
          @page {
            mso-page-orientation: landscape;
          }
          td, th {
            font-family: 'Times New Roman', Times, serif;
            font-size: 11pt;
            vertical-align: middle;
          }
        </style>
      </head>
      <body>
        <table>
          ${excelTrList.join('\n')}
        </table>
      </body>
    </html>
  `;

  return triggerBlobDownload(fullExcelHtml, 'application/vnd.ms-excel;charset=utf-8', fileName);
}

/**
 * Xuất file Microsoft Word (.doc) Bảng Tài Sản Cá Nhân
 */
export function exportPersonalAssetsToWord(params) {
  const htmlBody = buildPersonalAssetsPrintableHtml(params);
  const deptName = cleanText(params?.dept?.name) || 'Don_Vi';
  const year = params?.year || new Date().getFullYear();
  const slug = removeVietnameseDiacritics(deptName).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const fileName = `Bang_Tai_San_Ca_Nhan_${slug}_Nam_${year}.doc`;

  const wordDoc = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <title>Bảng Tài Sản Cá Nhân ${escapeHtml(deptName)} ${year}</title>
        <style>
          @page Section1 {
            size: 21cm 29.7cm;
            margin: 1.4cm 1.2cm 1.4cm 1.2cm;
          }
          div.Section1 { page: Section1; }
          .c53-grid-table {
            width: 100%;
            border-collapse: collapse;
          }
          .c53-grid-table th,
          .c53-grid-table td {
            border: 1px solid #000000;
            padding: 6px 8px;
          }
        </style>
      </head>
      <body>
        <div class="Section1">
          ${htmlBody}
        </div>
      </body>
    </html>
  `;

  return triggerBlobDownload(wordDoc, 'application/msword;charset=utf-8', fileName);
}
