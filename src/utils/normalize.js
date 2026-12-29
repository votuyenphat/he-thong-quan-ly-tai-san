// src/utils/normalize.js
// Xử lý chuẩn hóa chuỗi tiếng Việt (Unicode NFC vs NFD), loại bỏ ký tự ẩn, khoảng trắng không ngắt (NBSP)

const SPECIAL_SPACES_RE = /[\u00A0\u1680\u180E\u2000-\u200B\u202F\u205F\u3000\uFEFF]/g;
const MULTI_SPACES_RE = /\s+/g;
const DIACRITICS_RE = /[\u0300-\u036f]/g;

// Tái sử dụng Intl.Collator dùng chung thay vì khởi tạo lại ở mỗi phép localeCompare trong sort
const VI_COLLATOR_NUMERIC = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
const VI_COLLATOR_ALPHA = new Intl.Collator('vi', { sensitivity: 'base' });

const CANONICAL_STATUS_SET = new Set([
  'Đang sử dụng',
  'Trong kho',
  'Điều chuyển',
  'Chờ thanh lý',
  'Đã thanh lý',
  'Đã thu hồi',
  'Mất'
]);

const CANONICAL_CONDITION_SET = new Set([
  'Tốt',
  'Khá',
  'Hỏng nhẹ',
  'Hỏng nặng',
  'Không sử dụng được'
]);

export const ASSET_CATEGORIES = [
  'Công cụ dụng cụ',
  'Tài sản hay điều chuyển',
  'Tài sản cá nhân'
];

export const UNCLASSIFIED_CATEGORY_LABEL = 'Không phân loại';

const CANONICAL_ASSET_CATEGORY_SET = new Set(ASSET_CATEGORIES);

// Cache tham chiếu các object tài sản đã qua sanitizeAsset để bỏ qua chuẩn hóa lặp lại O(1)
const SANITIZED_ASSET_CACHE = new WeakSet();

/**
 * Chuẩn hóa chuỗi văn bản:
 * 1. Chuyển Unicode NFD (tổ hợp) -> Unicode NFC (dựng sẵn)
 * 2. Thay thế non-breaking spaces (\u00A0), zero-width spaces (\u200B), BOM (\uFEFF) thành khoảng trắng thường
 * 3. Loại bỏ khoảng trắng thừa ở đầu, cuối và giữa chuỗi
 */
export function cleanText(str) {
  if (str === null || str === undefined || str === '') return '';
  const raw = typeof str === 'string' ? str : String(str);
  return raw
    .normalize('NFC')
    .replace(SPECIAL_SPACES_RE, ' ')
    .trim()
    .replace(MULTI_SPACES_RE, ' ');
}

/**
 * Loại bỏ dấu tiếng Việt để so sánh fuzzy / tìm kiếm
 */
