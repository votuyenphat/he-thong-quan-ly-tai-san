// src/pages/AssetList.jsx
import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { formatVND } from '../utils/formatters';
import { ConditionBadge, StatusBadge, AssetCategoryBadge } from '../components/common/Badge';
import AssetDetailModal from './AssetDetailModal';
import QRModal from '../components/common/QRModal';
import AssetFormModal from './AssetFormModal';
import LiquidationQuickModal from './LiquidationQuickModal';
import AssetChangeModal from './AssetChangeModal';
import LocationTreeSelector from '../components/common/LocationTreeSelector';
import Modal from '../components/common/Modal';
import { exportToExcel } from '../utils/exportExcel';
import {
  isAssetActiveInCatalog,
  getTodayISO,
  getActiveTransferOriginInfo,
  extractYearFromDate
} from '../utils/c53LedgerHelper';
import {
  isAssetAtLocation,
  isUnassignedLocationPath,
  parseLocationParts,
  inferDepartmentLocationPath
} from '../utils/locationTreeHelper';
import {
  Search,
  Plus,
  QrCode,
  Eye,
  FileSpreadsheet,
  Boxes,
  MapPin,
  Building,
  Edit2,
  Trash2,
  FileX,
  X,
  RotateCcw,
  Filter,
  ArrowLeftRight,
  ClipboardCheck,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Wrench,
  User,
  Tag,
  RefreshCw
} from 'lucide-react';

const getAssetQty = (asset) => (
  asset?.quantity !== undefined && asset?.quantity !== null ? Number(asset.quantity) : 1
);

function getPageNumbers(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 4) {
    return [1, 2, 3, 4, 5, '...', total];
  }
  if (current >= total - 3) {
    return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
  }
  return [1, '...', current - 1, current, current + 1, '...', total];
}

import {
  cleanText,
  canonicalStatus,
  canonicalCondition,
  canonicalAssetCategory,
  isFrequentlyTransferredCategory,
  getAssetDisplayLocation,
  ASSET_CATEGORIES,
  UNCLASSIFIED_CATEGORY_LABEL,
  sortDepartments
} from '../utils/normalize';

