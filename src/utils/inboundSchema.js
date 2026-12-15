// src/utils/inboundSchema.js
// Nguồn cấu hình duy nhất (Single Source of Truth) đồng bộ tự động 100% giữa:
// 1. Giao diện trang "Nhập Tài Sản Mới Vào Hệ Thống" (Phiếu Nhập Kho Tài Sản Mới)
// 2. Tập tin mẫu Excel chuẩn 3 sheet (DanhSach_NhapTaiSan, HuongDan_NhapLieu, DanhMuc_ThamChieu)
// 3. Bộ kiểm tra & đọc dữ liệu khi Import từ file Excel
// -> Mọi thay đổi về trường dữ liệu, nhãn tên, bắt buộc (*), tùy chọn, danh mục trên trang Nhập tài sản mới
//    sẽ tự động cập nhật tương ứng sang file Excel mà không cần sửa rời rạc nhiều nơi.

import {
  cleanText,
  canonicalCondition,
  canonicalStatus,
  canonicalAssetCategory,
  ASSET_CATEGORIES,
  sortDepartments,
  resolveValidYear
} from './normalize.js';
import { formatDateVN, getTodayISO } from './c53LedgerHelper.js';
import { inferDepartmentLocationPath } from './locationTreeHelper.js';

export const DEFAULT_FUNDING_SOURCES = [
  'Ngân sách Nhà nước cấp',
  'Nguồn thu sự nghiệp',
  'Tài trợ / Viện trợ dự án',
  'Khác'
];

export const DEFAULT_REFERENCE_UNITS = [
  'Cái',
  'Bộ',
  'Chiếc',
  'Máy',
  'Thiết bị',
  'Hệ thống',
  'Quyển',
  'm2'
];

export const TRAINING_SUITABILITY_SELECT_OPTIONS = [
  { value: 'Phù hợp đào tạo', label: '✓ Phù hợp cho chương trình đào tạo' },
  { value: 'Cần nâng cấp', label: '⚠ Cần nâng cấp cấu hình / phụ kiện' },
  { value: 'Lạc hậu / Không phù hợp đào tạo', label: '⛔ Lạc hậu / Không phù hợp đào tạo' }
];

export const MAINTENANCE_STATUS_SELECT_OPTIONS = [
  { value: 'Bình thường', label: 'Bình thường (Sẵn sàng hoạt động)' },
  { value: 'Cần bảo dưỡng định kỳ', label: 'Cần bảo dưỡng định kỳ' },
  { value: 'Hỏng chờ sửa chữa', label: 'Hỏng chờ sửa chữa' },
  { value: 'Hỏng không thể sửa', label: 'Hỏng không thể sửa' }
];

/**
 * Hiển thị tiêu đề trường/cột chuẩn: tự động gắn " (*)" nếu là trường bắt buộc
 */
export function getFieldDisplayLabel(field) {
  if (!field) return '';
  return field.required ? `${field.label} (*)` : field.label;
}

/**
 * Chuyển đổi giá trị ngày từ Excel (chuỗi DD/MM/YYYY, YYYY-MM-DD, số serial Excel hoặc Date) sang chuẩn ISO YYYY-MM-DD
 */