export function removeVietnameseDiacritics(str) {
  if (!str) return '';
  return cleanText(str)
    .normalize('NFD')
    .replace(DIACRITICS_RE, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * So sánh 2 chuỗi bất kỳ sau khi chuẩn hóa NFC và không phân biệt hoa thường
 */
export function isEqualNormalized(a, b) {
  return cleanText(a).toLowerCase() === cleanText(b).toLowerCase();
}

/**
 * Chuẩn hóa trạng thái tài sản về các trạng thái chuẩn hệ thống
 * Hệ thống hỗ trợ:
 * - 'Đang sử dụng'
 * - 'Trong kho'
 * - 'Điều chuyển'
 * - 'Chờ thanh lý'
 * - 'Đã thanh lý'
 * - 'Đã thu hồi'
 * - 'Mất'
 */
export function canonicalStatus(raw) {
  if (!raw) return '';
  if (typeof raw === 'string' && CANONICAL_STATUS_SET.has(raw)) return raw;

  const cleaned = cleanText(raw);
  if (CANONICAL_STATUS_SET.has(cleaned)) return cleaned;

  const lower = cleaned.toLowerCase();
  const noDau = removeVietnameseDiacritics(lower);

  if (lower.includes('đang sử dụng') || noDau.includes('dang su dung') || noDau.includes('su dung')) {
    return 'Đang sử dụng';
  }
  if (lower.includes('trong kho') || noDau.includes('trong kho')) {
    return 'Trong kho';
  }
  if (lower.includes('điều chuyển') || noDau.includes('dieu chuyen')) {
    return 'Điều chuyển';
  }
  if (lower.includes('chờ thanh lý') || noDau.includes('cho thanh ly')) {
    return 'Chờ thanh lý';
  }
  if (lower.includes('đã thanh lý') || noDau.includes('da thanh ly')) {
    return 'Đã thanh lý';
  }
  if (lower.includes('đã thu hồi') || noDau.includes('da thu hoi') || noDau.includes('thu hoi')) {
    return 'Đã thu hồi';
  }
  if (lower.includes('mất') || noDau.includes('mat')) {
    return 'Mất';
  }

  return cleaned;
}

/**
 * Chuẩn hóa tình trạng kỹ thuật về các chuẩn hệ thống
 * - 'Tốt'
 * - 'Khá'
 * - 'Hỏng nhẹ'
 * - 'Hỏng nặng'
 * - 'Không sử dụng được'
 */
export function canonicalCondition(raw) {
  if (!raw) return '';
  if (typeof raw === 'string' && CANONICAL_CONDITION_SET.has(raw)) return raw;

  const cleaned = cleanText(raw);
  if (CANONICAL_CONDITION_SET.has(cleaned)) return cleaned;

  const lower = cleaned.toLowerCase();
  const noDau = removeVietnameseDiacritics(lower);

  if (lower.includes('không sử dụng được') || noDau.includes('khong su dung duoc')) {
    return 'Không sử dụng được';
  }
  if (lower.includes('hỏng nặng') || noDau.includes('hong nang')) {
    return 'Hỏng nặng';
  }
  if (lower.includes('hỏng nhẹ') || noDau.includes('hong nhe')) {
    return 'Hỏng nhẹ';
  }
  if (lower.includes('khá') || noDau.includes('kha')) {
    return 'Khá';
  }
  if (lower.includes('tốt') || noDau.includes('tot')) {
    return 'Tốt';
  }

  return cleaned;
}

/**
 * Chuẩn hóa phân loại quản lý tài sản về 3 nhóm chuẩn hệ thống:
 * - 'Công cụ dụng cụ'
 * - 'Tài sản hay điều chuyển'
 * - 'Tài sản cá nhân'
 * Trả về '' nếu tài sản cũ chưa được phân loại.
 */
export function canonicalAssetCategory(raw) {
  if (!raw) return '';
  if (typeof raw === 'string' && CANONICAL_ASSET_CATEGORY_SET.has(raw)) return raw;

  const cleaned = cleanText(raw);
  if (!cleaned) return '';
  if (CANONICAL_ASSET_CATEGORY_SET.has(cleaned)) return cleaned;

  const lower = cleaned.toLowerCase();
  const noDau = removeVietnameseDiacritics(lower);

  if (
    lower.includes('công cụ') ||
    lower.includes('dụng cụ') ||
    noDau.includes('cong cu') ||
    noDau.includes('dung cu') ||
    noDau === 'ccdc'
  ) {
    return 'Công cụ dụng cụ';
  }
  if (
    lower.includes('điều chuyển') ||
    noDau.includes('dieu chuyen') ||
    noDau.includes('luan chuyen')
  ) {
    return 'Tài sản hay điều chuyển';
  }
  if (
    lower.includes('cá nhân') ||
    noDau.includes('ca nhan')
  ) {
    return 'Tài sản cá nhân';
  }

  return '';
}

/**
 * Kiểm tra tài sản (hoặc tên phân loại) có thuộc nhóm "Tài sản hay điều chuyển" hay không
 */
export function isFrequentlyTransferredCategory(assetOrCategory) {
  const raw =
    assetOrCategory && typeof assetOrCategory === 'object'
      ? assetOrCategory.assetCategory
      : assetOrCategory;
  return canonicalAssetCategory(raw) === 'Tài sản hay điều chuyển';
}

/**
 * Lấy vị trí hiển thị hiệu lực của tài sản:
 * - Nhóm "Tài sản hay điều chuyển": chỉ hiển thị theo Phòng/Ban quản lý (không gắn vị trí phòng cụ thể)
 * - Các nhóm khác: hiển thị đường dẫn vị trí cụ thể
 */
export function getAssetDisplayLocation(asset) {
  if (!asset || typeof asset !== 'object') return '';
  if (isFrequentlyTransferredCategory(asset)) {
    return cleanText(asset.departmentName);
  }
  return cleanText(asset.locationPath);
}

/**
 * Trích xuất năm hợp lệ (4 chữ số từ 1900 đến 2100), trả về null nếu trống hoặc "Chưa xuất"
 */
export function resolveValidYear(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isInteger(val) && val >= 1900 && val <= 2100) return val;
  const match = String(val).match(/\b(19\d{2}|20\d{2}|2100)\b/);
  if (match) return Number(match[1]);
  const n = Number(val);
  if (!isNaN(n) && n >= 1900 && n <= 2100) return Math.floor(n);
  return null;
}

/**
 * Chuẩn hóa toàn bộ thông tin 1 tài sản
 * - Nếu Năm xuất kho chưa nhập / để trống / "Chưa xuất" -> tự động lấy theo Năm nhập kho
 */
export function sanitizeAsset(asset) {
  if (!asset || typeof asset !== 'object') return asset;
  if (SANITIZED_ASSET_CACHE.has(asset)) return asset;

  const resolvedImportYear =
    resolveValidYear(asset.importYear) ||
    resolveValidYear(asset.purchaseYear) ||
    resolveValidYear(asset.importDate) ||
    resolveValidYear(asset.purchaseDate);

  const explicitExportYear = resolveValidYear(asset.exportYear);
  const resolvedExportYear = explicitExportYear || resolvedImportYear || null;
  const resolvedC53UseYear = resolveValidYear(asset.c53UseYear);

  const resolvedAssetCategory = canonicalAssetCategory(asset.assetCategory);
  const resolvedLocationPath = cleanText(asset.locationPath);

  const sanitized = {
    ...asset,
    code: cleanText(asset.code),
    name: cleanText(asset.name),
    type: cleanText(asset.type),
    assetCategory: resolvedAssetCategory,
    brand: cleanText(asset.brand),
    unit: cleanText(asset.unit) || 'Cái',
    ...(resolvedImportYear ? { importYear: resolvedImportYear } : {}),
    exportYear: resolvedExportYear,
    ...('c53UseYear' in asset ? { c53UseYear: resolvedC53UseYear ? String(resolvedC53UseYear) : '' } : {}),
    departmentName: cleanText(asset.departmentName),
    departmentId: cleanText(asset.departmentId),
    locationPath: resolvedLocationPath,
    responsiblePerson: cleanText(asset.responsiblePerson),
    currentUser: cleanText(asset.currentUser),
    condition: canonicalCondition(asset.condition) || cleanText(asset.condition) || 'Tốt',
    status: canonicalStatus(asset.status) || cleanText(asset.status) || 'Đang sử dụng',
    notes: cleanText(asset.notes),
    fundingSource: cleanText(asset.fundingSource),
    trainingSuitability: cleanText(asset.trainingSuitability) || 'Phù hợp đào tạo',
    technicalSpecs: cleanText(asset.technicalSpecs),
    obsoleteReason: cleanText(asset.obsoleteReason),
    maintenanceStatus: cleanText(asset.maintenanceStatus) || 'Bình thường'
  };

  SANITIZED_ASSET_CACHE.add(sanitized);
  return sanitized;
}

/**
 * Chuẩn hóa danh sách tài sản
 */
export function sanitizeAssetList(assets) {
  if (!Array.isArray(assets)) return [];
  return assets.map(sanitizeAsset);
}

const COMPACT_OMIT_EMPTY_KEYS = [
  'brand',
  'notes',
  'importDate',
  'purchaseDate',
  'assetCategory',
  'obsoleteReason',
  'technicalSpecs',
  'c53UseYear',
  'remainingPercent',
  'fundingSource'
];

const COMPACT_OMIT_NULL_KEYS = [
  'purchaseYear',
  'lifespanYears',
  'exportYear',
  'importYear'
];

/**
 * Thu gọn bản ghi tài sản trước khi đẩy lên Cloud (bỏ các trường rỗng/mặc định) để giảm ~25-35% dung lượng JSON.
 */
export function compactAssetForStorage(asset) {
  if (!asset || typeof asset !== 'object') return asset;
  const out = { ...asset };

  for (const k of COMPACT_OMIT_EMPTY_KEYS) {
    if (out[k] === '' || out[k] === null || out[k] === undefined) {
      delete out[k];
    }
  }
  for (const k of COMPACT_OMIT_NULL_KEYS) {
    if (out[k] === null || out[k] === undefined || out[k] === '') {
      delete out[k];
    }
  }
  if (Array.isArray(out.documents) && out.documents.length === 0) {
    delete out.documents;
  }
  if (out.maintenanceStatus === 'Bình thường') {
    delete out.maintenanceStatus;
  }
  if (out.trainingSuitability === 'Phù hợp đào tạo') {
    delete out.trainingSuitability;
  }
  return out;
}

/**
 * Khôi phục đầy đủ các trường mặc định sau khi đọc bản ghi tài sản thu gọn từ Cloud.
 */
export function hydrateCompactAsset(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  return sanitizeAsset({
    brand: '',
    notes: '',
    importDate: '',
    purchaseDate: '',
    purchaseYear: null,
    lifespanYears: null,
    importYear: null,
    exportYear: null,
    c53UseYear: '',
    remainingPercent: '',
    documents: [],
    ...raw
  });
}

function compactSnapshotForStorage(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  const out = {};
  for (const [k, v] of Object.entries(snap)) {
    if (v === '' || v === null || v === undefined) continue;
    out[k] = v;
  }
  return out;
}

function hydrateSnapshotFromStorage(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  return {
    notes: '',
    c53UseYear: '',
    importYear: null,
    assetCategory: '',
    remainingPercent: '',
    ...snap
  };
}

/**
 * Thu gọn bản ghi c53Event trước khi lưu (bỏ trường rỗng & loại trùng lặp prevAssetSnapshot).
 */
export function compactC53EventForStorage(ev) {
  if (!ev || typeof ev !== 'object') return ev;
  const out = { ...ev };
  if (out.subReason === '') delete out.subReason;
  if (out.noteText === '') delete out.noteText;

  const compactSnap = out.assetSnapshot ? compactSnapshotForStorage(out.assetSnapshot) : null;
  if (compactSnap) out.assetSnapshot = compactSnap;

  if (out.prevAssetSnapshot && typeof out.prevAssetSnapshot === 'object') {
    const compactPrev = compactSnapshotForStorage(out.prevAssetSnapshot);
    if (compactSnap && JSON.stringify(compactPrev) === JSON.stringify(compactSnap)) {
      delete out.prevAssetSnapshot;
      out._samePrev = 1;
    } else {
      out.prevAssetSnapshot = compactPrev;
    }
  }
  return out;
}

/**
 * Khôi phục bản ghi c53Event đầy đủ sau khi đọc từ lưu trữ thu gọn.
 */
export function hydrateC53Event(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const out = { ...raw };
  if (!('noteText' in out)) out.noteText = '';

  const hydratedSnap = out.assetSnapshot ? hydrateSnapshotFromStorage(out.assetSnapshot) : null;
  if (hydratedSnap) out.assetSnapshot = hydratedSnap;

  if (out._samePrev) {
    delete out._samePrev;
    if (hydratedSnap) {
      out.prevAssetSnapshot = { ...hydratedSnap };
    }
  } else if (out.prevAssetSnapshot) {
    out.prevAssetSnapshot = hydrateSnapshotFromStorage(out.prevAssetSnapshot);
  }
  return out;
}

/**
 * Sắp xếp danh sách tài sản theo Tên tài sản dạng A-Z (hoặc Z-A) chuẩn tiếng Việt tự nhiên.
 * Cùng tên tài sản thì sắp xếp tiếp theo Mã tài sản.
 */
export function sortAssetsAlphabetically(list = [], direction = 'asc') {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? [...list] : [];
  const factor = direction === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => {
    const nameCmp = VI_COLLATOR_NUMERIC.compare(cleanText(a?.name), cleanText(b?.name));
    if (nameCmp !== 0) return nameCmp * factor;
    return VI_COLLATOR_NUMERIC.compare(cleanText(a?.code), cleanText(b?.code)) * factor;
  });
}

