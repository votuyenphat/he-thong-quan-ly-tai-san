// src/utils/sharedFilterHelper.js
// Bộ lọc đồng bộ toàn hệ thống giữa Danh mục Tài sản, Biên bản C53-HD, Tạo phiếu kiểm kê và các trang liên quan

import {
  cleanText,
  canonicalStatus,
  canonicalCondition,
  canonicalAssetCategory,
  isFrequentlyTransferredCategory,
  removeVietnameseDiacritics,
  UNCLASSIFIED_CATEGORY_LABEL
} from './normalize.js';
import {
  isAssetAtLocation,
  isUnassignedLocationPath,
  parseLocationParts,
  normalizeLocationPath
} from './locationTreeHelper.js';
import {
  isAssetActiveInCatalog,
  isAssetVisibleInCatalog,
  isWarehouseDepartment,
  isWarehouseAsset,
  getActiveTransferOriginInfo,
  extractYearFromDate
} from './c53LedgerHelper.js';

export const DEFAULT_SHARED_FILTERS = {
  searchTerm: '',
  dept: 'ALL',
  location: 'ALL',
  campus: 'ALL',
  movement: 'ALL',
  condition: 'ALL',
  status: 'ALL',
  type: 'ALL',
  category: 'ALL',
  year: 'ALL',
  priceRange: 'ALL',
  quickFilter: 'ALL',
  // Giữ trạng thái lựa chọn khi chuyển qua lại giữa các phần
  inventoryYear: null,
  c53Year: null,
  c53GroupMode: 'auto',
  slipScope: '',
  reportType: '1',
  reportApplied: false
};

const QUICK_FILTER_LABELS = {
  inUse: 'Đang sử dụng',
  inStock: 'Trong kho',
  hasMovement: 'Có biến động',
  damaged: 'Hỏng hóc',
  infinite: 'Hạn SD vô hạn',
  liquidated: 'Chờ / Đã thanh lý'
};

const MOVEMENT_LABELS = {
  HAS_MOVEMENT: 'Có biến động',
  TRANSFER: 'Điều chuyển (Đến / Đi)',
  TRANSFER_IN: 'Mới nhận điều chuyển',
  INCREASE: 'Tăng mới / Bổ sung SL',
  DECREASE: 'Giảm / Thu hồi / Thanh lý',
  EDIT: 'Chỉnh sửa thông tin',
  NO_MOVEMENT: 'Không có biến động'
};

const PRICE_RANGE_LABELS = {
  under5m: 'Dưới 5 triệu',
  '5to20m': '5 - 20 triệu',
  '20to50m': '20 - 50 triệu',
  over50m: 'Trên 50 triệu'
};

export function hasActiveSharedAssetFilters(filters = {}) {
  const f = filters || {};
  return Boolean(
    cleanText(f.searchTerm) !== '' ||
    (f.dept && f.dept !== 'ALL') ||
    (f.location && f.location !== 'ALL') ||
    (f.campus && f.campus !== 'ALL') ||
    (f.movement && f.movement !== 'ALL') ||
    (f.condition && f.condition !== 'ALL') ||
    (f.status && f.status !== 'ALL') ||
    (f.type && f.type !== 'ALL') ||
    (f.category && f.category !== 'ALL') ||
    (f.year && f.year !== 'ALL') ||
    (f.priceRange && f.priceRange !== 'ALL') ||
    (f.quickFilter && f.quickFilter !== 'ALL')
  );
}

export function isViewingArchivedAssetStatuses(filters = {}) {
  const f = filters || {};
  return (
    f.quickFilter === 'liquidated' ||
    f.movement === 'DECREASE' ||
    ['Đã thanh lý', 'Chờ thanh lý', 'Đã thu hồi'].includes(canonicalStatus(f.status))
  );
}

export function isAssetInStock(asset) {
  if (!asset) return false;
  const st = canonicalStatus(asset.status);
  if (st === 'Trong kho') return true;
  return st === 'Đã thu hồi' && isWarehouseAsset(asset);
}

export function isViewingWarehouseFilters(filters = {}) {
  const f = filters || {};
  return (
    f.quickFilter === 'inStock' ||
    canonicalStatus(f.status) === 'Trong kho' ||
    f.location === 'WAREHOUSE' ||
    f.location === 'WAREHOUSE_UNASSIGNED'
  );
}

