// src/pages/AssetList.jsx
import React, { useState, useMemo, useRef } from 'react';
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
import TransferCreateModal from '../components/common/TransferCreateModal';
import ReassignDepartmentModal from '../components/common/ReassignDepartmentModal';
import { exportToExcel } from '../utils/exportExcel';
import {
  isAssetActiveInCatalog,
  isAssetVisibleInCatalog,
  isWarehouseAsset,
  getTodayISO,
  getActiveTransferOriginInfo
} from '../utils/c53LedgerHelper';
import {
  isUnassignedLocationPath,
  parseLocationParts,
  inferDepartmentLocationPath,
  normalizeLocationPath
} from '../utils/locationTreeHelper';
import {
  hasActiveSharedAssetFilters,
  isViewingArchivedAssetStatuses,
  isViewingWarehouseFilters,
  isAssetInStock,
  matchesDepartmentFilter,
  matchesLocationAndCampusFilter,
  matchesSharedAssetFilter,
  findMatchingDepartment,
  groupRoomsByCampus
} from '../utils/sharedFilterHelper';
import {
  Search,
  Plus,
  QrCode,
  Eye,
  FileSpreadsheet,
  Boxes,
  Package,
  MapPin,
  Building,
  Edit2,
  Trash2,
  FileX,
  X,
  RotateCcw,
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
  RefreshCw,
  ArrowUpAZ,
  ArrowDownZA,
  ChevronUp,
  ChevronDown,
  SlidersHorizontal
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
  UNCLASSIFIED_CATEGORY_LABEL,
  sortDepartments,
  sortAssetsAlphabetically,
  removeVietnameseDiacritics
} from '../utils/normalize';