/**
 * Đếm số lượng vật tư / tài sản trực thuộc phòng ban (so khớp cả id và name đã chuẩn hóa)
 */
export function getDepartmentAssetCount(dept, assets = []) {
  if (!dept || !Array.isArray(assets)) return 0;
  const deptIdClean = cleanText(dept.id).toLowerCase();
  const deptNameClean = cleanText(dept.name).toLowerCase();
  return assets.filter(a => {
    if (!a || a.hiddenFromCatalog === true || Number(a.quantity ?? 1) <= 0) return false;
    const st = canonicalStatus(a.status);
    if (st === 'Đã thanh lý' || st === 'Đã thu hồi' || cleanText(a.status) === 'Đã giảm') return false;
    const aDeptId = cleanText(a.departmentId).toLowerCase();
    const aDeptName = cleanText(a.departmentName).toLowerCase();
    return (deptIdClean && aDeptId === deptIdClean) || (deptNameClean && aDeptName === deptNameClean);
  }).length;
}

/**
 * Phân loại phòng ban:
 * true: Khối Khoa đào tạo
 * false: Khối Phòng / Ban chức năng
 */
export function isKhoaDepartment(name = '') {
  const l = cleanText(name).toLowerCase();
  if (!l) return false;

  // Nếu tên bắt đầu bằng "Phòng", "Ban", "Trung tâm", "Văn phòng", "Tổ"
  // => Chắc chắn là Khối Phòng / Ban chức năng (ví dụ: "Phòng Khoa học Công nghệ", "Phòng KHCN", "Ban Quản trị")
  if (/^(phòng|phong|ban|trung tâm|trung tam|văn phòng|van phong|tổ|to)\b/i.test(l)) {
    return false;
  }

  // Nếu bắt đầu bằng "Khoa học" (nhưng không phải "Khoa Khoa học...")
  // => Từ "Khoa học" mang nghĩa khoa học / công nghệ (science), không phải đơn vị "Khoa" (faculty)
  if (/^khoa\s+học\b/i.test(l) || /^khoa\s+hoc\b/i.test(l)) {
    return false;
  }

  // Bắt đầu bằng đơn vị "Khoa" (ví dụ: "Khoa CNTT", "Khoa Điện", "Khoa Khoa học Ứng dụng")
  if (/^khoa\b/i.test(l)) {
    return true;
  }

  // Nếu có từ "Khoa" đứng riêng nhưng KHÔNG phải là "Khoa học"
  if (/\bkhoa\b/i.test(l) && !/\bkhoa\s+học\b/i.test(l) && !/\bkhoa\s+hoc\b/i.test(l)) {
    return true;
  }

  return false;
}

