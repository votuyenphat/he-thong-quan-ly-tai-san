// src/pages/InventorySlipGenerator.jsx
// Trang Tạo Phiếu Kiểm Kê Tự Động: Chọn "Vị trí cơ sở - Phòng/Khoa" & "Năm kiểm kê", kèm Mã QR bên phải phiếu

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import SharedFilterBar from '../components/common/SharedFilterBar';
import { generateAssetCardImageDataUrl } from '../utils/assetCardImage';
import { exportToExcel } from '../utils/exportExcel';
import { cleanText, canonicalStatus, removeVietnameseDiacritics } from '../utils/normalize';
import { normalizeLocationPath, parseLocationParts } from '../utils/locationTreeHelper';
import {
  hasActiveSharedAssetFilters,
  matchesSharedAssetFilter,
  findMatchingDepartment,
  groupRoomsByCampus
} from '../utils/sharedFilterHelper';
import {
  SCHOOL_HEADER_TITLE,
  SLIP_SUBTITLE,
  SLIPS_PER_A4_PAGE,
  PREVIEW_SLIP_WIDTH_PX,
  PREVIEW_SLIP_HEIGHT_PX,
  PREVIEW_SLIP_GAP_PX,
  DEFAULT_SLIP_EXCLUSION_CONFIG,
  loadSlipExclusionConfig,
  saveSlipExclusionConfig,
  evaluateSlipExclusion,
  applyAssetsSlipExclusion,
  areSlipExclusionConfigsEqual,
  getSlipAssetKey,
  filterAndSortAssetsByScope,
  formatFixedBoxAssetName,
  formatSlipDepartmentLocationLine,
  extractCampusFromLocation,
  formatShortLocation,
  getDefaultInventoryYear,
  buildCampusDepartmentOptions,
  parseScopeSelection,
  generateInventorySlips,
  chunkSlipsIntoRows,
  printInventorySlips,
  exportSlipsToExcel,
  exportSlipsToWord,
  exportSlipsToPdf,
  buildExcludedAssetsRows,
  printExcludedAssetsList,
  exportExcludedAssetsToWord,
  exportExcludedAssetsToPdf
} from '../utils/inventorySlipHelper';
import {
  Tags,
  Printer,
  Download,
  FileSpreadsheet,
  FileText,
  Building2,
  Calendar,
  Sparkles,
  Boxes,
  CopyCheck,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Eye,
  QrCode,
  Shield,
  Filter,
  Plus,
  X,
  RotateCcw,
  Search,
  Save,
  CheckCircle2,
  ChevronUp,
  ChevronDown
} from 'lucide-react';