/**
 * Tìm đối tượng Phòng/Khoa khớp theo ID hoặc Tên (chuẩn hóa NFC, không phân biệt hoa thường)
 */
export function findMatchingDepartment(deptRef, departments = [], assets = []) {
  const normRef = cleanText(deptRef).toLowerCase();
  if (!normRef || normRef === 'all') return null;

  const fromDepts = (departments || []).find(
    d =>
      cleanText(d?.id).toLowerCase() === normRef ||
      cleanText(d?.name).toLowerCase() === normRef
  );
  if (fromDepts) return fromDepts;

  const fromAssets = (assets || []).find(
    a =>
      cleanText(a?.departmentId).toLowerCase() === normRef ||
      cleanText(a?.departmentName).toLowerCase() === normRef
  );
  if (fromAssets) {
    return {
      id: fromAssets.departmentId || '',
      name: fromAssets.departmentName || cleanText(deptRef)
    };
  }
  return null;
}

/**
 * Kiểm tra 1 item (tài sản hoặc phiếu) có khớp Phòng/Khoa đang lọc hay không.
 * Tài sản Trong kho / Kho Tổng tách riêng, không tự động gộp vào P.QTTB.
 */
export function matchesDepartmentFilter(itemDeptId, itemDeptName, selectedDept, departments = [], asset = null) {
  if (!selectedDept || selectedDept === 'ALL') return true;

  const normSelected = cleanText(selectedDept).toLowerCase();
  const normId = cleanText(itemDeptId).toLowerCase();
  const normName = cleanText(itemDeptName).toLowerCase();

  if ((normId && normId === normSelected) || (normName && normName === normSelected)) {
    return true;
  }

  const matchedDept = findMatchingDepartment(selectedDept, departments);
  if (matchedDept) {
    const tId = cleanText(matchedDept.id).toLowerCase();
    const tName = cleanText(matchedDept.name).toLowerCase();
    if ((tId && normId === tId) || (tName && normName === tName)) {
      return true;
    }
  }

  if (isWarehouseDepartment('', selectedDept)) {
    if (asset ? isWarehouseAsset(asset) : isWarehouseDepartment(itemDeptId, itemDeptName)) {
      return true;
    }
  }

  return false;
}

/**
 * Chỉ mục phân loại biến động tài sản trong năm kiểm kê hiện hành
 */