/**
 * Sắp xếp danh sách phòng ban:
 * 1. Khối Phòng / Ban (xếp trước) theo thứ tự số lượng vật tư giảm dần (nhiều vật tư lên đầu)
 * 2. Khối Khoa (xếp sau) theo thứ tự số lượng vật tư giảm dần
 * Nếu cùng số lượng thì sắp xếp theo bảng chữ cái tiếng Việt.
 */
export function sortDepartments(departments, assets = []) {
  if (!Array.isArray(departments)) return [];
  if (departments.length <= 1) return [...departments];

  // Chuẩn hóa thông tin phòng ban của tài sản 1 lần duy nhất O(N)
  const assetDeptPairs = Array.isArray(assets)
    ? assets.map(a => ({
        id: cleanText(a?.departmentId).toLowerCase(),
        name: cleanText(a?.departmentName).toLowerCase()
      }))
    : [];

  const decorated = departments.map(dept => {
    const cleanName = cleanText(dept?.name);
    const deptIdClean = cleanText(dept?.id).toLowerCase();
    const deptNameClean = cleanName.toLowerCase();
    let count = 0;
    for (let i = 0; i < assetDeptPairs.length; i++) {
      const pair = assetDeptPairs[i];
      if ((deptIdClean && pair.id === deptIdClean) || (deptNameClean && pair.name === deptNameClean)) {
        count++;
      }
    }
    return {
      dept,
      cleanName,
      group: isKhoaDepartment(cleanName) ? 1 : 0,
      count
    };
  });

  decorated.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    if (b.count !== a.count) return b.count - a.count;
    return VI_COLLATOR_ALPHA.compare(a.cleanName, b.cleanName);
  });

  return decorated.map(item => item.dept);
}