export default function InventorySlipGenerator() {
  const {
    assets = [],
    departments = [],
    inventorySessions = [],
    c53Config,
    sharedFilters,
    updateSharedFilter,
    movementFlagsByAssetId
  } = useAssets();
  const { currentUser, permissions } = useAuth();

  // Tài sản sau khi áp dụng các bộ lọc thuộc tính đồng bộ (từ khóa, phân loại, tình trạng, trạng thái, năm nhập, mức giá, biến động...)
  const attributeFilteredAssets = useMemo(() => {
    return (assets || []).filter(a =>
      matchesSharedAssetFilter(a, sharedFilters, {
        skipDept: true,
        skipLocation: true,
        skipCatalogCheck: true,
        departments,
        movementFlagsByAssetId
      })
    );
  }, [assets, sharedFilters, departments, movementFlagsByAssetId]);

  // Bộ lọc tự động loại trừ các tài sản không in tem (bản đã lưu + bản đang chọn chỉnh sửa trước khi bấm Lưu lại)
  const [exclusionConfig, setExclusionConfig] = useState(() => loadSlipExclusionConfig());
  const [draftExclusionConfig, setDraftExclusionConfig] = useState(() => loadSlipExclusionConfig());
  const [showExclusionPanel, setShowExclusionPanel] = useState(false);
  const [exclusionPanelTab, setExclusionPanelTab] = useState('all'); // 'all' | 'excluded' | 'included'
  const [customKeywordInput, setCustomKeywordInput] = useState('');
  const [assetFilterSearch, setAssetFilterSearch] = useState('');
  const [lastSavedMessage, setLastSavedMessage] = useState('');
  const [isControlsCollapsed, setIsControlsCollapsed] = useState(false);

  const hasUnsavedFilterChanges = useMemo(
    () => !areSlipExclusionConfigsEqual(draftExclusionConfig, exclusionConfig),
    [draftExclusionConfig, exclusionConfig]
  );

  const isCustomOrModifiedDefault = useMemo(
    () => !areSlipExclusionConfigsEqual(draftExclusionConfig, DEFAULT_SLIP_EXCLUSION_CONFIG),
    [draftExclusionConfig]
  );

  const handleToggleExclusionPanel = () => {
    setShowExclusionPanel(prev => {
      const nextOpen = !prev;
      if (nextOpen) {
        setDraftExclusionConfig(exclusionConfig);
        setExclusionPanelTab('all');
        setLastSavedMessage('');
      }
      return nextOpen;
    });
  };

  const handleAddCustomKeyword = (e) => {
    e.preventDefault();
    const kw = cleanText(customKeywordInput);
    if (!kw) return;
    setDraftExclusionConfig(prev => {
      const exists = (prev.customKeywords || []).some(k => cleanText(k).toLowerCase() === kw.toLowerCase());
      if (exists) return prev;
      return { ...prev, customKeywords: [...(prev.customKeywords || []), kw] };
    });
    setLastSavedMessage('');
    setCustomKeywordInput('');
  };

  const handleRemoveCustomKeyword = (kwToRemove) => {
    setDraftExclusionConfig(prev => ({
      ...prev,
      customKeywords: (prev.customKeywords || []).filter(k => k !== kwToRemove)
    }));
    setLastSavedMessage('');
  };

  const handleToggleAssetExclusion = (asset, shouldExclude) => {
    if (!asset) return;
    setDraftExclusionConfig(prev => applyAssetsSlipExclusion(prev, [asset], shouldExclude));
    setLastSavedMessage('');
  };

  const handleBulkExcludeVisible = (assetsList, shouldExclude) => {
    if (!assetsList || assetsList.length === 0) return;
    setDraftExclusionConfig(prev => applyAssetsSlipExclusion(prev, assetsList, shouldExclude));
    setLastSavedMessage('');
  };

  const handleResetExclusionConfig = () => {
    setDraftExclusionConfig({ ...DEFAULT_SLIP_EXCLUSION_CONFIG });
    setLastSavedMessage('');
  };

  const handleDiscardFilterChanges = () => {
    setDraftExclusionConfig(exclusionConfig);
    setLastSavedMessage('');
  };

  const handleSaveExclusionConfig = () => {
    saveSlipExclusionConfig(draftExclusionConfig);
    setExclusionConfig(draftExclusionConfig);
    setCurrentPage(1);
    const timeLabel = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    setLastSavedMessage(`Đã lưu cấu hình bộ lọc không in tem lúc ${timeLabel}.`);
  };

  // Tổng hợp danh sách lựa chọn "Vị trí cơ sở - Phòng/Khoa" từ dữ liệu hệ thống (tính số phiếu thực in sau lọc)
  const { options: allScopeOptions, campusGroups: allCampusGroups } = useMemo(() => {
    return buildCampusDepartmentOptions(attributeFilteredAssets, departments, exclusionConfig);
  }, [attributeFilteredAssets, departments, exclusionConfig]);

  // Nếu là tài khoản Quản lý phòng cụ thể -> chỉ hiển thị đúng phòng/ban được phân quyền (không bao giờ mở toàn trường)
  const { visibleOptions, visibleCampusGroups, allowAllSchool } = useMemo(() => {
    if (permissions?.isSuperAdmin) {
      return {
        visibleOptions: allScopeOptions,
        visibleCampusGroups: allCampusGroups,
        allowAllSchool: true
      };
    }

    const userDeptId = cleanText(currentUser?.departmentId).toLowerCase();
    const userDeptName = cleanText(currentUser?.departmentName || currentUser?.department).toLowerCase();

    if (!userDeptId && !userDeptName) {
      return {
        visibleOptions: [],
        visibleCampusGroups: [],
        allowAllSchool: false
      };
    }

    const filtered = allScopeOptions.filter(
      opt =>
        (userDeptId && cleanText(opt.deptId).toLowerCase() === userDeptId) ||
        (userDeptName && cleanText(opt.deptName).toLowerCase() === userDeptName)
    );

    if (filtered.length === 0) {
      return {
        visibleOptions: [],
        visibleCampusGroups: [],
        allowAllSchool: false
      };
    }

    const groupMap = new Map();
    filtered.forEach(opt => {
      if (!groupMap.has(opt.campus)) groupMap.set(opt.campus, []);
      groupMap.get(opt.campus).push(opt);
    });

    const groups = Array.from(groupMap.entries()).map(([campus, items]) => ({
      campus,
      totalSlips: items.reduce((s, i) => s + i.slipCount, 0),
      items
    }));

    return {
      visibleOptions: filtered,
      visibleCampusGroups: groups,
      allowAllSchool: false
    };
  }, [permissions?.isSuperAdmin, currentUser, allScopeOptions, allCampusGroups]);

  // Danh sách Năm kiểm kê để CHỌN (tự động mặc định năm kế tiếp: năm hiện tại + 1)
  const yearOptions = useMemo(() => {
    const baseYear = new Date().getFullYear();
    const set = new Set();
    for (let y = baseYear - 3; y <= baseYear + 5; y++) {
      set.add(y);
    }
    (inventorySessions || []).forEach(s => {
      if (s?.year && !isNaN(Number(s.year))) set.add(Number(s.year));
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [inventorySessions]);

  // Giá trị khởi tạo từ URL (nếu có), mặc định là năm kế tiếp (VD: 2026 -> kiểm cho năm 2027)
  const initialParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const qScope = params.get('scope') || params.get('dept') || '';
    const qYear = params.get('year');
    return {
      scope: cleanText(qScope),
      year: qYear && !isNaN(Number(qYear)) ? Number(qYear) : getDefaultInventoryYear()
    };
  }, []);

  const appliedUrlInitRef = useRef(false);
  useEffect(() => {
    if (appliedUrlInitRef.current) return;
    appliedUrlInitRef.current = true;
    if (initialParams.scope) {
      const parsed = parseScopeSelection(initialParams.scope);
      if (parsed.mode === 'ALL') {
        updateSharedFilter({ dept: 'ALL', campus: 'ALL', slipScope: 'ALL' });
      } else if (parsed.mode === 'CAMPUS') {
        updateSharedFilter({ dept: 'ALL', campus: parsed.campus, slipScope: initialParams.scope });
      } else if (parsed.mode === 'PAIR') {
        updateSharedFilter({ dept: parsed.deptName, campus: parsed.campus, slipScope: initialParams.scope });
      } else if (parsed.deptName && parsed.deptName !== 'ALL') {
        updateSharedFilter({ dept: parsed.deptName, slipScope: initialParams.scope });
      }
    }
  }, [initialParams.scope, updateSharedFilter]);

  const inventoryYear = Number(sharedFilters?.inventoryYear) || initialParams.year;
  const [viewMode, setViewMode] = useState('paged'); // 'paged' | 'all'
  const [currentPage, setCurrentPage] = useState(1);

  const goToPage = (pageOrUpdater) => {
    setCurrentPage(pageOrUpdater);
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  };

  const hasAnySharedAssetFilter = useMemo(
    () => hasActiveSharedAssetFilters(sharedFilters),
    [sharedFilters]
  );

  // Tự động xác định lựa chọn "Vị trí cơ sở - Phòng/Khoa" hiệu lực từ bộ lọc đồng bộ toàn hệ thống
  const selectedScope = useMemo(() => {
    const explicitScope = cleanText(sharedFilters?.slipScope);
    if (explicitScope) {
      if (explicitScope === 'ALL' && allowAllSchool) return 'ALL';
      if (explicitScope.startsWith('CAMPUS|||') && allowAllSchool) return explicitScope;
      if (explicitScope.startsWith('DEPT|||') && allowAllSchool) return explicitScope;

      const exact = visibleOptions.find(o => o.value === explicitScope);
      if (exact) return exact.value;
    }

    const sharedDept = cleanText(sharedFilters?.dept);
    if (sharedDept && sharedDept !== 'ALL') {
      const matchedDeptObj = findMatchingDepartment(sharedDept, departments, assets);
      const normDeptName = cleanText(matchedDeptObj?.name || sharedDept).toLowerCase();
      const normDeptId = cleanText(matchedDeptObj?.id || sharedDept).toLowerCase();

      const matchingOpts = visibleOptions.filter(
        o =>
          cleanText(o.deptName).toLowerCase() === normDeptName ||
          (normDeptId && cleanText(o.deptId).toLowerCase() === normDeptId)
      );

      if (matchingOpts.length > 0) {
        const sharedCampus = cleanText(sharedFilters?.campus);
        const locParts =
          sharedFilters?.location && sharedFilters.location !== 'ALL' && sharedFilters.location !== 'UNASSIGNED'
            ? parseLocationParts(sharedFilters.location)
            : [];
        const preferredCampus =
          sharedCampus && sharedCampus !== 'ALL'
            ? sharedCampus
            : (locParts[0] || '');

        if (preferredCampus) {
          const byCampus = matchingOpts.find(
            o => cleanText(o.campus).toLowerCase() === cleanText(preferredCampus).toLowerCase()
          );
          if (byCampus) return byCampus.value;
        }

        if (matchingOpts.length === 1 || !allowAllSchool) {
          return matchingOpts[0].value;
        }
        return `DEPT|||${matchingOpts[0].deptName}`;
      }

      if (allowAllSchool) {
        return `DEPT|||${matchedDeptObj?.name || sharedDept}`;
      }
    }

    const sharedCampus = cleanText(sharedFilters?.campus);
    if (sharedCampus && sharedCampus !== 'ALL' && allowAllSchool) {
      return `CAMPUS|||${sharedCampus}`;
    }

    if (hasAnySharedAssetFilter && allowAllSchool) {
      return 'ALL';
    }

    if (visibleOptions.length > 0) {
      // Mặc định chọn "Cơ sở chính - PHÒNG TỔ CHỨC HÀNH CHÍNH" (nếu có) hoặc đơn vị đầu tiên có tài sản
      const tchc = visibleOptions.find(
        o =>
          removeVietnameseDiacritics(o.campus).toLowerCase().includes('co so chinh') &&
          removeVietnameseDiacritics(o.deptName).toLowerCase().includes('to chuc hanh chinh')
      );
      const firstWithSlips = visibleOptions.find(o => o.slipCount > 0);
      const chosen = tchc || firstWithSlips || visibleOptions[0];
      return chosen ? chosen.value : '';
    }

    return '';
  }, [
    sharedFilters?.slipScope,
    sharedFilters?.dept,
    sharedFilters?.campus,
    sharedFilters?.location,
    hasAnySharedAssetFilter,
    visibleOptions,
    allowAllSchool,
    departments,
    assets
  ]);

  const parsedScope = useMemo(() => parseScopeSelection(selectedScope), [selectedScope]);

  const activeScopeOption = useMemo(() => {
    return visibleOptions.find(o => o.value === selectedScope) || null;
  }, [visibleOptions, selectedScope]);

  const handleScopeChange = (e) => {
    const val = e.target.value;
    const parsed = parseScopeSelection(val);
    if (parsed.mode === 'ALL') {
      updateSharedFilter({ dept: 'ALL', campus: 'ALL', location: 'ALL', slipScope: 'ALL' });
    } else if (parsed.mode === 'CAMPUS') {
      updateSharedFilter({ dept: 'ALL', campus: parsed.campus, location: 'ALL', slipScope: val });
    } else if (parsed.mode === 'PAIR') {
      updateSharedFilter({ dept: parsed.deptName, campus: parsed.campus, location: 'ALL', slipScope: val });
    } else {
      updateSharedFilter({ dept: parsed.deptName || 'ALL', campus: 'ALL', location: 'ALL', slipScope: val });
    }
    setCurrentPage(1);
  };

  const handleYearChange = (e) => {
    updateSharedFilter({ inventoryYear: Number(e.target.value) });
    setCurrentPage(1);
  };

  // Danh sách các vị trí phòng cụ thể thuộc (Cơ sở - Phòng/Khoa) đang chọn (để chọn lọc nhanh nếu cần)
  const scopeLocations = useMemo(() => {
    const normCampus = cleanText(parsedScope.campus).toLowerCase();
    const normDept = cleanText(parsedScope.deptName).toLowerCase();
    const locMap = new Map();

    attributeFilteredAssets.forEach(a => {
      if (!a) return;
      const st = canonicalStatus(a.status);
      if (st === 'Đã thanh lý' || st === 'Mất') return;

      if (normCampus && normCampus !== 'all') {
        if (extractCampusFromLocation(a.locationPath).toLowerCase() !== normCampus) return;
      }

      if (normDept && normDept !== 'all') {
        const matchName = cleanText(a.departmentName).toLowerCase() === normDept;
        const matchId = cleanText(a.departmentId).toLowerCase() === normDept;
        if (!matchName && !matchId) return;
      }

      const fullLoc = cleanText(a.locationPath);
      if (fullLoc) {
        const key = fullLoc.toLowerCase();
        if (!locMap.has(key)) {
          locMap.set(key, {
            fullPath: fullLoc,
            shortLabel: formatShortLocation(fullLoc),
            slipCount: 0
          });
        }
        const ex = evaluateSlipExclusion(a, exclusionConfig);
        if (!ex.excluded) {
          locMap.get(key).slipCount += Math.max(1, Math.round(Number(a.quantity) || 1));
        }
      }
    });

    return Array.from(locMap.values());
  }, [attributeFilteredAssets, parsedScope, exclusionConfig]);

  const scopeLocationCampusGroups = useMemo(() => {
    const rooms = scopeLocations.map(loc => {
      const parts = parseLocationParts(loc.fullPath);
      return {
        value: loc.fullPath,
        fullPath: loc.fullPath,
        leafName: parts[parts.length - 1] || loc.shortLabel || loc.fullPath,
        campusName: parts[0] || '',
        shortLabel: loc.shortLabel,
        count: loc.slipCount
      };
    });
    return groupRoomsByCampus(rooms);
  }, [scopeLocations]);

  // Giá trị Vị trí / Phòng hiệu lực được đồng bộ từ sharedFilters.location
  const selectedLocationPath = useMemo(() => {
    const sharedLoc = sharedFilters?.location || 'ALL';
    if (!sharedLoc || sharedLoc === 'ALL') return 'ALL';
    if (sharedLoc === 'UNASSIGNED' || sharedLoc === 'WAREHOUSE' || sharedLoc === 'WAREHOUSE_UNASSIGNED') {
      return sharedLoc;
    }
    const normShared = normalizeLocationPath(sharedLoc);
    const matched = scopeLocations.find(
      loc => normalizeLocationPath(loc.fullPath) === normShared
    );
    return matched ? matched.fullPath : normShared;
  }, [sharedFilters?.location, scopeLocations]);

  // Tự động sinh toàn bộ danh sách phiếu kiểm kê + mã QR bên phải (đã lọc bỏ các tài sản không in tem)
  const {
    slips,
    matchedAssets,
    excludedAssets,
    excludedSlipCount,
    totalRawAssets,
    timeText
  } = useMemo(() => {
    if (!selectedScope) {
      return {
        slips: [],
        matchedAssets: [],
        excludedAssets: [],
        excludedSlipCount: 0,
        totalRawAssets: 0,
        timeText: `00 giờ, ngày 01/01/${inventoryYear}`
      };
    }
    return generateInventorySlips({
      assets: attributeFilteredAssets,
      departments,
      selectedScope,
      inventoryYear,
      selectedLocationPath,
      exclusionConfig
    });
  }, [attributeFilteredAssets, departments, selectedScope, inventoryYear, selectedLocationPath, exclusionConfig]);

  // Toàn bộ tài sản của Cơ sở - Phòng/Khoa đang chọn để hiển thị đầy đủ trong Bộ lọc không in tem
  const panelDepartmentAssets = useMemo(() => {
    if (!selectedScope) return [];
    const { scopedAssets, sortAssets } = filterAndSortAssetsByScope({
      assets: attributeFilteredAssets,
      departments,
      selectedScope,
      selectedLocationPath: 'ALL'
    });
    return sortAssets(scopedAssets);
  }, [attributeFilteredAssets, departments, selectedScope]);

  const panelAssetEntries = useMemo(() => {
    return panelDepartmentAssets.map((asset, index) => {
      const qty = Math.max(1, Math.round(Number(asset.quantity) || 1));
      const draftEval = evaluateSlipExclusion(asset, draftExclusionConfig);
      const savedEval = evaluateSlipExclusion(asset, exclusionConfig);
      const isModified = draftEval.excluded !== savedEval.excluded;
      return {
        key: getSlipAssetKey(asset) || `${index}`,
        asset,
        qty,
        draftExcluded: draftEval.excluded,
        reason: draftEval.reason,
        isManualOverride: Boolean(draftEval.isManualOverride),
        isModified
      };
    });
  }, [panelDepartmentAssets, draftExclusionConfig, exclusionConfig]);

  const panelStats = useMemo(() => {
    let excludedCount = 0;
    let excludedSlips = 0;
    let includedCount = 0;
    let includedSlips = 0;
    let changedCount = 0;

    panelAssetEntries.forEach(item => {
      if (item.draftExcluded) {
        excludedCount += 1;
        excludedSlips += item.qty;
      } else {
        includedCount += 1;
        includedSlips += item.qty;
      }
      if (item.isModified) changedCount += 1;
    });

    return {
      totalCount: panelAssetEntries.length,
      totalSlips: excludedSlips + includedSlips,
      excludedCount,
      excludedSlips,
      includedCount,
      includedSlips,
      changedCount
    };
  }, [panelAssetEntries]);

  const filteredPanelEntries = useMemo(() => {
    const q = cleanText(assetFilterSearch).toLowerCase();
    const qNoDau = removeVietnameseDiacritics(q).toLowerCase();

    return panelAssetEntries.filter(item => {
      if (exclusionPanelTab === 'excluded' && !item.draftExcluded) return false;
      if (exclusionPanelTab === 'included' && item.draftExcluded) return false;

      if (!q) return true;
      const fields = [
        item.asset?.name,
        item.asset?.code,
        item.asset?.locationPath,
        item.reason
      ];
      return fields.some(val => {
        const str = cleanText(val).toLowerCase();
        if (!str) return false;
        if (str.includes(q)) return true;
        return qNoDau && removeVietnameseDiacritics(str).toLowerCase().includes(qNoDau);
      });
    });
  }, [panelAssetEntries, exclusionPanelTab, assetFilterSearch]);

  const allVisibleExcluded =
    filteredPanelEntries.length > 0 && filteredPanelEntries.every(item => item.draftExcluded);

  const totalPages = Math.max(1, Math.ceil(slips.length / SLIPS_PER_A4_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const displayedSlips = useMemo(() => {
    if (viewMode === 'all') return slips;
    const start = (safePage - 1) * SLIPS_PER_A4_PAGE;
    return slips.slice(start, start + SLIPS_PER_A4_PAGE);
  }, [slips, viewMode, safePage]);

  const activePreviewCols = Math.min(3, Math.max(1, displayedSlips.length));

  const previewRows = useMemo(() => {
    return chunkSlipsIntoRows(displayedSlips, activePreviewCols);
  }, [displayedSlips, activePreviewCols]);

  const currentSelectionDisplay = useMemo(() => {
    if (activeScopeOption) return activeScopeOption.label;
    if (parsedScope.mode === 'CAMPUS') return `Tất cả phòng/khoa tại ${parsedScope.campus}`;
    if (parsedScope.mode === 'ALL') return 'Toàn bộ các Cơ sở - Phòng/Khoa';
    return selectedScope;
  }, [activeScopeOption, parsedScope, selectedScope]);

  const getSafeFileBaseName = () => {
    const slug = removeVietnameseDiacritics(currentSelectionDisplay || 'Toan_Truong')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `Phieu_Kiem_Ke_${slug}_Nam_${inventoryYear}`;
  };

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [previewCardImgUrl, setPreviewCardImgUrl] = useState('');
  const [previewCardCode, setPreviewCardCode] = useState('');

  // Hộp thoại xem và tải File danh sách tài sản KHÔNG in tem
  const [showExcludedFileModal, setShowExcludedFileModal] = useState(false);
  const [excludedFileSearch, setExcludedFileSearch] = useState('');
  const [isExportingExcludedPdf, setIsExportingExcludedPdf] = useState(false);

  const sortedExcludedAssets = useMemo(() => {
    if (!excludedAssets || excludedAssets.length === 0) return [];
    const { sortAssets } = filterAndSortAssetsByScope({
      assets: [],
      departments,
      selectedScope,
      selectedLocationPath
    });
    const metaByAsset = new Map();
    excludedAssets.forEach(item => {
      if (item?.asset) metaByAsset.set(item.asset, item);
    });
    return sortAssets(excludedAssets.map(i => i.asset).filter(Boolean)).map(asset => metaByAsset.get(asset));
  }, [excludedAssets, departments, selectedScope, selectedLocationPath]);

  const excludedFileRows = useMemo(
    () => buildExcludedAssetsRows(sortedExcludedAssets),
    [sortedExcludedAssets]
  );

  const filteredExcludedFileRows = useMemo(() => {
    const q = cleanText(excludedFileSearch).toLowerCase();
    if (!q) return excludedFileRows;
    const qNoDau = removeVietnameseDiacritics(q).toLowerCase();
    return excludedFileRows.filter(row =>
      [row.code, row.name, row.departmentName, row.locationPath, row.reason].some(val => {
        const s = cleanText(val).toLowerCase();
        return s.includes(q) || (qNoDau && removeVietnameseDiacritics(s).toLowerCase().includes(qNoDau));
      })
    );
  }, [excludedFileRows, excludedFileSearch]);

  const getExcludedFileBaseName = () => {
    const slug = removeVietnameseDiacritics(currentSelectionDisplay || 'Toan_Truong')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `Tai_San_Khong_In_Tem_${slug}_Nam_${inventoryYear}`;
  };

  const handleOpenExcludedFileModal = () => {
    if (sortedExcludedAssets.length === 0) return;
    setExcludedFileSearch('');
    setShowExcludedFileModal(true);
  };

  const handlePrintExcludedFile = () => {
    printExcludedAssetsList({
      excludedAssets: sortedExcludedAssets,
      scopeLabel: currentSelectionDisplay,
      inventoryYear,
      timeText
    });
  };

  const handleExportExcludedWord = () => {
    exportExcludedAssetsToWord({
      excludedAssets: sortedExcludedAssets,
      scopeLabel: currentSelectionDisplay,
      inventoryYear,
      timeText,
      fileName: `${getExcludedFileBaseName()}.doc`
    });
  };

  const handleExportExcludedExcel = () => {
    if (excludedFileRows.length === 0) return;
    const excelData = excludedFileRows.map(r => ({
      STT: r.stt,
      'Mã tài sản': r.code,
      'Tên tài sản': r.name,
      'Cơ sở': r.campus,
      'Đơn vị / Khoa': r.departmentName,
      'Vị trí / Phòng': r.locationPath,
      ĐVT: r.unit,
      'Số lượng': r.qty,
      'Lý do không in tem': r.reason
    }));
    exportToExcel(excelData, `${getExcludedFileBaseName()}.xlsx`, 'Khong_In_Tem');
  };

  const handleExportExcludedPdf = async (openInNewTab = false) => {
    if (sortedExcludedAssets.length === 0 || isExportingExcludedPdf) return;
    try {
      setIsExportingExcludedPdf(true);
      await exportExcludedAssetsToPdf({
        excludedAssets: sortedExcludedAssets,
        scopeLabel: currentSelectionDisplay,
        inventoryYear,
        timeText,
        fileName: `${getExcludedFileBaseName()}.pdf`,
        openInNewTab
      });
    } catch (err) {
      console.error('Lỗi xuất PDF danh sách không in tem:', err);
      alert('Không thể tạo file PDF danh sách tài sản không in tem. Vui lòng thử lại!');
    } finally {
      setIsExportingExcludedPdf(false);
    }
  };

  const handlePreviewQrImage = async (asset) => {
    if (!asset) return;
    setPreviewCardCode(asset.code || '');
    const refYear = Math.max(Number(inventoryYear) || 0, Number(c53Config?.activeLedgerYear) || 0);
    const pngUrl = await generateAssetCardImageDataUrl(asset, { referenceYear: refYear });
    setPreviewCardImgUrl(pngUrl);
  };

  const handleDownloadPdf = async () => {
    if (slips.length === 0 || isExportingPdf) return;
    try {
      setIsExportingPdf(true);
      await exportSlipsToPdf(slips, `${getSafeFileBaseName()}.pdf`);
    } catch (err) {
      console.error('Lỗi xuất PDF:', err);
      alert('Không thể tạo file PDF. Vui lòng thử lại!');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintAll = () => {
    const title = `Phiếu kiểm kê - ${currentSelectionDisplay} - Năm ${inventoryYear}`;
    printInventorySlips(slips, title);
  };

  const handleExportExcel = () => {
    exportSlipsToExcel(slips, `${getSafeFileBaseName()}.xls`);
  };

  const handleExportWord = () => {
    exportSlipsToWord(slips, `${getSafeFileBaseName()}.doc`);
  };

  if (!permissions?.isSuperAdmin && !permissions?.canCreateInventorySlip) {
    return (
      <div className="page-body" style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%', background: '#fee2e2',
          color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 16px'
        }}>
          <Shield size={32} />
        </div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Chưa Được Cấp Quyền Tạo Phiếu Kiểm Kê</h2>
        <p style={{ color: '#64748b', maxWidth: 460, margin: '8px auto 0' }}>
          Tài khoản của bạn chưa được bật quyền <strong>Tạo phiếu kiểm kê</strong> trong Ma trận phân quyền phòng ban.
        </p>
      </div>
    );
  }

  return (
    <div className="page-body">
      <div className="sticky-page-controls no-print">
        {/* Page Header */}
        <div className="page-header no-print">
        <div>
          <h2 className="page-title">
            <Tags size={26} color="#1e3a8a" />
            Tạo Phiếu Kiểm Kê
          </h2>
          <p className="page-subtitle">
            Chọn Vị trí cơ sở - Phòng/Khoa và Năm kiểm kê — tự động sinh đủ số phiếu kèm Mã QR bên phải và tải về PDF ngay
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => slips[0]?.asset && handlePreviewQrImage(slips[0].asset)}
            disabled={slips.length === 0}
            title="Xem trước ngay tấm hình ảnh thông tin tài sản hiện ra khi quét Mã QR"
            style={{ borderColor: '#93c5fd', color: '#1e3a8a', background: '#eff6ff' }}
          >
            <Eye size={16} color="#1e3a8a" />
            Xem Ảnh Khi Quét QR
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportWord}
            disabled={slips.length === 0}
            title="Tải về file Microsoft Word (.doc) kèm mã QR bên phải từng phiếu"
          >
            <FileText size={16} color="#2563eb" />
            Word (.doc)
          </button>

          <button
            type="button"
            className="btn btn-success"
            onClick={handleExportExcel}
            disabled={slips.length === 0}
            title="Tải về file Excel (.xls) giữ nguyên khung viền 3 cột và mã QR bên phải"
          >
            <FileSpreadsheet size={16} />
            Excel (.xls)
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handlePrintAll}
            disabled={slips.length === 0}
            title="Mở cửa sổ in trực tiếp ra máy in khổ A4"
          >
            <Printer size={16} color="#334155" />
            In A4
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleDownloadPdf}
            disabled={slips.length === 0 || isExportingPdf}
            title="Tải trực tiếp file định dạng PDF (.pdf) chuẩn khổ A4 về máy"
          >
            <Download size={16} />
            {isExportingPdf ? 'Đang tạo file PDF...' : `Tải File PDF (${slips.length} Phiếu)`}
          </button>
        </div>
      </div>

      {/* Thanh hiển thị bộ lọc đồng bộ toàn hệ thống */}
      <SharedFilterBar onAfterClear={() => setCurrentPage(1)} />

      {/* Khung chọn 100% bằng danh sách thả xuống (Chọn chứ không điền) */}
      {!isControlsCollapsed && (
      <>
      <div
        className="card no-print"
        style={{
          marginBottom: 20,
          border: '1px solid #bfdbfe',
          background: 'linear-gradient(180deg, #ffffff 0%, #f8fbff 100%)',
          padding: '16px 20px'
        }}
      >
        <div
          className={scopeLocations.length > 1 || selectedLocationPath !== 'ALL' ? 'slip-filter-grid-3' : 'slip-filter-grid-2'}
        >
          {/* Chọn 1: Vị trí cơ sở - Phòng / Khoa */}
          <div style={{ minWidth: 0 }}>
            <label
              className="form-label"
              style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontSize: '0.9rem' }}
            >
              <Building2 size={16} color="#1e3a8a" />
              1. Chọn Vị trí cơ sở - Phòng / Khoa (*)
            </label>
            <select
              className="form-select"
              style={{
                fontWeight: 600,
                height: '44px',
                borderColor: '#60a5fa',
                backgroundColor: '#ffffff',
                cursor: 'pointer'
              }}
              value={selectedScope}
              onChange={handleScopeChange}
            >
              {selectedScope.startsWith('DEPT|||') && (
                <option value={selectedScope}>
                  Tất cả cơ sở - {selectedScope.slice('DEPT|||'.length)}
                </option>
              )}
              {visibleCampusGroups.map(group => (
                <optgroup key={group.campus} label={`📍 ${group.campus.toUpperCase()}`}>
                  {group.items.map(item => (
                    <option key={item.value} value={item.value}>
                      {item.campus} - {item.deptName} ({item.slipCount} phiếu)
                    </option>
                  ))}
                </optgroup>
              ))}

              {allowAllSchool && visibleCampusGroups.length > 0 && (
                <optgroup label="── CHỌN NHANH THEO CƠ SỞ / TOÀN TRƯỜNG ──">
                  {visibleCampusGroups.map(group => (
                    <option key={`campus-${group.campus}`} value={`CAMPUS|||${group.campus}`}>
                      {group.campus} - Tất cả Phòng / Khoa ({group.totalSlips} phiếu)
                    </option>
                  ))}
                  <option value="ALL">Toàn bộ các Cơ sở - Phòng / Khoa</option>
                </optgroup>
              )}
            </select>
          </div>

          {/* Chọn 2: Năm kiểm kê */}
          <div style={{ minWidth: 0 }}>
            <label
              className="form-label"
              style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontSize: '0.9rem' }}
            >
              <Calendar size={16} color="#1e3a8a" />
              2. Chọn Năm kiểm kê (*)
            </label>
            <select
              className="form-select"
              style={{
                fontWeight: 700,
                height: '44px',
                borderColor: '#60a5fa',
                backgroundColor: '#ffffff',
                cursor: 'pointer',
                fontSize: '0.95rem'
              }}
              value={inventoryYear}
              onChange={handleYearChange}
            >
              {yearOptions.map(yr => (
                <option key={yr} value={yr}>
                  Năm kiểm kê {yr} (01/01/{yr})
                </option>
              ))}
            </select>
          </div>

          {/* Chọn 3 (Tự động xuất hiện khi đơn vị có từ 2 phòng trở lên hoặc đang lọc phòng): Chọn phòng cụ thể nếu muốn */}
          {(scopeLocations.length > 1 || selectedLocationPath !== 'ALL') && (
            <div style={{ minWidth: 0 }}>
              <label
                className="form-label"
                style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#334155', fontSize: '0.88rem' }}
              >
                <MapPin size={15} color="#0f766e" />
                Lọc phòng cụ thể (Tùy chọn)
              </label>
              <select
                className="form-select"
                style={{
                  fontWeight: 600,
                  height: '44px',
                  backgroundColor: '#ffffff',
                  cursor: 'pointer'
                }}
                value={selectedLocationPath}
                onChange={(e) => {
                  const val = e.target.value;
                  const isSpecialLoc = val === 'ALL' || val === 'UNASSIGNED' || val === 'WAREHOUSE' || val === 'WAREHOUSE_UNASSIGNED';
                  updateSharedFilter({
                    location: isSpecialLoc ? val : normalizeLocationPath(val)
                  });
                  setCurrentPage(1);
                }}
              >
                <option value="ALL">Tất cả phòng của đơn vị ({scopeLocations.length} phòng)</option>
                {selectedLocationPath !== 'ALL' &&
                  selectedLocationPath !== 'UNASSIGNED' &&
                  selectedLocationPath !== 'WAREHOUSE' &&
                  selectedLocationPath !== 'WAREHOUSE_UNASSIGNED' &&
                  !scopeLocations.some(loc => loc.fullPath === selectedLocationPath) &&
                  !scopeLocationCampusGroups.some(g => g.hasSubRooms && g.campusValue === selectedLocationPath) && (
                    <option value={selectedLocationPath}>
                      Khu vực: {selectedLocationPath}
                    </option>
                  )}
                {(selectedLocationPath === 'WAREHOUSE' || selectedLocationPath === 'WAREHOUSE_UNASSIGNED') && (
                  <option value={selectedLocationPath}>Kho</option>
                )}
                {selectedLocationPath === 'UNASSIGNED' && (
                  <option value="UNASSIGNED">Chưa phân bổ vị trí</option>
                )}
                {scopeLocationCampusGroups.map(group => (
                  <optgroup
                    key={group.key}
                    label={group.isWarehouseGroup ? '📦 KHO QUẢN LÝ' : `📍 ${group.campus.toUpperCase()}`}
                  >
                    {!group.isWarehouseGroup && group.hasSubRooms && (
                      <option value={group.campusValue}>
                        📍 Tất cả phòng tại {group.campus} ({group.totalCount} phiếu)
                      </option>
                    )}
                    {group.items.map(loc => (
                      <option key={loc.value} value={loc.value} title={loc.fullPath}>
                        {loc.displayLabel} ({loc.count} phiếu)
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Thanh xác nhận thông tin tự động sinh trên phiếu */}
        <div
          style={{
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px dashed #cbd5e1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: '0.84rem',
            color: '#334155'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: '#dbeafe',
                color: '#1e40af',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '0.78rem'
              }}
            >
              <Sparkles size={13} />
              Tự động hoàn tất
            </span>

            <span>
              Mốc thời gian: <strong>{timeText}</strong>
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span>
              Cơ sở trên phiếu:{' '}
              <strong style={{ color: '#1e3a8a' }}>
                {activeScopeOption
                  ? activeScopeOption.campus
                  : parsedScope.mode === 'CAMPUS'
                    ? parsedScope.campus
                    : 'Tự động theo từng tài sản'}
              </strong>
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span>
              Bộ phận trên phiếu:{' '}
              <strong style={{ color: '#1e3a8a' }}>
                {activeScopeOption ? activeScopeOption.deptShort : 'Tự động theo từng đơn vị'}
              </strong>
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0f766e', fontWeight: 600 }}>
              <QrCode size={14} />
              Mã QR bên phải: Quét hiện 1 hình ảnh thông tin tài sản độc lập
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleOpenExcludedFileModal}
              disabled={sortedExcludedAssets.length === 0}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid #93c5fd',
                background: sortedExcludedAssets.length === 0 ? '#f1f5f9' : '#eff6ff',
                color: sortedExcludedAssets.length === 0 ? '#94a3b8' : '#1e3a8a',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: sortedExcludedAssets.length === 0 ? 'not-allowed' : 'pointer'
              }}
              title="Xem trực tiếp file danh sách các tài sản không in tem và tải về PDF / Excel / Word hoặc In A4"
            >
              <FileText size={14} />
              Xem file không in tem ({sortedExcludedAssets.length})
            </button>

            <button
              type="button"
              onClick={handleToggleExclusionPanel}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: '8px',
                border: showExclusionPanel ? '1px solid #1e3a8a' : '1px solid #f59e0b',
                background: showExclusionPanel ? '#1e3a8a' : '#fffbeb',
                color: showExclusionPanel ? '#ffffff' : '#b45309',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer'
              }}
              title="Xem toàn bộ tài sản của khoa/đơn vị, tìm kiếm và chọn tài sản không in tem rồi lưu lại"
            >
              <Filter size={14} />
              {showExclusionPanel
                ? 'Thu gọn bộ lọc không in tem'
                : `Bộ lọc không in tem: đã lọc bỏ ${excludedAssets.length} mục (${excludedSlipCount} phiếu)`}
              {hasUnsavedFilterChanges && (
                <span
                  style={{
                    marginLeft: 4,
                    padding: '1px 6px',
                    borderRadius: '999px',
                    background: '#ef4444',
                    color: '#ffffff',
                    fontSize: '0.7rem',
                    fontWeight: 800
                  }}
                >
                  Chưa lưu
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* KPI Quick Summary Cards */}
      <div className="dashboard-grid-kpi no-print" style={{ marginBottom: 20 }}>
        <div className="card" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: '#eff6ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Boxes size={20} color="#1e3a8a" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Đầu mục tài sản sẽ in</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
              {matchedAssets.length}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>
                / {totalRawAssets} danh mục
              </span>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: '#dcfce7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <CopyCheck size={20} color="#15803d" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Tổng số phiếu tạo tự động</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#15803d' }}>
              {slips.length}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>phiếu (= tổng SL)</span>
            </div>
          </div>
        </div>

        <div
          className="card"
          onClick={() => {
            setDraftExclusionConfig(exclusionConfig);
            setShowExclusionPanel(true);
            setExclusionPanelTab('excluded');
            setLastSavedMessage('');
          }}
          style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}
          title="Bấm để xem chi tiết danh sách tài sản đã loại trừ không in tem"
        >
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: '#fef3c7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Filter size={20} color="#b45309" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Đã lọc bỏ không in tem</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#b45309' }}>
              {excludedSlipCount}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>
                phiếu ({excludedAssets.length} mục)
              </span>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: '#f1f5f9',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <FileText size={20} color="#334155" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Số trang in A4 ước tính</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#334155' }}>
              {slips.length === 0 ? 0 : totalPages}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>trang (3 cột)</span>
            </div>
          </div>
        </div>
      </div>
      </>
      )}

      <button
        type="button"
        className="sticky-collapse-pill no-print"
        onClick={() => setIsControlsCollapsed(prev => !prev)}
        title={isControlsCollapsed ? 'Mở rộng bộ lọc và thống kê' : 'Thu gọn bộ lọc để xem nhiều phiếu hơn'}
      >
        {isControlsCollapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        <span>{isControlsCollapsed ? `Mở bộ lọc (${slips.length} phiếu)` : 'Thu gọn bộ lọc'}</span>
      </button>
      </div>

        {/* Khối quản lý Bộ lọc loại trừ tài sản không in tem: hiển thị toàn bộ tài sản của khoa + tìm kiếm + chọn + Lưu lại */}
        {showExclusionPanel && (
          <div
            className="card no-print"
            style={{
              marginBottom: 20,
              padding: '16px',
              background: '#f8fafc',
              borderRadius: '12px',
              border: '1px solid #cbd5e1'
            }}
          >
            {/* Tiêu đề & nút Lưu nhanh */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 12
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0f172a' }}>
                  Danh sách toàn bộ tài sản của đơn vị ({panelStats.totalCount} mục / {panelStats.totalSlips} phiếu)
                </div>
                <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: 2 }}>
                  Tick chọn ô <strong>Không in tem</strong> ở những tài sản muốn bỏ qua (hoặc bỏ tick để cho in lại), sau đó nhấn <strong>Lưu lại</strong> để áp dụng.
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {isCustomOrModifiedDefault && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ height: 36 }}
                    onClick={handleResetExclusionConfig}
                    title="Đưa danh sách chọn và từ khóa về bộ lọc mặc định ban đầu"
                  >
                    <RotateCcw size={13} />
                    Khôi phục mặc định
                  </button>
                )}

                {hasUnsavedFilterChanges && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ height: 36, color: '#475569' }}
                    onClick={handleDiscardFilterChanges}
                  >
                    Hủy thay đổi
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSaveExclusionConfig}
                  className="btn btn-sm"
                  style={{
                    height: 36,
                    padding: '0 14px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: hasUnsavedFilterChanges ? '#15803d' : '#1e3a8a',
                    color: '#ffffff',
                    border: 'none',
                    boxShadow: hasUnsavedFilterChanges ? '0 4px 12px rgba(21, 128, 61, 0.28)' : 'none',
                    cursor: 'pointer'
                  }}
                >
                  <Save size={15} />
                  {hasUnsavedFilterChanges
                    ? `Lưu lại (${panelStats.changedCount > 0 ? `${panelStats.changedCount} thay đổi` : 'cấu hình mới'})`
                    : 'Lưu lại'}
                </button>
              </div>
            </div>

            {lastSavedMessage && !hasUnsavedFilterChanges && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 12px',
                  marginBottom: 12,
                  borderRadius: '8px',
                  background: '#dcfce7',
                  border: '1px solid #86efac',
                  color: '#166534',
                  fontSize: '0.82rem',
                  fontWeight: 600
                }}
              >
                <CheckCircle2 size={16} color="#15803d" />
                <span>{lastSavedMessage} Bạn có thể tùy chọn thay đổi và lưu lại bất kỳ lúc nào.</span>
              </div>
            )}

            {/* Thanh tìm kiếm tài sản + Lọc nhanh trạng thái + Chọn nhanh */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 10
              }}
            >
              <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
                <Search size={15} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                <input
                  type="text"
                  className="form-input"
                  style={{ height: 36, paddingLeft: 32, paddingRight: assetFilterSearch ? 30 : 12, fontSize: '0.82rem', background: '#ffffff' }}
                  placeholder="Tìm kiếm tài sản theo tên, mã TS, vị trí phòng..."
                  value={assetFilterSearch}
                  onChange={(e) => setAssetFilterSearch(e.target.value)}
                />
                {assetFilterSearch && (
                  <button
                    type="button"
                    onClick={() => setAssetFilterSearch('')}
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: 9,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      cursor: 'pointer',
                      padding: 2,
                      display: 'inline-flex'
                    }}
                    title="Xóa từ khóa tìm kiếm"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div style={{ display: 'inline-flex', background: '#ffffff', borderRadius: 8, padding: 3, border: '1px solid #cbd5e1', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setExclusionPanelTab('all')}
                  style={{
                    border: 'none',
                    borderRadius: 6,
                    padding: '5px 11px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: exclusionPanelTab === 'all' ? '#1e3a8a' : 'transparent',
                    color: exclusionPanelTab === 'all' ? '#ffffff' : '#475569'
                  }}
                >
                  Tất cả tài sản ({panelStats.totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setExclusionPanelTab('excluded')}
                  style={{
                    border: 'none',
                    borderRadius: 6,
                    padding: '5px 11px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: exclusionPanelTab === 'excluded' ? '#dc2626' : 'transparent',
                    color: exclusionPanelTab === 'excluded' ? '#ffffff' : '#475569'
                  }}
                >
                  Không in tem ({panelStats.excludedCount} mục / {panelStats.excludedSlips} phiếu)
                </button>
                <button
                  type="button"
                  onClick={() => setExclusionPanelTab('included')}
                  style={{
                    border: 'none',
                    borderRadius: 6,
                    padding: '5px 11px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: exclusionPanelTab === 'included' ? '#15803d' : 'transparent',
                    color: exclusionPanelTab === 'included' ? '#ffffff' : '#475569'
                  }}
                >
                  Sẽ in tem ({panelStats.includedCount} mục / {panelStats.includedSlips} phiếu)
                </button>
              </div>
            </div>

            {/* Thêm từ khóa loại trừ tùy chỉnh + Thao tác chọn hàng loạt đang hiển thị */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                marginBottom: 10,
                paddingBottom: 10,
                borderBottom: '1px dashed #cbd5e1'
              }}
            >
              <form
                onSubmit={handleAddCustomKeyword}
                style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', flex: '1 1 320px' }}
              >
                <input
                  type="text"
                  className="form-input"
                  style={{ flex: '1 1 200px', maxWidth: 320, height: 34, fontSize: '0.8rem', background: '#ffffff' }}
                  placeholder="Thêm từ khóa không in nhanh (VD: điện thoại bàn)..."
                  value={customKeywordInput}
                  onChange={(e) => setCustomKeywordInput(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary btn-sm" style={{ height: 34, fontSize: '0.78rem' }}>
                  <Plus size={13} />
                  Thêm từ khóa
                </button>
                {(draftExclusionConfig.customKeywords || []).map(kw => (
                  <span
                    key={kw}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '3px 8px',
                      borderRadius: '999px',
                      background: '#fee2e2',
                      color: '#991b1b',
                      fontSize: '0.74rem',
                      fontWeight: 600
                    }}
                  >
                    {kw}
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomKeyword(kw)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#991b1b',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex'
                      }}
                      title="Xóa từ khóa này"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </form>

              {filteredPanelEntries.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ height: 32, fontSize: '0.75rem', color: '#dc2626', borderColor: '#fecaca' }}
                    onClick={() => handleBulkExcludeVisible(filteredPanelEntries.map(e => e.asset), true)}
                    title="Đánh dấu Không in tem cho toàn bộ các dòng đang hiển thị"
                  >
                    Chọn bỏ đang xem ({filteredPanelEntries.length})
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ height: 32, fontSize: '0.75rem', color: '#15803d', borderColor: '#bbf7d0' }}
                    onClick={() => handleBulkExcludeVisible(filteredPanelEntries.map(e => e.asset), false)}
                    title="Bỏ đánh dấu (Cho phép in tem) đối với các dòng đang hiển thị"
                  >
                    Cho in hết đang xem ({filteredPanelEntries.length})
                  </button>
                </div>
              )}
            </div>

            {/* Bảng hiển thị toàn bộ tài sản của khoa để chọn */}
            <div
              style={{
                maxHeight: '360px',
                overflowY: 'auto',
                background: '#ffffff',
                borderRadius: '8px',
                border: '1px solid #e2e8f0'
              }}
            >
              {filteredPanelEntries.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                  {panelAssetEntries.length === 0
                    ? 'Đơn vị đang chọn chưa có tài sản nào.'
                    : 'Không tìm thấy tài sản nào phù hợp với từ khóa hoặc bộ lọc hiện tại.'}
                </div>
              ) : (
                <table className="table" style={{ fontSize: '0.8rem', marginBottom: 0 }}>
                  <thead style={{ position: 'sticky', top: 0, background: '#f1f5f9', zIndex: 2 }}>
                    <tr>
                      <th style={{ padding: '8px 10px', width: 92, textAlign: 'center' }}>
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            cursor: 'pointer',
                            fontWeight: 700,
                            userSelect: 'none'
                          }}
                          title="Chọn hoặc bỏ chọn tất cả tài sản đang hiển thị"
                        >
                          <input
                            type="checkbox"
                            checked={allVisibleExcluded}
                            onChange={(e) =>
                              handleBulkExcludeVisible(filteredPanelEntries.map(it => it.asset), e.target.checked)
                            }
                            style={{ width: 15, height: 15, cursor: 'pointer', accentColor: '#dc2626' }}
                          />
                          Không in
                        </label>
                      </th>
                      <th style={{ padding: '8px 10px' }}>Tên tài sản</th>
                      <th style={{ padding: '8px 10px' }}>Vị trí / Phòng</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center', width: 70 }}>SL tem</th>
                      <th style={{ padding: '8px 10px', width: 220 }}>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPanelEntries.map(({ key, asset, qty, draftExcluded, reason, isModified }) => (
                      <tr
                        key={key}
                        onClick={() => handleToggleAssetExclusion(asset, !draftExcluded)}
                        style={{
                          cursor: 'pointer',
                          background: isModified
                            ? '#fefce8'
                            : draftExcluded
                              ? '#fff7f7'
                              : '#ffffff'
                        }}
                      >
                        <td
                          style={{ padding: '7px 10px', textAlign: 'center', verticalAlign: 'middle' }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={draftExcluded}
                            onChange={(e) => handleToggleAssetExclusion(asset, e.target.checked)}
                            aria-label={`Không in tem tài sản ${asset.name}`}
                            style={{ width: 16, height: 16, cursor: 'pointer', accentColor: '#dc2626' }}
                          />
                        </td>
                        <td style={{ padding: '7px 10px', fontWeight: 600 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ color: draftExcluded ? '#7f1d1d' : '#0f172a' }}>{asset.name}</span>
                            {isModified && (
                              <span
                                style={{
                                  padding: '1px 6px',
                                  borderRadius: '999px',
                                  background: '#fef08a',
                                  color: '#854d0e',
                                  fontSize: '0.68rem',
                                  fontWeight: 700
                                }}
                              >
                                Chưa lưu
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.71rem', color: '#64748b', fontWeight: 400 }}>{asset.code}</div>
                        </td>
                        <td style={{ padding: '7px 10px', color: '#475569' }}>{formatShortLocation(asset.locationPath)}</td>
                        <td
                          style={{
                            padding: '7px 10px',
                            textAlign: 'center',
                            fontWeight: 700,
                            color: draftExcluded ? '#94a3b8' : '#15803d'
                          }}
                        >
                          {qty}
                        </td>
                        <td style={{ padding: '7px 10px' }}>
                          {draftExcluded ? (
                            <div>
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  background: '#fee2e2',
                                  color: '#b91c1c',
                                  fontSize: '0.72rem',
                                  fontWeight: 700
                                }}
                              >
                                Không in tem
                              </span>
                              {reason && (
                                <div style={{ fontSize: '0.7rem', color: '#991b1b', marginTop: 2 }}>{reason}</div>
                              )}
                            </div>
                          ) : (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '999px',
                                background: '#dcfce7',
                                color: '#15803d',
                                fontSize: '0.72rem',
                                fontWeight: 700
                              }}
                            >
                              Sẽ in tem
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Thanh chân bảng: Tóm tắt & nút Lưu lại */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginTop: 12,
                paddingTop: 10,
                borderTop: '1px solid #e2e8f0'
              }}
            >
              <div style={{ fontSize: '0.8rem', color: hasUnsavedFilterChanges ? '#b45309' : '#334155', fontWeight: hasUnsavedFilterChanges ? 700 : 500 }}>
                {hasUnsavedFilterChanges
                  ? `Đang có thay đổi chưa lưu (${panelStats.excludedCount} mục không in / ${panelStats.includedCount} mục sẽ in). Nhấn "Lưu lại" để áp dụng vào danh sách phiếu.`
                  : `Đang áp dụng: bỏ không in ${panelStats.excludedCount} mục (${panelStats.excludedSlips} phiếu) • sẽ in ${panelStats.includedCount} mục (${panelStats.includedSlips} phiếu).`}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {hasUnsavedFilterChanges && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleDiscardFilterChanges}
                  >
                    Hủy thay đổi
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveExclusionConfig}
                  className="btn btn-sm"
                  style={{
                    height: 36,
                    padding: '0 16px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: hasUnsavedFilterChanges ? '#15803d' : '#1e3a8a',
                    color: '#ffffff',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                >
                  <Save size={15} />
                  Lưu lại
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Bản xem trước trang giấy A4 */}
      <div className="card" style={{ background: '#f1f5f9', border: '1px solid #cbd5e1' }}>
        <div
          className="no-print"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 16
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Eye size={18} color="#1e3a8a" />
            <span style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.98rem' }}>
              Bản Xem Trước Mẫu Phiếu Kiểm Kê (Chuẩn Khổ A4 - 3 Cột - Có Mã QR Bên Phải)
            </span>
          </div>

          {slips.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  background: '#ffffff',
                  borderRadius: '8px',
                  padding: 3,
                  border: '1px solid #cbd5e1'
                }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode('paged')}
                  style={{
                    border: 'none',
                    borderRadius: '6px',
                    padding: '5px 10px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: viewMode === 'paged' ? '#1e3a8a' : 'transparent',
                    color: viewMode === 'paged' ? '#ffffff' : '#475569'
                  }}
                >
                  Xem theo trang A4 ({SLIPS_PER_A4_PAGE} phiếu/trang)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('all')}
                  style={{
                    border: 'none',
                    borderRadius: '6px',
                    padding: '5px 10px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: viewMode === 'all' ? '#1e3a8a' : 'transparent',
                    color: viewMode === 'all' ? '#ffffff' : '#475569'
                  }}
                >
                  Xem toàn bộ ({slips.length} phiếu)
                </button>
              </div>

              {viewMode === 'paged' && totalPages > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={safePage <= 1}
                    onClick={() => goToPage(p => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={15} />
                    Trang trước
                  </button>
                  <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0f172a', padding: '0 6px' }}>
                    Trang {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={safePage >= totalPages}
                    onClick={() => goToPage(p => Math.min(totalPages, p + 1))}
                  >
                    Trang sau
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {slips.length === 0 ? (
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '48px 24px',
              textAlign: 'center',
              color: '#64748b',
              border: '1px dashed #cbd5e1'
            }}
          >
            <Tags size={40} color="#94a3b8" style={{ marginBottom: 10 }} />
            <div style={{ fontWeight: 700, fontSize: '1rem', color: '#334155', marginBottom: 4 }}>
              Chưa có tài sản nào thuộc đơn vị đang chọn
            </div>
            <div style={{ fontSize: '0.86rem' }}>
              Vui lòng chọn Vị trí cơ sở - Phòng/Khoa khác trong danh sách phía trên.
            </div>
          </div>
        ) : (
          <>
            {activePreviewCols > 1 && (
              <div
                className="mobile-only-hint no-print"
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  fontSize: '0.76rem',
                  color: '#475569',
                  marginBottom: 8,
                  fontWeight: 500
                }}
              >
                ↔ Vuốt ngang để xem đầy đủ {activePreviewCols} cột phiếu trên khổ A4
              </div>
            )}
            <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              {(() => {
                const tableExactWidthPx =
                  activePreviewCols * PREVIEW_SLIP_WIDTH_PX +
                  Math.max(0, activePreviewCols - 1) * PREVIEW_SLIP_GAP_PX;
                const sheetExactWidthPx = tableExactWidthPx + 36; // padding 18px mỗi bên

                return (
                  <div
                    id="inventory-slips-preview-sheet"
                    key={`${safePage}-${viewMode}-${slips.length}`}
                    className="qr-sheet-stage"
                    style={{
                      background: '#ffffff',
                      width: `${sheetExactWidthPx}px`,
                      minWidth: `${sheetExactWidthPx}px`,
                      maxWidth: `${sheetExactWidthPx}px`,
                      margin: '0 auto',
                      padding: '20px 18px',
                      boxShadow: '0 6px 20px rgba(15, 23, 42, 0.08)',
                      border: '1px solid #cbd5e1',
                      boxSizing: 'border-box'
                    }}
                  >
                    <table
                      style={{
                        width: `${tableExactWidthPx}px`,
                        borderCollapse: 'collapse',
                        tableLayout: 'fixed',
                        fontFamily: "'Times New Roman', Times, serif",
                        color: '#000000',
                        background: '#ffffff'
                      }}
                    >
                      <colgroup>
                        {Array.from({ length: activePreviewCols }, (_, idx) => (
                          <React.Fragment key={idx}>
                            <col style={{ width: `${PREVIEW_SLIP_WIDTH_PX}px` }} />
                            {idx < activePreviewCols - 1 && (
                              <col style={{ width: `${PREVIEW_SLIP_GAP_PX}px` }} />
                            )}
                          </React.Fragment>
                        ))}
                      </colgroup>
                      <tbody>
                        {previewRows.map((row, rIdx) => {
                          const colIndices = Array.from({ length: activePreviewCols }, (_, i) => i);

                          return (
                            <React.Fragment key={rIdx}>
                              <tr
                                style={{
                                  height: `${PREVIEW_SLIP_HEIGHT_PX}px`,
                                  breakInside: 'avoid',
                                  pageBreakInside: 'avoid'
                                }}
                              >
                                {colIndices.map((colIdx) => {
                                  const slip = row[colIdx];
                                  const displayAssetName = slip
                                    ? formatFixedBoxAssetName(slip.assetName, slip.deptLabel, slip.locLabel, Boolean(slip.hideLocation))
                                    : '';

                                  return (
                                    <React.Fragment key={colIdx}>
                                      <td
                                        style={{
                                          width: `${PREVIEW_SLIP_WIDTH_PX}px`,
                                          height: `${PREVIEW_SLIP_HEIGHT_PX}px`,
                                          maxHeight: `${PREVIEW_SLIP_HEIGHT_PX}px`,
                                          border: slip ? '1px solid #000000' : 'none',
                                          verticalAlign: 'middle',
                                          padding: 0,
                                          fontSize: '12px',
                                          lineHeight: 1.3,
                                          wordWrap: 'break-word',
                                          overflowWrap: 'break-word',
                                          boxSizing: 'border-box'
                                        }}
                                      >
                                        {slip ? (
                                          <div
                                            style={{
                                              height: `${PREVIEW_SLIP_HEIGHT_PX - 2}px`,
                                              minHeight: `${PREVIEW_SLIP_HEIGHT_PX - 2}px`,
                                              maxHeight: `${PREVIEW_SLIP_HEIGHT_PX - 2}px`,
                                              padding: '4px 6px 4px 8px',
                                              overflow: 'hidden',
                                              boxSizing: 'border-box',
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'space-between',
                                              gap: 6
                                            }}
                                          >
                                            {/* Bên trái: Nội dung chuẩn mẫu tem kiểm kê (giữ nguyên cỡ chữ 12px cho cả tem ít chữ và nhiều chữ) */}
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                              <div
                                                style={{
                                                  textAlign: 'center',
                                                  fontWeight: 700,
                                                  fontSize: '12px',
                                                  lineHeight: 1.18,
                                                  textTransform: 'uppercase',
                                                  whiteSpace: 'nowrap'
                                                }}
                                              >
                                                {SCHOOL_HEADER_TITLE}
                                              </div>
                                              <div
                                                style={{
                                                  textAlign: 'center',
                                                  fontWeight: 400,
                                                  fontSize: '12px',
                                                  lineHeight: 1.2,
                                                  textTransform: 'uppercase',
                                                  whiteSpace: 'nowrap'
                                                }}
                                              >
                                                {SLIP_SUBTITLE}
                                              </div>
                                              <div
                                                style={{
                                                  textAlign: 'center',
                                                  fontWeight: 700,
                                                  fontSize: '12px',
                                                  lineHeight: 1.2,
                                                  marginBottom: '3px'
                                                }}
                                              >
                                                {slip.campusLabel}
                                              </div>
                                              <div style={{ textAlign: 'left', fontWeight: 400, fontSize: '12px', lineHeight: 1.3 }}>
                                                Thời gian: {slip.timeText}
                                              </div>
                                              <div style={{ textAlign: 'left', fontWeight: 400, fontSize: '12px', lineHeight: 1.3 }}>
                                                {formatSlipDepartmentLocationLine(slip)}
                                              </div>
                                              <div style={{ textAlign: 'left', fontWeight: 400, fontSize: '12px', lineHeight: 1.3 }}>
                                                Tên TS: <strong style={{ fontWeight: 700 }}>{displayAssetName}</strong> ; SL:{' '}
                                                {slip.totalQuantity}
                                              </div>
                                            </div>

                                            {/* Bên phải: Mã QR quét hiển thị 1 hình ảnh thông tin tài sản */}
                                            {slip.qrDataUrl && (
                                              <div
                                                className="qr-thumb-interactive"
                                                onClick={() => slip.asset && handlePreviewQrImage(slip.asset)}
                                                style={{
                                                  flexShrink: 0,
                                                  display: 'flex',
                                                  alignItems: 'center',
                                                  justifyContent: 'center',
                                                  cursor: 'pointer'
                                                }}
                                                title={`Bấm để xem thử hình ảnh thông tin tài sản (${slip.assetCode}) hiển thị khi quét QR`}
                                              >
                                                <img
                                                  src={slip.qrDataUrl}
                                                  alt={`QR ${slip.assetName}`}
                                                  style={{
                                                    width: 60,
                                                    height: 60,
                                                    display: 'block',
                                                    imageRendering: 'pixelated'
                                                  }}
                                                />
                                              </div>
                                            )}
                                          </div>
                                        ) : null}
                                      </td>

                                      {colIdx < activePreviewCols - 1 && (
                                        <td
                                          style={{
                                            width: `${PREVIEW_SLIP_GAP_PX}px`,
                                            border: 'none',
                                            padding: 0,
                                            fontSize: '1px',
                                            lineHeight: '1px'
                                          }}
                                        >
                                          &nbsp;
                                        </td>
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                              </tr>

                              {rIdx < previewRows.length - 1 && (
                                <tr
                                  style={{
                                    height: `${PREVIEW_SLIP_GAP_PX}px`,
                                    breakInside: 'avoid',
                                    pageBreakInside: 'avoid'
                                  }}
                                >
                                  <td
                                    colSpan={activePreviewCols * 2 - 1}
                                    style={{
                                      border: 'none',
                                      height: `${PREVIEW_SLIP_GAP_PX}px`,
                                      padding: 0,
                                      fontSize: '1px',
                                      lineHeight: '1px'
                                    }}
                                  />
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                    <div
                      style={{
                        width: `${tableExactWidthPx}px`,
                        marginTop: 10,
                        textAlign: 'right',
                        fontFamily: "'Times New Roman', Times, serif",
                        fontSize: '12px',
                        lineHeight: 1.2,
                        color: '#0f172a'
                      }}
                    >
                      {viewMode === 'paged'
                        ? `Trang ${safePage} / ${totalPages}`
                        : `Tổng cộng ${totalPages} trang A4 (mỗi trang in được đánh số góc dưới bên phải)`}
                    </div>
                  </div>
                );
              })()}
            </div>
          </>
        )}
      </div>

      {/* Hộp thoại xem trực tiếp và tải File Danh Sách Tài Sản Không In Tem */}
      {showExcludedFileModal && (
        <div
          className="no-print"
          onClick={() => setShowExcludedFileModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1450,
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#f1f5f9',
              borderRadius: '14px',
              width: '100%',
              maxWidth: '1040px',
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 60px rgba(15, 23, 42, 0.4)',
              overflow: 'hidden'
            }}
          >
            {/* Thanh công cụ đầu hộp thoại */}
            <div
              style={{
                background: '#ffffff',
                padding: '14px 18px',
                borderBottom: '1px solid #cbd5e1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FileText size={18} color="#1e3a8a" />
                  File Danh Sách Tài Sản Không In Tem ({sortedExcludedAssets.length} mục / {excludedSlipCount} phiếu)
                </div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 2 }}>
                  Phạm vi: <strong>{currentSelectionDisplay}</strong> • Thời điểm: <strong>{timeText}</strong>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportExcludedWord}
                  disabled={sortedExcludedAssets.length === 0}
                  title="Tải về file Word (.doc)"
                >
                  <FileText size={14} color="#2563eb" />
                  Word (.doc)
                </button>

                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  onClick={handleExportExcludedExcel}
                  disabled={sortedExcludedAssets.length === 0}
                  title="Tải về file Excel (.xlsx)"
                >
                  <FileSpreadsheet size={14} />
                  Excel (.xlsx)
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handlePrintExcludedFile}
                  disabled={sortedExcludedAssets.length === 0}
                  title="In danh sách tài sản không in tem khổ A4"
                >
                  <Printer size={14} color="#334155" />
                  In A4
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleExportExcludedPdf(true)}
                  disabled={sortedExcludedAssets.length === 0 || isExportingExcludedPdf}
                  title="Mở bản PDF trên tab trình duyệt mới"
                  style={{ borderColor: '#93c5fd', color: '#1e3a8a', background: '#eff6ff' }}
                >
                  <Eye size={14} color="#1e3a8a" />
                  Mở PDF
                </button>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleExportExcludedPdf(false)}
                  disabled={sortedExcludedAssets.length === 0 || isExportingExcludedPdf}
                  title="Tải trực tiếp file PDF (.pdf) về máy"
                >
                  <Download size={14} />
                  {isExportingExcludedPdf ? 'Đang tạo PDF...' : 'Tải PDF'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowExcludedFileModal(false)}
                  style={{
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#475569',
                    borderRadius: '8px',
                    width: 32,
                    height: 32,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                  title="Đóng"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Thanh tìm kiếm & cảnh báo chưa lưu (nếu có) */}
            <div
              style={{
                padding: '10px 18px',
                background: '#f8fafc',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10
              }}
            >
              <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 420 }}>
                <Search size={14} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                <input
                  type="text"
                  className="form-input"
                  style={{ height: 34, paddingLeft: 30, fontSize: '0.82rem', background: '#ffffff' }}
                  placeholder="Tìm trong file (tên TS, mã TS, vị trí, lý do)..."
                  value={excludedFileSearch}
                  onChange={(e) => setExcludedFileSearch(e.target.value)}
                />
              </div>

              {hasUnsavedFilterChanges ? (
                <div style={{ fontSize: '0.78rem', color: '#b45309', fontWeight: 700 }}>
                  Lưu ý: Bạn đang có thay đổi bộ lọc chưa bấm &quot;Lưu lại&quot; — file đang hiển thị theo cấu hình đã lưu gần nhất.
                </div>
              ) : (
                <div style={{ fontSize: '0.78rem', color: '#475569' }}>
                  Hiển thị {filteredExcludedFileRows.length} / {excludedFileRows.length} danh mục không in tem
                </div>
              )}
            </div>

            {/* Nội dung trang giấy A4 xem trước */}
            <div style={{ overflowY: 'auto', padding: '18px' }}>
              <div
                style={{
                  background: '#ffffff',
                  maxWidth: '900px',
                  margin: '0 auto',
                  padding: '26px 28px',
                  border: '1px solid #cbd5e1',
                  boxShadow: '0 6px 20px rgba(15, 23, 42, 0.08)',
                  fontFamily: "'Times New Roman', Times, serif",
                  color: '#000000'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 12,
                    marginBottom: 14,
                    fontSize: '0.9rem',
                    lineHeight: 1.4
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, textTransform: 'uppercase' }}>
                      TRƯỜNG CAO ĐẲNG BÁCH KHOA NAM SÀI GÒN
                    </div>
                    <div>PHÒNG QUẢN TRỊ THIẾT BỊ - CƠ SỞ VẬT CHẤT</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontWeight: 700, textTransform: 'uppercase' }}>
                      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                    </div>
                    <div style={{ fontWeight: 700 }}>Độc lập - Tự do - Hạnh phúc</div>
                  </div>
                </div>

                <div style={{ textAlign: 'center', margin: '14px 0 14px 0' }}>
                  <div style={{ fontSize: '1.18rem', fontWeight: 700, textTransform: 'uppercase' }}>
                    DANH SÁCH TÀI SẢN KHÔNG IN TEM KIỂM KÊ NĂM {inventoryYear}
                  </div>
                  <div style={{ fontSize: '0.92rem', marginTop: 4 }}>
                    Phạm vi: <strong>{currentSelectionDisplay}</strong> &nbsp;|&nbsp; Thời điểm kiểm kê:{' '}
                    <strong>{timeText}</strong>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: '0.86rem'
                    }}
                  >
                    <thead>
                      <tr style={{ background: '#f1f5f9' }}>
                        <th style={{ border: '1px solid #334155', padding: '6px 6px', textAlign: 'center', width: 42 }}>STT</th>
                        <th style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'left', width: 105 }}>Mã TS</th>
                        <th style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'left' }}>Tên tài sản</th>
                        <th style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'left', width: 155 }}>Đơn vị / Khoa</th>
                        <th style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'left', width: 140 }}>Vị trí / Phòng</th>
                        <th style={{ border: '1px solid #334155', padding: '6px 6px', textAlign: 'center', width: 52 }}>ĐVT</th>
                        <th style={{ border: '1px solid #334155', padding: '6px 6px', textAlign: 'center', width: 46 }}>SL</th>
                        <th style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'left', width: 170 }}>Lý do không in tem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredExcludedFileRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={8}
                            style={{ border: '1px solid #334155', padding: '20px', textAlign: 'center', color: '#64748b' }}
                          >
                            Không có tài sản nào phù hợp trong danh sách không in tem.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {filteredExcludedFileRows.map((row, idx) => (
                            <tr key={`${row.code}-${idx}`}>
                              <td style={{ border: '1px solid #334155', padding: '5px 6px', textAlign: 'center' }}>{row.stt}</td>
                              <td style={{ border: '1px solid #334155', padding: '5px 8px' }}>{row.code}</td>
                              <td style={{ border: '1px solid #334155', padding: '5px 8px', fontWeight: 700 }}>{row.name}</td>
                              <td style={{ border: '1px solid #334155', padding: '5px 8px' }}>{row.departmentName}</td>
                              <td style={{ border: '1px solid #334155', padding: '5px 8px' }}>{row.locationPath}</td>
                              <td style={{ border: '1px solid #334155', padding: '5px 6px', textAlign: 'center' }}>{row.unit}</td>
                              <td style={{ border: '1px solid #334155', padding: '5px 6px', textAlign: 'center', fontWeight: 700 }}>
                                {row.qty}
                              </td>
                              <td style={{ border: '1px solid #334155', padding: '5px 8px' }}>{row.reason}</td>
                            </tr>
                          ))}
                          <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                            <td colSpan={6} style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right' }}>
                              TỔNG CỘNG ({filteredExcludedFileRows.length} danh mục)
                            </td>
                            <td style={{ border: '1px solid #334155', padding: '6px 6px', textAlign: 'center' }}>
                              {filteredExcludedFileRows.reduce((sum, r) => sum + r.qty, 0)}
                            </td>
                            <td style={{ border: '1px solid #334155', padding: '6px 8px' }}>&nbsp;</td>
                          </tr>
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hộp xem thử đúng bức ảnh PNG độc lập sẽ hiện ra trên điện thoại khi quét Mã QR */}
      {previewCardImgUrl && (
        <div
          className="qr-lightbox-overlay"
          onClick={() => {
            setPreviewCardImgUrl('');
            setPreviewCardCode('');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1500,
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            cursor: 'zoom-out'
          }}
        >
          <div style={{ color: '#e2e8f0', fontSize: '0.85rem', marginBottom: 10, fontWeight: 600 }}>
            Hình ảnh hiển thị khi quét Mã QR ({previewCardCode}) — Nhấn bất kỳ đâu để đóng
          </div>
          <img
            src={previewCardImgUrl}
            alt={`Hình ảnh tài sản ${previewCardCode}`}
            className="qr-lightbox-img"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxHeight: '86vh',
              maxWidth: '94vw',
              width: 'auto',
              height: 'auto',
              borderRadius: '8px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)'
            }}
          />
        </div>
      )}
    </div>
  );
}
