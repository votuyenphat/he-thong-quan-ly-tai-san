// src/utils/inventorySlipHelper.js
// Tiện ích tự động hóa tạo Tem / Phiếu Kiểm Kê Tài Sản (kèm mã QR bên phải & tải PDF trực tiếp) theo mẫu chuẩn Trường CĐBK Nam Sài Gòn

import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import {
  cleanText,
  canonicalStatus,
  canonicalAssetCategory,
  isKhoaDepartment,
  removeVietnameseDiacritics
} from './normalize.js';
import { matchesLocationAndCampusFilter } from './sharedFilterHelper.js';

export const SCHOOL_HEADER_TITLE = 'TRƯỜNG CĐBK NAM SÀI GÒN';
export const SLIP_SUBTITLE = 'TEM KIỂM KÊ TÀI SẢN';

// Kích thước chuẩn thống nhất 100% cho mọi tem kiểm kê trên khổ A4 đứng (210 x 297 mm):
// - Lề trang A4: 5.0 mm (0,5 cm)
// - Khoảng cách giữa các tem (trên-dưới & trái-phải): 3.0 mm (0,3 cm)
// - Bề rộng cố định mỗi tem: (200 - 3 * 2) / 3 = 64.67 mm (~6,47 cm)
// - Chiều cao cố định mỗi tem: 32.0 mm (3,20 cm) -> chuẩn 8 hàng x 3 cột = 24 tem / trang A4
export const SLIP_PAGE_MARGIN_MM = 5.0;
export const SLIP_GAP_MM = 3.0; // 0,3 cm cả trên-dưới và hai bên
export const SLIP_FIXED_WIDTH_MM = (210 - SLIP_PAGE_MARGIN_MM * 2 - SLIP_GAP_MM * 2) / 3; // ~64.67 mm
export const SLIP_FIXED_HEIGHT_MM = 32.0; // 3,20 cm cố định đồng nhất mọi tem
export const SLIPS_PER_ROW = 3;
export const SLIP_ROWS_PER_PAGE = 8;
export const SLIPS_PER_A4_PAGE = SLIPS_PER_ROW * SLIP_ROWS_PER_PAGE; // 24 tem / trang A4

// Kích thước hiển thị chuẩn tỷ lệ 1:1 trên Bản xem trước Web (phóng tỷ lệ màn hình 4.72 px/mm)
export const PREVIEW_SLIP_WIDTH_PX = 305;
export const PREVIEW_SLIP_HEIGHT_PX = 152;
export const PREVIEW_SLIP_GAP_PX = 14; // Tương ứng đúng 0,3 cm (3.0 mm) theo tỷ lệ khung A4 xem trước

/**
 * Kiểm tra tài sản có thuộc nhóm "Tài sản hay điều chuyển" hay không
 * (nhóm này khi in tem kiểm kê sẽ không hiển thị dòng Vị trí)
 */
export function isFrequentlyTransferredAsset(asset) {
  return canonicalAssetCategory(asset?.assetCategory) === 'Tài sản hay điều chuyển';
}

/**
 * Tạo dòng "Bộ phận: ... ; Vị trí: ..." cho tem kiểm kê
 * - Riêng "Tài sản hay điều chuyển": chỉ hiển thị "Bộ phận: ...", không hiển thị vị trí
 */
export function formatSlipDepartmentLocationLine(slip) {
  const dept = cleanText(slip?.deptLabel) || '---';
  const hideLoc =
    typeof slip?.hideLocation === 'boolean'
      ? slip.hideLocation
      : isFrequentlyTransferredAsset(slip?.asset);
  if (hideLoc) {
    return `Bộ phận: ${dept}`;
  }
  const loc = cleanText(slip?.locLabel) || '---';
  return `Bộ phận: ${dept} ; Vị trí: ${loc}`;
}

/**
 * Gọn hóa an toàn trường hợp tên tài sản chứa cả đoạn mô tả cấu hình quá dài (> 9 dòng tổng)
 * để đảm bảo mọi tem giữ nguyên cỡ chữ nhưng không bao giờ tràn khỏi khung cố định 6,47 x 3,20 cm
 */
export function formatFixedBoxAssetName(assetName = '', deptLabel = '', locLabel = '', hideLocation = false) {
  const cleaned = cleanText(assetName) || '---';
  const deptLocLine = hideLocation
    ? `Bộ phận: ${cleanText(deptLabel)}`
    : `Bộ phận: ${cleanText(deptLabel)} ; Vị trí: ${cleanText(locLabel)}`;
  // Nếu dòng Bộ phận + Vị trí dài sang 2 dòng (> 36 ký tự), tên TS tối đa ~105 ký tự (3 dòng); ngược lại ~138 ký tự (4 dòng)
  const maxChars = deptLocLine.length > 36 ? 105 : 138;
  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars - 1).replace(/\s+\S*$/, '').trim();
  return `${sliced || cleaned.slice(0, maxChars - 1)}…`;
}

/**
 * Từ điển viết tắt chuẩn cho các Phòng / Khoa / Đơn vị trong nhà trường
 */
const DEPARTMENT_SHORT_MAP = {
  'phong to chuc hanh chinh': 'P.TC-HC',
  'phong to chuc - hanh chinh': 'P.TC-HC',
  'phong hanh chinh quan tri': 'P.HC-QT',
  'phong hanh chinh - quan tri': 'P.HC-QT',
  'phong quan tri thiet bi': 'P.QT-TB',
  'phong quan tri - thiet bi': 'P.QT-TB',
  'phong quan tri thiet bi - co so vat chat': 'P.QTTB-CSVC',
  'phong quan tri thiet bi co so vat chat': 'P.QTTB-CSVC',
  'phong ke hoach tai chinh': 'P.KH-TC',
  'phong ke hoach - tai chinh': 'P.KH-TC',
  'phong quan ly dao tao': 'P.QLĐT',
  'phong hoc sinh - sinh vien': 'P.HS-SV',
  'phong hoc sinh sinh vien': 'P.HS-SV',
  'phong cong tac sinh vien': 'P.CTSV',
  'phong tuyen sinh': 'P.TS',
  'phong tuyen sinh - truyen thong': 'P.TS-TT',
  'phong khoa hoc cong nghe': 'P.KH-CN',
  'phong khoa hoc - cong nghe': 'P.KH-CN',
  'phong khao khi - dam bao chat luong': 'P.KK-ĐBCL',
  'phong khao khi dam bao chat luong': 'P.KK-ĐBCL',
  'phong khao thi - dam bao chat luong': 'P.KT-ĐBCL',
  'phong khao thi dam bao chat luong': 'P.KT-ĐBCL',
  'van phong doan': 'VP.Đoàn',
  'tram y te': 'Trạm Y tế',
  'hieu truong': 'Hiệu trưởng',
  'pho hieu truong 1': 'PHT 1',
  'pho hieu truong 2': 'PHT 2',
  'pho hieu truong 3': 'PHT 3',
  'khoa y duoc': 'K.YD',
  'khoa co khi': 'K.CK',
  'khoa co khi - dong luc': 'K.CK-ĐL',
  'khoa cong nghe thong tin - ki thuat dien': 'K.CNTT-KTĐ',
  'khoa cong nghe thong tin - ky thuat dien': 'K.CNTT-KTĐ',
  'khoa cong nghe thong tin': 'K.CNTT',
  'khoa dien - dien tu': 'K.Đ-ĐT',
  'khoa kinh te du lich': 'K.KT-DL',
  'khoa kinh te - du lich': 'K.KT-DL',
  'khoa cham soc sac dep - nuoi duong tre': 'K.CSSĐ-NDT',
  'khoa giao duc dai cuong': 'K.GDĐC',
  'trung tam thi nghiem thuc hanh': 'TT.TN-TH'
};

function toInitials(phrase) {
  const words = cleanText(phrase)
    .split(/\s+/)
    .filter(w => w && !['và', '&', 'của', 'ở', 'tại', 'thuộc'].includes(w.toLowerCase()));
  return words
    .map(w => {
      const firstChar = w.charAt(0).toUpperCase();
      return firstChar === 'Đ' || firstChar === 'đ' ? 'Đ' : firstChar;
    })
    .join('');
}

function abbreviateBody(body, splitFourWordsWithHyphen = false) {
  const cleaned = cleanText(body);
  if (!cleaned) return '';

  if (cleaned.includes('-')) {
    return cleaned
      .split(/\s*-\s*/)
      .filter(Boolean)
      .map(part => {
        if (/^\d+$/.test(part)) return part;
        return toInitials(part);
      })
      .join('-');
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (splitFourWordsWithHyphen && words.length === 4) {
    return `${toInitials(words.slice(0, 2).join(' '))}-${toInitials(words.slice(2, 4).join(' '))}`;
  }

  return toInitials(cleaned);
}

/**
 * Tự động chuyển tên Phòng / Khoa thành mã bộ phận ngắn gọn chuẩn mẫu phiếu
 * Ví dụ: "PHÒNG TỔ CHỨC HÀNH CHÍNH" -> "P.TC-HC"
 */
export function formatShortDepartment(deptName = '', deptCode = '') {
  const cleaned = cleanText(deptName);
  if (!cleaned) return '---';

  const lookupKey = removeVietnameseDiacritics(cleaned).toLowerCase().replace(/\s+/g, ' ');
  if (DEPARTMENT_SHORT_MAP[lookupKey]) {
    return DEPARTMENT_SHORT_MAP[lookupKey];
  }

  const cleanCode = cleanText(deptCode);
  if (
    cleanCode &&
    cleanCode.length >= 2 &&
    cleanCode.length <= 12 &&
    !/^(cs\s|co\s*so|phan\s*hieu|pb-\d+|loc-|dept-)/i.test(removeVietnameseDiacritics(cleanCode))
  ) {
    if (/^phong\b/i.test(lookupKey) && !/^p\./i.test(cleanCode)) {
      return `P.${cleanCode.toUpperCase()}`;
    }
    if (/^khoa\b/i.test(lookupKey) && !/^k\./i.test(cleanCode)) {
      return `K.${cleanCode.toUpperCase()}`;
    }
    return cleanCode;
  }

  if (/^(phòng|phong)\s+/i.test(cleaned)) {
    const rest = cleaned.replace(/^(phòng|phong)\s+/i, '');
    return `P.${abbreviateBody(rest, true)}`;
  }

  if (/^khoa\s+/i.test(cleaned) && !/^khoa\s+(học|hoc)\b/i.test(cleaned)) {
    const rest = cleaned.replace(/^khoa\s+/i, '');
    return `K.${abbreviateBody(rest, false)}`;
  }

  if (/^(trung tâm|trung tam)\s+/i.test(cleaned)) {
    const rest = cleaned.replace(/^(trung tâm|trung tam)\s+/i, '');
    return `TT.${abbreviateBody(rest, true)}`;
  }

  if (/^(văn phòng|van phong)\s+/i.test(cleaned)) {
    const rest = cleaned.replace(/^(văn phòng|van phong)\s+/i, '');
    const words = rest.split(/\s+/).filter(Boolean);
    if (words.length <= 2) {
      return `VP.${rest}`;
    }
    return `VP.${abbreviateBody(rest, false)}`;
  }

  if (/^(phó hiệu trưởng|pho hieu truong)/i.test(cleaned)) {
    const suffix = cleaned.replace(/^(phó hiệu trưởng|pho hieu truong)\s*/i, '');
    return suffix ? `PHT ${suffix}` : 'PHT';
  }

  if (cleaned.length <= 15) {
    return cleaned;
  }

  return abbreviateBody(cleaned, false);
}

/**
 * Trích xuất tên Cơ sở / Phân hiệu (cấp 1) từ đường dẫn vị trí tài sản
 * Ví dụ:
 * - "Cơ sở chính > KHU A > TẦNG 1 > A1.3" -> "Cơ sở chính"
 * - "Phân hiệu Bùi Minh Trực > KHU A > TẦNG TRỆT > A0.1" -> "Phân hiệu Bùi Minh Trực"
 */
export function extractCampusFromLocation(locationPath = '') {
  const cleaned = cleanText(locationPath);
  if (!cleaned || /chưa phân/i.test(cleaned)) return 'Chưa phân cơ sở';

  let parts = cleaned.split(/\s*>\s*/).map(p => cleanText(p)).filter(Boolean);
  if (parts.length === 0) {
    parts = cleaned.split(/\s*;\s*/).map(p => cleanText(p)).filter(Boolean);
  }
  if (parts.length === 0) return 'Chưa phân cơ sở';

  if (parts.length >= 2) {
    return parts[0];
  }

  // Nếu chỉ có 1 cấp và không phải tên Khu / Tầng / Phòng lẻ thì chính là tên Cơ sở
  if (!/^(khu|tòa|toa|block|tầng|tang|lầu|lau|trệt|tret|hầm|ham|phòng|phong|p\.|bãi xe|bai xe|nhà xe|nha xe)\b/i.test(parts[0])) {
    return parts[0];
  }

  return 'Cơ sở chính';
}

/**
 * Tự động trích xuất mã Vị trí / Phòng ngắn gọn từ đường dẫn vị trí 4 cấp (KHÔNG bao gồm tên cơ sở)
 * Ví dụ: "Cơ sở chính > KHU A > TẦNG 1 > A1.3" -> "A1.3"
 */
export function formatShortLocation(locationPath = '') {
  const cleaned = cleanText(locationPath);
  if (!cleaned || /chưa phân/i.test(cleaned)) return '---';

  let parts = cleaned.split(/\s*>\s*/).map(p => cleanText(p)).filter(Boolean);
  if (parts.length === 0) {
    parts = cleaned.split(/\s*;\s*/).map(p => cleanText(p)).filter(Boolean);
  }
  if (parts.length === 0) return '---';

  let leaf = parts[parts.length - 1];

  if (leaf.includes(' - ')) {
    leaf = cleanText(leaf.split(' - ')[0]);
  }

  const roomCodeMatch = leaf.match(/^(?:phòng|phong)\s+([A-Z0-9][A-Z0-9._-]*)$/i);
  if (roomCodeMatch) {
    return roomCodeMatch[1];
  }

  if (/^(phòng|phong)\s+/i.test(leaf) && leaf.length > 12) {
    leaf = leaf.replace(/^(phòng|phong)\s+/i, 'P. ');
  }

  return leaf || '---';
}

/**
 * Năm kiểm kê mặc định: luôn tự động lấy năm kế tiếp (năm hiện tại + 1).
 * Ví dụ: năm 2026 kiểm kê cho mốc đầu năm 2027 (01/01/2027).
 */
export function getDefaultInventoryYear() {
  return new Date().getFullYear() + 1;
}

/**
 * Tạo chuỗi thời gian chuẩn kiểm kê đầu năm theo mẫu nhà trường
 */
export function formatInventoryTimestamp(year) {
  const y = Number(year) || getDefaultInventoryYear();
  return `00 giờ, ngày 01/01/${y}`;
}

/**
 * Tạo đường dẫn URL trực tiếp tới trang Chi Tiết Hồ Sơ Tài Sản khi quét Mã QR
 * - Khi chạy trên Vercel / tên miền thật: dùng đúng tên miền hiện tại (https://<domain>/?asset=<Mã_TS>)
 * - Khi đang xem thử trên máy tính localhost: tự động thay bằng địa chỉ IP mạng LAN để điện thoại cùng Wi-Fi quét mở được ngay!
 */
export function buildAssetProfileQrUrl(asset) {
  const identifier = cleanText(asset?.code || asset?.id || '');
  let origin = 'http://localhost:5173';

  if (typeof window !== 'undefined' && window.location?.origin) {
    const { protocol, hostname, port } = window.location;
    // eslint-disable-next-line no-undef
    const lanIp = typeof __APP_LAN_IP__ !== 'undefined' ? __APP_LAN_IP__ : '';
    if ((hostname === 'localhost' || hostname === '127.0.0.1') && lanIp) {
      origin = `${protocol}//${lanIp}${port ? `:${port}` : ''}`;
    } else {
      origin = window.location.origin;
    }
  }

  return `${origin}/?card=${encodeURIComponent(identifier)}`;
}

// Bộ nhớ đệm DataURL ảnh mã QR theo nội dung phiếu để render tức thì (< 1ms) kể cả với đơn vị > 2.000 phiếu
const qrDataUrlCache = new Map();

/**
 * Tạo ảnh Mã QR sắc nét đồng bộ (PNG DataURL trên trình duyệt để hỗ trợ cả Web, In PDF, Word và Excel; SVG fallback trên Node)
 */
export function generateSlipQrDataUrl(qrText) {
  if (!qrText) return '';
  if (qrDataUrlCache.has(qrText)) {
    return qrDataUrlCache.get(qrText);
  }

  try {
    const qr = QRCode.create(qrText, { errorCorrectionLevel: 'L' });
    const size = qr.modules.size;
    const margin = 1;
    const scale = 5;
    const totalModules = size + margin * 2;
    const canvasSize = totalModules * scale;

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = canvasSize;
      canvas.height = canvasSize;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvasSize, canvasSize);
        ctx.fillStyle = '#000000';
        for (let r = 0; r < size; r++) {
          for (let c = 0; c < size; c++) {
            if (qr.modules.get(r, c)) {
              ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
            }
          }
        }
        const pngUrl = canvas.toDataURL('image/png');
        qrDataUrlCache.set(qrText, pngUrl);
        return pngUrl;
      }
    }

    // Fallback SVG Data URI (khi chạy kiểm thử môi trường Node.js không có DOM)
    let paths = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (qr.modules.get(r, c)) {
          paths += `M${c + margin},${r + margin}h1v1h-1z`;
        }
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${paths}" fill="#000"/></svg>`;
    const svgUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    qrDataUrlCache.set(qrText, svgUrl);
    return svgUrl;
  } catch (err) {
    console.warn('QR generate error:', err);
    return '';
  }
}