/**
 * Kiểm tra xem vị trí có phải là Bãi xe không (Bãi xe, Bãi đỗ xe, Bãi giữ xe, Nhà xe...)
 */
export function isBaiXeLocation(name = '') {
  const n = cleanText(name).toLowerCase();
  return (
    n.includes('bãi xe') || n.includes('bai xe') ||
    n.includes('bãi đỗ') || n.includes('bai do') ||
    n.includes('bãi giữ') || n.includes('bai giu') ||
    n.includes('nhà xe') || n.includes('nha xe')
  );
}

/**
 * Chuẩn hóa khóa so sánh cho cấp Khu / Tòa:
 * Quy tắc: Bãi xe luôn nằm ở vị trí ngay phía dưới Khu D
 */
function getAreaSortKey(name = '') {
  const clean = cleanText(name);
  const lower = clean.toLowerCase();

  // Bãi xe: gán khóa để luôn nằm ngay phía dưới Khu D
  if (isBaiXeLocation(clean)) {
    return `khu d_z_baixe_${lower}`;
  }

  // Khu / Tòa / Block + ký hiệu (A, B, C, D, E hoặc 1, 2...)
  const match = lower.match(/^(khu|tòa|toa|block)\s*([a-z0-9]+)/i);
  if (match) {
    const ident = match[2];
    const padded = /^\d+$/.test(ident) ? ident.padStart(5, '0') : ident;
    return `khu ${padded}`;
  }

  return lower;
}