export default function AssetList({ setActiveTab }) {
  const {
    assets = [],
    locations = [],
    highlightedAssetIds = [],
    departments = [],
    transfers = [],
    recalls = [],
    liquidations = [],
    c53Events = [],
    deleteAsset,
    c53Config,
    setC53TargetDept,
    assetTypeOptions = [],
    conditionOptions = [],
    statusOptions = []
  } = useAssets();
  const { currentUser, permissions } = useAuth();

  // Filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [selectedLocation, setSelectedLocation] = useState('ALL');
  const [selectedMovement, setSelectedMovement] = useState('ALL');
  const [selectedCondition, setSelectedCondition] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [selectedType, setSelectedType] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedYear, setSelectedYear] = useState('ALL');
  const [selectedPriceRange, setSelectedPriceRange] = useState('ALL');
  const [quickFilter, setQuickFilter] = useState('ALL'); // 'ALL' | 'inUse' | 'inStock' | 'hasMovement' | 'damaged' | 'infinite' | 'liquidated'

  const [selectedAsset, setSelectedAsset] = useState(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isQROpen, setIsQROpen] = useState(false);
  const [qrAsset, setQrAsset] = useState(null);

  // Edit modal state
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editAsset, setEditAsset] = useState(null);

  // Quick Liquidation modal state
  const [isLiquidationOpen, setIsLiquidationOpen] = useState(false);
  const [liquidationAsset, setLiquidationAsset] = useState(null);

  // Quick Change Quantity / Transfer / Recall / Liquidation modal state
  const [isChangeModalOpen, setIsChangeModalOpen] = useState(false);
  const [changeTargetAsset, setChangeTargetAsset] = useState(null);

  // Delete confirmation with reason & updateDate state
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [deleteReasonType, setDeleteReasonType] = useState('Thanh lý');
  const [deleteDate, setDeleteDate] = useState(getTodayISO());
  const [deleteNote, setDeleteNote] = useState('');
  const [deleteToDeptId, setDeleteToDeptId] = useState('');
  const [deleteToLocation, setDeleteToLocation] = useState('');
  const [deleteError, setDeleteError] = useState('');

  // Extract list of all unique years available from assets
  const availableYears = useMemo(() => {
    const years = new Set();
    assets.forEach(a => {
      const y = a.importYear || a.purchaseYear || (a.purchaseDate ? String(a.purchaseDate).slice(0, 4) : null);
      if (y) years.add(String(y));
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [assets]);

  // Combine options from context and actual asset values so nothing is missed (Normalized & Deduplicated)
  const availableTypes = useMemo(() => {
    const rawList = [...assetTypeOptions, ...assets.map(a => a.type).filter(Boolean)].map(cleanText).filter(Boolean);
    return Array.from(new Set(rawList));
  }, [assetTypeOptions, assets]);

  const availableConditions = useMemo(() => {
    const rawList = [...conditionOptions, ...assets.map(a => a.condition).filter(Boolean)].map(canonicalCondition).filter(Boolean);
    return Array.from(new Set(rawList));
  }, [conditionOptions, assets]);

  const availableStatuses = useMemo(() => {
    const rawList = [...statusOptions, ...assets.map(a => a.status).filter(Boolean)].map(canonicalStatus).filter(Boolean);
    return Array.from(new Set(rawList));
  }, [statusOptions, assets]);

  const activeLedgerYear = Number(c53Config?.activeLedgerYear) || new Date().getFullYear();

  const sortedDepartments = useMemo(() => {
    return sortDepartments(departments, assets);
  }, [departments, assets]);

  // Chỉ mục phân loại biến động tài sản trong năm kiểm kê hiện hành
  const movementFlagsByAssetId = useMemo(() => {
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

    // 1. Sự kiện sổ kiểm kê C53-HD (nếu có)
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

    // 2. Phiếu điều chuyển / thu hồi / thanh lý trong năm hiện tại hoặc đang chờ duyệt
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

    // 3. Nguồn gốc điều chuyển đang hiển thị & Lịch sử bất biến trong năm hiện hành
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
  }, [assets, c53Events, transfers, recalls, liquidations, activeLedgerYear]);

  const isViewingArchivedStatuses =
    quickFilter === 'liquidated' ||
    selectedMovement === 'DECREASE' ||
    ['Đã thanh lý', 'Chờ thanh lý', 'Đã thu hồi'].includes(canonicalStatus(selectedStatus));

  // Danh sách phòng thuộc đơn vị đang chọn (lọc theo quyền & Phòng/Khoa)
  const deptScopedAssetsForRooms = useMemo(() => {
    return (assets || []).filter(a => {
      if (!isViewingArchivedStatuses && !isAssetActiveInCatalog(a)) return false;
      if (!permissions?.isSuperAdmin) {
        const userDeptId = currentUser?.departmentId;
        const userDeptName = currentUser?.departmentName || currentUser?.department;
        const matchDeptId = userDeptId && a.departmentId && cleanText(a.departmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchDeptName = userDeptName && a.departmentName && cleanText(a.departmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        if (!matchDeptId && !matchDeptName) return false;
      } else if (selectedDept !== 'ALL') {
        const normSelected = cleanText(selectedDept).toLowerCase();
        const matchId = cleanText(a.departmentId).toLowerCase() === normSelected;
        const matchName = cleanText(a.departmentName).toLowerCase() === normSelected;
        if (!matchId && !matchName) return false;
      }
      return true;
    });
  }, [assets, isViewingArchivedStatuses, permissions?.isSuperAdmin, currentUser, selectedDept]);

  const { roomOptions: availableRoomOptions, unassignedRoomCount } = useMemo(() => {
    const roomMap = new Map();
    let unassignedCount = 0;

    deptScopedAssetsForRooms.forEach(a => {
      if (isFrequentlyTransferredCategory(a)) {
        return;
      }
      if (isUnassignedLocationPath(a.locationPath)) {
        unassignedCount += 1;
        return;
      }
      const parts = parseLocationParts(a.locationPath);
      if (parts.length === 0) {
        unassignedCount += 1;
        return;
      }
      const fullPath = parts.join(' > ');
      const normPath = fullPath.toLowerCase();
      const leafName = parts[parts.length - 1];
      const campusName = parts[0] || '';
      const existing = roomMap.get(normPath);
      if (existing) {
        existing.count += 1;
      } else {
        roomMap.set(normPath, {
          value: normPath,
          leafName,
          fullPath,
          campusName,
          count: 1
        });
      }
    });

    const leafCount = new Map();
    for (const item of roomMap.values()) {
      const k = item.leafName.toLowerCase();
      leafCount.set(k, (leafCount.get(k) || 0) + 1);
    }

    const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
    const list = Array.from(roomMap.values()).map(item => ({
      ...item,
      label: (leafCount.get(item.leafName.toLowerCase()) || 0) > 1 && item.campusName && item.campusName !== item.leafName
        ? `${item.leafName} (${item.campusName})`
        : item.leafName
    }));
    list.sort((a, b) => collator.compare(a.label, b.label));

    return { roomOptions: list, unassignedRoomCount: unassignedCount };
  }, [deptScopedAssetsForRooms]);

  const handleDeptFilterChange = (nextDept) => {
    setSelectedDept(nextDept);
    setSelectedLocation('ALL');
  };

  // Thống kê số lượng từng nhóm Phân loại quản lý theo phạm vi quyền & Phòng/Khoa đang chọn
  const categoryCounts = useMemo(() => {
    const counts = {
      ALL: deptScopedAssetsForRooms.length,
      'Công cụ dụng cụ': 0,
      'Tài sản hay điều chuyển': 0,
      'Tài sản cá nhân': 0,
      UNCLASSIFIED: 0
    };
    deptScopedAssetsForRooms.forEach(a => {
      const cat = canonicalAssetCategory(a.assetCategory);
      if (cat && counts[cat] !== undefined) {
        counts[cat] += 1;
      } else {
        counts.UNCLASSIFIED += 1;
      }
    });
    return counts;
  }, [deptScopedAssetsForRooms]);

  // Check if any filter is active
  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    selectedDept !== 'ALL' ||
    selectedLocation !== 'ALL' ||
    selectedMovement !== 'ALL' ||
    selectedCondition !== 'ALL' ||
    selectedStatus !== 'ALL' ||
    selectedType !== 'ALL' ||
    selectedCategory !== 'ALL' ||
    selectedYear !== 'ALL' ||
    selectedPriceRange !== 'ALL' ||
    quickFilter !== 'ALL';

  const resetAllFilters = () => {
    setSearchTerm('');
    setSelectedDept('ALL');
    setSelectedLocation('ALL');
    setSelectedMovement('ALL');
    setSelectedCondition('ALL');
    setSelectedStatus('ALL');
    setSelectedType('ALL');
    setSelectedCategory('ALL');
    setSelectedYear('ALL');
    setSelectedPriceRange('ALL');
    setQuickFilter('ALL');
  };

  // Smart Multi-criteria Filtering
  const filteredAssets = useMemo(() => {
    return assets.filter(a => {
      // Role-based restrictions: Super Admin xem toàn bộ, Quản lý phòng chỉ xem tài sản phòng mình
      if (!permissions?.isSuperAdmin) {
        const userDeptId = currentUser?.departmentId;
        const userDeptName = currentUser?.departmentName || currentUser?.department;
        const matchDeptId = userDeptId && a.departmentId && cleanText(a.departmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchDeptName = userDeptName && a.departmentName && cleanText(a.departmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        if (!matchDeptId && !matchDeptName) {
          return false;
        }
      }

      // Mặc định chỉ hiển thị tài sản đang hiện diện hoạt động trong Danh mục của đơn vị
      // (Các tài sản đã Thanh lý hết / Thu hồi hết / Giảm hết đã rời khỏi Danh mục nhưng vẫn giữ trên Form C53-HD năm hiện tại)
      if (!isViewingArchivedStatuses && !isAssetActiveInCatalog(a)) {
        return false;
      }

      // Quick filter chips — chuẩn hóa trạng thái & tình trạng
      if (quickFilter === 'inUse' && canonicalStatus(a.status) !== 'Đang sử dụng') return false;
      if (quickFilter === 'inStock' && canonicalStatus(a.status) !== 'Trong kho') return false;
      if (quickFilter === 'hasMovement' && !movementFlagsByAssetId.get(a.id)?.hasAny) return false;
      if (quickFilter === 'damaged' && !['Hỏng nhẹ', 'Hỏng nặng', 'Không sử dụng được'].includes(canonicalCondition(a.condition))) return false;
      if (quickFilter === 'infinite' && (a.lifespanYears && Number(a.lifespanYears) > 0)) return false;
      if (quickFilter === 'liquidated' && !['Chờ thanh lý', 'Đã thanh lý'].includes(canonicalStatus(a.status))) return false;

      // Smart Multi-token Search across multiple fields (NFC normalized)
      if (searchTerm.trim()) {
        const tokens = cleanText(searchTerm).toLowerCase().split(/\s+/);
        const assetSearchString = [
          a.code,
          a.name,
          a.brand,
          a.type,
          canonicalAssetCategory(a.assetCategory) || UNCLASSIFIED_CATEGORY_LABEL,
          a.departmentName,
          a.locationPath,
          a.currentUser,
          a.responsiblePerson,
          a.notes,
          a.importYear,
          a.purchaseYear
        ].filter(Boolean).map(cleanText).join(' ').toLowerCase();

        const allTokensMatch = tokens.every(token => assetSearchString.includes(token));
        if (!allTokensMatch) return false;
      }

      // Department Filter — so sánh chuẩn hóa (NFC, case-insensitive)
      if (selectedDept !== 'ALL') {
        const normSelected = cleanText(selectedDept).toLowerCase();
        const matchId = cleanText(a.departmentId).toLowerCase() === normSelected;
        const matchName = cleanText(a.departmentName).toLowerCase() === normSelected;
        if (!matchId && !matchName) return false;
      }

      // Location Filter (Cây 4 cấp)
      if (selectedLocation === 'UNASSIGNED') {
        if (isFrequentlyTransferredCategory(a) || !isUnassignedLocationPath(a.locationPath)) return false;
      } else if (selectedLocation !== 'ALL') {
        if (isFrequentlyTransferredCategory(a) || !isAssetAtLocation(a.locationPath, selectedLocation)) return false;
      }

      // Movement / Biến động Filter
      if (selectedMovement !== 'ALL') {
        const mFlags = movementFlagsByAssetId.get(a.id);
        if (selectedMovement === 'HAS_MOVEMENT' && !mFlags?.hasAny) return false;
        if (selectedMovement === 'TRANSFER' && !mFlags?.hasTransfer) return false;
        if (selectedMovement === 'TRANSFER_IN' && !mFlags?.hasTransferIn) return false;
        if (selectedMovement === 'INCREASE' && !mFlags?.hasIncrease) return false;
        if (selectedMovement === 'DECREASE' && !mFlags?.hasDecrease) return false;
        if (selectedMovement === 'EDIT' && !mFlags?.hasEdit) return false;
        if (selectedMovement === 'NO_MOVEMENT' && mFlags?.hasAny) return false;
      }

      // Condition Filter — canonicalCondition so sánh không phân biệt hoa thường / NFC
      if (selectedCondition !== 'ALL') {
        if (canonicalCondition(a.condition).toLowerCase() !== cleanText(selectedCondition).toLowerCase()) return false;
      }

      // Status Filter — canonicalStatus so sánh không phân biệt hoa thường / NFC / NFD
      if (selectedStatus !== 'ALL') {
        if (canonicalStatus(a.status).toLowerCase() !== cleanText(selectedStatus).toLowerCase()) return false;
      }

      // Asset Type Filter
      if (selectedType !== 'ALL') {
        if (cleanText(a.type).toLowerCase() !== cleanText(selectedType).toLowerCase()) return false;
      }

      // Asset Management Category Filter (Công cụ dụng cụ / Tài sản hay điều chuyển / Tài sản cá nhân)
      if (selectedCategory !== 'ALL') {
        const cat = canonicalAssetCategory(a.assetCategory);
        if (selectedCategory === 'UNCLASSIFIED') {
          if (cat !== '') return false;
        } else if (cat !== selectedCategory) {
          return false;
        }
      }

      // Import Year Filter
      if (selectedYear !== 'ALL') {
        const aYear = String(a.importYear || a.purchaseYear || (a.purchaseDate ? String(a.purchaseDate).slice(0, 4) : ''));
        if (aYear !== selectedYear) return false;
      }

      // Price Range Filter
      if (selectedPriceRange !== 'ALL') {
        const cost = Number(a.cost) || 0;
        if (selectedPriceRange === 'under5m' && cost >= 5000000) return false;
        if (selectedPriceRange === '5to20m' && (cost < 5000000 || cost >= 20000000)) return false;
        if (selectedPriceRange === '20to50m' && (cost < 20000000 || cost >= 50000000)) return false;
        if (selectedPriceRange === 'over50m' && cost < 50000000) return false;
      }

      return true;
    });
  }, [assets, currentUser, permissions?.isSuperAdmin, isViewingArchivedStatuses, searchTerm, selectedDept, selectedLocation, selectedMovement, movementFlagsByAssetId, selectedCondition, selectedStatus, selectedType, selectedCategory, selectedYear, selectedPriceRange, quickFilter]);


  const totalFilteredQuantity = useMemo(() => {
    return filteredAssets.reduce((sum, a) => sum + getAssetQty(a), 0);
  }, [filteredAssets]);

  const totalFilteredValue = useMemo(() => {
    return filteredAssets.reduce((sum, a) => sum + ((Number(a.cost) || 0) * getAssetQty(a)), 0);
  }, [filteredAssets]);

  // Phân trang (mặc định 50, tối đa 50 tài sản/trang)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Tự động reset về trang 1 khi thay đổi bộ lọc hoặc kích thước trang
  React.useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    selectedDept,
    selectedLocation,
    selectedMovement,
    selectedCondition,
    selectedStatus,
    selectedType,
    selectedCategory,
    selectedYear,
    selectedPriceRange,
    quickFilter,
    pageSize
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / pageSize));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredAssets.length);

  const paginatedAssets = useMemo(() => {
    return filteredAssets.slice(startIndex, endIndex);
  }, [filteredAssets, startIndex, endIndex]);

  // Export to Excel (cleaned of model, serial, supplier, invoice, etc.)
  const handleExportExcel = () => {
    const exportData = filteredAssets.map((a, idx) => {
      const impY = a.importYear || a.purchaseYear || (a.purchaseDate ? String(a.purchaseDate).slice(0, 4) : '');
      const rowQty = getAssetQty(a);
      return {
        'STT': idx + 1,
        'Mã tài sản': a.code,
        'Tên tài sản': a.name,
        'Phân loại quản lý': canonicalAssetCategory(a.assetCategory) || UNCLASSIFIED_CATEGORY_LABEL,
        'Loại tài sản': a.type,
        'Nhãn hiệu': a.brand,
        'Năm nhập': impY,
        'Năm xuất': a.exportYear || impY,
        'Số lượng': rowQty,
        'Đơn vị tính': a.unit || 'Cái',
        'Đơn vị quản lý': a.departmentName,
        'Vị trí cụ thể': getAssetDisplayLocation(a),
        'Người chịu trách nhiệm': a.responsiblePerson,
        'Người sử dụng': a.currentUser,
        'Đơn giá (VNĐ)': a.cost,
        'Tổng giá trị (VNĐ)': (Number(a.cost) || 0) * rowQty,
        'Hạn SD (Năm)': a.lifespanYears ? a.lifespanYears : 'Vô hạn',
        'Tình trạng': a.condition,
        'Trạng thái': a.status,
        'Ghi chú': a.notes
      };
    });
    exportToExcel(exportData, `Danh_Muc_Tai_San_${new Date().getFullYear()}.xlsx`);
  };

  const handleOpenDetail = (asset) => {
    setSelectedAsset(asset);
    setIsDetailOpen(true);
  };

  const handleOpenQR = (asset) => {
    setQrAsset(asset);
    setIsQROpen(true);
  };

  const handleOpenEdit = (asset) => {
    setEditAsset(asset);
    setIsEditOpen(true);
  };

  const handleOpenLiquidation = (asset) => {
    setLiquidationAsset(asset);
    setIsLiquidationOpen(true);
  };

  const handleOpenChangeModal = (asset) => {
    setChangeTargetAsset(asset);
    setIsChangeModalOpen(true);
  };

  const handleOpenC53Form = () => {
    if (!permissions?.isSuperAdmin) {
      setC53TargetDept(currentUser?.departmentName || currentUser?.departmentId || '');
    } else if (selectedDept && selectedDept !== 'ALL') {
      setC53TargetDept(selectedDept);
    }
    setActiveTab('c53-form');
  };

  const handleDeleteConfirm = (asset) => {
    setDeleteConfirm(asset);
    setDeleteReasonType('Thanh lý');
    setDeleteDate(getTodayISO());
    setDeleteNote('');
    const otherDept = departments.find(d => d.id !== asset.departmentId) || departments[0];
    setDeleteToDeptId(otherDept?.id || '');
    setDeleteToLocation('');
    setDeleteError('');
  };

  const handleDeleteExecute = () => {
    if (!deleteConfirm) return;
    setDeleteError('');

    if (!deleteDate) {
      setDeleteError('Vui lòng chọn ngày cập nhật!');
      return;
    }

    if (deleteReasonType === 'Điều chuyển') {
      if (!deleteToDeptId) {
        setDeleteError('Vui lòng chọn Phòng/Khoa nhận điều chuyển!');
        return;
      }
      if (!isFrequentlyTransferredCategory(deleteConfirm) && !cleanText(deleteToLocation)) {
        setDeleteError('Vui lòng chọn nhánh vị trí điều chuyển đến!');
        return;
      }
    }

    const toDeptObj = departments.find(d => d.id === deleteToDeptId);
    const resolvedDeleteToLoc = isFrequentlyTransferredCategory(deleteConfirm)
      ? (cleanText(deleteToLocation) || inferDepartmentLocationPath(toDeptObj?.name || '', assets, locations))
      : cleanText(deleteToLocation);
    deleteAsset(deleteConfirm.id, {
      reasonType: deleteReasonType,
      changeQty: Math.max(1, Number(deleteConfirm.quantity) || 1),
      updateDate: deleteDate,
      toDepartmentId: deleteToDeptId,
      toDepartmentName: toDeptObj?.name || '',
      toLocation: resolvedDeleteToLoc,
      receiver: toDeptObj?.manager || '',
      note: cleanText(deleteNote)
    });
    setDeleteConfirm(null);
  };

  const quickFilterChips = [
    { id: 'ALL', label: 'Tất cả' },
    { id: 'inUse', label: 'Đang sử dụng' },
    { id: 'inStock', label: 'Trong kho' },
    { id: 'hasMovement', label: `Có biến động (${activeLedgerYear})` },
    { id: 'damaged', label: 'Hỏng hóc' },
    { id: 'infinite', label: 'Hạn SD vô hạn' },
    { id: 'liquidated', label: 'Chờ / Đã thanh lý' }
  ];

  return (
    <div className="page-body">
      {/* Header */}
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Boxes size={26} color="#1e3a8a" />
            {permissions?.isSuperAdmin 
              ? 'Danh Mục Tài Sản Toàn Đơn Vị' 
              : `Danh Mục Tài Sản - ${currentUser?.departmentName || currentUser?.department || 'Phòng ban'}`}
          </h2>
          <p className="page-subtitle">
            Hệ thống quản lý định danh số, tra cứu vị trí, người sử dụng và in tem mã QR
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            className="btn btn-secondary"
            onClick={handleOpenC53Form}
            style={{ borderColor: '#93c5fd', background: '#eff6ff', color: '#1e3a8a', fontWeight: 700 }}
            title="Xem Biên bản kiểm kê Mẫu C53-HD của Phòng/Khoa (tự động đồng bộ theo mọi biến động)"
          >
            <ClipboardCheck size={16} />
            Biên bản C53-HD
          </button>
          {permissions?.canExportExcel && (
            <button className="btn btn-secondary" onClick={handleExportExcel}>
              <FileSpreadsheet size={16} />
              Xuất Excel ({filteredAssets.length} mã)
            </button>
          )}
          {permissions?.canCreateAsset && (
            <button className="btn btn-primary" onClick={() => setActiveTab('inbound')}>
              <Plus size={16} />
              Nhập tài sản mới
            </button>
          )}
        </div>
      </div>

      {/* Category Tabs: Công cụ dụng cụ / Tài sản hay điều chuyển / Tài sản cá nhân */}
      <div style={{
        display: 'flex',
        gap: 10,
        flexWrap: 'wrap',
        marginBottom: 14
      }}>
        {[
          {
            id: 'ALL',
            label: 'Tất cả tài sản',
            count: categoryCounts.ALL,
            Icon: Boxes,
            activeBg: '#1e3a8a',
            activeBorder: '#1e3a8a',
            activeText: '#ffffff',
            badgeBg: 'rgba(255,255,255,0.22)',
            badgeText: '#ffffff',
            idleIconColor: '#1e3a8a'
          },
          {
            id: 'Công cụ dụng cụ',
            label: 'Công cụ dụng cụ',
            count: categoryCounts['Công cụ dụng cụ'],
            Icon: Wrench,
            activeBg: '#0e7490',
            activeBorder: '#0e7490',
            activeText: '#ffffff',
            badgeBg: 'rgba(255,255,255,0.22)',
            badgeText: '#ffffff',
            idleIconColor: '#0e7490'
          },
          {
            id: 'Tài sản hay điều chuyển',
            label: 'Tài sản hay điều chuyển',
            count: categoryCounts['Tài sản hay điều chuyển'],
            Icon: ArrowLeftRight,
            activeBg: '#6d28d9',
            activeBorder: '#6d28d9',
            activeText: '#ffffff',
            badgeBg: 'rgba(255,255,255,0.22)',
            badgeText: '#ffffff',
            idleIconColor: '#6d28d9'
          },
          {
            id: 'Tài sản cá nhân',
            label: 'Tài sản cá nhân',
            count: categoryCounts['Tài sản cá nhân'],
            Icon: User,
            activeBg: '#be185d',
            activeBorder: '#be185d',
            activeText: '#ffffff',
            badgeBg: 'rgba(255,255,255,0.22)',
            badgeText: '#ffffff',
            idleIconColor: '#be185d'
          },
          {
            id: 'UNCLASSIFIED',
            label: UNCLASSIFIED_CATEGORY_LABEL,
            count: categoryCounts.UNCLASSIFIED,
            Icon: Tag,
            activeBg: '#475569',
            activeBorder: '#475569',
            activeText: '#ffffff',
            badgeBg: 'rgba(255,255,255,0.22)',
            badgeText: '#ffffff',
            idleIconColor: '#64748b'
          }
        ].map(tab => {
          const isActive = selectedCategory === tab.id;
          const TabIcon = tab.Icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedCategory(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '9px 14px',
                borderRadius: 10,
                border: `1.5px solid ${isActive ? tab.activeBorder : '#e2e8f0'}`,
                background: isActive ? tab.activeBg : '#ffffff',
                color: isActive ? tab.activeText : '#1e293b',
                fontWeight: 700,
                fontSize: '0.85rem',
                cursor: 'pointer',
                boxShadow: isActive ? '0 4px 10px rgba(15, 23, 42, 0.12)' : '0 1px 2px rgba(15, 23, 42, 0.04)',
                transition: 'all 0.15s ease'
              }}
            >
              <TabIcon size={16} color={isActive ? '#ffffff' : tab.idleIconColor} />
              <span>{tab.label}</span>
              <span style={{
                padding: '1px 8px',
                borderRadius: 999,
                fontSize: '0.75rem',
                fontWeight: 800,
                background: isActive ? tab.badgeBg : '#f1f5f9',
                color: isActive ? tab.badgeText : '#334155'
              }}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Smart Filters Bar */}
      <div className="card" style={{ marginBottom: 20, padding: '18px 20px' }}>
        {/* Quick Filter Chips */}
        <div style={{
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          alignItems: 'center',
          marginBottom: 14,
          paddingBottom: 12,
          borderBottom: '1px solid #f1f5f9'
        }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#64748b', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Filter size={13} />
            Lọc nhanh:
          </span>
          {quickFilterChips.map(chip => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setQuickFilter(chip.id)}
              style={{
                border: 'none',
                borderRadius: '16px',
                padding: '4px 12px',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                background: quickFilter === chip.id ? '#1e40af' : '#f1f5f9',
                color: quickFilter === chip.id ? '#ffffff' : '#475569'
              }}
            >
              {chip.label}
            </button>
          ))}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              style={{
                marginLeft: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                border: 'none',
                background: '#fee2e2',
                color: '#b91c1c',
                borderRadius: '14px',
                padding: '4px 10px',
                fontSize: '0.775rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
              title="Xóa tất cả các điều kiện lọc hiện tại"
            >
              <RotateCcw size={12} />
              Xóa bộ lọc
            </button>
          )}
        </div>

        {/* Dropdowns & Search Input Grid */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: 12,
          alignItems: 'center'
        }}>
          {/* Smart Search Box */}
          <div className="col-span-2" style={{ position: 'relative' }}>
            <Search size={16} color="#64748b" style={{ position: 'absolute', left: 12, top: 12 }} />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 36, paddingRight: searchTerm ? 32 : 12 }}
              placeholder="Tìm thông minh theo tên, nhãn hiệu, phòng ban, vị trí, người dùng..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: 10,
                  border: 'none',
                  background: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer'
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* Dept Filter (Phòng/Khoa) */}
          <div>
            <select
              className="form-select"
              value={!permissions?.isSuperAdmin ? (currentUser?.departmentName || currentUser?.department || 'ALL') : selectedDept}
              onChange={(e) => handleDeptFilterChange(e.target.value)}
              disabled={!permissions?.isSuperAdmin}
              title={!permissions?.isSuperAdmin ? `Phạm vi cố định theo đơn vị: ${currentUser?.departmentName || currentUser?.department}` : 'Lọc tài sản theo Phòng/Khoa'}
            >
              <option value="ALL">-- Tất cả Phòng/Khoa --</option>
              {sortedDepartments.map(d => (
                <option key={d.id} value={d.name}>{d.name}</option>
              ))}
            </select>
          </div>

          {/* Location Filter (Phòng thuộc đơn vị đang chọn) */}
          <div>
            <select
              className="form-select"
              value={selectedLocation}
              onChange={(e) => setSelectedLocation(e.target.value)}
              title="Lọc theo phòng thuộc đơn vị đang chọn"
            >
              <option value="ALL">-- Vị trí / Phòng (Tất cả) --</option>
              {availableRoomOptions.map(room => (
                <option key={room.value} value={room.value} title={room.fullPath}>
                  {room.label} ({room.count})
                </option>
              ))}
              {unassignedRoomCount > 0 && (
                <option value="UNASSIGNED">Chưa phân bổ vị trí ({unassignedRoomCount})</option>
              )}
            </select>
          </div>

          {/* Movement / Biến động Filter */}
          <div>
            <select
              className="form-select"
              value={selectedMovement}
              onChange={(e) => setSelectedMovement(e.target.value)}
              title={`Lọc tài sản có biến động trong năm ${activeLedgerYear}`}
            >
              <option value="ALL">-- Biến động (Tất cả) --</option>
              <option value="HAS_MOVEMENT">Có biến động ({activeLedgerYear})</option>
              <option value="TRANSFER">Điều chuyển (Đến / Đi)</option>
              <option value="TRANSFER_IN">Mới nhận điều chuyển</option>
              <option value="INCREASE">Tăng mới / Bổ sung SL</option>
              <option value="DECREASE">Giảm / Thu hồi / Thanh lý</option>
              <option value="EDIT">Chỉnh sửa thông tin</option>
              <option value="NO_MOVEMENT">Không có biến động (Ổn định)</option>
            </select>
          </div>

          {/* Asset Category Filter */}
          <div>
            <select
              className="form-select"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              title="Lọc theo phân loại quản lý tài sản"
            >
              <option value="ALL">-- Phân loại (Tất cả) --</option>
              {ASSET_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
              <option value="UNCLASSIFIED">
                {UNCLASSIFIED_CATEGORY_LABEL}{categoryCounts.UNCLASSIFIED > 0 ? ` (${categoryCounts.UNCLASSIFIED})` : ''}
              </option>
            </select>
          </div>

          {/* Type Filter */}
          <div>
            <select
              className="form-select"
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
            >
              <option value="ALL">-- Loại tài sản (Tất cả) --</option>
              {availableTypes.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          {/* Condition Filter */}
          <div>
            <select
              className="form-select"
              value={selectedCondition}
              onChange={(e) => setSelectedCondition(e.target.value)}
            >
              <option value="ALL">-- Tình trạng (Tất cả) --</option>
              {availableConditions.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              className="form-select"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="ALL">-- Trạng thái (Tất cả) --</option>
              {availableStatuses.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* Year Filter */}
          <div>
            <select
              className="form-select"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
            >
              <option value="ALL">-- Năm nhập (Tất cả) --</option>
              {availableYears.map(yr => (
                <option key={yr} value={yr}>Năm {yr}</option>
              ))}
            </select>
          </div>

          {/* Price Range Filter */}
          <div>
            <select
              className="form-select"
              value={selectedPriceRange}
              onChange={(e) => setSelectedPriceRange(e.target.value)}
            >
              <option value="ALL">-- Mức giá (Tất cả) --</option>
              <option value="under5m">Dưới 5 triệu</option>
              <option value="5to20m">5 - 20 triệu</option>
              <option value="20to50m">20 - 50 triệu</option>
              <option value="over50m">Trên 50 triệu</option>
            </select>
          </div>
        </div>

        {/* Filter Summary Results Counter */}
        <div style={{
          marginTop: 12,
          paddingTop: 10,
          borderTop: '1px dashed #e2e8f0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
          fontSize: '0.825rem',
          color: '#64748b'
        }}>
          <div>
            Tìm thấy: <strong style={{ color: '#1e40af' }}>{filteredAssets.length}</strong> / {assets.length} mã tài sản
            {' '}(<strong style={{ color: '#0f172a' }}>{totalFilteredQuantity}</strong> hiện vật)
            {filteredAssets.length > 0 && (
              <span style={{ marginLeft: 8, color: '#64748b' }}>
                • Trang <strong style={{ color: '#1e3a8a' }}>{validCurrentPage}</strong> / {totalPages} (Tối đa {pageSize} tài sản/trang)
              </span>
            )}
          </div>
          <div>
            Tổng giá trị: <strong style={{ color: '#059669', fontSize: '0.9rem' }}>{formatVND(totalFilteredValue)}</strong>
          </div>
        </div>
      </div>

      {/* Asset Table */}
      <div className="table-container">
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: '40px', textAlign: 'center' }}>STT</th>
              <th>Mã tài sản</th>
              <th>Tên tài sản & Loại TS</th>
              <th style={{ textAlign: 'center' }}>Phân loại</th>
              <th style={{ textAlign: 'center', width: '90px' }}>Năm nhập</th>
              <th style={{ textAlign: 'center', width: '95px' }}>Số lượng</th>
              <th>Phòng ban & Vị trí</th>
              <th>Người sử dụng</th>
              <th style={{ textAlign: 'right' }}>Tổng giá trị</th>
              <th style={{ textAlign: 'center' }}>Tình trạng</th>
              <th style={{ textAlign: 'center' }}>Trạng thái</th>
              <th style={{ textAlign: 'center', width: '170px' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {filteredAssets.length === 0 ? (
              <tr>
                <td colSpan="12" style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                  {assets.length === 0
                    ? 'Chưa có tài sản nào. Hãy nhập tài sản mới để bắt đầu.'
                    : 'Không tìm thấy tài sản nào phù hợp với điều kiện tìm kiếm hiện tại.'}
                </td>
              </tr>
            ) : (
              paginatedAssets.map((asset, index) => {
                const displayYear = asset.importYear || asset.purchaseYear || (asset.purchaseDate ? String(asset.purchaseDate).slice(0, 4) : '---');

                return (
                  <tr
                    key={asset.id}
                    className={highlightedAssetIds?.includes(asset.id) ? 'row-flash-highlight' : ''}
                  >
                    <td style={{ textAlign: 'center', color: '#64748b', fontSize: '0.8rem' }}>
                      {startIndex + index + 1}
                    </td>
                    <td>
                      <span
                        style={{
                          fontWeight: 700,
                          color: '#1e3a8a',
                          fontFamily: 'monospace',
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                        onClick={() => handleOpenDetail(asset)}
                      >
                        {asset.code}
                      </span>
                    </td>
                    <td>
                      <div
                        style={{ fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}
                        onClick={() => handleOpenDetail(asset)}
                      >
                        {asset.name}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                        {asset.brand ? `${asset.brand} • ` : ''}{asset.type}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div
                        onClick={() => permissions?.canEditAsset && handleOpenEdit(asset)}
                        style={{
                          display: 'inline-block',
                          cursor: permissions?.canEditAsset ? 'pointer' : 'default'
                        }}
                        title={permissions?.canEditAsset ? 'Nhấn để đổi phân loại tài sản' : ''}
                      >
                        <AssetCategoryBadge category={asset.assetCategory} />
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span style={{ fontWeight: 600, color: '#475569', fontSize: '0.85rem' }}>
                        {displayYear}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {(() => {
                        const rowQty = getAssetQty(asset);
                        return (
                          <span
                            onClick={() => permissions?.canEditAsset && handleOpenChangeModal(asset)}
                            title={permissions?.canEditAsset ? 'Nhấn để đổi số lượng / điều chuyển / thu hồi / thanh lý (đồng bộ Form C53-HD)' : ''}
                            style={{
                              display: 'inline-block',
                              padding: '3px 8px',
                              borderRadius: '12px',
                              fontWeight: 700,
                              fontSize: '0.8rem',
                              cursor: permissions?.canEditAsset ? 'pointer' : 'default',
                              background: rowQty > 1 ? '#dbeafe' : (rowQty === 0 ? '#fee2e2' : '#f1f5f9'),
                              color: rowQty > 1 ? '#1d4ed8' : (rowQty === 0 ? '#b91c1c' : '#475569'),
                              border: rowQty > 1 ? '1px solid #bfdbfe' : (rowQty === 0 ? '1px solid #fecaca' : '1px solid #e2e8f0')
                            }}
                          >
                            {rowQty} {asset.unit || 'Cái'}
                          </span>
                        );
                      })()}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Building size={13} />
                        {asset.departmentName}
                      </div>
                      {!isFrequentlyTransferredCategory(asset) && asset.locationPath && (
                        <div style={{ fontSize: '0.75rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <MapPin size={12} />
                          {asset.locationPath}
                        </div>
                      )}
                      {(() => {
                        const tfOrigin = getActiveTransferOriginInfo(asset, c53Config?.activeLedgerYear);
                        if (tfOrigin) {
                          return (
                            <div style={{
                              marginTop: 4,
                              display: 'inline-block',
                              padding: '2px 7px',
                              borderRadius: 6,
                              fontSize: '0.7rem',
                              fontWeight: 600,
                              background: '#fef9c3',
                              color: '#854d0e',
                              border: '1px solid #fde047'
                            }}>
                              🔄 Chuyển từ: {tfOrigin.fromDepartmentName} ({tfOrigin.transferDateVN})
                            </div>
                          );
                        }
                        const mFlags = movementFlagsByAssetId.get(asset.id);
                        if (mFlags?.hasAny) {
                          return (
                            <div style={{
                              marginTop: 4,
                              display: 'inline-block',
                              padding: '2px 7px',
                              borderRadius: 6,
                              fontSize: '0.7rem',
                              fontWeight: 600,
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              border: '1px solid #bfdbfe'
                            }}>
                              Có biến động năm {activeLedgerYear}
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{asset.currentUser}</div>
                      <div style={{ fontSize: '0.725rem', color: '#64748b' }}>
                        Chịu TN: {asset.responsiblePerson}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {(() => {
                        const rowQty = getAssetQty(asset);
                        return (
                          <>
                            <div style={{ fontWeight: 700, color: '#0f172a' }}>
                              {formatVND((Number(asset.cost) || 0) * rowQty)}
                            </div>
                            {rowQty > 1 && (
                              <div style={{ fontSize: '0.725rem', color: '#64748b' }}>
                                {formatVND(asset.cost)} / {asset.unit || 'cái'}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <ConditionBadge condition={asset.condition} />
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <StatusBadge status={asset.status} />
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
                        {/* View detail */}
                        <button
                          className="btn-icon"
                          title="Xem chi tiết hồ sơ & lịch sử"
                          onClick={() => handleOpenDetail(asset)}
                        >
                          <Eye size={15} />
                        </button>

                        {/* In tem QR / Tạo phiếu kiểm kê */}
                        {permissions?.canPrintQR && (
                          <button
                            className="btn-icon"
                            title="Tạo phiếu kiểm kê & In tem mã QR của tài sản này"
                            onClick={() => handleOpenQR(asset)}
                          >
                            <QrCode size={15} color="#2563eb" />
                          </button>
                        )}

                        {/* Cập nhật biến động số lượng / Điều chuyển / Thu hồi / Thanh lý */}
                        {permissions?.canEditAsset && (
                          <button
                            className="btn-icon"
                            title="Cập nhật biến động & số lượng (Điều chuyển / Thu hồi / Thanh lý - Đồng bộ Form C53-HD)"
                            onClick={() => handleOpenChangeModal(asset)}
                            style={{ color: '#7c3aed' }}
                          >
                            <RefreshCw size={15} />
                          </button>
                        )}

                        {/* Edit */}
                        {permissions?.canEditAsset && (
                          <button
                            className="btn-icon"
                            title="Chỉnh sửa thông tin tài sản"
                            onClick={() => handleOpenEdit(asset)}
                            style={{ color: '#d97706' }}
                          >
                            <Edit2 size={15} />
                          </button>
                        )}

                        {/* Liquidation quick action */}
                        {permissions?.canProposeLiquidation && canonicalStatus(asset.status) !== 'Đã thanh lý' && canonicalStatus(asset.status) !== 'Chờ thanh lý' && (
                          <button
                            className="btn-icon"
                            title={permissions?.isSuperAdmin ? 'Thanh lý tài sản ngay' : 'Lập đề nghị thanh lý'}
                            onClick={() => handleOpenLiquidation(asset)}
                            style={{ color: '#ea580c' }}
                          >
                            <FileX size={15} />
                          </button>
                        )}

                        {/* Delete */}
                        {permissions?.canDeleteAsset && (
                          <button
                            className="btn-icon"
                            title="Xóa tài sản"
                            onClick={() => handleDeleteConfirm(asset)}
                            style={{ color: '#dc2626' }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      {filteredAssets.length > 0 && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
          marginTop: 16,
          padding: '12px 18px',
          background: '#ffffff',
          borderRadius: 8,
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
        }}>
          {/* Left: Info & Page size selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: '0.85rem', color: '#475569', flexWrap: 'wrap' }}>
            <span>
              Hiển thị <strong>{startIndex + 1}</strong> - <strong>{endIndex}</strong> trên <strong>{filteredAssets.length}</strong> tài sản
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: '#64748b' }}>Số lượng/trang:</span>
              <select
                className="form-select"
                style={{ padding: '4px 8px', fontSize: '0.825rem', width: 'auto', height: 'auto' }}
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
              >
                <option value={10}>10 / trang</option>
                <option value={25}>25 / trang</option>
                <option value={50}>50 / trang (Tối đa)</option>
              </select>
            </div>
          </div>

          {/* Right: Pagination buttons */}
          {totalPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {/* First page */}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '6px 8px', opacity: validCurrentPage === 1 ? 0.4 : 1, cursor: validCurrentPage === 1 ? 'not-allowed' : 'pointer' }}
                disabled={validCurrentPage === 1}
                onClick={() => setCurrentPage(1)}
                title="Trang đầu"
              >
                <ChevronsLeft size={16} />
              </button>

              {/* Prev page */}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '6px 8px', opacity: validCurrentPage === 1 ? 0.4 : 1, cursor: validCurrentPage === 1 ? 'not-allowed' : 'pointer' }}
                disabled={validCurrentPage === 1}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                title="Trang trước"
              >
                <ChevronLeft size={16} />
              </button>

              {/* Page numbers */}
              {getPageNumbers(validCurrentPage, totalPages).map((p, idx) => {
                if (p === '...') {
                  return (
                    <span key={`ellipsis-${idx}`} style={{ padding: '0 6px', color: '#94a3b8' }}>
                      ...
                    </span>
                  );
                }
                const isActive = p === validCurrentPage;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCurrentPage(p)}
                    style={{
                      minWidth: 32,
                      height: 32,
                      padding: '0 8px',
                      borderRadius: 6,
                      fontSize: '0.85rem',
                      fontWeight: isActive ? 700 : 500,
                      background: isActive ? '#1e3a8a' : '#f8fafc',
                      color: isActive ? '#ffffff' : '#334155',
                      border: isActive ? '1px solid #1e3a8a' : '1px solid #cbd5e1',
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                  >
                    {p}
                  </button>
                );
              })}

              {/* Next page */}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '6px 8px', opacity: validCurrentPage === totalPages ? 0.4 : 1, cursor: validCurrentPage === totalPages ? 'not-allowed' : 'pointer' }}
                disabled={validCurrentPage === totalPages}
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                title="Trang sau"
              >
                <ChevronRight size={16} />
              </button>

              {/* Last page */}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '6px 8px', opacity: validCurrentPage === totalPages ? 0.4 : 1, cursor: validCurrentPage === totalPages ? 'not-allowed' : 'pointer' }}
                disabled={validCurrentPage === totalPages}
                onClick={() => setCurrentPage(totalPages)}
                title="Trang cuối"
              >
                <ChevronsRight size={16} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {isDetailOpen && selectedAsset && (
        <AssetDetailModal
          isOpen={isDetailOpen}
          onClose={() => setIsDetailOpen(false)}
          asset={selectedAsset}
          onOpenQR={(a) => handleOpenQR(a)}
          onEdit={(a) => { setIsDetailOpen(false); handleOpenEdit(a); }}
        />
      )}

      {isQROpen && qrAsset && (
        <QRModal
          isOpen={isQROpen}
          onClose={() => setIsQROpen(false)}
          asset={qrAsset}
        />
      )}

      {/* Edit Asset Modal */}
      {isEditOpen && editAsset && (
        <AssetFormModal
          isOpen={isEditOpen}
          onClose={() => { setIsEditOpen(false); setEditAsset(null); }}
          asset={editAsset}
          mode="edit"
        />
      )}

      {/* Quick Liquidation Modal */}
      {isLiquidationOpen && liquidationAsset && (
        <LiquidationQuickModal
          isOpen={isLiquidationOpen}
          onClose={() => { setIsLiquidationOpen(false); setLiquidationAsset(null); }}
          asset={liquidationAsset}
        />
      )}

      {/* Quick Change Quantity / Transfer / Recall / Liquidation Modal */}
      {isChangeModalOpen && changeTargetAsset && (
        <AssetChangeModal
          isOpen={isChangeModalOpen}
          onClose={() => { setIsChangeModalOpen(false); setChangeTargetAsset(null); }}
          asset={changeTargetAsset}
        />
      )}

      {/* Delete Confirmation Dialog with Reason & Date */}
      {deleteConfirm && (
        <Modal
          isOpen={Boolean(deleteConfirm)}
          onClose={() => setDeleteConfirm(null)}
          size="default"
          title={`Xóa / Giảm Tài Sản: ${deleteConfirm.code}`}
          footer={
            <>
              <button className="btn btn-secondary" onClick={() => setDeleteConfirm(null)}>
                Hủy
              </button>
              <button
                className="btn"
                style={{ background: '#dc2626', color: '#fff' }}
                onClick={handleDeleteExecute}
              >
                <Trash2 size={15} />
                {deleteReasonType === 'Xóa nhầm' ? 'Chuyển vào Thùng rác' : 'Xác nhận & Cập nhật Form C53-HD'}
              </button>
            </>
          }
        >
          <div style={{
            background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px',
            padding: '12px 14px', marginBottom: 16, fontSize: '0.86rem'
          }}>
            <div style={{ fontWeight: 800, color: '#0f172a' }}>{deleteConfirm.name}</div>
            <div style={{ color: '#64748b', fontSize: '0.8rem', marginTop: 2 }}>
              Mã: <strong>{deleteConfirm.code}</strong> • Số lượng: <strong>{deleteConfirm.quantity || 1} {deleteConfirm.unit || 'Cái'}</strong> • Đơn vị: <strong>{deleteConfirm.departmentName}</strong>
            </div>
          </div>

          {deleteError && (
            <div style={{
              background: '#fee2e2', color: '#b91c1c', padding: '8px 12px',
              borderRadius: 8, fontSize: '0.82rem', fontWeight: 600, marginBottom: 12
            }}>
              {deleteError}
            </div>
          )}

          <div style={{ marginBottom: 14 }}>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a' }}>
              <Calendar size={14} />
              Ngày cập nhật (*)
            </label>
            <input
              type="date"
              className="form-input"
              value={deleteDate}
              onChange={(e) => setDeleteDate(e.target.value)}
              required
            />
          </div>

          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Chọn lý do xóa / giảm tài sản (*)</label>
            <select
              className="form-select"
              value={deleteReasonType}
              onChange={(e) => setDeleteReasonType(e.target.value)}
            >
              <option value="Thanh lý">1. Thanh lý tài sản (Giữ trên Form năm nay với Theo kiểm kê = 0, năm sau biến mất)</option>
              <option value="Thu hồi">2. Thu hồi về kho (Giữ trên Form năm nay với Theo kiểm kê = 0, năm sau biến mất)</option>
              <option value="Điều chuyển">3. Điều chuyển sang vị trí/đơn vị khác (Theo kiểm kê = 0 ở phòng cũ)</option>
              <option value="Hủy / Giảm">4. Hủy / Hỏng / Thất lạc (Giữ trên Form năm nay với Theo kiểm kê = 0)</option>
              <option value="Xóa nhầm">5. Nhập sai / Xóa nhầm dữ liệu (Chuyển vào Thùng rác — khôi phục được trong 30 ngày)</option>
            </select>
          </div>

          {deleteReasonType === 'Điều chuyển' && (
            <div style={{
              background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8,
              padding: 12, marginBottom: 14
            }}>
              <div style={{ marginBottom: 10 }}>
                <label className="form-label">Phòng / Khoa tiếp nhận (*)</label>
                <select
                  className="form-select"
                  value={deleteToDeptId}
                  onChange={(e) => setDeleteToDeptId(e.target.value)}
                >
                  <option value="">-- Chọn Phòng/Khoa nhận --</option>
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              {isFrequentlyTransferredCategory(deleteConfirm) ? (
                <div style={{
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: '#f5f3ff',
                  border: '1px solid #ddd6fe',
                  fontSize: '0.82rem',
                  color: '#5b21b6',
                  fontWeight: 600
                }}>
                  Vị trí tiếp nhận: {departments.find(d => d.id === deleteToDeptId)?.name || 'Theo Phòng/Khoa nhận'} (Tài sản hay điều chuyển không cố định vị trí phòng)
                </div>
              ) : (
                <LocationTreeSelector
                  label="Chọn nhánh vị trí điều chuyển đến (*)"
                  value={deleteToLocation}
                  onChange={(val) => setDeleteToLocation(val)}
                  placeholder="Chọn Cơ sở > Khu > Tầng > Phòng đến..."
                  required
                  marginBottom={0}
                />
              )}
            </div>
          )}

          {deleteReasonType !== 'Xóa nhầm' && (
            <div>
              <label className="form-label">Ghi chú chi tiết (ghi vào cột GHI CHÚ trên Form C53-HD)</label>
              <input
                type="text"
                className="form-input"
                value={deleteNote}
                onChange={(e) => setDeleteNote(e.target.value)}
                placeholder="VD: Đã lập biên bản bàn giao / Hư hỏng không sửa được..."
              />
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