export function buildMovementFlagsByAssetId({
  assets = [],
  c53Events = [],
  transfers = [],
  recalls = [],
  liquidations = [],
  activeLedgerYear = new Date().getFullYear()
}) {
  const map = new Map();
  const assetById = new Map();
  const assetByCode = new Map();
  const assetByPlacementId = new Map();

  const ensureFlags = (assetId) => {
    if (!assetId) return null;
    let flags = map.get(assetId);
    if (!flags) {
      flags = {
        hasAny: false,
        hasTransfer: false,
        hasTransferIn: false,
        hasIncrease: false,
        hasDecrease: false,
        hasEdit: false
      };
      map.set(assetId, flags);
    }
    return flags;
  };

  (assets || []).forEach(a => {
    if (!a) return;
    if (a.id) assetById.set(a.id, a);
    if (a.code) assetByCode.set(cleanText(a.code).toLowerCase(), a);
    if (a.placementId) assetByPlacementId.set(cleanText(a.placementId), a);
  });

  (c53Events || []).forEach(ev => {
    if (!ev) return;
    const evDateYear = extractYearFromDate(ev.date, activeLedgerYear);
    const evLedgerYear = Number(ev.year) || evDateYear;
    if (evDateYear !== activeLedgerYear && evLedgerYear !== activeLedgerYear) return;

    const matchedAsset =
      (ev.assetId && assetById.get(ev.assetId)) ||
      (ev.placementId && assetByPlacementId.get(cleanText(ev.placementId)));
    if (!matchedAsset) return;

    const flags = ensureFlags(matchedAsset.id);
    if (!flags) return;
    flags.hasAny = true;

    if (ev.type === 'ADD' || ev.type === 'QTY_INCREASE') flags.hasIncrease = true;
    else if (ev.type === 'TRANSFER_IN') {
      flags.hasTransfer = true;
      flags.hasTransferIn = true;
    } else if (ev.type === 'TRANSFER_OUT') {
      flags.hasTransfer = true;
      flags.hasDecrease = true;
    } else if (ev.type === 'RECALL' || ev.type === 'LIQUIDATE' || ev.type === 'DELETE_REDUCE') {
      flags.hasDecrease = true;
    } else if (ev.type === 'EDIT') {
      flags.hasEdit = true;
    }
  });

  const markVoucherAssets = (vouchers, pendingStatuses, applyFlag) => {
    (vouchers || []).forEach(v => {
      if (!v) return;
      const vYear = extractYearFromDate(v.approvedDate || v.date || v.createdAt, activeLedgerYear);
      const isPending = pendingStatuses.includes(v.status);
      if (!isPending && vYear !== activeLedgerYear) return;

      const refs = Array.isArray(v.items) && v.items.length > 0
        ? v.items.map(it => ({ id: it.assetId || it.id, code: it.assetCode || it.code }))
        : [{ id: v.assetId, code: v.assetCode }];

      refs.forEach(ref => {
        const matched =
          (ref.id && assetById.get(ref.id)) ||
          (ref.code && assetByCode.get(cleanText(ref.code).toLowerCase()));
        if (!matched) return;
        const flags = ensureFlags(matched.id);
        if (flags) applyFlag(flags);
      });
    });
  };

  markVoucherAssets(transfers, ['Chờ duyệt'], (f) => {
    f.hasAny = true;
    f.hasTransfer = true;
  });
  markVoucherAssets(recalls, ['Chờ duyệt'], (f) => {
    f.hasAny = true;
    f.hasDecrease = true;
  });
  markVoucherAssets(liquidations, ['Đề nghị'], (f) => {
    f.hasAny = true;
    f.hasDecrease = true;
  });

  (assets || []).forEach(a => {
    if (!a?.id) return;
    if (getActiveTransferOriginInfo(a, activeLedgerYear)) {
      const flags = ensureFlags(a.id);
      flags.hasAny = true;
      flags.hasTransfer = true;
      flags.hasTransferIn = true;
    }

    if (Array.isArray(a.history)) {
      a.history.forEach(h => {
        if (!h) return;
        const hYear = extractYearFromDate(h.date, 0);
        if (hYear !== activeLedgerYear) return;
        const act = cleanText(h.action).toLowerCase();
        if (!act) return;

        const flags = ensureFlags(a.id);
        flags.hasAny = true;
        if (/điều chuyển/.test(act)) flags.hasTransfer = true;
        if (/thu hồi|thanh lý|giảm|hủy/.test(act)) flags.hasDecrease = true;
        if (/tăng|bổ sung|nhập/.test(act)) flags.hasIncrease = true;
        if (/cập nhật|chỉnh sửa/.test(act)) flags.hasEdit = true;
      });
    }
  });

  return map;
}

/**
 * Kiểm tra tài sản có khớp Vị trí (Cây 4 cấp) & Cơ sở hay không
 */
export function matchesLocationAndCampusFilter(asset, { location = 'ALL', campus = 'ALL', getEffectiveCampus = null } = {}) {
  if (!asset) return false;

  if (campus && campus !== 'ALL') {
    const targetCampus = cleanText(campus).toLowerCase();
    if (typeof getEffectiveCampus === 'function') {
      const assetCampus = cleanText(getEffectiveCampus(asset)).toLowerCase();
      if (assetCampus !== targetCampus) return false;
    } else if (!isFrequentlyTransferredCategory(asset)) {
      const parts = parseLocationParts(asset.locationPath);
      const assetCampus = cleanText(parts[0]).toLowerCase();
      if (assetCampus !== targetCampus) return false;
    }
  }

  if (location === 'WAREHOUSE') {
    return isWarehouseAsset(asset);
  }
  if (location === 'WAREHOUSE_UNASSIGNED') {
    return isWarehouseAsset(asset) && isUnassignedLocationPath(asset.locationPath);
  }
  if (location === 'UNASSIGNED') {
    if (isWarehouseAsset(asset)) return false;
    if (isFrequentlyTransferredCategory(asset) || !isUnassignedLocationPath(asset.locationPath)) return false;
  } else if (location && location !== 'ALL') {
    if (isFrequentlyTransferredCategory(asset) || !isAssetAtLocation(asset.locationPath, location)) return false;
  }

  return true;
}

/**
 * Kiểm tra 1 tài sản có khớp toàn bộ bộ lọc đồng bộ hay không
 */