/**
 * So sánh 2 node cấp Khu / Tòa (Area)
 */
export function compareAreaNodes(a, b) {
  const keyA = getAreaSortKey(a.name);
  const keyB = getAreaSortKey(b.name);
  return VI_COLLATOR_NUMERIC.compare(keyA, keyB);
}

/**
 * Tính trọng số sắp xếp cấp Tầng (Floor)
 */
export function getFloorSortKey(name = '') {
  const clean = cleanText(name).toLowerCase();
  // Tầng hầm
  if (clean.includes('hầm') || clean.includes('ham') || clean.includes('b1') || clean.includes('b2')) {
    const numMatch = clean.match(/\d+/);
    const num = numMatch ? parseInt(numMatch[0], 10) : 1;
    return -100 + num;
  }
  // Tầng trệt / Tầng G
  if (clean.includes('trệt') || clean.includes('tret') || /\bg\b/.test(clean) || clean.includes('ground')) {
    return 0;
  }
  // Tầng lửng
  if (clean.includes('lửng') || clean.includes('lung')) {
    return 0.5;
  }
  // Tầng 1, 2, 3...
  const numMatch = clean.match(/\d+/);
  if (numMatch) {
    return parseInt(numMatch[0], 10);
  }
  // Sân thượng
  if (clean.includes('thượng') || clean.includes('thuong') || clean.includes('rooftop')) {
    return 999;
  }
  return 500;
}