export const SLIP_EXCLUSION_STORAGE_KEY = 'qlts_inventory_slip_exclusions_v1';

export const DEFAULT_SLIP_EXCLUSION_CONFIG = {
  excludePersonalAssets: true,      // Toàn bộ tài sản cá nhân (không in tem)
  excludeConsumableTools: true,     // Toàn bộ công cụ dụng cụ (không in tem)
  excludeFansAcSpeakers: true,      // Quạt, máy lạnh, loa (các phòng/khoa)
  excludeDormitoryFixtures: true,   // Giường, gương, đồng hồ điện/nước, tủ sắt, bồn rửa mặt (của Ký túc xá / P.HSSV)
  excludeRequestedSmallItems: true, // Băng thun, kéo, bộ cọ trang điểm, muỗng, mền, gối, khăn, xô, vá múc cơm, thau, thớt, thùng rác, áo, thảm...
  excludeOtherHandheldTools: true,  // Dụng cụ cầm tay nhỏ & đồ dùng tiêu hao nhỏ (chén, dĩa, ly, chảo, khay, búa, kìm/kềm, dũa, cưa tay, vít, chổi, sọt, bàn chải, găng tay, micro, dây jack...)
  customKeywords: [],               // Từ khóa tùy chỉnh thêm bởi người dùng
  forceIncludeIds: [],              // Ngoại lệ: ép IN LẠI các tài sản cụ thể
  forceExcludeIds: []               // Ngoại lệ: ép BỎ KHÔNG IN thủ công các tài sản cụ thể
};

export const SLIP_EXCLUSION_GROUPS = [
  {
    key: 'excludePersonalAssets',
    title: 'Tài sản cá nhân',
    description: 'Toàn bộ tài sản được phân loại quản lý là "Tài sản cá nhân"'
  },
  {
    key: 'excludeConsumableTools',
    title: 'Công cụ dụng cụ',
    description: 'Toàn bộ tài sản được phân loại quản lý là "Công cụ dụng cụ"'
  },
  {
    key: 'excludeFansAcSpeakers',
    title: 'Quạt, Máy lạnh, Loa (các Phòng / Khoa)',
    description: 'Quạt đứng, quạt treo tường, quạt trần, quạt đảo, quạt công nghiệp, máy lạnh, loa rời các loại'
  },
  {
    key: 'excludeDormitoryFixtures',
    title: 'Tài sản cố định của Ký túc xá (KTX)',
    description: 'Giường, gương soi, tủ sắt học sinh/mới tại KTX; đồng hồ điện, đồng hồ nước, bồn rửa mặt (P.HS-SV / KTX) — giữ nguyên tủ sắt hồ sơ & giường y tế ở các phòng/khoa khác'
  },
  {
    key: 'excludeRequestedSmallItems',
    title: 'Đồ dùng vải, vệ sinh & vật dụng nhỏ theo danh sách',
    description: 'Băng thun giảng dạy (băng bó vết thương), kéo cắt/tỉa tóc, bộ cọ trang điểm/vẽ móng, muỗng, mền, gối, khăn, xô, vá múc cơm/canh, thau, thớt, thùng rác, áo, thảm'
  },
  {
    key: 'excludeOtherHandheldTools',
    title: 'Trang thiết bị & dụng cụ cầm tay nhỏ khác (Gợi ý mở rộng)',
    description: 'Chén, dĩa, ly, chảo, khay, ca inox, bộ dao bếp, bình xịt kem, búa, kìm/kềm, dũa, cưa tay, bộ vít, dao phay/tiện, chổi, bộ lau nhà, sọt nhựa, bàn chải, găng tay, micro, băng vải, dây jack, khung ảnh, đồng hồ treo'
  }
];

export function loadSlipExclusionConfig() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_SLIP_EXCLUSION_CONFIG };
    const raw = localStorage.getItem(SLIP_EXCLUSION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SLIP_EXCLUSION_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SLIP_EXCLUSION_CONFIG,
      ...parsed,
      customKeywords: Array.isArray(parsed.customKeywords) ? parsed.customKeywords : [],
      forceIncludeIds: Array.isArray(parsed.forceIncludeIds) ? parsed.forceIncludeIds : [],
      forceExcludeIds: Array.isArray(parsed.forceExcludeIds) ? parsed.forceExcludeIds : []
    };
  } catch {
    return { ...DEFAULT_SLIP_EXCLUSION_CONFIG };
  }
}

export function saveSlipExclusionConfig(config) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SLIP_EXCLUSION_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getSlipAssetKey(asset) {
  return cleanText(asset?.id || asset?.code);
}

/**
 * Cập nhật trạng thái Không in tem / Sẽ in tem cho một hoặc nhiều tài sản trên bản sao cấu hình
 * và tự tối ưu để không lưu trùng ID ngoại lệ dư thừa.
 */
export function applyAssetsSlipExclusion(rawConfig = DEFAULT_SLIP_EXCLUSION_CONFIG, assetsList = [], shouldExclude = true) {
  const baseCfg = {
    ...DEFAULT_SLIP_EXCLUSION_CONFIG,
    ...(rawConfig || {}),
    customKeywords: [...(rawConfig?.customKeywords || [])],
    forceIncludeIds: [...(rawConfig?.forceIncludeIds || [])],
    forceExcludeIds: [...(rawConfig?.forceExcludeIds || [])]
  };

  const includeSet = new Set(baseCfg.forceIncludeIds);
  const excludeSet = new Set(baseCfg.forceExcludeIds);
  const ruleOnlyCfg = {
    ...baseCfg,
    forceIncludeIds: [],
    forceExcludeIds: []
  };

  (assetsList || []).forEach(asset => {
    const key = getSlipAssetKey(asset);
    if (!key) return;
    includeSet.delete(key);
    excludeSet.delete(key);

    const baseEval = evaluateSlipExclusion(asset, ruleOnlyCfg);
    if (shouldExclude && !baseEval.excluded) {
      excludeSet.add(key);
    } else if (!shouldExclude && baseEval.excluded) {
      includeSet.add(key);
    }
  });

  return {
    ...baseCfg,
    forceIncludeIds: Array.from(includeSet),
    forceExcludeIds: Array.from(excludeSet)
  };
}

/**
 * So sánh 2 cấu hình bộ lọc không in tem để nhận biết có thay đổi chưa lưu hay không
 */