export function matchesSharedAssetFilter(asset, filters = {}, options = {}) {
  if (!asset) return false;
  const f = filters || {};
  const {
    skipDept = false,
    skipLocation = false,
    skipSearch = false,
    skipCatalogCheck = false,
    departments = [],
    movementFlagsByAssetId = null,
    getEffectiveCampus = null
  } = options;

  const viewingArchived = isViewingArchivedAssetStatuses(f);
  const viewingWarehouse = isViewingWarehouseFilters(f);

  if (!skipCatalogCheck && !viewingArchived) {
    const visible = viewingWarehouse
      ? isAssetVisibleInCatalog(asset)
      : isAssetActiveInCatalog(asset);
    if (!visible) return false;
  }

  // Quick filter chips
  if (f.quickFilter === 'inUse' && canonicalStatus(asset.status) !== 'Đang sử dụng') return false;
  if (f.quickFilter === 'inStock' && !isAssetInStock(asset)) return false;
  if (f.quickFilter === 'hasMovement' && !movementFlagsByAssetId?.get(asset.id)?.hasAny) return false;
  if (f.quickFilter === 'damaged' && !['Hỏng nhẹ', 'Hỏng nặng', 'Không sử dụng được'].includes(canonicalCondition(asset.condition))) return false;
  if (f.quickFilter === 'infinite' && (asset.lifespanYears && Number(asset.lifespanYears) > 0)) return false;
  if (f.quickFilter === 'liquidated' && !['Chờ thanh lý', 'Đã thanh lý'].includes(canonicalStatus(asset.status))) return false;

  // Smart Multi-token Search
  if (!skipSearch && cleanText(f.searchTerm)) {
    const tokens = cleanText(f.searchTerm).toLowerCase().split(/\s+/);
    const assetSearchString = [
      asset.code,
      asset.name,
      asset.brand,
      asset.type,
      canonicalAssetCategory(asset.assetCategory) || UNCLASSIFIED_CATEGORY_LABEL,
      asset.departmentName,
      asset.locationPath,
      asset.currentUser,
      asset.responsiblePerson,
      asset.notes,
      asset.importYear,
      asset.purchaseYear
    ].filter(Boolean).map(cleanText).join(' ').toLowerCase();

    if (!tokens.every(token => assetSearchString.includes(token))) return false;
  }

  // Department Filter
  if (!skipDept && f.dept && f.dept !== 'ALL') {
    if (!matchesDepartmentFilter(asset.departmentId, asset.departmentName, f.dept, departments, asset)) {
      return false;
    }
  }

  // Location & Campus Filter
  if (!skipLocation) {
    if (!matchesLocationAndCampusFilter(asset, { location: f.location, campus: f.campus, getEffectiveCampus })) {
      return false;
    }
  }

  // Movement Filter
  if (f.movement && f.movement !== 'ALL' && movementFlagsByAssetId) {
    const mFlags = movementFlagsByAssetId.get(asset.id);
    if (f.movement === 'HAS_MOVEMENT' && !mFlags?.hasAny) return false;
    if (f.movement === 'TRANSFER' && !mFlags?.hasTransfer) return false;
    if (f.movement === 'TRANSFER_IN' && !mFlags?.hasTransferIn) return false;
    if (f.movement === 'INCREASE' && !mFlags?.hasIncrease) return false;
    if (f.movement === 'DECREASE' && !mFlags?.hasDecrease) return false;
    if (f.movement === 'EDIT' && !mFlags?.hasEdit) return false;
    if (f.movement === 'NO_MOVEMENT' && mFlags?.hasAny) return false;
  }

  // Condition Filter
  if (f.condition && f.condition !== 'ALL') {
    if (canonicalCondition(asset.condition).toLowerCase() !== cleanText(f.condition).toLowerCase()) return false;
  }

  // Status Filter
  if (f.status && f.status !== 'ALL') {
    const targetStatus = canonicalStatus(f.status);
    if (targetStatus === 'Trong kho') {
      if (!isAssetInStock(asset)) return false;
    } else if (canonicalStatus(asset.status).toLowerCase() !== cleanText(f.status).toLowerCase()) {
      return false;
    }
  }

  // Type Filter
  if (f.type && f.type !== 'ALL') {
    if (cleanText(asset.type).toLowerCase() !== cleanText(f.type).toLowerCase()) return false;
  }

  // Category Filter
  if (f.category && f.category !== 'ALL') {
    const cat = canonicalAssetCategory(asset.assetCategory);
    if (f.category === 'UNCLASSIFIED') {
      if (cat !== '') return false;
    } else if (cat !== f.category) {
      return false;
    }
  }

  // Import Year Filter
  if (f.year && f.year !== 'ALL') {
    const aYear = String(asset.importYear || asset.purchaseYear || (asset.purchaseDate ? String(asset.purchaseDate).slice(0, 4) : ''));
    if (aYear !== String(f.year)) return false;
  }

  // Price Range Filter
  if (f.priceRange && f.priceRange !== 'ALL') {
    const cost = Number(asset.cost) || 0;
    if (f.priceRange === 'under5m' && cost >= 5000000) return false;
    if (f.priceRange === '5to20m' && (cost < 5000000 || cost >= 20000000)) return false;
    if (f.priceRange === '20to50m' && (cost < 20000000 || cost >= 50000000)) return false;
    if (f.priceRange === 'over50m' && cost < 50000000) return false;
  }

  return true;
}