/**
 * So sánh 2 node cấp Tầng (Floor)
 */
export function compareFloorNodes(a, b) {
  const rankA = getFloorSortKey(a.name);
  const rankB = getFloorSortKey(b.name);
  if (rankA !== rankB) return rankA - rankB;
  return VI_COLLATOR_NUMERIC.compare(cleanText(a.name), cleanText(b.name));
}

/**
 * Phân cấp phòng trong tầng:
 * Quy tắc: Phòng số trước, tới phòng chữ
 * - Phòng số: có chứa chữ số trong tên (101, 102, P.101, Phòng 101, A1.01, Giảng đường B2.01, Lab 201...)
 * - Phòng chữ: không chứa chữ số trong tên (Hội trường, Kho, Phòng Họp, Văn phòng Khoa, Phòng A, Phòng B...)
 */
export function getRoomSortRank(name = '') {
  const clean = cleanText(name);
  // Không có chữ số nào: PHÒNG CHỮ (xếp sau)
  if (!/\d/.test(clean)) return 3;

  // Bắt đầu bằng số thuần túy (ví dụ: "101", "102", "102A") -> ưu tiên cao nhất
  if (/^\s*\d/.test(clean)) return 0;

  // Bắt đầu bằng tiền tố phòng + số (ví dụ: "P.101", "Phòng 101", "P101", "Lab 101") -> ưu tiên thứ 2
  if (/^\s*(phòng|phong|p\.?|lab)\s*\d/i.test(clean)) return 1;

  // Các phòng có số khác (ví dụ: "Giảng đường B2.01", "A1.01") -> ưu tiên thứ 3
  return 2;
}

/**
 * So sánh 2 phòng trong tầng: phòng số trước, tới phòng chữ
 */
export function compareRoomNodes(a, b) {
  const rankA = getRoomSortRank(a.name);
  const rankB = getRoomSortRank(b.name);

  // Phòng số (ranks 0, 1, 2) xếp trước phòng chữ (rank 3)
  if (rankA !== rankB) return rankA - rankB;

  // Cùng nhóm phòng số: sắp xếp số tự nhiên (101 < 102, 2 < 10)
  if (rankA < 3) {
    return VI_COLLATOR_NUMERIC.compare(cleanText(a.name), cleanText(b.name));
  }

  // Cùng nhóm phòng chữ: sắp xếp theo bảng chữ cái tiếng Việt
  return VI_COLLATOR_ALPHA.compare(cleanText(a.name), cleanText(b.name));
}

/**
 * Tự động xác định và sắp xếp danh sách các node vị trí ở cấp hiện tại
 */