export function areSlipExclusionConfigsEqual(a, b) {
  const norm = (c = {}) => ({
    excludePersonalAssets: Boolean(c.excludePersonalAssets ?? true),
    excludeConsumableTools: Boolean(c.excludeConsumableTools ?? true),
    excludeFansAcSpeakers: Boolean(c.excludeFansAcSpeakers ?? true),
    excludeDormitoryFixtures: Boolean(c.excludeDormitoryFixtures ?? true),
    excludeRequestedSmallItems: Boolean(c.excludeRequestedSmallItems ?? true),
    excludeOtherHandheldTools: Boolean(c.excludeOtherHandheldTools ?? true),
    customKeywords: [...(c.customKeywords || [])].sort(),
    forceIncludeIds: [...(c.forceIncludeIds || [])].sort(),
    forceExcludeIds: [...(c.forceExcludeIds || [])].sort()
  });
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

const VI_WORD_CHAR = 'a-z0-9àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ';
const phraseRegexCache = new Map();

function escapeRegexChars(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * So khớp chính xác cụm từ tiếng Việt theo ranh giới từ Unicode (tránh nhầm "áo" trong "giáo/báo/tháo", "ly" trong "GaLy", "vá" trong "ván")
 */
function hasVietnamesePhrase(text, phrase) {
  if (!text || !phrase) return false;
  const key = phrase.toLowerCase();
  let rx = phraseRegexCache.get(key);
  if (!rx) {
    rx = new RegExp(`(^|[^${VI_WORD_CHAR}])${escapeRegexChars(key)}($|[^${VI_WORD_CHAR}])`, 'i');
    phraseRegexCache.set(key, rx);
  }
  return rx.test(text);
}

/**
 * Bảo vệ các tài sản lớn / thiết bị chuyên dụng khỏi bị loại trừ nhầm bởi từ khóa vật dụng nhỏ
 * Ví dụ: "Tủ đựng mền gối trẻ", "Tủ quần áo 3 cánh", "Tủ hấp khăn", "Giá để dao thớt",
 * "Máy thổi khô thảm", "Máy kéo cột sống", "MH Khớp gối", "Phần mền QLTV", "Cân tiểu ly", "Băng ca cấp cứu"
 */
function isProtectedMajorEquipment(normName, noDauName) {
  if (/^(bàn chải|ban chai)\b/i.test(normName)) return false;

  const protectedPrefixes = [
    /^tủ\s/i,
    /^tu\s/i,
    /^bàn\s/i,
    /^ban\s/i,
    /^ghế\s/i,
    /^ghe\s/i,
    /^kệ\s/i,
    /^ke\s/i,
    /^giá\s/i,
    /^gía\s/i,
    /^gia\s/i,
    /^bảng\s/i,
    /^bang\s/i,
    /^xe\s/i,
    /^máy\s/i,
    /^may\s/i,
    /^thiết bị\s/i,
    /^thiet bi\s/i,
    /^hệ thống\s/i,
    /^he thong\s/i,
    /^mô hình\s/i,
    /^mo hinh\s/i,
    /^mh\s/i,
    /^xương\s/i,
    /^xuong\s/i,
    /^phần mềm\s/i,
    /^phần mền\s/i,
    /^phan mem\s/i,
    /^phan men\s/i,
    /^amply\b/i,
    /^âm ly\b/i,
    /^am ly\b/i,
    /^bộ âm thanh\b/i,
    /^giường\s/i,
    /^giuong\s/i,
    /^bồn\s/i,
    /^bon\s/i,
    /^bếp\s/i,
    /^bep\s/i,
    /^lò\s/i,
    /^lo\s/i,
    /^tivi\b/i,
    /^màn hình\b/i,
    /^màn chiếu\b/i,
    /^màng chiếu\b/i,
    /^bộ máy\b/i,
    /^bộ bàn\b/i,
    /^bộ giường\b/i,
    /^cân\s/i,
    /^bình chữa cháy\b/i,
    /^bình cc\b/i,
    /^bình gas\b/i,
    /^bình đun\b/i,
    /^bình đựng nước\b/i,
    /^băng ca\b/i,
    /^bộ kéo nắn\b/i,
    /^bộ kéo thân\b/i,
    /^biển\s/i,
    /^đèn\s/i,
    /^bục\s/i,
    /^cabin\s/i,
    /^váng trượt\b/i
  ];

  return protectedPrefixes.some(rx => rx.test(normName) || rx.test(noDauName));
}

/**
 * Đánh giá xem một tài sản có nằm trong danh sách KHÔNG IN phiếu kiểm kê hay không
 * Trả về: { excluded: boolean, reason: string, groupId: string | null, isManualOverride?: boolean }
 */
export function evaluateSlipExclusion(asset, rawConfig = DEFAULT_SLIP_EXCLUSION_CONFIG) {
  if (!asset) return { excluded: false, reason: '', groupId: null };
  const cfg = { ...DEFAULT_SLIP_EXCLUSION_CONFIG, ...(rawConfig || {}) };

  const assetKey = cleanText(asset.id || asset.code);
  if (assetKey && Array.isArray(cfg.forceIncludeIds) && cfg.forceIncludeIds.includes(assetKey)) {
    return { excluded: false, reason: '', groupId: null, isManualOverride: true };
  }
  if (assetKey && Array.isArray(cfg.forceExcludeIds) && cfg.forceExcludeIds.includes(assetKey)) {
    return { excluded: true, reason: 'Đã chọn bỏ không in thủ công', groupId: 'manual', isManualOverride: true };
  }

  // Không in tem cho toàn bộ Tài sản cá nhân
  if (cfg.excludePersonalAssets && canonicalAssetCategory(asset.assetCategory) === 'Tài sản cá nhân') {
    return { excluded: true, reason: 'Tài sản cá nhân (không in tem)', groupId: 'excludePersonalAssets' };
  }

  // Không in tem cho toàn bộ Công cụ dụng cụ
  if (cfg.excludeConsumableTools && canonicalAssetCategory(asset.assetCategory) === 'Công cụ dụng cụ') {
    return { excluded: true, reason: 'Công cụ dụng cụ (không in tem)', groupId: 'excludeConsumableTools' };
  }

  const normName = cleanText(asset.name).toLowerCase();
  const noDauName = removeVietnameseDiacritics(normName).toLowerCase();
  const normLoc = cleanText(asset.locationPath).toLowerCase();
  const noDauLoc = removeVietnameseDiacritics(normLoc).toLowerCase();
  const normDept = cleanText(asset.departmentName).toLowerCase();
  const noDauDept = removeVietnameseDiacritics(normDept).toLowerCase();

  // NHÓM 1: Quạt, Máy lạnh, Loa (áp dụng cho tất cả các phòng/khoa)
  if (cfg.excludeFansAcSpeakers) {
    if (hasVietnamesePhrase(normName, 'quạt') || hasVietnamesePhrase(noDauName, 'quat')) {
      return { excluded: true, reason: 'Nhóm 1: Quạt (không in tem)', groupId: 'excludeFansAcSpeakers' };
    }
    if (
      hasVietnamesePhrase(normName, 'máy lạnh') ||
      hasVietnamesePhrase(noDauName, 'may lanh') ||
      hasVietnamesePhrase(normName, 'điều hòa') ||
      hasVietnamesePhrase(noDauName, 'dieu hoa')
    ) {
      return { excluded: true, reason: 'Nhóm 1: Máy lạnh (không in tem)', groupId: 'excludeFansAcSpeakers' };
    }
    if (
      /^(loa|bộ loa|cặp loa|đôi loa)\b/i.test(normName) ||
      (hasVietnamesePhrase(normName, 'loa') && !/^(amply|âm ly|am ly|bộ âm thanh)/i.test(normName))
    ) {
      return { excluded: true, reason: 'Nhóm 1: Loa (không in tem)', groupId: 'excludeFansAcSpeakers' };
    }
  }

  // NHÓM 2: Giường, gương, đồng hồ điện/nước, tủ sắt, bồn rửa mặt (của Ký túc xá / P.HS-SV)
  if (cfg.excludeDormitoryFixtures) {
    const isKtxRoom = /\b(ktx|ki tuc xa|ky tuc xa|noi tru)\b/i.test(noDauLoc) || /k[iíyý]\s*t[uú]c\s*x[aá]/i.test(normLoc);
    const isHssvDept = /\bhssv\b/i.test(noDauDept) || /hoc\s*sinh\s*[-–]?\s*sinh\s*vien/i.test(noDauDept);

    // Đồng hồ điện, đồng hồ nước, bồn rửa mặt (thuộc KTX / P.HS-SV quản lý KTX)
    if (isKtxRoom || isHssvDept) {
      if (hasVietnamesePhrase(noDauName, 'dong ho dien') || hasVietnamesePhrase(noDauName, 'dong ho nuoc')) {
        return { excluded: true, reason: 'Nhóm 2: Đồng hồ điện/nước KTX', groupId: 'excludeDormitoryFixtures' };
      }
      if (
        hasVietnamesePhrase(noDauName, 'bon rua mat') ||
        hasVietnamesePhrase(normName, 'bồn rửa mặt') ||
        hasVietnamesePhrase(normName, 'bồn rữa mặt') ||
        hasVietnamesePhrase(noDauName, 'lavabo')
      ) {
        return { excluded: true, reason: 'Nhóm 2: Bồn rửa mặt KTX', groupId: 'excludeDormitoryFixtures' };
      }
    }

    // Giường, gương soi, tủ sắt tại khu vực Ký túc xá (không loại trừ giường y tế/spa hay tủ sắt hồ sơ phòng/khoa khác)
    if (isKtxRoom) {
      if (hasVietnamesePhrase(normName, 'giường') || hasVietnamesePhrase(noDauName, 'giuong')) {
        return { excluded: true, reason: 'Nhóm 2: Giường Ký túc xá', groupId: 'excludeDormitoryFixtures' };
      }
      if (hasVietnamesePhrase(normName, 'gương') || hasVietnamesePhrase(noDauName, 'guong')) {
        return { excluded: true, reason: 'Nhóm 2: Gương Ký túc xá', groupId: 'excludeDormitoryFixtures' };
      }
      if (hasVietnamesePhrase(normName, 'tủ sắt') || hasVietnamesePhrase(noDauName, 'tu sat')) {
        return { excluded: true, reason: 'Nhóm 2: Tủ sắt Ký túc xá', groupId: 'excludeDormitoryFixtures' };
      }
    }
  }

  const protectedMajor = isProtectedMajorEquipment(normName, noDauName);

  // NHÓM 3: Các vật dụng vải, vệ sinh & cầm tay nhỏ theo danh sách yêu cầu
  if (cfg.excludeRequestedSmallItems && !protectedMajor) {
    const requestedRules = [
      { phrases: ['băng thun', 'bang thun', 'băng bó vết thương', 'bang bo vet thuong'], label: 'Băng thun giảng dạy' },
      { test: () => /^(kéo|keo|bộ kéo cắt|bộ kéo tỉa)\b/i.test(normName), label: 'Kéo cầm tay' },
      { phrases: ['cọ trang điểm', 'co trang diem', 'cọ vẽ móng', 'co ve mong', 'bộ cọ', 'bo co', 'cọ quét', 'co quet'], label: 'Cọ trang điểm / Bộ cọ' },
      { phrases: ['muỗng', 'muong'], label: 'Muỗng' },
      { phrases: ['mền', 'men'], label: 'Mền' },
      { phrases: ['gối', 'goi'], label: 'Gối' },
      { phrases: ['khăn', 'khan'], label: 'Khăn' },
      { phrases: ['xô', 'xo'], label: 'Xô' },
      { phrases: ['vá múc', 'va muc'], label: 'Vá múc cơm / canh' },
      { phrases: ['thau'], label: 'Thau' },
      { phrases: ['thớt', 'thot'], label: 'Thớt' },
      { phrases: ['thùng rác', 'thung rac'], label: 'Thùng rác' },
      { phrases: ['áo'], label: 'Áo' },
      { phrases: ['thảm', 'tham'], label: 'Thảm' }
    ];

    for (const rule of requestedRules) {
      const hit = rule.test
        ? rule.test()
        : rule.phrases.some(p => hasVietnamesePhrase(normName, p) || hasVietnamesePhrase(noDauName, p));
      if (hit) {
        return {
          excluded: true,
          reason: `Nhóm 3: ${rule.label} (không in tem)`,
          groupId: 'excludeRequestedSmallItems'
        };
      }
    }
  }

  // NHÓM 4: Trang thiết bị & dụng cụ cầm tay nhỏ / tiêu hao khác (Gợi ý mở rộng thông minh)
  if (cfg.excludeOtherHandheldTools && !protectedMajor) {
    const handheldRules = [
      {
        phrases: [
          'chén', 'dĩa', 'đĩa', 'ly uống nước', 'đũa', 'nĩa', 'chảo',
          'ca inox', 'khay inox', 'khay phục vụ', 'khay chia', 'bộ khay', 'khay tròn',
          'bộ dao bếp', 'dụng cụ vắt chanh', 'dụng cụ khò', 'bình xịt kem',
          'bộ bình trà', 'bộ đồ ăn', 'bộ dụng cụ ph/vụ đồ uống'
        ],
        label: 'Đồ dùng ăn uống / pha chế nhỏ'
      },
      {
        phrases: [
          'búa', 'kìm', 'kềm', 'dũa', 'cán dũa', 'cưa tay', 'khung cưa tay',
          'bộ vít', 'tuốc nơ vít', 'tua vít', 'cờ lê', 'mỏ lết',
          'dao phay', 'dao phai', 'dao tiện', 'bộ kẹp dao', 'kìm tuốt dây', 'kim tuốt dây'
        ],
        label: 'Dụng cụ cơ khí cầm tay nhỏ'
      },
      {
        phrases: [
          'chổi', 'bộ lau nhà', 'cây lau nhà', 'sọt nhựa', 'hộp xà phòng',
          'bàn chải', 'găng tay', 'cây uốn lọn', 'bóng rổ', 'dây kéo co',
          'micro', 'băng vải', 'sợi dây jack', 'khung ảnh', 'đồng hồ treo'
        ],
        label: 'Vật dụng cầm tay / vệ sinh nhỏ'
      }
    ];

    for (const rule of handheldRules) {
      if (rule.phrases.some(p => hasVietnamesePhrase(normName, p))) {
        return {
          excluded: true,
          reason: `Nhóm 4: ${rule.label}`,
          groupId: 'excludeOtherHandheldTools'
        };
      }
    }
  }

  // Từ khóa tùy chỉnh thêm bởi người dùng
  if (Array.isArray(cfg.customKeywords) && cfg.customKeywords.length > 0) {
    for (const rawKw of cfg.customKeywords) {
      const kw = cleanText(rawKw).toLowerCase();
      if (!kw) continue;
      const kwNoDau = removeVietnameseDiacritics(kw).toLowerCase();
      if (normName.includes(kw) || noDauName.includes(kwNoDau)) {
        return {
          excluded: true,
          reason: `Từ khóa loại trừ: "${cleanText(rawKw)}"`,
          groupId: 'custom'
        };
      }
    }
  }

  return { excluded: false, reason: '', groupId: null };
}

function resolveCampusInfoForAssets(assets = []) {
  const deptPrimaryCampusMap = new Map();
  const campusCounts = new Map();

  (assets || []).forEach(asset => {
    if (!asset) return;
    const rawLoc = cleanText(asset.locationPath);
    if (!rawLoc || /chưa phân/i.test(rawLoc)) return;
    const campus = extractCampusFromLocation(rawLoc);
    if (!campus || /chưa phân/i.test(campus)) return;

    campusCounts.set(campus, (campusCounts.get(campus) || 0) + 1);
    const normDept = cleanText(asset.departmentName).toLowerCase();
    if (normDept && !deptPrimaryCampusMap.has(normDept)) {
      deptPrimaryCampusMap.set(normDept, campus);
    }
  });

  const existingCampuses = Array.from(campusCounts.keys());
  const defaultCampus =
    existingCampuses.find(c => /cơ sở chính|co so chinh|cơ sở 1/i.test(c)) ||
    existingCampuses[0] ||
    'Cơ sở chính';

  const getEffectiveCampus = (asset) => {
    const rawLoc = cleanText(asset?.locationPath);
    if (rawLoc && !/chưa phân/i.test(rawLoc)) {
      return extractCampusFromLocation(rawLoc);
    }
    if (isFrequentlyTransferredAsset(asset)) {
      const normDept = cleanText(asset?.departmentName).toLowerCase();
      return (normDept && deptPrimaryCampusMap.get(normDept)) || defaultCampus;
    }
    return extractCampusFromLocation(rawLoc);
  };

  return { deptPrimaryCampusMap, defaultCampus, getEffectiveCampus };
}

/**
 * Tổng hợp danh sách lựa chọn theo cấu trúc: "Vị trí cơ sở - Phòng/Khoa"
 * tự động từ dữ liệu tài sản & danh mục phòng ban (tính số phiếu thực in sau khi áp dụng bộ lọc loại trừ).
 */
export function buildCampusDepartmentOptions(assets = [], departments = [], exclusionConfig = DEFAULT_SLIP_EXCLUSION_CONFIG) {
  const deptMetaMap = new Map();
  (departments || []).forEach(d => {
    if (d?.name) {
      deptMetaMap.set(cleanText(d.name).toLowerCase(), d);
    }
  });

  const { defaultCampus: fallbackCampus, getEffectiveCampus } = resolveCampusInfoForAssets(assets);
  const pairMap = new Map();
  const deptSeenInAssets = new Set();

  (assets || []).forEach(asset => {
    if (!asset) return;
    const st = canonicalStatus(asset.status);
    if (st === 'Đã thanh lý' || st === 'Mất') return;

    const deptName = cleanText(asset.departmentName);
    if (!deptName) return;

    const campus = getEffectiveCampus(asset);
    const normCampus = campus.toLowerCase();
    const normDept = deptName.toLowerCase();
    const pairKey = `${campus}|||${deptName}`;
    const lookupKey = `${normCampus}|||${normDept}`;

    deptSeenInAssets.add(normDept);

    if (!pairMap.has(lookupKey)) {
      const dObj = deptMetaMap.get(normDept);
      pairMap.set(lookupKey, {
        value: pairKey,
        campus,
        deptName,
        deptId: dObj?.id || cleanText(asset.departmentId) || '',
        deptShort: formatShortDepartment(deptName, dObj?.code || ''),
        label: `${campus} - ${deptName}`,
        assetCount: 0,
        slipCount: 0,
        excludedSlipCount: 0
      });
    }

    const entry = pairMap.get(lookupKey);
    const qty = Math.max(1, Math.round(Number(asset.quantity) || 1));
    const ex = evaluateSlipExclusion(asset, exclusionConfig);
    if (ex.excluded) {
      entry.excludedSlipCount += qty;
    } else {
      entry.assetCount += 1;
      entry.slipCount += qty;
    }
  });

  // Xác định cơ sở mặc định cho các phòng ban mới tạo chưa có tài sản
  const defaultCampus = fallbackCampus;

  (departments || []).forEach(d => {
    const deptName = cleanText(d?.name);
    if (!deptName) return;
    const normDept = deptName.toLowerCase();
    if (!deptSeenInAssets.has(normDept)) {
      const lookupKey = `${defaultCampus.toLowerCase()}|||${normDept}`;
      pairMap.set(lookupKey, {
        value: `${defaultCampus}|||${deptName}`,
        campus: defaultCampus,
        deptName,
        deptId: d.id || '',
        deptShort: formatShortDepartment(deptName, d.code || ''),
        label: `${defaultCampus} - ${deptName}`,
        assetCount: 0,
        slipCount: 0
      });
    }
  });

  const getCampusRank = (campusName = '') => {
    const lower = removeVietnameseDiacritics(campusName).toLowerCase();
    if (lower.includes('co so chinh') || lower.includes('co so 1')) return 0;
    if (lower.startsWith('phan hieu') || lower.startsWith('co so')) return 1;
    return 2;
  };

  const allOptions = Array.from(pairMap.values()).sort((a, b) => {
    const rankA = getCampusRank(a.campus);
    const rankB = getCampusRank(b.campus);
    if (rankA !== rankB) return rankA - rankB;

    const campusCmp = a.campus.localeCompare(b.campus, 'vi', { sensitivity: 'base' });
    if (campusCmp !== 0) return campusCmp;

    // Trong cùng 1 cơ sở: Khối Phòng/Ban xếp trước, Khối Khoa xếp sau, sau đó theo bảng chữ cái
    const groupA = isKhoaDepartment(a.deptName) ? 1 : 0;
    const groupB = isKhoaDepartment(b.deptName) ? 1 : 0;
    if (groupA !== groupB) return groupA - groupB;

    return a.deptName.localeCompare(b.deptName, 'vi', { sensitivity: 'base' });
  });

  // Nhóm theo từng Cơ sở để hiển thị <optgroup> trực quan
  const campusGroupMap = new Map();
  allOptions.forEach(opt => {
    if (!campusGroupMap.has(opt.campus)) {
      campusGroupMap.set(opt.campus, []);
    }
    campusGroupMap.get(opt.campus).push(opt);
  });

  const campusGroups = Array.from(campusGroupMap.entries()).map(([campus, items]) => ({
    campus,
    totalSlips: items.reduce((sum, i) => sum + i.slipCount, 0),
    items
  }));

  return {
    options: allOptions,
    campusGroups
  };
}

/**
 * Giải mã giá trị được chọn từ dropdown "Vị trí cơ sở - Phòng/Khoa"
 * Hỗ trợ:
 * - "<Cơ sở>|||<Phòng/Khoa>" (chọn cụ thể 1 Cơ sở - Phòng/Khoa)
 * - "CAMPUS|||<Cơ sở>" (toàn bộ phòng/khoa tại 1 cơ sở)
 * - "ALL" (toàn trường)
 */
export function parseScopeSelection(selectionValue = '') {
  const raw = cleanText(selectionValue);
  if (!raw || raw === 'ALL') {
    return { mode: 'ALL', campus: 'ALL', deptName: 'ALL' };
  }
  if (raw.startsWith('CAMPUS|||')) {
    return {
      mode: 'CAMPUS',
      campus: cleanText(raw.slice('CAMPUS|||'.length)),
      deptName: 'ALL'
    };
  }
  if (raw.startsWith('DEPT|||')) {
    return {
      mode: 'DEPT_ONLY',
      campus: 'ALL',
      deptName: cleanText(raw.slice('DEPT|||'.length))
    };
  }
  if (raw.includes('|||')) {
    const [campusPart, deptPart] = raw.split('|||');
    return {
      mode: 'PAIR',
      campus: cleanText(campusPart),
      deptName: cleanText(deptPart)
    };
  }
  return {
    mode: 'DEPT_ONLY',
    campus: 'ALL',
    deptName: raw
  };
}

/**
 * Lọc và sắp xếp tài sản theo Cơ sở - Phòng/Khoa (và phòng cụ thể nếu có)
 */
export function filterAndSortAssetsByScope({
  assets = [],
  departments = [],
  selectedScope = '',
  selectedDept = '',
  selectedLocationPath = 'ALL'
}) {
  const scope = parseScopeSelection(selectedScope || selectedDept);

  const deptById = new Map();
  const deptByName = new Map();
  (departments || []).forEach(d => {
    if (d?.id) deptById.set(cleanText(d.id).toLowerCase(), d);
    if (d?.name) deptByName.set(cleanText(d.name).toLowerCase(), d);
  });

  const normTargetCampus = cleanText(scope.campus).toLowerCase();
  const normTargetDept = cleanText(scope.deptName).toLowerCase();
  const { getEffectiveCampus } = resolveCampusInfoForAssets(assets);

  const scopedAssets = (assets || []).filter(asset => {
    if (!asset) return false;

    const status = canonicalStatus(asset.status);
    if (status === 'Đã thanh lý' || status === 'Mất') return false;

    if (normTargetCampus && normTargetCampus !== 'all') {
      const assetCampus = getEffectiveCampus(asset).toLowerCase();
      if (assetCampus !== normTargetCampus) return false;
    }

    if (normTargetDept && normTargetDept !== 'all') {
      const aId = cleanText(asset.departmentId).toLowerCase();
      const aName = cleanText(asset.departmentName).toLowerCase();
      const targetDeptObj = deptById.get(normTargetDept) || deptByName.get(normTargetDept);

      if (targetDeptObj) {
        const tId = cleanText(targetDeptObj.id).toLowerCase();
        const tName = cleanText(targetDeptObj.name).toLowerCase();
        if (aId !== tId && aName !== tName) return false;
      } else if (aId !== normTargetDept && aName !== normTargetDept) {
        return false;
      }
    }

    if (selectedLocationPath && selectedLocationPath !== 'ALL') {
      if (!matchesLocationAndCampusFilter(asset, { location: selectedLocationPath })) {
        return false;
      }
    }

    return true;
  });

  const sortAssets = (list = []) => {
    const roomOrderMap = new Map();
    list.forEach(a => {
      if (isFrequentlyTransferredAsset(a)) return;
      const locKey = cleanText(a.locationPath).toLowerCase() || '__none__';
      const codeStr = cleanText(a.code) || 'ZZZZ';
      const prevMin = roomOrderMap.get(locKey);
      if (!prevMin || codeStr.localeCompare(prevMin, 'vi', { numeric: true, sensitivity: 'base' }) < 0) {
        roomOrderMap.set(locKey, codeStr);
      }
    });

    return [...list].sort((a, b) => {
      // Đẩy toàn bộ "Tài sản hay điều chuyển" xuống phía cuối cùng để dễ dàng kiểm tra khi in tem
      const movA = isFrequentlyTransferredAsset(a) ? 1 : 0;
      const movB = isFrequentlyTransferredAsset(b) ? 1 : 0;
      if (movA !== movB) return movA - movB;

      if (!normTargetDept || normTargetDept === 'all') {
        const deptCmp = cleanText(a.departmentName).localeCompare(cleanText(b.departmentName), 'vi', { sensitivity: 'base' });
        if (deptCmp !== 0) return deptCmp;
      }

      // Nhóm tài sản cố định xếp theo phòng/vị trí -> Mã TS; riêng nhóm hay điều chuyển xếp thẳng theo Mã TS -> Tên TS
      if (movA === 0) {
        const locA = cleanText(a.locationPath).toLowerCase() || '__none__';
        const locB = cleanText(b.locationPath).toLowerCase() || '__none__';
        if (locA !== locB) {
          const minCodeA = roomOrderMap.get(locA) || '';
          const minCodeB = roomOrderMap.get(locB) || '';
          const roomCodeCmp = minCodeA.localeCompare(minCodeB, 'vi', { numeric: true, sensitivity: 'base' });
          if (roomCodeCmp !== 0) return roomCodeCmp;
          return locA.localeCompare(locB, 'vi', { numeric: true, sensitivity: 'base' });
        }
      }

      const codeCmp = cleanText(a.code).localeCompare(cleanText(b.code), 'vi', { numeric: true, sensitivity: 'base' });
      if (codeCmp !== 0) return codeCmp;

      return cleanText(a.name).localeCompare(cleanText(b.name), 'vi', { sensitivity: 'base' });
    });
  };

  return { scopedAssets, sortAssets, deptById, deptByName };
}

/**
 * Lọc, sắp xếp và nhân bản tự động danh sách phiếu kiểm kê kèm Mã QR bên phải:
 * - Mỗi tài sản có số lượng N sẽ tự động sinh ra đúng N phiếu kiểm kê
 * - Hiển thị tên Cơ sở / Phân hiệu ngay phía dưới dòng 'TEM KIỂM KÊ TÀI SẢN'
 * - Mã QR bên phải quét hiển thị hình ảnh hồ sơ tài sản
 */
export function generateInventorySlips({
  assets = [],
  departments = [],
  selectedScope = '',
  selectedDept = '',
  inventoryYear = getDefaultInventoryYear(),
  selectedLocationPath = 'ALL',
  exclusionConfig = DEFAULT_SLIP_EXCLUSION_CONFIG
}) {
  const yearNum = Number(inventoryYear) || getDefaultInventoryYear();
  const timeText = formatInventoryTimestamp(yearNum);

  const { scopedAssets, sortAssets, deptById, deptByName } = filterAndSortAssetsByScope({
    assets,
    departments,
    selectedScope,
    selectedDept,
    selectedLocationPath
  });

  // 1b. Phân tách danh sách tài sản SẼ IN và tài sản ĐÃ LOẠI TRỪ KHÔNG IN theo bộ quy tắc
  const matchedAssets = [];
  const excludedAssets = [];
  let excludedSlipCount = 0;
  let totalRawSlips = 0;

  scopedAssets.forEach(asset => {
    const qty = Math.max(1, Math.round(Number(asset.quantity) || 1));
    totalRawSlips += qty;
    const ex = evaluateSlipExclusion(asset, exclusionConfig);
    if (ex.excluded) {
      excludedSlipCount += qty;
      excludedAssets.push({
        asset,
        qty,
        reason: ex.reason,
        groupId: ex.groupId,
        isManualOverride: Boolean(ex.isManualOverride)
      });
    } else {
      matchedAssets.push(asset);
    }
  });

  // 2. Sắp xếp tài sản theo cụm phòng/vị trí -> Mã TS tăng dần -> Tên TS
  const sortedAssets = sortAssets(matchedAssets);

  // 3. Nhân bản mỗi tài sản có số lượng SL thành đúng SL phiếu kiểm kê kèm Mã QR bên phải
  const slips = [];
  const { getEffectiveCampus } = resolveCampusInfoForAssets(assets);

  sortedAssets.forEach(asset => {
    const qty = Math.max(1, Math.round(Number(asset.quantity) || 1));
    const deptObj =
      deptById.get(cleanText(asset.departmentId).toLowerCase()) ||
      deptByName.get(cleanText(asset.departmentName).toLowerCase());

    const campusLabel = getEffectiveCampus(asset);
    const deptLabel = formatShortDepartment(
      asset.departmentName || deptObj?.name || '',
      deptObj?.code || ''
    );
    const locLabel = formatShortLocation(asset.locationPath);
    const hideLocation = isFrequentlyTransferredAsset(asset);
    const assetName = cleanText(asset.name) || '---';

    const qrText = buildAssetProfileQrUrl(asset);
    const qrDataUrl = generateSlipQrDataUrl(qrText);

    for (let idx = 1; idx <= qty; idx++) {
      slips.push({
        slipIndex: slips.length + 1,
        copyIndex: idx,
        totalQuantity: qty,
        asset,
        assetId: asset.id,
        assetCode: cleanText(asset.code),
        assetName,
        campusLabel,
        departmentName: cleanText(asset.departmentName),
        deptLabel,
        locationPath: cleanText(asset.locationPath),
        locLabel,
        hideLocation,
        timeText,
        year: yearNum,
        qrText,
        qrDataUrl
      });
    }
  });

  return {
    slips,
    matchedAssets: sortedAssets,
    excludedAssets,
    excludedSlipCount,
    totalRawAssets: scopedAssets.length,
    totalRawSlips,
    timeText,
    year: yearNum
  };
}

/**
 * Tạo danh sách phiếu kiểm kê chuẩn (kèm Mã QR bên phải) cho 1 tài sản cụ thể
 * - Mặc định sinh đủ số phiếu theo đúng Số lượng (SL) của tài sản đó
 * - Dùng chung 100% mẫu phiếu 6 dòng (có Cơ sở dưới TEM KIỂM KÊ TÀI SẢN), định dạng Bộ phận, Vị trí, Thời gian và Mã QR như trang Tạo Phiếu Kiểm Kê
 */
export function buildSingleAssetSlips({
  asset,
  departments = [],
  inventoryYear = getDefaultInventoryYear(),
  copyCount = null
}) {
  const yearNum = Number(inventoryYear) || getDefaultInventoryYear();
  const timeText = formatInventoryTimestamp(yearNum);

  if (!asset) {
    return {
      slips: [],
      timeText,
      year: yearNum,
      campusLabel: '---',
      deptLabel: '---',
      locLabel: '---',
      totalQuantity: 0
    };
  }

  const aDeptId = cleanText(asset.departmentId).toLowerCase();
  const aDeptName = cleanText(asset.departmentName).toLowerCase();
  const deptObj = (departments || []).find(
    d =>
      (aDeptId && cleanText(d?.id).toLowerCase() === aDeptId) ||
      (aDeptName && cleanText(d?.name).toLowerCase() === aDeptName)
  );

  const hideLocation = isFrequentlyTransferredAsset(asset);
  const rawLoc = cleanText(asset.locationPath);
  const campusLabel =
    hideLocation && (!rawLoc || /chưa phân/i.test(rawLoc))
      ? 'Cơ sở chính'
      : extractCampusFromLocation(asset.locationPath);
  const deptLabel = formatShortDepartment(
    asset.departmentName || deptObj?.name || '',
    deptObj?.code || ''
  );
  const locLabel = formatShortLocation(asset.locationPath);
  const assetName = cleanText(asset.name) || '---';
  const totalQuantity = Math.max(1, Math.round(Number(asset.quantity) || 1));
  const copies =
    copyCount !== null && copyCount !== undefined
      ? Math.max(1, Math.round(Number(copyCount) || 1))
      : totalQuantity;

  const qrText = buildAssetProfileQrUrl(asset);
  const qrDataUrl = generateSlipQrDataUrl(qrText);

  const slips = [];
  for (let idx = 1; idx <= copies; idx++) {
    slips.push({
      slipIndex: idx,
      copyIndex: idx,
      totalQuantity,
      asset,
      assetId: asset.id,
      assetCode: cleanText(asset.code),
      assetName,
      campusLabel,
      departmentName: cleanText(asset.departmentName),
      deptLabel,
      locationPath: cleanText(asset.locationPath),
      locLabel,
      hideLocation,
      timeText,
      year: yearNum,
      qrText,
      qrDataUrl
    });
  }

  return {
    slips,
    timeText,
    year: yearNum,
    campusLabel,
    deptLabel,
    locLabel,
    hideLocation,
    totalQuantity
  };
}

/**
 * Chia danh sách phiếu thành từng hàng 3 cột để render bảng chuẩn mẫu
 */
export function chunkSlipsIntoRows(slips = [], columns = 3) {
  const rows = [];
  for (let i = 0; i < slips.length; i += columns) {
    const chunk = slips.slice(i, i + columns);
    while (chunk.length < columns) {
      chunk.push(null);
    }
    rows.push(chunk);
  }
  return rows;
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Sinh mã HTML bảng 3 cột chuẩn kích thước cố định đồng nhất (6,47 x 3,20 cm) và khoảng cách 0,3 cm (3 mm)
 */
export function buildSlipsTableHtml(slips = [], { forWord = false } = {}) {
  if (!slips || slips.length === 0) return '';

  const renderCellContent = (slip) => {
    if (!slip) return '&nbsp;';

    const campusText = cleanText(slip.campusLabel) || extractCampusFromLocation(slip.locationPath);
    const deptLocLine = formatSlipDepartmentLocationLine(slip);
    const displayAssetName = formatFixedBoxAssetName(slip.assetName, slip.deptLabel, slip.locLabel, Boolean(slip.hideLocation));
    const qrImgHtml = slip.qrDataUrl
      ? `<img src="${slip.qrDataUrl}" alt="QR" width="48" height="48" class="slip-qr-img" />`
      : '';

    return `
      <div class="slip-fixed-wrap">
        <table class="slip-inner-layout" cellspacing="0" cellpadding="0">
          <tr>
            <td class="slip-inner-text">
              <div class="slip-school">${escapeHtml(SCHOOL_HEADER_TITLE)}</div>
              <div class="slip-subtitle">${escapeHtml(SLIP_SUBTITLE)}</div>
              <div class="slip-campus"><strong>${escapeHtml(campusText)}</strong></div>
              <div class="slip-line">Thời gian: ${escapeHtml(slip.timeText)}</div>
              <div class="slip-line">${escapeHtml(deptLocLine)}</div>
              <div class="slip-line">Tên TS: <strong class="slip-asset-name">${escapeHtml(displayAssetName)}</strong> ; SL: ${slip.totalQuantity}</div>
            </td>
            <td class="slip-inner-qr">
              ${qrImgHtml}
            </td>
          </tr>
        </table>
      </div>
    `;
  };

  // Chia theo từng trang A4 (24 tem = 8 hàng x 3 cột) để không có hàng trống thừa cuối trang và đồng bộ với PDF
  const pages = [];
  for (let i = 0; i < slips.length; i += SLIPS_PER_A4_PAGE) {
    pages.push(slips.slice(i, i + SLIPS_PER_A4_PAGE));
  }

  const totalPages = pages.length;

  return pages
    .map((pageSlips, pIdx) => {
      const rows = chunkSlipsIntoRows(pageSlips, SLIPS_PER_ROW);
      const htmlRows = [];

      rows.forEach((row, rIdx) => {
        const c0 = Boolean(row[0]);
        const c1 = Boolean(row[1]);
        const c2 = Boolean(row[2]);
        const gap01 = c0 && c1;
        const gap12 = c1 && c2;

        htmlRows.push(`
          <tr class="slip-content-row" style="height: 90.7pt; mso-height-rule: exactly;">
            <td class="${c0 ? 'slip-box' : 'slip-box-empty'}">${renderCellContent(row[0])}</td>
            <td class="${gap01 ? 'slip-col-gap' : 'slip-col-gap-empty'}">&nbsp;</td>
            <td class="${c1 ? 'slip-box' : 'slip-box-empty'}">${renderCellContent(row[1])}</td>
            <td class="${gap12 ? 'slip-col-gap' : 'slip-col-gap-empty'}">&nbsp;</td>
            <td class="${c2 ? 'slip-box' : 'slip-box-empty'}">${renderCellContent(row[2])}</td>
          </tr>
        `);

        if (rIdx < rows.length - 1) {
          const nextRow = rows[rIdx + 1] || [];
          const v0 = c0 && Boolean(nextRow[0]);
          const v1 = c1 && Boolean(nextRow[1]);
          const v2 = c2 && Boolean(nextRow[2]);
          const vGap01 = gap01 && Boolean(nextRow[0] && nextRow[1]);
          const vGap12 = gap12 && Boolean(nextRow[1] && nextRow[2]);

          htmlRows.push(`
            <tr class="slip-row-gap" style="height: 8.5pt; mso-height-rule: exactly;">
              <td class="${v0 ? 'slip-gap-cell' : 'slip-gap-empty'}"></td>
              <td class="${vGap01 ? 'slip-gap-cross' : 'slip-gap-empty'}"></td>
              <td class="${v1 ? 'slip-gap-cell' : 'slip-gap-empty'}"></td>
              <td class="${vGap12 ? 'slip-gap-cross' : 'slip-gap-empty'}"></td>
              <td class="${v2 ? 'slip-gap-cell' : 'slip-gap-empty'}"></td>
            </tr>
          `);
        }
      });

      const isLastPage = pIdx === totalPages - 1;
      const pageNumberText = `Trang ${pIdx + 1} / ${totalPages}`;
      const tableMarkup = `
        <table class="inventory-slip-sheet" cellspacing="0" cellpadding="0">
          <colgroup>
            <col style="width: 32.3333%;" />
            <col style="width: 1.5%;" />
            <col style="width: 32.3333%;" />
            <col style="width: 1.5%;" />
            <col style="width: 32.3333%;" />
          </colgroup>
          <tbody>
            ${htmlRows.join('\n')}
          </tbody>
        </table>
      `;

      if (forWord) {
        const wordBreakStyle = !isLastPage ? ' page-break-after: always; break-after: page;' : '';
        return `
          ${tableMarkup}
          <p class="slip-word-page-footer" style="margin: 4pt 0 0 0; text-align: right; font-family: 'Times New Roman', Times, serif; font-size: 8.5pt; color: #000000;${wordBreakStyle}">${pageNumberText}</p>
        `;
      }

      const pageClass = isLastPage ? 'slip-print-page' : 'slip-print-page slip-print-page-break';
      return `
        <div class="${pageClass}">
          ${tableMarkup}
          <div class="slip-page-footer">${pageNumberText}</div>
        </div>
      `;
    })
    .join('\n');
}

const PRINT_AND_DOC_STYLES = `
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: 'Times New Roman', Times, serif;
    margin: 0;
    padding: 0;
    color: #000000;
    background: #ffffff;
  }
  table.inventory-slip-sheet {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-family: 'Times New Roman', Times, serif;
    color: #000000;
  }
  tr.slip-content-row {
    height: 32mm;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  td.slip-box {
    height: 32mm;
    max-height: 32mm;
    border: 1px solid #000000;
    vertical-align: middle;
    padding: 0 1.3mm 0 1.7mm;
    font-size: 7.5pt;
    line-height: 1.28;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }
  td.slip-box-empty {
    height: 32mm;
    border: none !important;
    padding: 0;
    background: transparent;
  }
  td.slip-col-gap,
  td.slip-col-gap-empty,
  td.slip-gap-cell,
  td.slip-gap-cross,
  td.slip-gap-empty {
    border: none !important;
    padding: 0;
    background: transparent;
  }
  div.slip-fixed-wrap {
    max-height: 31.2mm;
    overflow: hidden;
  }
  table.slip-inner-layout {
    width: 100%;
    border-collapse: collapse;
    border: none;
  }
  table.slip-inner-layout td {
    border: none !important;
    padding: 0;
  }
  td.slip-inner-text {
    vertical-align: middle;
    padding-right: 4px !important;
  }
  td.slip-inner-qr {
    width: 50px;
    vertical-align: middle;
    text-align: right;
  }
  img.slip-qr-img {
    width: 48px;
    height: 48px;
    display: block;
    margin-left: auto;
    image-rendering: pixelated;
  }
  tr.slip-row-gap {
    height: 3mm;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  td.slip-gap-cell,
  td.slip-gap-cross,
  td.slip-gap-empty {
    height: 3mm;
    font-size: 1pt;
    line-height: 1pt;
  }
  .slip-school {
    text-align: center;
    font-weight: 700;
    font-size: 7.7pt;
    line-height: 1.18;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .slip-subtitle {
    text-align: center;
    font-weight: 400;
    font-size: 7.7pt;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
    margin-bottom: 0;
  }
  .slip-campus {
    text-align: center;
    font-weight: 700;
    font-size: 7.6pt;
    line-height: 1.2;
    margin-bottom: 2px;
  }
  .slip-line {
    text-align: left;
    font-weight: 400;
    font-size: 7.5pt;
    line-height: 1.28;
    margin-top: 0.4px;
  }
  .slip-asset-name {
    font-weight: 700;
  }
  div.slip-print-page {
    position: relative;
    width: 100%;
    height: 285mm;
    padding-bottom: 7mm;
    box-sizing: border-box;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  div.slip-print-page-break {
    page-break-after: always;
    break-after: page;
  }
  div.slip-page-footer {
    position: absolute;
    right: 0;
    bottom: 0;
    font-family: 'Times New Roman', Times, serif;
    font-size: 8.5pt;
    line-height: 1.2;
    color: #000000;
    text-align: right;
  }
  @media print {
    @page {
      size: A4 portrait;
      margin: 5mm 5mm;
    }
    body {
      margin: 0;
    }
  }
`;

/**
 * Mở cửa sổ in chuẩn A4 cho toàn bộ danh sách phiếu kiểm kê (có kèm mã QR bên phải)
 */
export function printInventorySlips(slips = [], title = 'Phiếu Kiểm Kê Tài Sản') {
  if (!slips || slips.length === 0) return;

  const tableHtml = buildSlipsTableHtml(slips);
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    window.print();
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="vi">
      <head>
        <meta charset="UTF-8" />
        <title>${escapeHtml(title)}</title>
        <style>${PRINT_AND_DOC_STYLES}</style>
      </head>
      <body>
        ${tableHtml}
      </body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
  }, 350);
}

/**
 * Tải xuống file Excel (.xls) giữ nguyên kích thước cố định đồng nhất (6,47 x 3,20 cm = 90.7pt) và khoảng cách 0,3 cm (8.5pt)
 */
export function exportSlipsToExcel(slips = [], fileName = 'Phieu_Kiem_Ke_Tai_San.xls') {
  if (!slips || slips.length === 0) return;
  const rows = chunkSlipsIntoRows(slips, SLIPS_PER_ROW);

  const excelRowsHtml = [];
  rows.forEach((row, rIdx) => {
    const headerBlockCell = (slip) => {
      if (!slip) {
        return `<td style="border:none;">&nbsp;</td>`;
      }
      const campusText = cleanText(slip.campusLabel) || extractCampusFromLocation(slip.locationPath);
      return `<td style="border-top:.5pt solid #000000;border-left:.5pt solid #000000;text-align:center;vertical-align:bottom;padding:2pt 3pt 1.5pt 4pt;line-height:1.18;"><b>${escapeHtml(SCHOOL_HEADER_TITLE)}</b><br/>${escapeHtml(SLIP_SUBTITLE)}<br/><b>${escapeHtml(campusText)}</b></td>`;
    };

    const bodyBlockCell = (slip) => {
      if (!slip) {
        return `<td style="border:none;">&nbsp;</td>`;
      }
      const deptLocLine = formatSlipDepartmentLocationLine(slip);
      const displayAssetName = formatFixedBoxAssetName(slip.assetName, slip.deptLabel, slip.locLabel, Boolean(slip.hideLocation));
      return `<td style="border-bottom:.5pt solid #000000;border-left:.5pt solid #000000;text-align:left;vertical-align:top;padding:1pt 3pt 2pt 5pt;line-height:1.25;">Thời gian: ${escapeHtml(slip.timeText)}<br/>${escapeHtml(deptLocLine)}<br/>Tên TS: <b>${escapeHtml(displayAssetName)}</b> ; SL: ${slip.totalQuantity}</td>`;
    };

    const qrCell = (slip) => {
      if (!slip) {
        return `<td rowspan="2" style="border:none;">&nbsp;</td>`;
      }
      const borderStyle = 'border-top:.5pt solid #000000;border-bottom:.5pt solid #000000;border-right:.5pt solid #000000;';
      if (!slip.qrDataUrl) {
        return `<td rowspan="2" style="${borderStyle}vertical-align:middle;text-align:center;">&nbsp;</td>`;
      }
      return `<td rowspan="2" style="${borderStyle}vertical-align:middle;text-align:center;padding:3pt;"><img src="${slip.qrDataUrl}" width="48" height="48" alt="QR" /></td>`;
    };

    const spacerColCell = () => {
      return `<td style="border:none;width:8.5pt;"></td>`;
    };

    // Khóa cứng tổng chiều cao mỗi tem = 37.7pt + 53.0pt = 90.7pt (đúng 3,20 cm) trên mọi hàng Excel
    excelRowsHtml.push(`
      <tr style="height:37.7pt;mso-height-rule:exactly;">
        ${headerBlockCell(row[0])}
        ${qrCell(row[0])}
        ${spacerColCell()}
        ${headerBlockCell(row[1])}
        ${qrCell(row[1])}
        ${spacerColCell()}
        ${headerBlockCell(row[2])}
        ${qrCell(row[2])}
      </tr>
      <tr style="height:53.0pt;mso-height-rule:exactly;">
        ${bodyBlockCell(row[0])}
        ${spacerColCell()}
        ${bodyBlockCell(row[1])}
        ${spacerColCell()}
        ${bodyBlockCell(row[2])}
      </tr>
    `);

    if (rIdx < rows.length - 1) {
      excelRowsHtml.push(`
        <tr style="height:8.5pt;mso-height-rule:exactly;">
          <td colspan="8" style="border:none;height:8.5pt;font-size:1pt;">&nbsp;</td>
        </tr>
      `);
    }
  });

  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="UTF-8" />
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Phieu Kiem Ke</x:Name>
                <x:WorksheetOptions>
                  <x:PageSetup>
                    <x:Footer x:Margin="0.12" x:Data="&amp;RTrang &amp;P / &amp;N"/>
                  </x:PageSetup>
                  <x:FitToPage/>
                  <x:Print>
                    <x:ValidPrinterInfo/>
                    <x:PaperSizeIndex>9</x:PaperSizeIndex>
                    <x:FitWidth>1</x:FitWidth>
                    <x:FitHeight>0</x:FitHeight>
                  </x:Print>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <style>
          @page {
            size: A4 portrait;
            margin: 0.2in 0.2in 0.3in 0.2in;
          }
          table {
            border-collapse: collapse;
            table-layout: fixed;
            font-family: 'Times New Roman', serif;
            font-size: 7.6pt;
          }
          td {
            font-family: 'Times New Roman', serif;
            font-size: 7.6pt;
            color: #000000;
            white-space: normal;
            word-wrap: break-word;
            overflow: hidden;
            mso-number-format: "\\@";
          }
        </style>
      </head>
      <body>
        <table>
          <col width="192" />
          <col width="52" />
          <col width="11" />
          <col width="192" />
          <col width="52" />
          <col width="11" />
          <col width="192" />
          <col width="52" />
          ${excelRowsHtml.join('\n')}
        </table>
      </body>
    </html>
  `;

  const blob = new Blob(['\uFEFF', html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Tải xuống file Word (.doc) chuẩn khổ A4 có kèm Mã QR bên phải của từng phiếu
 */
export function exportSlipsToWord(slips = [], fileName = 'Phieu_Kiem_Ke_Tai_San.doc') {
  if (!slips || slips.length === 0) return;
  const tableHtml = buildSlipsTableHtml(slips, { forWord: true });

  const wordHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="UTF-8" />
        <style>
          @page Section1 {
            size: 21cm 29.7cm;
            margin: 0.5cm 0.5cm 0.5cm 0.5cm;
          }
          div.Section1 {
            page: Section1;
          }
          ${PRINT_AND_DOC_STYLES}
        </style>
      </head>
      <body>
        <div class="Section1">
          ${tableHtml}
        </div>
      </body>
    </html>
  `;

  const blob = new Blob(['\uFEFF', wordHtml], { type: 'application/msword;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Bộ nhớ đệm font tiếng Việt chuẩn Times (Tinos Regular & Bold) dưới dạng chuỗi Base64 cho jsPDF
let cachedPdfFontsPromise = null;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

async function loadVietnameseSerifFonts() {
  if (!cachedPdfFontsPromise) {
    cachedPdfFontsPromise = Promise.all([
      fetch('/fonts/Tinos-Regular.ttf').then(res => {
        if (!res.ok) throw new Error('Không tải được font Tinos-Regular.ttf');
        return res.arrayBuffer();
      }),
      fetch('/fonts/Tinos-Bold.ttf').then(res => {
        if (!res.ok) throw new Error('Không tải được font Tinos-Bold.ttf');
        return res.arrayBuffer();
      })
    ])
      .then(([regBuf, boldBuf]) => ({
        regularBase64: arrayBufferToBase64(regBuf),
        boldBase64: arrayBufferToBase64(boldBuf)
      }))
      .catch(err => {
        cachedPdfFontsPromise = null;
        throw err;
      });
  }
  return cachedPdfFontsPromise;
}

/**
 * Tự động ngắt dòng cho câu có nhiều định dạng (thường + in đậm + thường) trong jsPDF
 * Ví dụ: "Tên TS: " (normal) + "Bàn làm việc (gỗ)" (bold) + " ; SL: 6" (normal)
 */
function wrapStyledSegments(doc, segments, maxWidthMm, fontFamily, fontSizePt) {
  doc.setFontSize(fontSizePt);

  // Tách thành các token từ + khoảng trắng giữ nguyên style
  const tokens = [];
  segments.forEach(seg => {
    const parts = String(seg.text || '').split(/(\s+)/);
    parts.forEach(p => {
      if (p.length > 0) {
        tokens.push({ text: p, style: seg.style || 'normal' });
      }
    });
  });

  const lines = [];
  let currentLine = [];
  let currentWidth = 0;

  tokens.forEach(tok => {
    doc.setFont(fontFamily, tok.style);
    const w = doc.getTextWidth(tok.text);

    // Bỏ qua khoảng trắng đầu dòng mới
    if (currentLine.length === 0 && /^\s+$/.test(tok.text)) {
      return;
    }

    if (currentLine.length > 0 && currentWidth + w > maxWidthMm) {
      lines.push(currentLine);
      if (/^\s+$/.test(tok.text)) {
        currentLine = [];
        currentWidth = 0;
      } else {
        currentLine = [{ ...tok, width: w }];
        currentWidth = w;
      }
    } else {
      currentLine.push({ ...tok, width: w });
      currentWidth += w;
    }
  });

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines;
}

/**
 * Tải trực tiếp file PDF (.pdf) chuẩn khổ A4 (3 cột, khung viền liền mạch, font chuẩn Times tiếng Việt & Mã QR bên phải)
 */
export async function exportSlipsToPdf(slips = [], fileName = 'Phieu_Kiem_Ke_Tai_San.pdf') {
  if (!slips || slips.length === 0) return;

  const { regularBase64, boldBase64 } = await loadVietnameseSerifFonts();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const FONT_FAMILY = 'TimesVN';
  doc.addFileToVFS('Tinos-Regular.ttf', regularBase64);
  doc.addFont('Tinos-Regular.ttf', FONT_FAMILY, 'normal');
  doc.addFileToVFS('Tinos-Bold.ttf', boldBase64);
  doc.addFont('Tinos-Bold.ttf', FONT_FAMILY, 'bold');

  // Kích thước trang A4 (210 x 297 mm) với kích thước tem cố định đồng nhất (6,47 x 3,20 cm)
  // và khoảng cách giữa các tem 0,3 cm (3.0 mm) cả trên-dưới và hai bên
  const pageH = 297;
  const marginX = SLIP_PAGE_MARGIN_MM; // Lề trái & phải 0,5 cm (5.0 mm)
  const marginY = SLIP_PAGE_MARGIN_MM; // Lề trên & dưới 0,5 cm (5.0 mm)
  const spacerColW = SLIP_GAP_MM; // Khoảng cách ngang 2 bên giữa các tem = 0,3 cm (3.0 mm)
  const slipW = SLIP_FIXED_WIDTH_MM; // ~64.67 mm cố định cho mọi tem
  const fixedSlipH = SLIP_FIXED_HEIGHT_MM; // 32.0 mm (3,20 cm) cố định cho mọi tem
  const spacerRowH = SLIP_GAP_MM; // Khoảng cách dọc trên-dưới giữa các tem = 0,3 cm (3.0 mm)

  const padLeft = 1.7;
  const padRight = 1.3;
  const padTop = 1.4;
  const qrSize = 13.0; // ~1.3 cm x 1.3 cm sắc nét, cân đối với bề rộng tem
  const qrGap = 1.2;
  const textAreaW = slipW - padLeft - padRight - qrSize - qrGap; // ~47.47 mm

  // Giữ nguyên kích thước chữ đồng nhất giữa tem ít chữ và tem nhiều chữ
  const headerFontSize = 7.7;
  const campusFontSize = 7.6;
  const bodyFontSize = 7.5;
  const headerLineStepMm = 3.15;
  const bodyLineStepMm = 3.25;
  const headerGapMm = 0.65;
  const capHeightMm = 2.05;
  const descenderMm = 0.68;
  const maxTotalLines = 9; // Tối đa 9 dòng chữ vừa khít bên trong chiều cao cố định 32.0 mm

  const rows = chunkSlipsIntoRows(slips, SLIPS_PER_ROW);

  // Tiền xử lý bố cục dòng chữ (mọi hàng đều dùng cùng 1 chiều cao cố định fixedSlipH = 32.0 mm)
  const preparedRows = rows.map(row => {
    const cells = row.map(slip => {
      if (!slip) return null;

      doc.setFont(FONT_FAMILY, 'bold');
      doc.setFontSize(headerFontSize);
      const schoolLines = doc.splitTextToSize(SCHOOL_HEADER_TITLE, textAreaW).slice(0, 1);

      doc.setFont(FONT_FAMILY, 'normal');
      doc.setFontSize(headerFontSize);
      const subLines = doc.splitTextToSize(SLIP_SUBTITLE, textAreaW).slice(0, 1);

      const campusText = cleanText(slip.campusLabel) || extractCampusFromLocation(slip.locationPath);
      doc.setFont(FONT_FAMILY, 'bold');
      doc.setFontSize(campusFontSize);
      const campusLines = doc.splitTextToSize(campusText, textAreaW).slice(0, 2);

      doc.setFont(FONT_FAMILY, 'normal');
      doc.setFontSize(bodyFontSize);
      const timeLines = doc.splitTextToSize(`Thời gian: ${slip.timeText}`, textAreaW).slice(0, 1);

      let deptLocLines = doc.splitTextToSize(
        formatSlipDepartmentLocationLine(slip),
        textAreaW
      );
      if (deptLocLines.length > 2) {
        deptLocLines = [deptLocLines[0], `${deptLocLines[1].replace(/\s+$/, '')}…`];
      }

      const headerLinesCount = schoolLines.length + subLines.length + campusLines.length;
      const maxAssetLines = Math.max(
        1,
        maxTotalLines - headerLinesCount - timeLines.length - deptLocLines.length
      );

      const buildAssetLines = (nameStr) =>
        wrapStyledSegments(
          doc,
          [
            { text: 'Tên TS: ', style: 'normal' },
            { text: nameStr, style: 'bold' },
            { text: ` ; SL: ${slip.totalQuantity}`, style: 'normal' }
          ],
          textAreaW,
          FONT_FAMILY,
          bodyFontSize
        );

      let assetRichLines = buildAssetLines(slip.assetName);
      if (assetRichLines.length > maxAssetLines) {
        // Tìm độ dài tối đa của tên TS để vừa đúng số dòng cho phép mà vẫn giữ nguyên "; SL: <qty>"
        let lo = 1;
        let hi = slip.assetName.length;
        let bestName = `${slip.assetName.slice(0, 20)}…`;
        while (lo <= hi) {
          const mid = Math.floor((lo + hi) / 2);
          const candidate = `${slip.assetName.slice(0, mid).trim()}…`;
          const candidateLines = buildAssetLines(candidate);
          if (candidateLines.length <= maxAssetLines) {
            bestName = candidate;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        assetRichLines = buildAssetLines(bestName);
      }

      const bodyLinesCount = timeLines.length + deptLocLines.length + assetRichLines.length;

      const visualTextH =
        capHeightMm +
        Math.max(0, headerLinesCount - 1) * headerLineStepMm +
        headerGapMm +
        bodyLinesCount * bodyLineStepMm +
        descenderMm;

      return {
        slip,
        schoolLines,
        subLines,
        campusLines,
        timeLines,
        deptLocLines,
        assetRichLines,
        visualTextH
      };
    });

    return { cells, rowH: fixedSlipH };
  });

  // Bản đồ alias ảnh QR để jsPDF chỉ lưu 1 bản ảnh QR duy nhất cho mỗi tài sản (giúp file PDF siêu nhẹ)
  const qrAliasMap = new Map();
  let qrAliasCounter = 0;

  doc.setDrawColor(0, 0, 0);
  doc.setTextColor(0, 0, 0);
  doc.setLineWidth(0.22);

  const colX = [
    marginX,
    marginX + slipW + spacerColW,
    marginX + (slipW + spacerColW) * 2
  ];

  let curY = marginY;

  preparedRows.forEach((pRow, rIdx) => {
    const { cells, rowH } = pRow;

    // Sang trang A4 mới nếu hàng hiện tại vượt quá lề dưới
    if (curY + rowH > pageH - marginY) {
      doc.addPage();
      doc.setDrawColor(0, 0, 0);
      doc.setTextColor(0, 0, 0);
      doc.setLineWidth(0.22);
      curY = marginY;
    }

    // Vẽ khung viền độc lập cho từng phiếu thực tế (giữ khoảng trắng sạch 0,5 cm giữa các phiếu)
    cells.forEach((cellData, cIdx) => {
      if (cellData) {
        doc.rect(colX[cIdx], curY, slipW, rowH);
      }
    });

    // Vẽ nội dung chữ bên trái & Mã QR bên phải cho từng ô (căn giữa theo chiều dọc giống giao diện phần mềm)
    cells.forEach((cellData, cIdx) => {
      if (!cellData) return;
      const {
        slip,
        schoolLines,
        subLines,
        campusLines,
        timeLines,
        deptLocLines,
        assetRichLines,
        visualTextH
      } = cellData;
      const cellLeft = colX[cIdx];
      const textLeft = cellLeft + padLeft;
      const textCenterX = textLeft + textAreaW / 2;

      const blockTopY = curY + Math.max(padTop, (rowH - visualTextH) / 2);
      let baselineY = blockTopY + capHeightMm;

      // Dòng 1: TRƯỜNG CĐBK NAM SÀI GÒN (căn giữa, in đậm, 1 dòng)
      doc.setFont(FONT_FAMILY, 'bold');
      doc.setFontSize(headerFontSize);
      schoolLines.forEach((line, idx) => {
        if (idx > 0) baselineY += headerLineStepMm;
        doc.text(line, textCenterX, baselineY, { align: 'center' });
      });

      // Dòng 2: TEM KIỂM KÊ TÀI SẢN (căn giữa, chữ thường, 1 dòng)
      doc.setFont(FONT_FAMILY, 'normal');
      doc.setFontSize(headerFontSize);
      subLines.forEach(line => {
        baselineY += headerLineStepMm;
        doc.text(line, textCenterX, baselineY, { align: 'center' });
      });

      // Dòng 3: Cơ sở / Phân hiệu (căn giữa, in đậm, ngay dưới TEM KIỂM KÊ TÀI SẢN)
      doc.setFont(FONT_FAMILY, 'bold');
      doc.setFontSize(campusFontSize);
      campusLines.forEach(line => {
        baselineY += headerLineStepMm;
        doc.text(line, textCenterX, baselineY, { align: 'center' });
      });

      baselineY += headerGapMm;

      // Dòng 4: Thời gian
      doc.setFont(FONT_FAMILY, 'normal');
      doc.setFontSize(bodyFontSize);
      timeLines.forEach(line => {
        baselineY += bodyLineStepMm;
        doc.text(line, textLeft, baselineY);
      });

      // Dòng 5: Bộ phận ; Vị trí
      deptLocLines.forEach(line => {
        baselineY += bodyLineStepMm;
        doc.text(line, textLeft, baselineY);
      });

      // Dòng 6: Tên TS (in đậm tên TS) ; SL
      doc.setFontSize(bodyFontSize);
      assetRichLines.forEach(tokensLine => {
        baselineY += bodyLineStepMm;
        let runX = textLeft;
        tokensLine.forEach(tok => {
          doc.setFont(FONT_FAMILY, tok.style);
          doc.text(tok.text, runX, baselineY);
          runX += tok.width;
        });
      });

      // Vẽ Mã QR nằm bên tay phải của phiếu (căn giữa theo chiều dọc của ô)
      const qrPng = generateSlipQrDataUrl(slip.qrText);
      if (qrPng && qrPng.startsWith('data:image/png')) {
        let alias = qrAliasMap.get(slip.qrText);
        if (!alias) {
          qrAliasCounter += 1;
          alias = `qr_${qrAliasCounter}`;
          qrAliasMap.set(slip.qrText, alias);
        }
        const qrX = cellLeft + slipW - padRight - qrSize;
        const qrY = curY + (rowH - qrSize) / 2;
        doc.addImage(qrPng, 'PNG', qrX, qrY, qrSize, qrSize, alias, 'FAST');
      }
    });

    // Cách dòng dọc 0,3 cm (3.0 mm) giữa các hàng phiếu nếu hàng kế tiếp còn nằm trên cùng trang A4
    const nextRow = preparedRows[rIdx + 1];
    if (nextRow && curY + rowH + spacerRowH + nextRow.rowH <= pageH - marginY) {
      curY += rowH + spacerRowH;
    } else {
      curY += rowH;
    }
  });

  // Đánh số thứ tự trang ở góc phía dưới bên tay phải trên từng trang A4
  const totalPdfPages = doc.getNumberOfPages();
  const pageW = 210;
  for (let p = 1; p <= totalPdfPages; p++) {
    doc.setPage(p);
    doc.setFont(FONT_FAMILY, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    doc.text(`Trang ${p} / ${totalPdfPages}`, pageW - marginX, pageH - 5.5, { align: 'right' });
  }

  doc.save(fileName);
}

/**
 * Chuẩn hóa dữ liệu bảng cho Danh sách tài sản KHÔNG in tem kiểm kê
 */
export function buildExcludedAssetsRows(excludedAssets = []) {
  return (excludedAssets || []).map((item, idx) => {
    const asset = item?.asset || item || {};
    const qty = Math.max(1, Math.round(Number(item?.qty ?? asset.quantity) || 1));
    return {
      stt: idx + 1,
      code: cleanText(asset.code) || '---',
      name: cleanText(asset.name) || '---',
      campus: extractCampusFromLocation(asset.locationPath),
      departmentName: cleanText(asset.departmentName) || '---',
      locationPath: formatShortLocation(asset.locationPath),
      fullLocationPath: cleanText(asset.locationPath) || '---',
      unit: cleanText(asset.unit) || 'Cái',
      qty,
      reason: cleanText(item?.reason) || 'Loại trừ không in tem'
    };
  });
}

function downloadHtmlBlobFile(htmlContent, mimeType, fileName) {
  const blob = new Blob(['\uFEFF', htmlContent], { type: `${mimeType};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Dựng nội dung HTML chuẩn khổ A4 cho File Danh sách tài sản không in tem
 */
export function buildExcludedAssetsDocumentHtml({
  excludedAssets = [],
  scopeLabel = 'Toàn trường',
  inventoryYear = getDefaultInventoryYear(),
  timeText = ''
}) {
  const rows = buildExcludedAssetsRows(excludedAssets);
  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);
  const yearNum = Number(inventoryYear) || getDefaultInventoryYear();
  const displayTime = cleanText(timeText) || formatInventoryTimestamp(yearNum);

  const tableRowsHtml = rows
    .map(
      r => `
        <tr>
          <td style="text-align:center;">${r.stt}</td>
          <td>${escapeHtml(r.code)}</td>
          <td style="font-weight:600;">${escapeHtml(r.name)}</td>
          <td>${escapeHtml(r.departmentName)}</td>
          <td>${escapeHtml(r.locationPath)}</td>
          <td style="text-align:center;">${escapeHtml(r.unit)}</td>
          <td style="text-align:center;font-weight:700;">${r.qty}</td>
          <td>${escapeHtml(r.reason)}</td>
        </tr>
      `
    )
    .join('\n');

  return `
    <div style="font-family:'Times New Roman',Times,serif;color:#000000;">
      <table style="width:100%;border-collapse:collapse;border:none;margin-bottom:10px;">
        <tr>
          <td style="border:none;text-align:left;vertical-align:top;width:52%;font-size:10.5pt;line-height:1.35;">
            <div style="font-weight:700;text-transform:uppercase;">TRƯỜNG CAO ĐẲNG BÁCH KHOA NAM SÀI GÒN</div>
            <div>PHÒNG QUẢN TRỊ THIẾT BỊ - CƠ SỞ VẬT CHẤT</div>
          </td>
          <td style="border:none;text-align:center;vertical-align:top;width:48%;font-size:10.5pt;line-height:1.35;">
            <div style="font-weight:700;text-transform:uppercase;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
            <div style="font-weight:700;">Độc lập - Tự do - Hạnh phúc</div>
          </td>
        </tr>
      </table>

      <div style="text-align:center;margin:12px 0 10px 0;">
        <div style="font-size:13pt;font-weight:700;text-transform:uppercase;">
          DANH SÁCH TÀI SẢN KHÔNG IN TEM KIỂM KÊ NĂM ${yearNum}
        </div>
        <div style="font-size:10.5pt;margin-top:4px;">
          Phạm vi: <strong>${escapeHtml(scopeLabel || 'Toàn trường')}</strong> &nbsp;|&nbsp; Thời điểm kiểm kê: <strong>${escapeHtml(displayTime)}</strong>
        </div>
        <div style="font-size:10pt;margin-top:2px;">
          Tổng cộng: <strong>${rows.length}</strong> danh mục tài sản (Tổng số lượng không in tem: <strong>${totalQty}</strong>)
        </div>
      </div>

      <table class="excluded-report-table" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:9.5pt;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="width:36px;text-align:center;">STT</th>
            <th style="width:92px;">Mã TS</th>
            <th>Tên tài sản</th>
            <th style="width:135px;">Đơn vị / Khoa</th>
            <th style="width:125px;">Vị trí / Phòng</th>
            <th style="width:48px;text-align:center;">ĐVT</th>
            <th style="width:42px;text-align:center;">SL</th>
            <th style="width:140px;">Lý do không in tem</th>
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
          <tr style="background:#f8fafc;font-weight:700;">
            <td colspan="6" style="text-align:right;">TỔNG CỘNG (${rows.length} danh mục)</td>
            <td style="text-align:center;">${totalQty}</td>
            <td>&nbsp;</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

/**
 * In trực tiếp Danh sách tài sản không in tem chuẩn khổ A4
 */
export function printExcludedAssetsList({
  excludedAssets = [],
  scopeLabel = 'Toàn trường',
  inventoryYear = getDefaultInventoryYear(),
  timeText = ''
}) {
  if (!excludedAssets || excludedAssets.length === 0) return;
  const docHtml = buildExcludedAssetsDocumentHtml({
    excludedAssets,
    scopeLabel,
    inventoryYear,
    timeText
  });
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    window.print();
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="vi">
      <head>
        <meta charset="UTF-8" />
        <title>Danh sách tài sản không in tem - ${escapeHtml(scopeLabel)}</title>
        <style>
          @page { size: A4 portrait; margin: 12mm 12mm; }
          body { font-family: 'Times New Roman', Times, serif; margin: 0; color: #000; background: #fff; }
          table.excluded-report-table th, table.excluded-report-table td {
            border: 1px solid #334155;
            padding: 5px 6px;
            vertical-align: middle;
            word-wrap: break-word;
          }
          table.excluded-report-table tr { page-break-inside: avoid; break-inside: avoid; }
        </style>
      </head>
      <body>${docHtml}</body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
  }, 300);
}

/**
 * Tải xuống file Word (.doc) Danh sách tài sản không in tem kiểm kê
 */
export function exportExcludedAssetsToWord({
  excludedAssets = [],
  scopeLabel = 'Toàn trường',
  inventoryYear = getDefaultInventoryYear(),
  timeText = '',
  fileName = 'Danh_Sach_Tai_San_Khong_In_Tem.doc'
}) {
  if (!excludedAssets || excludedAssets.length === 0) return;
  const docHtml = buildExcludedAssetsDocumentHtml({
    excludedAssets,
    scopeLabel,
    inventoryYear,
    timeText
  });

  const wordHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="UTF-8" />
        <style>
          @page Section1 { size: 21cm 29.7cm; margin: 1.2cm 1.2cm 1.2cm 1.2cm; }
          div.Section1 { page: Section1; }
          table.excluded-report-table th, table.excluded-report-table td {
            border: 0.5pt solid #000000;
            padding: 4pt 5pt;
            font-family: 'Times New Roman', Times, serif;
            font-size: 9.5pt;
          }
        </style>
      </head>
      <body>
        <div class="Section1">${docHtml}</div>
      </body>
    </html>
  `;

  downloadHtmlBlobFile(wordHtml, 'application/msword', fileName);
}

/**
 * Xuất file PDF (.pdf) Danh sách tài sản không in tem kiểm kê (có thể tải về hoặc mở tab xem trực tiếp)
 */
export async function exportExcludedAssetsToPdf({
  excludedAssets = [],
  scopeLabel = 'Toàn trường',
  inventoryYear = getDefaultInventoryYear(),
  timeText = '',
  fileName = 'Danh_Sach_Tai_San_Khong_In_Tem.pdf',
  openInNewTab = false
}) {
  if (!excludedAssets || excludedAssets.length === 0) return;

  const rows = buildExcludedAssetsRows(excludedAssets);
  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);
  const yearNum = Number(inventoryYear) || getDefaultInventoryYear();
  const displayTime = cleanText(timeText) || formatInventoryTimestamp(yearNum);

  const { regularBase64, boldBase64 } = await loadVietnameseSerifFonts();
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const FONT_FAMILY = 'TimesVN';
  doc.addFileToVFS('Tinos-Regular.ttf', regularBase64);
  doc.addFont('Tinos-Regular.ttf', FONT_FAMILY, 'normal');
  doc.addFileToVFS('Tinos-Bold.ttf', boldBase64);
  doc.addFont('Tinos-Bold.ttf', FONT_FAMILY, 'bold');

  const pageW = 210;
  const pageH = 297;
  const marginX = 12;
  const marginTop = 12;
  const marginBottom = 14;
  const contentW = pageW - marginX * 2; // 186 mm

  const columns = [
    { label: 'STT', width: 10, align: 'center', field: 'stt' },
    { label: 'Mã TS', width: 26, align: 'left', field: 'code' },
    { label: 'Tên tài sản', width: 52, align: 'left', field: 'name', bold: true },
    { label: 'Đơn vị / Khoa', width: 30, align: 'left', field: 'departmentName' },
    { label: 'Vị trí / Phòng', width: 28, align: 'left', field: 'locationPath' },
    { label: 'SL', width: 10, align: 'center', field: 'qty', bold: true },
    { label: 'Lý do không in', width: 30, align: 'left', field: 'reason' }
  ];

  // Tiêu đề trang đầu
  doc.setTextColor(0, 0, 0);
  doc.setFont(FONT_FAMILY, 'bold');
  doc.setFontSize(9.5);
  doc.text('TRƯỜNG CAO ĐẲNG BÁCH KHOA NAM SÀI GÒN', marginX, marginTop + 3);
  doc.setFont(FONT_FAMILY, 'normal');
  doc.setFontSize(9);
  doc.text('PHÒNG QUẢN TRỊ THIẾT BỊ - CƠ SỞ VẬT CHẤT', marginX, marginTop + 7.5);

  doc.setFont(FONT_FAMILY, 'bold');
  doc.setFontSize(9.5);
  doc.text('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', pageW - marginX, marginTop + 3, { align: 'right' });
  doc.setFontSize(9);
  doc.text('Độc lập - Tự do - Hạnh phúc', pageW - marginX - 18, marginTop + 7.5, { align: 'center' });

  doc.setFont(FONT_FAMILY, 'bold');
  doc.setFontSize(12.5);
  doc.text(`DANH SÁCH TÀI SẢN KHÔNG IN TEM KIỂM KÊ NĂM ${yearNum}`, pageW / 2, marginTop + 17, { align: 'center' });

  doc.setFont(FONT_FAMILY, 'normal');
  doc.setFontSize(9.5);
  const subtitleText = `Phạm vi: ${scopeLabel || 'Toàn trường'}  |  Thời điểm: ${displayTime}  |  Tổng: ${rows.length} danh mục (${totalQty} tài sản)`;
  const subtitleLines = doc.splitTextToSize(subtitleText, contentW);
  subtitleLines.forEach((line, i) => {
    doc.text(line, pageW / 2, marginTop + 22.5 + i * 4.2, { align: 'center' });
  });

  let curY = marginTop + 23.5 + subtitleLines.length * 4.2;
  const headerRowH = 7.5;
  const lineStepMm = 3.7;
  const cellPadX = 1.6;
  const cellPadY = 1.8;

  const drawTableHeader = (y) => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.25);
    let x = marginX;
    doc.setFont(FONT_FAMILY, 'bold');
    doc.setFontSize(8.5);
    columns.forEach(col => {
      doc.rect(x, y, col.width, headerRowH, 'FD');
      const textX = col.align === 'center' ? x + col.width / 2 : x + cellPadX;
      doc.text(col.label, textX, y + headerRowH / 2 + 1.1, {
        align: col.align === 'center' ? 'center' : 'left'
      });
      x += col.width;
    });
    return y + headerRowH;
  };

  curY = drawTableHeader(curY);

  doc.setLineWidth(0.2);
  doc.setDrawColor(71, 85, 105);

  rows.forEach(row => {
    const cellLayouts = columns.map(col => {
      doc.setFont(FONT_FAMILY, col.bold ? 'bold' : 'normal');
      doc.setFontSize(8.3);
      const rawVal = String(row[col.field] ?? '');
      const wrapped = doc.splitTextToSize(rawVal, col.width - cellPadX * 2);
      return { col, lines: wrapped.length > 0 ? wrapped : [''] };
    });

    const maxLines = Math.max(...cellLayouts.map(c => c.lines.length));
    const rowH = Math.max(6.8, cellPadY * 2 + maxLines * lineStepMm - 0.6);

    if (curY + rowH > pageH - marginBottom) {
      doc.addPage();
      curY = drawTableHeader(marginTop);
      doc.setLineWidth(0.2);
      doc.setDrawColor(71, 85, 105);
    }

    let x = marginX;
    cellLayouts.forEach(({ col, lines }) => {
      doc.rect(x, curY, col.width, rowH);
      doc.setFont(FONT_FAMILY, col.bold ? 'bold' : 'normal');
      doc.setFontSize(8.3);
      const totalTextH = lines.length * lineStepMm;
      const startTextY = curY + (rowH - totalTextH) / 2 + 2.7;
      lines.forEach((line, lIdx) => {
        const textX = col.align === 'center' ? x + col.width / 2 : x + cellPadX;
        doc.text(line, textX, startTextY + lIdx * lineStepMm, {
          align: col.align === 'center' ? 'center' : 'left'
        });
      });
      x += col.width;
    });

    curY += rowH;
  });

  // Hàng tổng cộng cuối bảng
  const summaryH = 7.5;
  if (curY + summaryH > pageH - marginBottom) {
    doc.addPage();
    curY = marginTop;
  }
  const labelW = columns.slice(0, 5).reduce((s, c) => s + c.width, 0);
  const qtyCol = columns[5];
  const reasonCol = columns[6];

  doc.setFillColor(248, 250, 252);
  doc.setFont(FONT_FAMILY, 'bold');
  doc.setFontSize(8.6);
  doc.rect(marginX, curY, labelW, summaryH, 'FD');
  doc.text(`TỔNG CỘNG (${rows.length} danh mục)`, marginX + labelW - cellPadX, curY + 5, { align: 'right' });

  doc.rect(marginX + labelW, curY, qtyCol.width, summaryH, 'FD');
  doc.text(String(totalQty), marginX + labelW + qtyCol.width / 2, curY + 5, { align: 'center' });

  doc.rect(marginX + labelW + qtyCol.width, curY, reasonCol.width, summaryH, 'FD');

  // Đánh số thứ tự trang ở góc dưới bên tay phải
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont(FONT_FAMILY, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    doc.text(`Trang ${p} / ${totalPages}`, pageW - marginX, pageH - 5.5, { align: 'right' });
  }

  if (openInNewTab) {
    const blobUrl = doc.output('bloburl');
    const win = window.open(blobUrl, '_blank', 'noopener');
    if (!win) {
      doc.save(fileName);
    }
    return;
  }

  doc.save(fileName);
}