/**
 * Kiểm tra 1 dòng trên Biên bản C53-HD có khớp bộ lọc đồng bộ hay không
 * (ưu tiên kiểm tra locationPath theo dòng placement trên C53, và thuộc tính theo liveAsset nếu còn hiện diện)
 */
export function matchesC53RowFilter(row, liveAsset, filters = {}, options = {}) {
  if (!row) return false;
  const f = filters || {};
  const { movementFlagsByAssetId = null } = options;

  // Location & Campus luôn kiểm tra theo locationPath của dòng C53 (vì 1 tài sản điều chuyển có track riêng ở từng vị trí)
  const rowPseudoLocAsset = {
    locationPath: row.locationPath || liveAsset?.locationPath || '',
    assetCategory: row.assetCategory || liveAsset?.assetCategory || '',
    departmentId: liveAsset?.departmentId || '',
    departmentName: liveAsset?.departmentName || (/\bkho\b/i.test(row.roomLabel || '') ? 'Kho' : ''),
    status: liveAsset?.status || ''
  };
  if (!matchesLocationAndCampusFilter(rowPseudoLocAsset, { location: f.location, campus: f.campus })) {
    return false;
  }

  // Nếu vẫn còn tài sản hiện diện trực tiếp ở Danh mục -> dùng đúng hàm lọc của Danh mục (bỏ qua dept & location đã check ở trên)
  if (liveAsset) {
    const liveMatches = matchesSharedAssetFilter(liveAsset, f, {
      skipDept: true,
      skipLocation: true,
      skipCatalogCheck: true,
      movementFlagsByAssetId
    });
    if (!liveMatches) return false;
    return true;
  }

  // Dòng lịch sử không còn liveAsset (đã giảm/thanh lý/thu hồi/chuyển đi hoặc đang xem snapshot)
  if (f.quickFilter === 'inUse' && (Number(row.actualQty) || 0) <= 0) return false;
  if (f.quickFilter === 'inStock') return false;
  if (f.quickFilter === 'hasMovement' && !row.isHighlighted && !(Array.isArray(row.eventsInYear) && row.eventsInYear.length > 0)) return false;
  if (f.quickFilter === 'damaged') return false;
  if (f.quickFilter === 'infinite') return false;
  if (f.quickFilter === 'liquidated') {
    const hasLiq = (row.eventsInYear || []).some(ev => ev.type === 'LIQUIDATE') || /thanh lý/i.test(row.note || '');
    if (!hasLiq) return false;
  }

  if (cleanText(f.searchTerm)) {
    const tokens = cleanText(f.searchTerm).toLowerCase().split(/\s+/);
    const searchStr = [
      row.assetCode,
      row.name,
      canonicalAssetCategory(row.assetCategory) || UNCLASSIFIED_CATEGORY_LABEL,
      row.locationPath,
      row.currentUser,
      row.responsiblePerson,
      row.useYear,
      row.note
    ].filter(Boolean).map(cleanText).join(' ').toLowerCase();
    if (!tokens.every(t => searchStr.includes(t))) return false;
  }

  if (f.category && f.category !== 'ALL') {
    const cat = canonicalAssetCategory(row.assetCategory);
    if (f.category === 'UNCLASSIFIED') {
      if (cat !== '') return false;
    } else if (cat !== f.category) {
      return false;
    }
  }

  if (f.year && f.year !== 'ALL') {
    if (cleanText(row.useYear) !== String(f.year)) return false;
  }

  if (f.priceRange && f.priceRange !== 'ALL') {
    const cost = Number(row.unitCost) || 0;
    if (f.priceRange === 'under5m' && cost >= 5000000) return false;
    if (f.priceRange === '5to20m' && (cost < 5000000 || cost >= 20000000)) return false;
    if (f.priceRange === '20to50m' && (cost < 20000000 || cost >= 50000000)) return false;
    if (f.priceRange === 'over50m' && cost < 50000000) return false;
  }

  if (f.movement && f.movement !== 'ALL') {
    const evs = row.eventsInYear || [];
    const hasAny = row.isHighlighted || evs.length > 0;
    if (f.movement === 'HAS_MOVEMENT' && !hasAny) return false;
    if (f.movement === 'NO_MOVEMENT' && hasAny) return false;
    if (f.movement === 'TRANSFER' && !evs.some(e => e.type === 'TRANSFER_IN' || e.type === 'TRANSFER_OUT')) return false;
    if (f.movement === 'TRANSFER_IN' && !evs.some(e => e.type === 'TRANSFER_IN')) return false;
    if (f.movement === 'INCREASE' && !evs.some(e => e.type === 'ADD' || e.type === 'QTY_INCREASE')) return false;
    if (f.movement === 'DECREASE' && !evs.some(e => ['TRANSFER_OUT', 'RECALL', 'LIQUIDATE', 'DELETE_REDUCE'].includes(e.type))) return false;
    if (f.movement === 'EDIT' && !evs.some(e => e.type === 'EDIT')) return false;
  }

  if ((f.condition && f.condition !== 'ALL') || (f.status && f.status !== 'ALL') || (f.type && f.type !== 'ALL')) {
    return false;
  }

  return true;
}