export default function AssetList({ setActiveTab }) {
  const {
    assets = [],
    locations = [],
    highlightedAssetIds = [],
    departments = [],
    deleteAsset,
    c53Config,
    setC53TargetDept,
    sharedFilters,
    updateSharedFilter,
    resetSharedFilters,
    movementFlagsByAssetId,
    assetTypeOptions = [],
    conditionOptions = [],
    statusOptions = []
  } = useAssets();
  const { currentUser, permissions } = useAuth();

  // Bộ lọc đồng bộ toàn hệ thống (giữ nguyên khi chuyển qua lại giữa các trang)
  const searchTerm = sharedFilters?.searchTerm || '';
  const selectedDept = sharedFilters?.dept || 'ALL';
  const selectedLocation = sharedFilters?.location || 'ALL';
  const selectedCampus = sharedFilters?.campus || 'ALL';
  const selectedMovement = sharedFilters?.movement || 'ALL';
  const selectedCondition = sharedFilters?.condition || 'ALL';
  const selectedStatus = sharedFilters?.status || 'ALL';
  const selectedType = sharedFilters?.type || 'ALL';
  const selectedCategory = sharedFilters?.category || 'ALL';
  const selectedYear = sharedFilters?.year || 'ALL';
  const selectedPriceRange = sharedFilters?.priceRange || 'ALL';
  const quickFilter = sharedFilters?.quickFilter || 'ALL';

  const setSearchTerm = (val) => updateSharedFilter({ searchTerm: val });
  const setSelectedMovement = (val) => updateSharedFilter({ movement: val });
  const setSelectedCondition = (val) => updateSharedFilter({ condition: val });
  const setSelectedStatus = (val) => updateSharedFilter({ status: val });
  const setSelectedType = (val) => updateSharedFilter({ type: val });
  const setSelectedYear = (val) => updateSharedFilter({ year: val });
  const setSelectedPriceRange = (val) => updateSharedFilter({ priceRange: val });
  const setQuickFilter = (val) => updateSharedFilter({ quickFilter: val });

  const [selectedAsset, setSelectedAsset] = useState(null);
  const [nameSortOrder, setNameSortOrder] = useState('asc'); // 'asc' (A-Z) | 'desc' (Z-A)
  const [isFiltersCollapsed, setIsFiltersCollapsed] = useState(false);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const searchInputRef = useRef(null);
  const tableContainerRef = useRef(null);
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

  // Bulk select & transfer by filter state
  const [selectedTransferIds, setSelectedTransferIds] = useState(() => new Set());
  const [isBulkTransferOpen, setIsBulkTransferOpen] = useState(false);
  const [bulkTransferAssets, setBulkTransferAssets] = useState([]);
  const [isReassignDeptOpen, setIsReassignDeptOpen] = useState(false);
  const [reassignDeptAssets, setReassignDeptAssets] = useState([]);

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

  const isViewingArchivedStatuses = isViewingArchivedAssetStatuses(sharedFilters);
  const isViewingWarehouse = isViewingWarehouseFilters(sharedFilters);

  // Danh sách phòng thuộc đơn vị đang chọn (tách riêng Kho / Trong kho, không gộp vào P.QTTB)
  const deptScopedAssetsForRooms = useMemo(() => {
    return (assets || []).filter(a => {
      if (!isViewingArchivedStatuses) {
        const visible = isViewingWarehouse ? isAssetVisibleInCatalog(a) : isAssetActiveInCatalog(a);
        if (!visible) return false;
      }
      if (!permissions?.isSuperAdmin) {
        const userDeptId = currentUser?.departmentId;
        const userDeptName = currentUser?.departmentName || currentUser?.department;
        const matchDeptId = userDeptId && a.departmentId && cleanText(a.departmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchDeptName = userDeptName && a.departmentName && cleanText(a.departmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        if (!matchDeptId && !matchDeptName) return false;
      } else if (selectedDept !== 'ALL') {
        if (!matchesDepartmentFilter(a.departmentId, a.departmentName, selectedDept, departments, a)) {
          return false;
        }
      }
      if (selectedCampus !== 'ALL') {
        if (!matchesLocationAndCampusFilter(a, { location: 'ALL', campus: selectedCampus })) {
          return false;
        }
      }
      return true;
    });
  }, [assets, departments, isViewingArchivedStatuses, isViewingWarehouse, permissions?.isSuperAdmin, currentUser, selectedDept, selectedCampus]);

  const { roomOptions: availableRoomOptions, unassignedRoomCount } = useMemo(() => {
    const roomMap = new Map();
    let unassignedCount = 0;

    const addRoomEntry = (key, { leafName, fullPath, campusName = '', isWarehouse = false, increment = 1 }) => {
      const existing = roomMap.get(key);
      if (existing) {
        existing.count += increment;
        if (isWarehouse) existing.isWarehouse = true;
      } else {
        roomMap.set(key, {
          value: key,
          leafName,
          fullPath,
          campusName,
          isWarehouse,
          count: increment
        });
      }
    };

    deptScopedAssetsForRooms.forEach(a => {
      if (isFrequentlyTransferredCategory(a)) {
        return;
      }
      const isWhAsset = isViewingWarehouse && isWarehouseAsset(a);
      if (isUnassignedLocationPath(a.locationPath)) {
        if (isWhAsset) {
          const whLabel = cleanText(a.departmentName) || 'Kho';
          addRoomEntry('WAREHOUSE_UNASSIGNED', {
            leafName: whLabel,
            fullPath: whLabel,
            isWarehouse: true,
            increment: 1
          });
        } else {
          unassignedCount += 1;
        }
        return;
      }
      const parts = parseLocationParts(a.locationPath);
      if (parts.length === 0) {
        if (isWhAsset) {
          const whLabel = cleanText(a.departmentName) || 'Kho';
          addRoomEntry('WAREHOUSE_UNASSIGNED', {
            leafName: whLabel,
            fullPath: whLabel,
            isWarehouse: true,
            increment: 1
          });
        } else {
          unassignedCount += 1;
        }
        return;
      }
      const fullPath = parts.join(' > ');
      const normPath = fullPath.toLowerCase();
      const leafName = parts[parts.length - 1];
      const campusName = parts[0] || '';
      addRoomEntry(normPath, {
        leafName,
        fullPath,
        campusName,
        isWarehouse: isWhAsset,
        increment: 1
      });
    });

    const leafCount = new Map();
    for (const item of roomMap.values()) {
      const k = item.leafName.toLowerCase();
      leafCount.set(k, (leafCount.get(k) || 0) + 1);
    }

    const isKhoRoomItem = (item) => {
      if (!isViewingWarehouse) return false;
      if (item.isWarehouse) return true;
      const noDau = removeVietnameseDiacritics(cleanText(item.leafName)).toLowerCase();
      return /^kho(\s|$|-|\()/.test(noDau) || noDau === 'nha kho';
    };

    const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
    const list = Array.from(roomMap.values()).map(item => ({
      ...item,
      isKhoOption: isKhoRoomItem(item),
      label: (leafCount.get(item.leafName.toLowerCase()) || 0) > 1 && item.campusName && item.campusName !== item.leafName
        ? `${item.leafName} (${item.campusName})`
        : item.leafName
    }));
    list.sort((a, b) => {
      if (a.isKhoOption !== b.isKhoOption) return a.isKhoOption ? -1 : 1;
      return collator.compare(a.label, b.label);
    });

    return { roomOptions: list, unassignedRoomCount: unassignedCount };
  }, [deptScopedAssetsForRooms, isViewingWarehouse]);

  const availableCampusGroups = useMemo(
    () => groupRoomsByCampus(availableRoomOptions),
    [availableRoomOptions]
  );

  const handleDeptFilterChange = (nextDept) => {
    updateSharedFilter({
      dept: nextDept,
      location: 'ALL',
      campus: 'ALL',
      slipScope: ''
    });
  };

  const handleLocationFilterChange = (nextLoc) => {
    updateSharedFilter({
      location: nextLoc,
      campus: nextLoc === 'ALL' ? sharedFilters?.campus || 'ALL' : 'ALL'
    });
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

  const inStockScopedCount = useMemo(() => {
    return (assets || []).filter(a => {
      if (!isAssetVisibleInCatalog(a) || !isAssetInStock(a)) return false;
      if (!permissions?.isSuperAdmin) {
        const userDeptId = currentUser?.departmentId;
        const userDeptName = currentUser?.departmentName || currentUser?.department;
        const matchDeptId = userDeptId && a.departmentId && cleanText(a.departmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchDeptName = userDeptName && a.departmentName && cleanText(a.departmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        if (!matchDeptId && !matchDeptName) return false;
      }
      return true;
    }).length;
  }, [assets, permissions?.isSuperAdmin, currentUser]);

  // Check if any filter is active
  const hasActiveFilters = hasActiveSharedAssetFilters(sharedFilters);

  const resetAllFilters = () => {
    resetSharedFilters();
  };

  // Smart Multi-criteria Filtering
  // Smart Multi-criteria Filtering (Sắp xếp mặc định A-Z theo Tên tài sản)
  const filteredAssets = useMemo(() => {
    const matched = assets.filter(a => {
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

      return matchesSharedAssetFilter(a, sharedFilters, {
        skipDept: !permissions?.isSuperAdmin,
        departments,
        movementFlagsByAssetId
      });
    });
    return sortAssetsAlphabetically(matched, nameSortOrder);
  }, [assets, departments, currentUser, permissions?.isSuperAdmin, sharedFilters, movementFlagsByAssetId, nameSortOrder]);


  const totalFilteredQuantity = useMemo(() => {
    return filteredAssets.reduce((sum, a) => sum + getAssetQty(a), 0);
  }, [filteredAssets]);

  const totalFilteredValue = useMemo(() => {
    return filteredAssets.reduce((sum, a) => sum + ((Number(a.cost) || 0) * getAssetQty(a)), 0);
  }, [filteredAssets]);

  const canBulkTransfer = Boolean(permissions?.canProposeTransfer);
  const transferableFilteredAssets = useMemo(
    () => (canBulkTransfer ? filteredAssets.filter(isAssetActiveInCatalog) : []),
    [filteredAssets, canBulkTransfer]
  );
  const selectedTransferAssets = useMemo(
    () => transferableFilteredAssets.filter(a => selectedTransferIds.has(a.id)),
    [transferableFilteredAssets, selectedTransferIds]
  );
  const selectedTransferTotalQty = useMemo(
    () => selectedTransferAssets.reduce((sum, a) => sum + getAssetQty(a), 0),
    [selectedTransferAssets]
  );

  // Phân trang (mặc định 50, tối đa 50 tài sản/trang)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const goToPage = (pageOrUpdater) => {
    setCurrentPage(pageOrUpdater);
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  };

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

  const paginatedTransferableAssets = useMemo(
    () => (canBulkTransfer ? paginatedAssets.filter(isAssetActiveInCatalog) : []),
    [paginatedAssets, canBulkTransfer]
  );
  const allPageSelected =
    paginatedTransferableAssets.length > 0 &&
    paginatedTransferableAssets.every(a => selectedTransferIds.has(a.id));

  const handleToggleSelectAsset = (assetId) => {
    setSelectedTransferIds(prev => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  const handleToggleSelectPage = () => {
    if (paginatedTransferableAssets.length === 0) return;
    setSelectedTransferIds(prev => {
      const next = new Set(prev);
      if (allPageSelected) {
        paginatedTransferableAssets.forEach(a => next.delete(a.id));
      } else {
        paginatedTransferableAssets.forEach(a => next.add(a.id));
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedTransferIds(new Set(transferableFilteredAssets.map(a => a.id)));
  };

  const handleClearSelectedTransfer = () => {
    setSelectedTransferIds(new Set());
  };

  const handleOpenBulkTransfer = () => {
    if (!canBulkTransfer) return;
    if (selectedTransferAssets.length > 0) {
      setBulkTransferAssets(selectedTransferAssets);
      setIsBulkTransferOpen(true);
      return;
    }
    if (transferableFilteredAssets.length === 0) return;
    if (!hasActiveFilters && transferableFilteredAssets.length > 200) {
      const ok = window.confirm(
        `Bạn chưa bật bộ lọc nên đang chọn toàn bộ ${transferableFilteredAssets.length} tài sản hoạt động.\n\nBạn có muốn tiếp tục đưa toàn bộ vào phiếu điều chuyển không?`
      );
      if (!ok) return;
    }
    setBulkTransferAssets(transferableFilteredAssets);
    setIsBulkTransferOpen(true);
  };

  const handleOpenReassignDept = () => {
    if (!permissions?.isSuperAdmin) return;
    if (selectedTransferAssets.length > 0) {
      setReassignDeptAssets(selectedTransferAssets);
      setIsReassignDeptOpen(true);
      return;
    }
    if (transferableFilteredAssets.length === 0) return;
    if (!hasActiveFilters && transferableFilteredAssets.length > 200) {
      const ok = window.confirm(
        `Bạn chưa bật bộ lọc nên đang chọn toàn bộ ${transferableFilteredAssets.length} tài sản hoạt động.\n\nBạn có muốn tiếp tục đổi đơn vị quản lý cho toàn bộ danh sách này không?`
      );
      if (!ok) return;
    }
    setReassignDeptAssets(transferableFilteredAssets);
    setIsReassignDeptOpen(true);
  };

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

  const activeAdvancedFilterCount = [
    selectedMovement !== 'ALL',
    selectedType !== 'ALL',
    selectedCondition !== 'ALL',
    selectedStatus !== 'ALL',
    selectedYear !== 'ALL',
    selectedPriceRange !== 'ALL',
    quickFilter !== 'ALL'
  ].filter(Boolean).length;

  const priceRangeLabels = {
    under5m: 'Dưới 5 triệu',
    '5to20m': '5 - 20 triệu',
    '20to50m': '20 - 50 triệu',
    over50m: 'Trên 50 triệu'
  };

  const movementLabels = {
    HAS_MOVEMENT: `Có biến động (${activeLedgerYear})`,
    TRANSFER: 'Điều chuyển (Đến / Đi)',
    TRANSFER_IN: 'Mới nhận điều chuyển',
    INCREASE: 'Tăng mới / Bổ sung SL',
    DECREASE: 'Giảm / Thu hồi / Thanh lý',
    EDIT: 'Chỉnh sửa thông tin',
    NO_MOVEMENT: 'Không biến động'
  };

  const activeFilterChips = [
    quickFilter !== 'ALL' && {
      key: 'quickFilter',
      label: 'Nhanh',
      value: quickFilterChips.find(c => c.id === quickFilter)?.label || quickFilter,
      onClear: () => setQuickFilter('ALL')
    },
    selectedCampus !== 'ALL' && selectedLocation === 'ALL' && {
      key: 'campus',
      label: 'Cơ sở',
      value: selectedCampus,
      onClear: () => updateSharedFilter({ campus: 'ALL', slipScope: '' })
    },
    selectedMovement !== 'ALL' && {
      key: 'movement',
      label: 'Biến động',
      value: movementLabels[selectedMovement] || selectedMovement,
      onClear: () => setSelectedMovement('ALL')
    },
    selectedType !== 'ALL' && {
      key: 'type',
      label: 'Loại',
      value: selectedType,
      onClear: () => setSelectedType('ALL')
    },
    selectedCondition !== 'ALL' && {
      key: 'condition',
      label: 'Tình trạng',
      value: selectedCondition,
      onClear: () => setSelectedCondition('ALL')
    },
    selectedStatus !== 'ALL' && {
      key: 'status',
      label: 'Trạng thái',
      value: selectedStatus,
      onClear: () => setSelectedStatus('ALL')
    },
    selectedYear !== 'ALL' && {
      key: 'year',
      label: 'Năm nhập',
      value: `Năm ${selectedYear}`,
      onClear: () => setSelectedYear('ALL')
    },
    selectedPriceRange !== 'ALL' && {
      key: 'price',
      label: 'Mức giá',
      value: priceRangeLabels[selectedPriceRange] || selectedPriceRange,
      onClear: () => setSelectedPriceRange('ALL')
    }
  ].filter(Boolean);

  return (
    <div className="page-body">
      <div className="sticky-page-controls">
        {/* Header */}
        <div className="page-header">
        <div>
          <h2 className="page-title">
            <Boxes size={24} color="var(--muji-crimson)" strokeWidth={2.1} />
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
            style={{ borderColor: '#d7cfbe', background: 'var(--bg-elevated)', color: 'var(--text-main)', fontWeight: 700 }}
            title="Xem Biên bản kiểm kê Mẫu C53-HD của Phòng/Khoa (tự động đồng bộ theo mọi biến động)"
          >
            <ClipboardCheck size={16} color="var(--muji-crimson)" />
            Biên bản C53-HD
          </button>
          {permissions?.canExportExcel && (
            <button className="btn btn-secondary" onClick={handleExportExcel}>
              <FileSpreadsheet size={16} color="var(--success)" />
              Xuất Excel ({filteredAssets.length} mã)
            </button>
          )}
          {permissions?.isSuperAdmin && transferableFilteredAssets.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleOpenReassignDept}
              style={{
                borderColor: '#6ee7b7',
                background: '#ecfdf5',
                color: '#065f46',
                fontWeight: 700
              }}
              title={
                selectedTransferAssets.length > 0
                  ? `Đổi đơn vị quản lý cho ${selectedTransferAssets.length} tài sản đã tích chọn (giữ nguyên vị trí)`
                  : `Đổi đơn vị quản lý cho ${transferableFilteredAssets.length} tài sản đang khớp bộ lọc (giữ nguyên vị trí)`
              }
            >
              <Building size={16} />
              {selectedTransferAssets.length > 0
                ? `Đổi đơn vị QL (${selectedTransferAssets.length})`
                : `Đổi đơn vị QL (${transferableFilteredAssets.length})`}
            </button>
          )}
          {canBulkTransfer && transferableFilteredAssets.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleOpenBulkTransfer}
              style={{
                borderColor: selectedTransferAssets.length > 0 ? 'var(--muji-crimson)' : '#d7cfbe',
                background: selectedTransferAssets.length > 0 ? 'var(--muji-crimson)' : 'var(--bg-elevated)',
                color: selectedTransferAssets.length > 0 ? '#ffffff' : 'var(--text-main)',
                fontWeight: 700
              }}
              title={
                selectedTransferAssets.length > 0
                  ? `Điều chuyển ${selectedTransferAssets.length} tài sản đã tích chọn`
                  : `Điều chuyển hàng loạt ${transferableFilteredAssets.length} tài sản đang khớp bộ lọc`
              }
            >
              <ArrowLeftRight size={16} />
              {selectedTransferAssets.length > 0
                ? `Điều chuyển đã chọn (${selectedTransferAssets.length})`
                : `Điều chuyển theo bộ lọc (${transferableFilteredAssets.length})`}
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

      {/* Airbnb-Inspired Floating Search Pill + Horizontal Category Strip */}
      {!isFiltersCollapsed && (
      <div style={{ marginBottom: 4 }}>
        {/* 1. Airbnb 3-Segment Floating Search Pill + Filters Button */}
        <div className="airbnb-search-row">
          <div className="airbnb-search-pill">
            {/* Segment 1: Smart Keyword Search */}
            <div className="airbnb-pill-segment seg-keyword">
              <span className="airbnb-pill-label">Tìm kiếm</span>
              <input
                ref={searchInputRef}
                type="text"
                className="airbnb-pill-input"
                style={{ paddingRight: searchTerm ? 24 : 0 }}
                placeholder="Tên tài sản, mã TS, nhãn hiệu, người dùng..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  className="airbnb-pill-clear"
                  onClick={() => setSearchTerm('')}
                  title="Xóa từ khóa tìm kiếm"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="airbnb-pill-divider" />

            {/* Segment 2: Department (Đơn vị / Phòng) */}
            <div className="airbnb-pill-segment seg-dept">
              <span className="airbnb-pill-label">Đơn vị / Phòng</span>
              {(() => {
                const matchedDeptObj = selectedDept !== 'ALL' ? findMatchingDepartment(selectedDept, sortedDepartments, assets) : null;
                const deptSelectValue = !permissions?.isSuperAdmin
                  ? (currentUser?.departmentName || currentUser?.department || 'ALL')
                  : (matchedDeptObj?.name || selectedDept);
                const hasDeptOption =
                  deptSelectValue === 'ALL' ||
                  sortedDepartments.some(d => d.name === deptSelectValue);

                return (
                  <select
                    className="airbnb-pill-select"
                    value={deptSelectValue}
                    onChange={(e) => handleDeptFilterChange(e.target.value)}
                    disabled={!permissions?.isSuperAdmin}
                    title={!permissions?.isSuperAdmin ? `Phạm vi cố định theo đơn vị: ${currentUser?.departmentName || currentUser?.department}` : 'Lọc tài sản theo Phòng/Khoa'}
                  >
                    <option value="ALL">Tất cả Phòng / Khoa</option>
                    {!hasDeptOption && deptSelectValue && (
                      <option value={deptSelectValue}>{deptSelectValue}</option>
                    )}
                    {sortedDepartments.map(d => (
                      <option key={d.id} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                );
              })()}
            </div>

            <div className="airbnb-pill-divider" />

            {/* Segment 3: Location (Vị trí / Kho) */}
            <div className="airbnb-pill-segment seg-location">
              <span className="airbnb-pill-label">Vị trí / Khu vực</span>
              {(() => {
                const normLocValue =
                  selectedLocation === 'ALL' ||
                  selectedLocation === 'UNASSIGNED' ||
                  selectedLocation === 'WAREHOUSE' ||
                  selectedLocation === 'WAREHOUSE_UNASSIGNED'
                    ? selectedLocation
                    : normalizeLocationPath(selectedLocation);
                const hasExactRoomOption =
                  normLocValue === 'ALL' ||
                  normLocValue === 'UNASSIGNED' ||
                  availableRoomOptions.some(r => r.value === normLocValue) ||
                  availableCampusGroups.some(g => g.hasSubRooms && g.campusValue === normLocValue);

                return (
                  <select
                    className="airbnb-pill-select"
                    value={normLocValue}
                    onChange={(e) => handleLocationFilterChange(e.target.value)}
                    title="Lọc theo phòng thuộc đơn vị đang chọn (chia theo Cơ sở)"
                  >
                    <option value="ALL">Mọi vị trí / phòng</option>
                    {!hasExactRoomOption && normLocValue && (
                      <option value={normLocValue}>
                        Khu vực: {normLocValue === 'WAREHOUSE' || normLocValue === 'WAREHOUSE_UNASSIGNED' ? 'Kho' : selectedLocation}
                      </option>
                    )}
                    {availableCampusGroups.map(group => (
                      <optgroup
                        key={group.key}
                        label={group.isWarehouseGroup ? '📦 KHO QUẢN LÝ' : `📍 ${group.campus.toUpperCase()}`}
                      >
                        {!group.isWarehouseGroup && group.hasSubRooms && (
                          <option value={group.campusValue}>
                            📍 Tất cả vị trí tại {group.campus} ({group.totalCount})
                          </option>
                        )}
                        {group.items.map(room => (
                          <option key={room.value} value={room.value} title={room.fullPath}>
                            {room.isKhoOption ? `📦 ${room.displayLabel}` : room.displayLabel} ({room.count})
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {unassignedRoomCount > 0 && (
                      <option value="UNASSIGNED">Chưa phân bổ ({unassignedRoomCount})</option>
                    )}
                  </select>
                );
              })()}
            </div>

            {/* Airbnb Search Circle Action Button */}
            <button
              type="button"
              className="airbnb-search-cta"
              onClick={() => {
                if (searchTerm) {
                  tableContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                } else {
                  searchInputRef.current?.focus();
                }
              }}
              title="Tìm kiếm tài sản"
              aria-label="Tìm kiếm tài sản"
            >
              <Search size={18} strokeWidth={2.4} />
            </button>
          </div>

          {/* Airbnb "Bộ lọc" Pill Button */}
          <button
            type="button"
            className={`airbnb-filter-trigger-btn ${activeAdvancedFilterCount > 0 ? 'has-filters' : ''}`}
            onClick={() => setIsFilterModalOpen(true)}
            title="Mở bộ lọc chi tiết (Biến động, Loại, Tình trạng, Trạng thái, Giá, Năm nhập)"
          >
            <SlidersHorizontal size={16} />
            <span>Bộ lọc</span>
            {activeAdvancedFilterCount > 0 && (
              <span className="airbnb-filter-count-badge">{activeAdvancedFilterCount}</span>
            )}
          </button>
        </div>

        {/* 2. Airbnb Horizontal Category Icon Strip */}
        <div className="airbnb-category-bar">
          <div className="airbnb-category-scroll">
            {[
              { id: 'ALL', label: 'Tất cả tài sản', count: categoryCounts.ALL, Icon: Boxes },
              { id: 'Công cụ dụng cụ', label: 'Công cụ dụng cụ', count: categoryCounts['Công cụ dụng cụ'], Icon: Wrench },
              { id: 'Tài sản hay điều chuyển', label: 'Hay điều chuyển', count: categoryCounts['Tài sản hay điều chuyển'], Icon: ArrowLeftRight },
              { id: 'Tài sản cá nhân', label: 'Tài sản cá nhân', count: categoryCounts['Tài sản cá nhân'], Icon: User },
              { id: 'UNCLASSIFIED', label: UNCLASSIFIED_CATEGORY_LABEL, count: categoryCounts.UNCLASSIFIED, Icon: Tag }
            ].map(tab => {
              const isActive = quickFilter !== 'inStock' && selectedCategory === tab.id;
              const TabIcon = tab.Icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`airbnb-cat-item ${isActive ? 'active' : ''}`}
                  onClick={() => updateSharedFilter({
                    category: tab.id,
                    ...(quickFilter === 'inStock' ? { quickFilter: 'ALL' } : {})
                  })}
                >
                  <span className="airbnb-cat-top-row">
                    <TabIcon size={17} strokeWidth={isActive ? 2.2 : 1.75} />
                    <span className="airbnb-cat-count">{tab.count}</span>
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              className={`airbnb-cat-item ${quickFilter === 'inStock' ? 'active' : ''}`}
              onClick={() => {
                if (quickFilter === 'inStock') {
                  setQuickFilter('ALL');
                } else {
                  updateSharedFilter({
                    quickFilter: 'inStock',
                    dept: 'ALL',
                    location: 'ALL',
                    campus: 'ALL',
                    category: 'ALL',
                    status: 'ALL'
                  });
                }
              }}
              title="Xem tài sản Trong kho / Đã thu hồi về kho (tách riêng, không gộp vào P.QTTB)"
            >
              <span className="airbnb-cat-top-row">
                <Package size={17} strokeWidth={quickFilter === 'inStock' ? 2.2 : 1.75} />
                <span className="airbnb-cat-count">{inStockScopedCount}</span>
              </span>
              <span>Trong kho</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, paddingBottom: 8 }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              <strong style={{ color: 'var(--text-main)' }}>{filteredAssets.length}</strong>/{assets.length} mã
              {' '}•{' '}
              <strong style={{ color: 'var(--success)' }}>{formatVND(totalFilteredValue)}</strong>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  border: '1px solid rgba(166, 38, 38, 0.2)',
                  background: 'var(--danger-bg)',
                  color: 'var(--danger)',
                  borderRadius: '999px',
                  padding: '4px 10px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
                title="Xóa tất cả bộ lọc"
              >
                <RotateCcw size={11} />
                Xóa lọc
              </button>
            )}
          </div>
        </div>

        {/* 3. Active Removable Filter Chips + Pagination Meta */}
        <div className="airbnb-results-strip">
          <div className="airbnb-active-chips">
            {activeFilterChips.length === 0 ? (
              <span style={{ fontSize: '0.77rem', color: 'var(--text-muted)' }}>
                Hiển thị <strong>{totalFilteredQuantity}</strong> hiện vật
                {filteredAssets.length > 0 && ` • Trang ${validCurrentPage}/${totalPages} (${pageSize} mã/trang)`}
              </span>
            ) : (
              activeFilterChips.map(chip => (
                <span key={chip.key} className="airbnb-chip">
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{chip.label}:</span>
                  <span>{chip.value}</span>
                  <button type="button" onClick={chip.onClear} title={`Bỏ lọc ${chip.label}`}>
                    <X size={10} />
                  </button>
                </span>
              ))
            )}
          </div>

          {activeFilterChips.length > 0 && (
            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              <strong>{totalFilteredQuantity}</strong> hiện vật • Trang {validCurrentPage}/{totalPages}
            </span>
          )}
        </div>
      </div>
      )}

      {/* Thanh thao tác chọn hàng loạt để điều chuyển */}
      {canBulkTransfer && selectedTransferAssets.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '10px 16px',
            marginTop: 10,
            borderRadius: 10,
            background: '#eff6ff',
            border: '1px solid #93c5fd'
          }}
        >
          <div style={{ fontSize: '0.85rem', color: '#1e3a8a', fontWeight: 600 }}>
            Đã chọn <strong>{selectedTransferAssets.length}</strong> mã tài sản (Tổng <strong>{selectedTransferTotalQty}</strong> hiện vật)
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {selectedTransferAssets.length < transferableFilteredAssets.length && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleSelectAllFiltered}
                style={{ fontWeight: 600 }}
              >
                Chọn tất cả {transferableFilteredAssets.length} mã đang lọc
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleClearSelectedTransfer}
            >
              Bỏ chọn
            </button>
            {permissions?.isSuperAdmin && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleOpenReassignDept}
                style={{
                  borderColor: '#6ee7b7',
                  background: '#ecfdf5',
                  color: '#065f46',
                  fontWeight: 700
                }}
              >
                <Building size={14} />
                Đổi đơn vị quản lý ({selectedTransferAssets.length})
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleOpenBulkTransfer}
            >
              <ArrowLeftRight size={14} />
              Điều chuyển hàng loạt ({selectedTransferAssets.length})
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        className="sticky-collapse-pill no-print"
        onClick={() => setIsFiltersCollapsed(prev => !prev)}
        title={isFiltersCollapsed ? 'Mở rộng thanh bộ lọc' : 'Thu gọn thanh bộ lọc để xem nhiều dòng hơn'}
      >
        {isFiltersCollapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        <span>{isFiltersCollapsed ? `Mở bộ lọc (${filteredAssets.length} mã)` : 'Thu gọn bộ lọc'}</span>
      </button>
      </div>

      {/* Asset Table */}
      <div ref={tableContainerRef} className="table-container">
        <table className="table">
          <thead>
            <tr>
              {canBulkTransfer && (
                <th style={{ width: '38px', textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={handleToggleSelectPage}
                    disabled={paginatedTransferableAssets.length === 0}
                    title={allPageSelected ? 'Bỏ chọn toàn bộ trang này' : 'Chọn tất cả tài sản hợp lệ trên trang này'}
                    style={{ width: 15, height: 15, cursor: 'pointer' }}
                  />
                </th>
              )}
              <th style={{ width: '40px', textAlign: 'center' }}>STT</th>
              <th>Mã tài sản</th>
              <th
                onClick={() => setNameSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'))}
                style={{ cursor: 'pointer', userSelect: 'none' }}
                title={nameSortOrder === 'asc' ? 'Đang sắp xếp A → Z (Nhấn để đổi Z → A)' : 'Đang sắp xếp Z → A (Nhấn để đổi A → Z)'}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span>Tên tài sản &amp; Loại TS</span>
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    padding: '1px 6px',
                    borderRadius: 6,
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    border: '1px solid #bfdbfe'
                  }}>
                    {nameSortOrder === 'asc' ? <ArrowUpAZ size={13} /> : <ArrowDownZA size={13} />}
                    {nameSortOrder === 'asc' ? 'A-Z' : 'Z-A'}
                  </span>
                </span>
              </th>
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
                <td colSpan={canBulkTransfer ? 13 : 12} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                  {assets.length === 0
                    ? 'Chưa có tài sản nào. Hãy nhập tài sản mới để bắt đầu.'
                    : 'Không tìm thấy tài sản nào phù hợp với điều kiện tìm kiếm hiện tại.'}
                </td>
              </tr>
            ) : (
              paginatedAssets.map((asset, index) => {
                const displayYear = asset.importYear || asset.purchaseYear || (asset.purchaseDate ? String(asset.purchaseDate).slice(0, 4) : '---');
                const isTransferable = isAssetActiveInCatalog(asset);
                const isChecked = selectedTransferIds.has(asset.id);

                return (
                  <tr
                    key={asset.id}
                    className={highlightedAssetIds?.includes(asset.id) ? 'row-flash-highlight' : ''}
                    style={isChecked ? { background: '#eff6ff' } : undefined}
                  >
                    {canBulkTransfer && (
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!isTransferable}
                          onChange={() => handleToggleSelectAsset(asset.id)}
                          title={isTransferable ? 'Chọn tài sản để điều chuyển hàng loạt' : 'Tài sản đã thanh lý / thu hồi không thể điều chuyển'}
                          style={{ width: 15, height: 15, cursor: isTransferable ? 'pointer' : 'not-allowed' }}
                        />
                      </td>
                    )}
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
                onClick={() => goToPage(1)}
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
                onClick={() => goToPage(p => Math.max(1, p - 1))}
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
                    onClick={() => goToPage(p)}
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
                onClick={() => goToPage(p => Math.min(totalPages, p + 1))}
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
                onClick={() => goToPage(totalPages)}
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

      {/* Bulk Transfer Modal */}
      {canBulkTransfer && (
        <TransferCreateModal
          isOpen={isBulkTransferOpen}
          onClose={() => setIsBulkTransferOpen(false)}
          initialAssets={bulkTransferAssets}
          modalTitle={`Điều Chuyển Hàng Loạt (${bulkTransferAssets.length} tài sản)`}
          onSubmitted={() => {
            setSelectedTransferIds(new Set());
            setBulkTransferAssets([]);
          }}
        />
      )}

      {/* Bulk Reassign Managing Department Modal */}
      {permissions?.isSuperAdmin && (
        <ReassignDepartmentModal
          isOpen={isReassignDeptOpen}
          onClose={() => setIsReassignDeptOpen(false)}
          targetAssets={reassignDeptAssets}
          scopeLabel={
            selectedLocation !== 'ALL'
              ? selectedLocation
              : (selectedDept !== 'ALL' ? `Đơn vị: ${selectedDept}` : `${reassignDeptAssets.length} tài sản đang lọc`)
          }
          modalTitle={`Đổi Đơn Vị Quản Lý (${reassignDeptAssets.length} tài sản)`}
          onCompleted={() => {
            setSelectedTransferIds(new Set());
            setReassignDeptAssets([]);
          }}
        />
      )}

      {/* Airbnb-Style Comprehensive Filter Modal */}
      <Modal
        isOpen={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <SlidersHorizontal size={18} color="var(--muji-crimson)" />
            <span>Bộ lọc tài sản</span>
          </span>
        }
        footer={
          <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <button
              type="button"
              onClick={resetAllFilters}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-main)',
                fontWeight: 700,
                fontSize: '0.86rem',
                textDecoration: 'underline',
                cursor: 'pointer',
                padding: '6px 4px'
              }}
            >
              Xóa tất cả bộ lọc
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setIsFilterModalOpen(false)}
            >
              Hiển thị {filteredAssets.length} tài sản
            </button>
          </div>
        }
      >
        {/* 1. Lọc nhanh nổi bật */}
        <div className="airbnb-modal-section">
          <div className="airbnb-modal-section-title">Lọc nhanh nổi bật</div>
          <div className="airbnb-modal-section-sub">Chọn nhanh nhóm trạng thái tài sản thường tra cứu</div>
          <div className="airbnb-choice-pills">
            {quickFilterChips.map(chip => (
              <button
                key={chip.id}
                type="button"
                className={`airbnb-choice-pill ${quickFilter === chip.id ? 'selected' : ''}`}
                onClick={() => setQuickFilter(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Khoảng giá tài sản */}
        <div className="airbnb-modal-section">
          <div className="airbnb-modal-section-title">Khoảng nguyên giá</div>
          <div className="airbnb-modal-section-sub">Phân loại theo đơn giá mỗi thiết bị</div>
          <div className="airbnb-price-grid">
            {[
              { id: 'ALL', title: 'Tất cả', sub: 'Mọi mức giá' },
              { id: 'under5m', title: 'Dưới 5 triệu', sub: 'Công cụ / Thiết bị nhỏ' },
              { id: '5to20m', title: '5 – 20 triệu', sub: 'Thiết bị văn phòng' },
              { id: '20to50m', title: '20 – 50 triệu', sub: 'Tài sản cố định' },
              { id: 'over50m', title: 'Trên 50 triệu', sub: 'Thiết bị chuyên sâu' }
            ].map(tier => (
              <button
                key={tier.id}
                type="button"
                className={`airbnb-price-card ${selectedPriceRange === tier.id ? 'selected' : ''}`}
                onClick={() => setSelectedPriceRange(tier.id)}
              >
                <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>{tier.title}</span>
                <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>{tier.sub}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 3. Tình trạng & Trạng thái */}
        <div className="airbnb-modal-section">
          <div className="airbnb-modal-section-title">Tình trạng thiết bị</div>
          <div className="airbnb-modal-section-sub">Đánh giá chất lượng vật lý hiện tại</div>
          <div className="airbnb-choice-pills" style={{ marginBottom: 16 }}>
            <button
              type="button"
              className={`airbnb-choice-pill ${selectedCondition === 'ALL' ? 'selected' : ''}`}
              onClick={() => setSelectedCondition('ALL')}
            >
              Tất cả
            </button>
            {availableConditions.map(c => (
              <button
                key={c}
                type="button"
                className={`airbnb-choice-pill ${selectedCondition === c ? 'selected' : ''}`}
                onClick={() => setSelectedCondition(c)}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="airbnb-modal-section-title">Trạng thái sử dụng</div>
          <div className="airbnb-modal-section-sub">Hiện trạng vận hành hoặc lưu kho</div>
          <div className="airbnb-choice-pills">
            <button
              type="button"
              className={`airbnb-choice-pill ${selectedStatus === 'ALL' ? 'selected' : ''}`}
              onClick={() => setSelectedStatus('ALL')}
            >
              Tất cả
            </button>
            {availableStatuses.map(s => (
              <button
                key={s}
                type="button"
                className={`airbnb-choice-pill ${selectedStatus === s ? 'selected' : ''}`}
                onClick={() => setSelectedStatus(s)}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* 4. Biến động, Loại & Năm nhập */}
        <div className="airbnb-modal-section">
          <div className="airbnb-modal-section-title">Chi tiết sổ sách & Phân loại</div>
          <div className="airbnb-modal-section-sub">Lọc sâu theo biến động năm {activeLedgerYear}, loại tài sản và năm nhập</div>
          <div className="form-grid-3">
            <div>
              <label className="form-label">Biến động ({activeLedgerYear})</label>
              <select
                className="form-select"
                value={selectedMovement}
                onChange={(e) => setSelectedMovement(e.target.value)}
              >
                <option value="ALL">Tất cả</option>
                <option value="HAS_MOVEMENT">Có biến động ({activeLedgerYear})</option>
                <option value="TRANSFER">Điều chuyển (Đến / Đi)</option>
                <option value="TRANSFER_IN">Mới nhận điều chuyển</option>
                <option value="INCREASE">Tăng mới / Bổ sung SL</option>
                <option value="DECREASE">Giảm / Thu hồi / Thanh lý</option>
                <option value="EDIT">Chỉnh sửa thông tin</option>
                <option value="NO_MOVEMENT">Không có biến động</option>
              </select>
            </div>
            <div>
              <label className="form-label">Loại tài sản</label>
              <select
                className="form-select"
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
              >
                <option value="ALL">Tất cả loại</option>
                {availableTypes.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label">Năm nhập</label>
              <select
                className="form-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
              >
                <option value="ALL">Tất cả năm</option>
                {availableYears.map(yr => (
                  <option key={yr} value={yr}>Năm {yr}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