export function sortLocationNodes(nodes, parentPath = '') {
  if (!Array.isArray(nodes) || nodes.length <= 1) return nodes || [];

  const pathSegments = cleanText(parentPath).split(/\s*>\s*/).filter(Boolean);
  const parentName = pathSegments[pathSegments.length - 1] || '';
  const parentNameLower = parentName.toLowerCase();

  // Kiểm tra đặc trưng của các node con
  const hasAreaNodes = nodes.some(n => isBaiXeLocation(n.name) || /^(khu|tòa|toa|block)\b/i.test(cleanText(n.name)) || n.type === 'AREA');
  const hasFloorNodes = nodes.some(n => /^(tầng|tang|lầu|lau|hầm|ham|trệt|tret)\b/i.test(cleanText(n.name)) || n.type === 'FLOOR');
  const isParentFloor = /^(tầng|tang|lầu|lau|hầm|ham|trệt|tret)\b/i.test(parentNameLower);
  const hasRoomTypes = nodes.some(n => n.type === 'ROOM');

  // 1. Cấp Tầng (Floors)
  if (hasFloorNodes) {
    return nodes
      .map(n => ({ n, rank: getFloorSortKey(n.name), clean: cleanText(n.name) }))
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : VI_COLLATOR_NUMERIC.compare(a.clean, b.clean)))
      .map(item => item.n);
  }

  // 2. Cấp Phòng (Rooms): Nếu cha là tầng, hoặc có type là ROOM, hoặc dưới bất kỳ cấp cha nào mà không phải Area/Floor
  if (isParentFloor || hasRoomTypes || (!hasAreaNodes && !hasFloorNodes && pathSegments.length > 0)) {
    return nodes
      .map(n => ({ n, rank: getRoomSortRank(n.name), clean: cleanText(n.name) }))
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.rank < 3
          ? VI_COLLATOR_NUMERIC.compare(a.clean, b.clean)
          : VI_COLLATOR_ALPHA.compare(a.clean, b.clean);
      })
      .map(item => item.n);
  }

  // 3. Cấp Khu / Tòa / Bãi xe
  if (hasAreaNodes || pathSegments.length === 1 || nodes.some(n => isBaiXeLocation(n.name))) {
    return nodes
      .map(n => ({ n, key: getAreaSortKey(n.name) }))
      .sort((a, b) => VI_COLLATOR_NUMERIC.compare(a.key, b.key))
      .map(item => item.n);
  }

  // 4. Cấp Cơ sở hoặc mặc định
  return nodes
    .map(n => ({ n, clean: cleanText(n.name) }))
    .sort((a, b) => VI_COLLATOR_NUMERIC.compare(a.clean, b.clean))
    .map(item => item.n);
}

/**
 * Hợp nhất và loại bỏ vị trí trùng lặp trong cây vị trí địa lý đa cấp:
 * - Chuẩn hóa tên (Unicode NFC, loại bỏ khoảng trắng ẩn/thừa)
 * - Gộp các node cùng tên ở cùng một cấp
 * - Hợp nhất danh sách children của các node trùng lặp một cách đệ quy
 * - Tự động sắp xếp các node ở mọi cấp (Bãi xe dưới Khu D, phòng số trước phòng chữ...)
 */
export function deduplicateAndMergeLocationTree(nodes, parentPath = '') {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];
  const map = new Map();

  for (let i = 0; i < nodes.length; i++) {
    const rawNode = nodes[i];
    if (!rawNode || !rawNode.name) continue;
    const normName = cleanText(rawNode.name);
    if (!normName) continue;
    const currentPath = parentPath ? `${parentPath} > ${normName}` : normName;
    const key = normName.toLowerCase();

    let existing = map.get(key);
    if (!existing) {
      const safeId = `loc-${removeVietnameseDiacritics(currentPath).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      existing = {
        ...rawNode,
        id: safeId,
        name: normName,
        code: cleanText(rawNode.code),
        children: Array.isArray(rawNode.children) ? [...rawNode.children] : []
      };
      map.set(key, existing);
    } else {
      if (!existing.code && rawNode.code) existing.code = cleanText(rawNode.code);
      if (Array.isArray(rawNode.children) && rawNode.children.length > 0) {
        existing.children.push(...rawNode.children);
      }
    }
  }

  const merged = Array.from(map.values());
  for (let i = 0; i < merged.length; i++) {
    const node = merged[i];
    if (node.children && node.children.length > 0) {
      const currentPath = parentPath ? `${parentPath} > ${node.name}` : node.name;
      node.children = deduplicateAndMergeLocationTree(node.children, currentPath);
    }
  }

  return sortLocationNodes(merged, parentPath);
}