/**
 * Tạo danh sách thẻ (chips) mô tả các bộ lọc đồng bộ đang được bật
 */
export function getActiveSharedFilterChips(filters = {}, activeLedgerYear = new Date().getFullYear()) {
  const f = filters || {};
  const chips = [];

  if (f.dept && f.dept !== 'ALL') {
    chips.push({ key: 'dept', label: 'Phòng/Khoa', value: f.dept });
  }
  if (f.campus && f.campus !== 'ALL' && (!f.location || f.location === 'ALL')) {
    chips.push({ key: 'campus', label: 'Cơ sở', value: f.campus });
  }
  if (f.location && f.location !== 'ALL') {
    let locDisplay =
      f.location === 'UNASSIGNED'
        ? 'Chưa phân bổ vị trí'
        : (f.location === 'WAREHOUSE' || f.location === 'WAREHOUSE_UNASSIGNED' ? 'Kho' : f.location);
    if (f.location !== 'UNASSIGNED' && f.location !== 'WAREHOUSE' && f.location !== 'WAREHOUSE_UNASSIGNED') {
      const parts = parseLocationParts(f.location);
      if (parts.length > 1) {
        locDisplay = `${parts[0]} › ... › ${parts[parts.length - 1]}`;
      } else if (parts.length === 1) {
        locDisplay = parts[0];
      }
    }
    chips.push({ key: 'location', label: 'Vị trí', value: locDisplay, title: f.location });
  }
  if (f.category && f.category !== 'ALL') {
    chips.push({
      key: 'category',
      label: 'Phân loại',
      value: f.category === 'UNCLASSIFIED' ? UNCLASSIFIED_CATEGORY_LABEL : f.category
    });
  }
  if (f.quickFilter && f.quickFilter !== 'ALL') {
    const baseLabel = QUICK_FILTER_LABELS[f.quickFilter] || f.quickFilter;
    chips.push({
      key: 'quickFilter',
      label: 'Lọc nhanh',
      value: f.quickFilter === 'hasMovement' ? `${baseLabel} (${activeLedgerYear})` : baseLabel
    });
  }
  if (f.movement && f.movement !== 'ALL') {
    const baseLabel = MOVEMENT_LABELS[f.movement] || f.movement;
    chips.push({
      key: 'movement',
      label: 'Biến động',
      value: f.movement === 'HAS_MOVEMENT' ? `${baseLabel} (${activeLedgerYear})` : baseLabel
    });
  }
  if (f.type && f.type !== 'ALL') {
    chips.push({ key: 'type', label: 'Loại TS', value: f.type });
  }
  if (f.condition && f.condition !== 'ALL') {
    chips.push({ key: 'condition', label: 'Tình trạng', value: f.condition });
  }
  if (f.status && f.status !== 'ALL') {
    chips.push({ key: 'status', label: 'Trạng thái', value: f.status });
  }
  if (f.year && f.year !== 'ALL') {
    chips.push({ key: 'year', label: 'Năm nhập', value: f.year });
  }
  if (f.priceRange && f.priceRange !== 'ALL') {
    chips.push({ key: 'priceRange', label: 'Mức giá', value: PRICE_RANGE_LABELS[f.priceRange] || f.priceRange });
  }
  if (cleanText(f.searchTerm)) {
    chips.push({ key: 'searchTerm', label: 'Tìm kiếm', value: `"${cleanText(f.searchTerm)}"` });
  }

  return chips;
}