export function parseExcelDateToISO(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') return null;

  if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
    const y = rawVal.getFullYear();
    const m = String(rawVal.getMonth() + 1).padStart(2, '0');
    const d = String(rawVal.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Số serial ngày của Microsoft Excel (ví dụ 46359 -> 2026-12-03)
  const asNum = typeof rawVal === 'number' ? rawVal : (/^\d{5}(\.\d+)?$/.test(String(rawVal).trim()) ? Number(rawVal) : NaN);
  if (!isNaN(asNum) && asNum >= 20000 && asNum <= 80000) {
    const utcMs = Math.round((asNum - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  const str = cleanText(rawVal);
  if (!str) return null;

  // Chuẩn Việt Nam: DD/MM/YYYY hoặc DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](19\d{2}|20\d{2}|2100)$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  // Chuẩn ISO: YYYY-MM-DD hoặc YYYY/MM/DD
  const ymdMatch = str.match(/^(19\d{2}|20\d{2}|2100)[/-](\d{1,2})[/-](\d{1,2})/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

/**
 * Xây dựng cấu hình thống nhất cho cả Form Nhập Kho và File Excel Nhập Kho
 */
export function buildInboundSchema({
  assetTypeOptions = [],
  conditionOptions = [],
  statusOptions = [],
  departments = [],
  effectiveLocationTree = [],
  assets = [],
  initialDept = null,
  defaultUpdateDate = getTodayISO()
} = {}) {
  const sortedDepts = sortDepartments(departments, assets);
  const sortedDeptNames = sortedDepts.map(d => cleanText(d.name)).filter(Boolean);
  const sortedDeptManagers = sortedDepts.map(d => cleanText(d.manager) || cleanText(d.assetManager) || '');

  const leafLocationPaths = [];
  const collectLeafLocations = (nodes, parentPath = '') => {
    (nodes || []).forEach(node => {
      const fullPath = parentPath ? `${parentPath} > ${node.name}` : node.name;
      if (!node.children || node.children.length === 0) {
        leafLocationPaths.push(fullPath);
      } else {
        collectLeafLocations(node.children, fullPath);
      }
    });
  };
  collectLeafLocations(effectiveLocationTree);

  const unitRefList = Array.from(
    new Set([
      ...DEFAULT_REFERENCE_UNITS,
      ...(assets || []).map(a => cleanText(a?.unit)).filter(Boolean)
    ])
  );

  const fundingRefList = Array.from(
    new Set([
      ...DEFAULT_FUNDING_SOURCES,
      'Kinh phí chi thường xuyên',
      ...(assets || []).map(a => cleanText(a?.fundingSource)).filter(Boolean)
    ])
  );

  const trainingOptions = TRAINING_SUITABILITY_SELECT_OPTIONS.map(o => o.value);
  const maintenanceOptions = MAINTENANCE_STATUS_SELECT_OPTIONS.map(o => o.value);

  // Trường mã định danh (trên giao diện hiển thị ở huy hiệu "Mã dự kiến sinh tự động", trong Excel là cột đầu tiên)
  const excelPrependFields = [
    {
      key: 'code',
      label: 'Mã tài sản',
      required: false,
      excelOnly: true,
      dataKind: 'text',
      defaultValue: '',
      excelWidth: 18,
      excelAliases: ['Mã tài sản (*)', 'Mã TS', 'Mã', 'code'],
      excelDataType: 'Văn bản (Tự sinh nếu để trống)',
      excelGuide:
        'Để trống để phần mềm TỰ ĐỘNG sinh mã định danh duy nhất chuẩn TS-YYYY-XXXX (đồng bộ trực tiếp với huy hiệu "Mã dự kiến sinh tự động" trên trang Nhập tài sản mới và Mã QR Tem Kiểm Kê). Nếu đơn vị đã có mã riêng thì nhập tại cột này.'
    }
  ];

  // 3 phân vùng khớp 100% với trang "Nhập Tài Sản Mới Vào Hệ Thống"
  const sections = [
    {
      id: 'section-1',
      title: '1. THÔNG TIN ĐỊNH DANH & PHÂN LOẠI',
      gridMinWidth: 'min(100%, 240px)',
      fields: [
        {
          key: 'name',
          label: 'Tên tài sản',
          required: true,
          inputType: 'text',
          dataKind: 'text',
          colSpan2: true,
          placeholder: 'VD: Máy chiếu Laser Panasonic, Bàn làm việc gỗ...',
          defaultValue: '',
          resetValue: '',
          excelWidth: 38,
          excelAliases: ['Tên tài sản (*)', 'Tên TS', 'Tên thiết bị', 'Tên', 'name'],
          excelDataType: 'Văn bản',
          excelGuide:
            'Nhập tên đầy đủ, chính xác của tài sản, máy móc hoặc trang thiết bị. Phần mềm tự chuẩn hóa tiếng Việt Unicode (NFC) và hiển thị trên Danh mục tài sản, Tem Kiểm Kê & Biên bản C53-HD.'
        },
        {
          key: 'type',
          label: 'Loại tài sản',
          required: false,
          inputType: 'select',
          dataKind: 'text',
          customOptionTab: 'types',
          options: assetTypeOptions,
          defaultValue: assetTypeOptions[0] || 'Thiết bị CNTT',
          excelWidth: 24,
          excelAliases: ['Loại tài sản (*)', 'Loại TS', 'Nhóm tài sản', 'type'],
          refColumnTitle: 'Loại tài sản hợp lệ',
          refValues: assetTypeOptions,
          excelDataType: 'Theo DanhMuc_ThamChieu',
          excelGuide: `Chọn theo cột "Loại tài sản hợp lệ" tại sheet DanhMuc_ThamChieu (có thể thêm/sửa tại nút "+ Tùy biến" hoặc "Tùy chỉnh danh mục"). Nếu để trống, mặc định lấy "${assetTypeOptions[0] || 'Thiết bị CNTT'}".`
        },
        {
          key: 'assetCategory',
          label: 'Phân loại quản lý',
          required: false,
          inputType: 'select',
          dataKind: 'text',
          allowEmptyOption: '-- Không phân loại (Để trống) --',
          options: ASSET_CATEGORIES,
          defaultValue: '',
          resetValue: '',
          defaultImportValue: '',
          excelWidth: 26,
          excelAliases: ['Phân loại quản lý (*)', 'Phân loại quản lý', 'Phân loại tài sản', 'Phân loại', 'Nhóm quản lý', 'assetCategory'],
          refColumnTitle: 'Phân loại quản lý hợp lệ',
          refValues: ASSET_CATEGORIES,
          excelDataType: 'Theo DanhMuc_ThamChieu (Hoặc để trống)',
          excelGuide: `Chọn 1 trong 3 nhóm: "${ASSET_CATEGORIES.join('", "')}", hoặc để trống (Không phân loại).`
        },
        {
          key: 'brand',
          label: 'Nhãn hiệu / Hãng SX',
          required: false,
          inputType: 'text',
          dataKind: 'text',
          placeholder: 'VD: Dell, HP, Canon, Hòa Phát...',
          defaultValue: '',
          resetValue: '',
          excelWidth: 22,
          excelAliases: ['Nhãn hiệu', 'Hãng sản xuất', 'Hãng SX', 'Thương hiệu', 'brand'],
          excelDataType: 'Văn bản',
          excelGuide: 'Nhập tên thương hiệu, hãng sản xuất hoặc nước sản xuất của tài sản (tùy chọn).'
        }
      ]
    },
    {
      id: 'section-2',
      title: '2. NGUỒN GỐC & TÀI CHÍNH',
      gridMinWidth: '240px',
      fields: [
        {
          key: 'quantity',
          label: 'Số lượng nhập',
          required: true,
          inputType: 'number',
          dataKind: 'positiveInt',
          min: 1,
          defaultValue: 1,
          resetValue: 1,
          excelWidth: 18,
          excelAliases: ['Số lượng (*)', 'Số lượng nhập', 'Số lượng', 'SL', 'quantity'],
          excelDataType: 'Số nguyên dương (>= 1)',
          excelGuide:
            'Số lượng thực tế nhập vào hệ thống (>= 1). Dùng để tính Thành tiền, ghi nhận số lượng tăng trên Sổ kiểm kê C53-HD và in đúng số lượng Tem Kiểm Kê Tài Sản.'
        },
        {
          key: 'unit',
          label: 'Đơn vị tính',
          required: false,
          inputType: 'text',
          dataKind: 'text',
          placeholder: 'VD: Cái, Chiếc, Bộ, Thiết bị...',
          defaultValue: 'Cái',
          resetValue: 'Cái',
          excelWidth: 18,
          excelAliases: ['Đơn vị tính (*)', 'ĐVT', 'Đơn vị', 'unit'],
          refColumnTitle: 'Đơn vị tính thông dụng',
          refValues: unitRefList,
          excelDataType: 'Văn bản (Mặc định: Cái)',
          excelGuide: 'Đơn vị đo lường của tài sản (tham khảo sheet DanhMuc_ThamChieu). Nếu để trống, phần mềm tự động gán mặc định là "Cái".'
        },
        {
          key: 'cost',
          label: 'Đơn giá mua vào (VNĐ)',
          required: false,
          inputType: 'number',
          dataKind: 'currency',
          placeholder: 'VD: 25000000 (tùy chọn)',
          defaultValue: '',
          resetValue: '',
          defaultImportValue: 0,
          excelWidth: 24,
          excelAliases: ['Đơn giá (VNĐ) (*)', 'Đơn giá (VNĐ)', 'Đơn giá', 'Nguyên giá (VNĐ) (*)', 'Nguyên giá (VNĐ)', 'Nguyên giá', 'Giá mua', 'cost'],
          excelDataType: 'Số tiền VNĐ (Tùy chọn)',
          excelGuide:
            'Nguyên giá mua vào của 01 đơn vị tài sản (chỉ nhập chữ số, không cần ghi chữ đ). Có thể để trống (mặc định tính là 0 đ) tương tự như trên trang Nhập tài sản mới.'
        },
        {
          key: 'totalAmount',
          label: 'Thành tiền (Tổng kinh phí)',
          required: false,
          inputType: 'computed',
          dataKind: 'computed',
          excelWidth: 26,
          excelAliases: ['Thành tiền (VNĐ)', 'Thành tiền', 'Tổng kinh phí'],
          excelDataType: 'Tự động tính (Số lượng × Đơn giá)',
          excelGuide:
            'Tổng kinh phí = Số lượng nhập × Đơn giá mua vào. Có thể để trống trên Excel, phần mềm sẽ tự động tính toán chính xác.'
        },
        {
          key: 'updateDate',
          label: 'Ngày cập nhật vào sổ',
          required: true,
          inputType: 'date',
          dataKind: 'date',
          defaultValue: defaultUpdateDate,
          excelWidth: 24,
          excelAliases: ['Ngày cập nhật vào sổ (*)', 'Ngày cập nhật', 'Ngày vào sổ', 'updateDate'],
          excelDataType: `Ngày DD/MM/YYYY (VD: ${formatDateVN(defaultUpdateDate)})`,
          excelGuide:
            'Ngày ghi nhận tài sản vào sổ kế toán và kỳ kiểm kê Biên bản C53-HD. Nhập theo định dạng DD/MM/YYYY (VD: 03/12/2026) hoặc YYYY-MM-DD.'
        },
        {
          key: 'importYear',
          label: 'Năm nhập kho',
          required: false,
          inputType: 'number',
          dataKind: 'year',
          min: 1990,
          max: 2100,
          placeholder: 'Để trống nếu không ghi năm (VD: 2026)',
          defaultValue: '',
          resetValue: '',
          defaultImportValue: null,
          excelWidth: 18,
          excelAliases: ['Năm nhập kho (*)', 'Năm nhập (*)', 'Năm nhập', 'Năm mua', 'importYear'],
          excelDataType: 'Năm 4 chữ số (1990 - 2100) hoặc để trống',
          excelGuide:
            'Năm mua sắm / tiếp nhận kho. Để trống nếu không ghi năm; nếu có nhập năm mà cột "Năm xuất kho / Năm sử dụng (C53-HD)" để trống thì hệ thống sẽ lấy năm này làm Năm xuất kho / Năm sử dụng.'
        },
        {
          key: 'exportYear',
          label: 'Năm xuất kho / Năm sử dụng (C53-HD)',
          required: false,
          inputType: 'number',
          dataKind: 'year',
          min: 1990,
          max: 2100,
          placeholder: 'Nhập năm nếu muốn hiện ở cột Năm sử dụng',
          defaultValue: '',
          resetValue: '',
          defaultImportValue: null,
          excelWidth: 34,
          excelAliases: ['Năm xuất kho / Năm sử dụng', 'Năm xuất kho', 'Năm xuất', 'Năm sử dụng', 'exportYear', 'useYear', 'c53UseYear'],
          excelDataType: 'Năm 4 chữ số (1990 - 2100) hoặc để trống',
          excelGuide:
            'Năm xuất kho đưa vào sử dụng (hiển thị tại cột "Năm sử dụng" trên Biên bản kiểm kê C53-HD). Nếu để trống sẽ tự động lấy theo Năm nhập kho (nếu có nhập), ngược lại để trống.'
        },
        {
          key: 'lifespanYears',
          label: 'Thời gian sử dụng dự kiến (Năm)',
          labelHint: '— để trống = vô hạn',
          required: false,
          inputType: 'number',
          dataKind: 'positiveIntOptional',
          min: 1,
          max: 100,
          placeholder: 'Để trống = Sử dụng vô hạn (không cảnh báo)',
          defaultValue: '',
          resetValue: '',
          defaultImportValue: null,
          excelWidth: 30,
          excelAliases: ['Thời gian SD (Năm)', 'Thời gian sử dụng (Năm)', 'Hạn SD (Năm)', 'Thời gian sử dụng', 'Khấu hao (năm)', 'lifespanYears'],
          excelDataType: 'Số năm nguyên dương (hoặc để trống)',
          excelGuide:
            'Tuổi thọ sử dụng dự kiến tính bằng năm. ĐỂ TRỐNG = Sử dụng vô hạn (hiển thị "Vô hạn (Không giới hạn)" trên hồ sơ tài sản).'
        },
        {
          key: 'fundingSource',
          label: 'Nguồn kinh phí',
          required: false,
          inputType: 'select',
          dataKind: 'text',
          allowEmptyOption: '-- Tùy chọn --',
          options: DEFAULT_FUNDING_SOURCES,
          defaultValue: 'Ngân sách Nhà nước cấp',
          defaultImportValue: 'Ngân sách Nhà nước cấp',
          excelWidth: 26,
          excelAliases: ['Nguồn kinh phí (*)', 'Nguồn vốn', 'fundingSource'],
          refColumnTitle: 'Nguồn kinh phí hợp lệ',
          refValues: fundingRefList,
          excelDataType: 'Theo DanhMuc_ThamChieu (Tùy chọn)',
          excelGuide:
            'Nguồn kinh phí mua sắm/hình thành tài sản (tham khảo sheet DanhMuc_ThamChieu). Nếu để trống khi import sẽ mặc định lấy "Ngân sách Nhà nước cấp" giống trên phiếu nhập mới.'
        }
      ]
    },
    {
      id: 'section-3',
      title: '3. PHÂN BỔ ĐƠN VỊ & VỊ TRÍ BAN ĐẦU',
      gridMinWidth: '240px',
      fields: [
        {
          key: 'departmentId',
          excelKey: 'departmentName',
          label: 'Phòng/Ban tiếp nhận',
          required: false,
          inputType: 'departmentSelect',
          dataKind: 'department',
          defaultValue: initialDept?.id || '',
          excelWidth: 34,
          excelAliases: ['Phòng ban tiếp nhận (*)', 'Phòng ban tiếp nhận', 'Phòng/Ban', 'Phòng ban', 'Đơn vị quản lý', 'Đơn vị', 'department', 'departmentName'],
          refColumnTitle: 'Phòng/Ban tiếp nhận hiện có',
          refValues: sortedDeptNames,
          extraRefColumns: [
            {
              title: 'Người chịu trách nhiệm (Theo ĐV)',
              values: sortedDeptManagers,
              width: 28
            }
          ],
          excelDataType: 'Theo DanhMuc_ThamChieu',
          excelGuide:
            'Tên Phòng / Ban / Khoa tiếp nhận quản lý tài sản (tham khảo sheet DanhMuc_ThamChieu). Với tài khoản Quản lý phòng ban, hệ thống tự động cố định theo đơn vị được phân quyền; với Super Admin, nếu nhập tên đơn vị mới hệ thống tự động khởi tạo vào Cây Phòng/Ban.'
        },
        {
          key: 'locationPath',
          label: 'Vị trí cụ thể',
          required: true,
          isRequiredWhen: (fd) => canonicalAssetCategory(fd?.assetCategory) !== 'Tài sản hay điều chuyển',
          inputType: 'locationTree',
          dataKind: 'text',
          placeholder: 'VD: Cơ sở 1 > Khu C > Tầng 4 > Lab C4.02',
          defaultValue: '',
          excelWidth: 44,
          excelAliases: ['Vị trí cụ thể (*)', 'Vị trí lắp đặt cụ thể (*)', 'Vị trí lắp đặt cụ thể', 'Vị trí lắp đặt', 'Vị trí (*)', 'Vị trí', 'Địa điểm', 'location', 'locationPath'],
          refColumnTitle: 'Vị trí cụ thể - Cây 4 Cấp',
          refValues: leafLocationPaths,
          excelDataType: 'Cơ sở > Khu/Tòa > Tầng > Phòng',
          excelGuide:
            'Đường dẫn vị trí phân cấp 4 cấp ngăn cách bởi dấu ">" (tham khảo cột "Vị trí cụ thể - Cây 4 Cấp" tại sheet DanhMuc_ThamChieu). Riêng nhóm "Tài sản hay điều chuyển" có thể bỏ trống (chỉ gắn theo Phòng/Ban tiếp nhận).'
        },
        {
          key: 'responsiblePerson',
          label: 'Người chịu trách nhiệm',
          required: true,
          inputType: 'text',
          dataKind: 'text',
          placeholder: 'VD: ThS. Lê Hoàng Long...',
          defaultValue: initialDept?.manager || '',
          excelWidth: 28,
          excelAliases: ['Người chịu trách nhiệm (*)', 'Người chịu trách nhiệm chính (*)', 'Người chịu trách nhiệm chính', 'Người quản lý', 'responsiblePerson'],
          excelDataType: 'Họ và tên',
          excelGuide:
            'Họ và tên Trưởng đơn vị / Cán bộ chịu trách nhiệm quản lý tài sản tại Phòng/Khoa tiếp nhận (tham khảo cột "Người chịu trách nhiệm (Theo ĐV)" tại sheet DanhMuc_ThamChieu).'
        },
        {
          key: 'currentUser',
          label: 'Người sử dụng trực tiếp',
          required: true,
          inputType: 'text',
          dataKind: 'text',
          placeholder: 'VD: Nguyễn Thị Hoa...',
          defaultValue: '',
          excelWidth: 28,
          excelAliases: ['Người sử dụng trực tiếp (*)', 'Người sử dụng (*)', 'Người sử dụng', 'currentUser'],
          excelDataType: 'Họ và tên (hoặc bộ phận vận hành)',
          excelGuide:
            'Họ và tên cán bộ, giảng viên, kỹ thuật viên trực tiếp quản lý / vận hành hàng ngày (nếu nhập lưu kho chưa giao cá nhân cụ thể thì ghi "Kho Quản lý" hoặc "Chưa bàn giao").'
        },
        {
          key: 'condition',
          label: 'Tình trạng ban đầu',
          required: false,
          inputType: 'select',
          dataKind: 'text',
          customOptionTab: 'conditions',
          options: conditionOptions,
          defaultValue: conditionOptions[0] || 'Tốt',
          excelWidth: 22,
          excelAliases: ['Tình trạng ban đầu (*)', 'Tình trạng (*)', 'Tình trạng', 'condition'],
          refColumnTitle: 'Tình trạng ban đầu',
          refValues: conditionOptions,
          excelDataType: 'Theo DanhMuc_ThamChieu',
          excelGuide: `Hiện trạng kỹ thuật ban đầu của tài sản (xem sheet DanhMuc_ThamChieu). Nếu để trống, mặc định lấy "${conditionOptions[0] || 'Tốt'}".`
        },
        {
          key: 'status',
          label: 'Trạng thái ban đầu',
          required: false,
          inputType: 'select',
          dataKind: 'text',
          customOptionTab: 'statuses',
          options: statusOptions,
          defaultValue: statusOptions[0] || 'Đang sử dụng',
          excelWidth: 22,
          excelAliases: ['Trạng thái ban đầu (*)', 'Trạng thái (*)', 'Trạng thái', 'status'],
          refColumnTitle: 'Trạng thái ban đầu',
          refValues: statusOptions,
          excelDataType: 'Theo DanhMuc_ThamChieu',
          excelGuide: `Trạng thái quản lý ban đầu của tài sản (xem sheet DanhMuc_ThamChieu). Nếu để trống, mặc định lấy "${statusOptions[0] || 'Đang sử dụng'}".`
        },
        {
          key: 'trainingSuitability',
          label: 'Mức độ phù hợp đào tạo',
          labelHighlight: true,
          required: false,
          inputType: 'select',
          dataKind: 'text',
          selectOptions: TRAINING_SUITABILITY_SELECT_OPTIONS,
          options: trainingOptions,
          defaultValue: 'Phù hợp đào tạo',
          excelWidth: 28,
          excelAliases: ['Đánh giá đào tạo', 'Phù hợp đào tạo', 'trainingSuitability'],
          refColumnTitle: 'Mức độ phù hợp đào tạo',
          refValues: trainingOptions,
          excelDataType: 'Theo DanhMuc_ThamChieu',
          excelGuide: 'Đánh giá mức độ đáp ứng chương trình đào tạo (xem sheet DanhMuc_ThamChieu). Nếu để trống, mặc định lấy "Phù hợp đào tạo".'
        },
        {
          key: 'maintenanceStatus',
          label: 'Tình trạng bảo trì ban đầu',
          labelHighlight: true,
          required: false,
          inputType: 'select',
          dataKind: 'text',
          selectOptions: MAINTENANCE_STATUS_SELECT_OPTIONS,
          options: maintenanceOptions,
          defaultValue: 'Bình thường',
          excelWidth: 26,
          excelAliases: ['Tình trạng bảo trì', 'Bảo trì', 'maintenanceStatus'],
          refColumnTitle: 'Tình trạng bảo trì ban đầu',
          refValues: maintenanceOptions,
          excelDataType: 'Theo DanhMuc_ThamChieu',
          excelGuide: 'Tình trạng bảo trì kỹ thuật ban đầu (xem sheet DanhMuc_ThamChieu). Nếu để trống, mặc định lấy "Bình thường".'
        },
        {
          key: 'technicalSpecs',
          label: 'Thông số kỹ thuật / Cấu hình',
          required: false,
          inputType: 'text',
          dataKind: 'text',
          fullRow: true,
          placeholder: 'VD: Core 2 Duo, RAM 2GB / Máy đo tương tự 20MHz...',
          defaultValue: '',
          excelWidth: 36,
          excelAliases: ['Thông số kỹ thuật', 'Cấu hình kỹ thuật', 'Cấu hình', 'technicalSpecs'],
          excelDataType: 'Văn bản',
          excelGuide: 'Mô tả cấu hình máy, công suất, thông số kỹ thuật chi tiết phục vụ tra cứu Hồ sơ tài sản và Báo cáo thiết bị đào tạo.'
        },
        {
          key: 'obsoleteReason',
          label: 'Lý do không phù hợp cho đào tạo',
          dangerStyle: true,
          visibleWhen: (fd) => fd.trainingSuitability === 'Lạc hậu / Không phù hợp đào tạo',
          required: false,
          inputType: 'text',
          dataKind: 'text',
          fullRow: true,
          placeholder: 'VD: Cấu hình yếu, không cài được phần mềm thực hành chuyên ngành mới...',
          defaultValue: '',
          excelWidth: 36,
          excelAliases: ['Lý do không phù hợp đào tạo', 'Lý do lạc hậu', 'Lý do không phù hợp', 'obsoleteReason'],
          excelDataType: 'Văn bản (Khi lạc hậu đào tạo)',
          excelGuide: 'Chỉ cần nhập khi trường "Mức độ phù hợp đào tạo" chọn "Lạc hậu / Không phù hợp đào tạo".'
        },
        {
          key: 'notes',
          label: 'Ghi chú thêm',
          required: false,
          inputType: 'textarea',
          dataKind: 'text',
          outsideGrid: true,
          placeholder: 'Ghi chú chi tiết về phụ kiện, thông số hoặc hướng dẫn...',
          defaultValue: '',
          resetValue: '',
          excelWidth: 42,
          excelAliases: ['Ghi chú', 'notes'],
          excelDataType: 'Văn bản',
          excelGuide: 'Ghi chú chi tiết về phụ kiện đi kèm, thông số, hợp đồng/hóa đơn hoặc hướng dẫn sử dụng.'
        }
      ]
    }
  ];

  const allFormFields = sections.flatMap(sec => sec.fields);
  const allExcelFields = [...excelPrependFields, ...allFormFields];

  return {
    excelPrependFields,
    sections,
    allFormFields,
    allExcelFields
  };
}

/**
 * Tạo state khởi tạo ban đầu cho formData từ schema
 */
export function buildInitialFormDataFromSchema(schema, initialDept = null) {
  const state = {};
  schema.allFormFields.forEach(field => {
    if (field.inputType === 'computed') return;
    state[field.key] = field.defaultValue ?? '';
  });
  state.departmentName = initialDept?.name || '';
  return state;
}

/**
 * Tạo patch reset form sau khi thêm thành công 1 tài sản (giữ lại Phòng ban, Vị trí, Người nhận, Ngày cập nhật để nhập liên tiếp nhanh)
 */
export function buildResetPatchFromSchema(schema) {
  const patch = {};
  schema.allFormFields.forEach(field => {
    if (Object.prototype.hasOwnProperty.call(field, 'resetValue')) {
      patch[field.key] = field.resetValue;
    }
  });
  return patch;
}

/**
 * Tự động sinh 3 Sheet Excel (DanhSach_NhapTaiSan, HuongDan_NhapLieu, DanhMuc_ThamChieu) trực tiếp từ Schema hiện hành
 */
export function buildExcelSheetsFromSchema(schema) {
  const { allExcelFields } = schema;

  // 1. Sheet DanhSach_NhapTaiSan: Tiêu đề cột đồng bộ 1-1 với giao diện, không có dòng mẫu
  const templateHeaders = allExcelFields.map(field => getFieldDisplayLabel(field));
  const dataSheetColWidths = allExcelFields.map(field => ({
    wch: Math.max(field.excelWidth || 20, getFieldDisplayLabel(field).length + 4)
  }));

  // 2. Sheet HuongDan_NhapLieu: Tự động sinh từ danh sách trường hiện có trên giao diện
  const requiredFields = allExcelFields.filter(f => f.required);
  const instructionsRows = allExcelFields.map((field, idx) => ({
    'STT': idx + 1,
    'Tên cột trên mẫu nhập': getFieldDisplayLabel(field),
    'Bắt buộc nhập': field.required
      ? 'BẮT BUỘC (*)'
      : (field.inputType === 'computed' ? 'Tùy chọn (Tự tính)' : 'Tùy chọn'),
    'Kiểu / Cú pháp dữ liệu': field.excelDataType || 'Văn bản',
    'Hướng dẫn nhập & Đồng bộ theo trang Nhập tài sản mới': field.excelGuide || ''
  }));

  instructionsRows.push(
    {
      'STT': 'LƯU Ý 1',
      'Tên cột trên mẫu nhập': 'Đồng bộ 100% với Phần mềm',
      'Bắt buộc nhập': 'TỰ ĐỘNG',
      'Kiểu / Cú pháp dữ liệu': 'Nhập từ Dòng 2',
      'Hướng dẫn nhập & Đồng bộ theo trang Nhập tài sản mới':
        'Tập tin mẫu này được sinh tự động trực tiếp từ cấu trúc trang "Nhập Tài Sản Mới Vào Hệ Thống" (không để dòng ví dụ mẫu). Vui lòng giữ nguyên tiêu đề Dòng 1 và nhập dữ liệu bắt đầu từ Dòng 2.'
    },
    {
      'STT': 'LƯU Ý 2',
      'Tên cột trên mẫu nhập': 'Các trường bắt buộc (*)',
      'Bắt buộc nhập': 'QUAN TRỌNG',
      'Kiểu / Cú pháp dữ liệu': `${requiredFields.length} cột có dấu (*)`,
      'Hướng dẫn nhập & Đồng bộ theo trang Nhập tài sản mới':
        `Chỉ bắt buộc nhập đúng ${requiredFields.length} cột có dấu (*) giống trên giao diện gồm: ${requiredFields.map(getFieldDisplayLabel).join(', ')}. Các cột còn lại là tùy chọn hoặc tự động nhận giá trị mặc định chuẩn của hệ thống.`
    },
    {
      'STT': 'LƯU Ý 3',
      'Tên cột trên mẫu nhập': 'Sổ C53-HD, Cây Vị Trí & QR',
      'Bắt buộc nhập': 'TỰ ĐỘNG',
      'Kiểu / Cú pháp dữ liệu': 'Đồng bộ thời gian thực',
      'Hướng dẫn nhập & Đồng bộ theo trang Nhập tài sản mới':
        'Khi import thành công, hệ thống tự động ghi biến động vào Biên bản kiểm kê C53-HD theo Ngày cập nhật vào sổ, đồng bộ Cây Phòng/Ban, Cây Vị Trí (4 Cấp) và sẵn sàng in Tem Kiểm Kê Tài Sản (kèm Mã QR).'
    }
  );

  // 3. Sheet DanhMuc_ThamChieu: Tự động thu thập tất cả các trường có danh mục tham chiếu trên giao diện
  const refColumns = [];
  allExcelFields.forEach(field => {
    const values = field.refValues || field.options;
    if (Array.isArray(values) && field.refColumnTitle) {
      const colTitle = field.required ? `${field.refColumnTitle} (*)` : field.refColumnTitle;
      refColumns.push({
        title: colTitle,
        values,
        width: Math.max(field.excelWidth || 24, colTitle.length + 5)
      });
    }
    if (Array.isArray(field.extraRefColumns)) {
      field.extraRefColumns.forEach(extra => {
        refColumns.push({
          title: extra.title,
          values: extra.values || [],
          width: Math.max(extra.width || 26, String(extra.title).length + 5)
        });
      });
    }
  });

  const maxRefLen = Math.max(1, ...refColumns.map(c => c.values.length));
  const referenceRows = [];
  for (let i = 0; i < maxRefLen; i++) {
    const rowObj = { 'STT': i + 1 };
    refColumns.forEach(col => {
      rowObj[col.title] = col.values[i] || '';
    });
    referenceRows.push(rowObj);
  }

  return [
    {
      name: 'DanhSach_NhapTaiSan',
      headers: templateHeaders,
      data: [],
      colWidths: dataSheetColWidths
    },
    {
      name: 'HuongDan_NhapLieu',
      data: instructionsRows,
      colWidths: [
        { wch: 10 },
        { wch: 36 },
        { wch: 20 },
        { wch: 34 },
        { wch: 96 }
      ]
    },
    {
      name: 'DanhMuc_ThamChieu',
      data: referenceRows,
      colWidths: [{ wch: 6 }, ...refColumns.map(c => ({ wch: c.width }))]
    }
  ];
}

/**
 * Chuẩn hóa khóa tiêu đề cột để so khớp thông minh (không phân biệt hoa thường, dấu câu hay ký tự (*))
 */
function normalizeHeaderKey(str) {
  return String(str || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^a-z0-9àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệđìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/gi, '');
}

/**
 * Kiểm tra sheet Excel tải lên có chứa cột tương ứng với field hay không (hỗ trợ tương thích ngược file mẫu cũ)
 */
function rowHasMatchingColumn(row, candidateKeys) {
  const rowKeys = Object.keys(row || {});
  const normRowKeySet = new Set(rowKeys.map(normalizeHeaderKey));
  return candidateKeys.some(cand => normRowKeySet.has(normalizeHeaderKey(cand)));
}

/**
 * Trích xuất giá trị của 1 trường từ dòng Excel dựa trên danh sách tên cột chuẩn và bí danh
 */
export function extractFieldRawValue(row, field) {
  const candidates = [
    getFieldDisplayLabel(field),
    field.label,
    ...(field.excelAliases || []),
    field.excelKey,
    field.key
  ].filter(Boolean);

  for (const key of candidates) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return row[key];
    }
  }

  const rowKeys = Object.keys(row || {});
  for (const cand of candidates) {
    const normCand = normalizeHeaderKey(cand);
    const foundKey = rowKeys.find(k => normalizeHeaderKey(k) === normCand);
    if (foundKey && row[foundKey] !== undefined && row[foundKey] !== null && String(row[foundKey]).trim() !== '') {
      return row[foundKey];
    }
  }

  return '';
}

/**
 * Đọc, kiểm tra tính hợp lệ (dựa trên thuộc tính required của Schema) và chuẩn hóa danh sách tài sản từ Excel
 */
export function parseAndValidateExcelRowsWithSchema({
  jsonList = [],
  schema,
  assets = [],
  departments = [],
  permissions = {},
  assignedUserDept = null,
  fallbackDeptName = '',
  fallbackDeptId = '',
  fallbackUpdateDate = getTodayISO()
}) {
  const nonEmptyRows = (jsonList || [])
    .map((row, idx) => ({ row, excelRow: idx + 2 }))
    .filter(({ row }) =>
      Object.values(row || {}).some(val => val !== undefined && val !== null && String(val).trim() !== '')
    );

  if (nonEmptyRows.length === 0) {
    return {
      ok: false,
      empty: true,
      message: 'Tập tin Excel không có dòng dữ liệu tài sản nào để nhập. Vui lòng nhập dữ liệu bắt đầu từ dòng 2!'
    };
  }

  const rowErrors = [];
  const extractedList = nonEmptyRows.map(({ row, excelRow }) => {
    const missingOrInvalid = [];
    const parsedValues = {};

    schema.allExcelFields.forEach(field => {
      if (field.inputType === 'computed') return;

      const candidates = [
        getFieldDisplayLabel(field),
        field.label,
        ...(field.excelAliases || []),
        field.excelKey,
        field.key
      ].filter(Boolean);

      const raw = extractFieldRawValue(row, field);
      const rawStr = raw !== null && raw !== undefined ? String(raw).trim() : '';
      const colLabel = getFieldDisplayLabel(field);

      switch (field.dataKind) {
        case 'positiveInt': {
          if (rawStr === '') {
            if (field.required) {
              missingOrInvalid.push(colLabel);
            } else {
              parsedValues[field.key] = field.defaultImportValue ?? field.defaultValue ?? 1;
            }
          } else {
            const num = Number(rawStr.replace(/,/g, ''));
            if (isNaN(num) || num <= 0) {
              missingOrInvalid.push(`${colLabel} (phải là số > 0)`);
            } else {
              parsedValues[field.key] = Math.max(1, Math.floor(num));
            }
          }
          break;
        }

        case 'positiveIntOptional': {
          if (rawStr === '') {
            parsedValues[field.key] = null;
          } else {
            const num = Number(rawStr);
            if (isNaN(num) || num <= 0) {
              if (field.required) missingOrInvalid.push(colLabel);
              parsedValues[field.key] = null;
            } else {
              parsedValues[field.key] = Math.floor(num);
            }
          }
          break;
        }

        case 'currency': {
          if (rawStr === '') {
            if (field.required) {
              missingOrInvalid.push(colLabel);
            } else {
              parsedValues[field.key] = field.defaultImportValue ?? 0;
            }
          } else {
            const cleaned = rawStr.replace(/[.,\sđ₫VNĐvnd]/gi, '');
            const num = cleaned !== '' ? Number(cleaned) : NaN;
            if (cleaned === '' || isNaN(num) || num < 0) {
              missingOrInvalid.push(`${colLabel} (số tiền không hợp lệ)`);
            } else {
              parsedValues[field.key] = num;
            }
          }
          break;
        }

        case 'date': {
          const hasDateCol = rowHasMatchingColumn(row, candidates);
          if (rawStr === '') {
            if (field.required && hasDateCol) {
              missingOrInvalid.push(colLabel);
            } else {
              parsedValues[field.key] = fallbackUpdateDate || getTodayISO();
            }
          } else {
            const iso = parseExcelDateToISO(raw);
            if (!iso) {
              missingOrInvalid.push(`${colLabel} (nhập dạng DD/MM/YYYY, VD: 03/12/2026)`);
            } else {
              parsedValues[field.key] = iso;
            }
          }
          break;
        }

        case 'year': {
          if (rawStr === '') {
            if (field.required) {
              missingOrInvalid.push(colLabel);
            } else {
              parsedValues[field.key] = null;
            }
          } else {
            const y = resolveValidYear(rawStr);
            if (!y || y < (field.min || 1900) || y > (field.max || 2100)) {
              missingOrInvalid.push(`${colLabel} (năm 4 chữ số hợp lệ)`);
            } else {
              parsedValues[field.key] = y;
            }
          }
          break;
        }

        case 'department': {
          const cleanedDept = cleanText(rawStr);
          if (!permissions?.isSuperAdmin && assignedUserDept) {
            parsedValues.departmentId = assignedUserDept.id || fallbackDeptId;
            parsedValues.departmentName = assignedUserDept.name || fallbackDeptName;
          } else if (!cleanedDept) {
            if (field.required) {
              missingOrInvalid.push(colLabel);
            } else {
              parsedValues.departmentId = fallbackDeptId || departments[0]?.id || '';
              parsedValues.departmentName = fallbackDeptName || departments[0]?.name || 'Chưa phân bổ';
            }
          } else {
            const matchedDept = departments.find(
              d =>
                cleanText(d.name).toLowerCase() === cleanedDept.toLowerCase() ||
                cleanText(d.id).toLowerCase() === cleanedDept.toLowerCase()
            );
            parsedValues.departmentId = matchedDept ? matchedDept.id : '';
            parsedValues.departmentName = matchedDept ? matchedDept.name : cleanedDept;
          }
          break;
        }

        default: {
          const cleaned = cleanText(rawStr);
          if (
            field.key === 'locationPath' &&
            canonicalAssetCategory(parsedValues.assetCategory) === 'Tài sản hay điều chuyển'
          ) {
            parsedValues[field.key] = '';
            break;
          }
          if (!cleaned) {
            if (field.required) {
              missingOrInvalid.push(colLabel);
            } else {
              const fallback =
                field.defaultImportValue !== undefined ? field.defaultImportValue : (field.defaultValue ?? '');
              parsedValues[field.key] = cleanText(fallback);
            }
          } else {
            parsedValues[field.key] = cleaned;
          }
          break;
        }
      }
    });

    if (missingOrInvalid.length > 0) {
      rowErrors.push(`- Dòng ${excelRow}: Thiếu/chưa hợp lệ [${missingOrInvalid.join(', ')}]`);
    }

    return parsedValues;
  });

  if (rowErrors.length > 0) {
    const previewErrors = rowErrors.slice(0, 10).join('\n');
    const moreText = rowErrors.length > 10 ? `\n... và ${rowErrors.length - 10} dòng khác.` : '';
    return {
      ok: false,
      empty: false,
      message: `Không thể nhập file Excel do thiếu hoặc sai định dạng ở trường bắt buộc (*):\n\n${previewErrors}${moreText}\n\nVui lòng kiểm tra lại các cột có dấu (*) rồi tải lên lại!`
    };
  }

  // Sinh mã tự động tuần tự TS-YYYY-XXXX cho các dòng để trống cột Mã tài sản
  const currentYear = new Date().getFullYear();
  const yearPrefix = `TS-${currentYear}-`;
  const usedCodes = new Set((assets || []).map(a => cleanText(a?.code).toUpperCase()).filter(Boolean));
  let nextSeq = 1;
  (assets || []).forEach(a => {
    if (a?.code && a.code.startsWith(yearPrefix)) {
      const n = parseInt(a.code.replace(yearPrefix, ''), 10);
      if (!isNaN(n) && n >= nextSeq) nextSeq = n + 1;
    }
  });

  const formattedAssets = extractedList.map(vals => {
    let generatedCode = cleanText(vals.code);
    if (!generatedCode) {
      let candidate = `${yearPrefix}${String(nextSeq).padStart(4, '0')}`;
      while (usedCodes.has(candidate.toUpperCase())) {
        nextSeq += 1;
        candidate = `${yearPrefix}${String(nextSeq).padStart(4, '0')}`;
      }
      generatedCode = candidate;
      nextSeq += 1;
    }
    usedCodes.add(generatedCode.toUpperCase());

    const impYear = vals.importYear || null;
    const expYear = vals.exportYear || impYear || null;
    const c53UseYear = expYear ? String(expYear) : '';

    const condition = canonicalCondition(vals.condition) || vals.condition || 'Tốt';
    const status = canonicalStatus(vals.status) || vals.status || 'Đang sử dụng';

    let trainingSuitability = vals.trainingSuitability || 'Phù hợp đào tạo';
    const sLower = trainingSuitability.toLowerCase();
    if (sLower.includes('lạc hậu') || sLower.includes('không phù hợp')) {
      trainingSuitability = 'Lạc hậu / Không phù hợp đào tạo';
    } else if (sLower.includes('nâng cấp')) {
      trainingSuitability = 'Cần nâng cấp';
    } else if (sLower.includes('phù hợp')) {
      trainingSuitability = 'Phù hợp đào tạo';
    }

    let maintenanceStatus = vals.maintenanceStatus || 'Bình thường';
    const mLower = maintenanceStatus.toLowerCase();
    if (mLower.includes('không thể sửa')) {
      maintenanceStatus = 'Hỏng không thể sửa';
    } else if (mLower.includes('chờ sửa')) {
      maintenanceStatus = 'Hỏng chờ sửa chữa';
    } else if (mLower.includes('bảo dưỡng')) {
      maintenanceStatus = 'Cần bảo dưỡng định kỳ';
    } else if (mLower.includes('bình thường')) {
      maintenanceStatus = 'Bình thường';
    }

    const { code: _unusedCode, totalAmount: _unusedTotal, ...restCustomFields } = vals;

    return {
      ...restCustomFields,
      code: generatedCode,
      name: cleanText(vals.name),
      type: cleanText(vals.type) || 'Thiết bị CNTT',
      assetCategory: canonicalAssetCategory(vals.assetCategory),
      brand: cleanText(vals.brand),
      quantity: Math.max(1, Number(vals.quantity) || 1),
      unit: cleanText(vals.unit) || 'Cái',
      cost: Number(vals.cost) || 0,
      updateDate: vals.updateDate || fallbackUpdateDate || getTodayISO(),
      importYear: impYear,
      purchaseYear: impYear,
      exportYear: expYear,
      c53UseYear,
      purchaseDate: impYear ? `${impYear}-01-01` : '',
      importDate: impYear ? `${impYear}-01-01` : '',
      lifespanYears: vals.lifespanYears ?? null,
      fundingSource: cleanText(vals.fundingSource),
      departmentId: cleanText(vals.departmentId),
      departmentName: cleanText(vals.departmentName),
      locationPath:
        canonicalAssetCategory(vals.assetCategory) === 'Tài sản hay điều chuyển'
          ? (cleanText(vals.locationPath) || inferDepartmentLocationPath(vals.departmentName, assets))
          : cleanText(vals.locationPath),
      responsiblePerson: cleanText(vals.responsiblePerson),
      currentUser: cleanText(vals.currentUser),
      condition,
      status,
      trainingSuitability,
      maintenanceStatus,
      technicalSpecs: cleanText(vals.technicalSpecs),
      obsoleteReason: cleanText(vals.obsoleteReason),
      notes: cleanText(vals.notes),
      qrValue: generatedCode
    };
  });

  return {
    ok: true,
    assets: formattedAssets
  };
}