const VI_NUMERIC_COLLATOR = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

export function getCampusSortRank(campusName = '') {
  const lower = removeVietnameseDiacritics(cleanText(campusName)).toLowerCase();
  if (!lower) return 99;
  if (lower.includes('co so chinh') || lower.includes('tru so chinh') || /^co so 1(\b|$)/.test(lower)) return 0;
  if (lower.startsWith('co so') || lower.startsWith('phan hieu')) return 1;
  return 2;
}

/**
 * Nhóm danh sách phòng/vị trí theo từng Cơ sở và sắp xếp theo thứ tự Cơ sở (Cơ sở chính -> Cơ sở 2, 3, 4...)
 */
export function groupRoomsByCampus(rooms = []) {
  const groupMap = new Map();

  (rooms || []).forEach(room => {
    if (!room) return;
    const isStandaloneWh =
      room.value === 'WAREHOUSE_UNASSIGNED' ||
      (room.isKhoOption && parseLocationParts(room.fullPath).length <= 1);

    const parts = parseLocationParts(room.fullPath || room.leafName || '');
    const campusLabel = isStandaloneWh
      ? 'KHO QUẢN LÝ'
      : (cleanText(room.campusName) || parts[0] || 'Khu vực khác');
    const groupKey = isStandaloneWh ? '__WAREHOUSE__' : campusLabel.toLowerCase();

    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        key: groupKey,
        campus: campusLabel,
        campusValue: isStandaloneWh ? '' : normalizeLocationPath(campusLabel),
        isWarehouseGroup: isStandaloneWh,
        items: [],
        totalCount: 0,
        hasSubRooms: false
      });
    }

    const grp = groupMap.get(groupKey);
    grp.items.push(room);
    grp.totalCount += Number(room.count) || 0;
    if (!isStandaloneWh && parts.length > 1) {
      grp.hasSubRooms = true;
    }
  });

  const groups = Array.from(groupMap.values()).map(grp => {
    // Khử trùng tên lá nếu trong cùng 1 cơ sở có 2 khu/tòa có cùng tên phòng
    const leafCounts = new Map();
    grp.items.forEach(item => {
      const leaf = cleanText(item.leafName || item.label || '').toLowerCase();
      if (leaf) leafCounts.set(leaf, (leafCounts.get(leaf) || 0) + 1);
    });

    const formattedItems = grp.items.map(item => {
      const leaf = cleanText(item.leafName || item.label || item.fullPath);
      const leafLower = leaf.toLowerCase();
      const parts = parseLocationParts(item.fullPath || '');
      let displayLabel = leaf;
      if ((leafCounts.get(leafLower) || 0) > 1 && parts.length >= 3) {
        displayLabel = `${leaf} (${parts[1]})`;
      } else if ((leafCounts.get(leafLower) || 0) > 1 && parts.length === 2) {
        displayLabel = `${leaf} (${parts[0]})`;
      }
      return {
        ...item,
        displayLabel
      };
    });

    formattedItems.sort((a, b) => {
      const aKho = Boolean(a.isKhoOption || a.isKho);
      const bKho = Boolean(b.isKhoOption || b.isKho);
      if (aKho !== bKho) return aKho ? -1 : 1;
      return VI_NUMERIC_COLLATOR.compare(a.displayLabel, b.displayLabel);
    });

    return {
      ...grp,
      items: formattedItems
    };
  });

  groups.sort((a, b) => {
    if (a.isWarehouseGroup !== b.isWarehouseGroup) return a.isWarehouseGroup ? -1 : 1;
    const rankA = getCampusSortRank(a.campus);
    const rankB = getCampusSortRank(b.campus);
    if (rankA !== rankB) return rankA - rankB;
    return VI_NUMERIC_COLLATOR.compare(a.campus, b.campus);
  });

  return groups;
}
