// src/pages/InventoryFormC53Page.jsx
// Trang Quản Lý, Xem Trực Tiếp, Lưu Lịch Sử Hằng Năm & Xuất "BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH" (Mẫu số: C53-HD)
// Tự động đồng bộ theo thời gian thực với mọi thao tác thêm, xóa, sửa số lượng, điều chuyển, thu hồi, thanh lý tại Danh mục tài sản

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/common/Modal';
import SharedFilterBar from '../components/common/SharedFilterBar';
import {
  cleanText,
  sortDepartments,
  isKhoaDepartment,
  removeVietnameseDiacritics,
  ASSET_CATEGORIES,
  UNCLASSIFIED_CATEGORY_LABEL
} from '../utils/normalize';
import {
  hasActiveSharedAssetFilters,
  matchesC53RowFilter,
  findMatchingDepartment,
  groupRoomsByCampus
} from '../utils/sharedFilterHelper';
import {
  parseLocationParts,
  normalizeLocationPath,
  isUnassignedLocationPath
} from '../utils/locationTreeHelper';
import {
  DEFAULT_C53_COMMITTEE,
  defaultInspectionTimeText,
  getDefaultRepresentative,
  isQttbDepartment,
  isWarehouseDepartment,
  computeDepartmentC53Form,
  printC53Form,
  exportC53ToExcel,
  exportC53ToWord,
  printPersonalAssetsForm,
  exportPersonalAssetsToExcel,
  exportPersonalAssetsToWord
} from '../utils/c53LedgerHelper';
import { showToast } from '../utils/toastBus';
import {
  ClipboardCheck,
  Printer,
  FileSpreadsheet,
  FileText,
  Calendar,
  Building2,
  Settings,
  Archive,
  ArrowRightCircle,
  RotateCcw,
  Plus,
  Trash2,
  History,
  CheckCircle,
  Edit3,
  Search,
  ChevronUp,
  ChevronDown
} from 'lucide-react';

export default function InventoryFormC53Page({ setActiveTab }) {
  const {
    assets = [],
    departments = [],
    c53Events = [],
    c53Config = {},
    c53TargetDept,
    setC53TargetDept,
    sharedFilters,
    updateSharedFilter,
    movementFlagsByAssetId,
    updateC53CommitteeForYear,
    updateC53DeptMeta,
    archiveAndRolloverC53Year,
    reopenC53Year,
    deleteC53ArchivedSnapshot,
    clearC53ArchivedSnapshots
  } = useAssets();
  const { currentUser, permissions } = useAuth();
  const isSuperAdmin = Boolean(permissions?.isSuperAdmin);
  const [isControlsCollapsed, setIsControlsCollapsed] = useState(false);

  const activeLedgerYear = Number(c53Config?.activeLedgerYear) || new Date().getFullYear();
  const activeReportYear =
    Number(c53Config?.activeReportYear) ||
    (Math.max(activeLedgerYear, new Date().getFullYear()) + 1);

  // Tổng hợp danh sách tất cả Phòng/Khoa (cả từ cây phòng ban lẫn từ dữ liệu tài sản/sự kiện)
  const allDepartments = useMemo(() => {
    const map = new Map();
    (departments || []).forEach(d => {
      if (d?.name) {
        map.set(cleanText(d.name).toLowerCase(), d);
      }
    });
    (assets || []).forEach(a => {
      const dName = cleanText(a?.departmentName);
      if (!dName || cleanText(a?.departmentId).toUpperCase() === 'KHO_TONG') return;
      const key = dName.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: a.departmentId || `dept-auto-${key}`,
          code: '',
          name: dName,
          manager: a.responsiblePerson || ''
        });
      }
    });
    (c53Events || []).forEach(ev => {
      const dName = cleanText(ev?.departmentName);
      if (!dName || cleanText(ev?.departmentId).toUpperCase() === 'KHO_TONG') return;
      const key = dName.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: ev.departmentId || `dept-ev-${key}`,
          code: '',
          name: dName,
          manager: ''
        });
      }
    });

    const sorted = sortDepartments(Array.from(map.values()), assets);
    const hasQttbDept = sorted.some(d => isQttbDepartment(d));
    // Nếu có Phòng QTTB thì ẩn đơn vị Kho rời khỏi danh sách chọn (vì tài sản Kho tự động gộp vào P.QTTB)
    const consolidated = hasQttbDept
      ? sorted.filter(d => !isWarehouseDepartment(d.id, d.name))
      : sorted;

    if (!isSuperAdmin) {
      const uId = cleanText(currentUser?.departmentId).toLowerCase();
      const uName = cleanText(currentUser?.departmentName || currentUser?.department).toLowerCase();
      return consolidated.filter(
        d =>
          (uId && cleanText(d.id).toLowerCase() === uId) ||
          (uName && cleanText(d.name).toLowerCase() === uName)
      );
    }

    return consolidated;
  }, [departments, assets, c53Events, isSuperAdmin, currentUser]);

  const { phongList, khoaList } = useMemo(() => {
    const phong = [];
    const khoa = [];
    allDepartments.forEach(d => {
      if (isKhoaDepartment(d.name)) khoa.push(d);
      else phong.push(d);
    });
    return { phongList: phong, khoaList: khoa };
  }, [allDepartments]);

  const [localFallbackDeptKey, setLocalFallbackDeptKey] = useState('');
  const selectedYear = Number(sharedFilters?.c53Year) || activeReportYear;
  const setSelectedYear = (yr) => updateSharedFilter({ c53Year: Number(yr) });
  const groupMode = sharedFilters?.c53GroupMode || 'auto'; // 'auto' | 'single' | 'by_room'
  const [reportTabMode, setReportTabMode] = useState(() =>
    sharedFilters?.category === 'Tài sản cá nhân' ? 'personal' : 'c53'
  ); // 'c53' | 'personal'
  const [viewingSnapshot, setViewingSnapshot] = useState(null);
  const [highlightChanges, setHighlightChanges] = useState(false);
  const [showCostValues, setShowCostValues] = useState(false); // Mẫu C53-HD mặc định gọn như hình 1, có thể bật hiện Nguyên giá 1 chạm

  // Tự động đồng bộ chế độ xem khi người dùng lọc Phân loại = "Tài sản cá nhân" hoặc chọn phân loại khác
  const prevSharedCategoryRef = useRef(sharedFilters?.category || 'ALL');
  useEffect(() => {
    const curCat = sharedFilters?.category || 'ALL';
    if (curCat === 'Tài sản cá nhân') {
      setReportTabMode('personal');
    } else if (
      (curCat !== 'ALL' && curCat !== '') ||
      prevSharedCategoryRef.current === 'Tài sản cá nhân'
    ) {
      setReportTabMode('c53');
    }
    prevSharedCategoryRef.current = curCat;
  }, [sharedFilters?.category]);

  const handleReportTabModeChange = (nextMode) => {
    const curCat = sharedFilters?.category || 'ALL';
    if (nextMode === 'c53' && curCat === 'Tài sản cá nhân') {
      updateSharedFilter({ category: 'ALL' });
    } else if (nextMode === 'personal' && curCat !== 'ALL' && curCat !== 'Tài sản cá nhân') {
      updateSharedFilter({ category: 'ALL' });
    }
    setReportTabMode(nextMode);
  };

  // Nhận chuyển hướng mở nhanh đúng Phòng/Khoa từ Danh mục tài sản hoặc Cây Phòng/Ban
  useEffect(() => {
    if (c53TargetDept && allDepartments.length > 0) {
      const matched =
        findMatchingDepartment(c53TargetDept, allDepartments, assets) ||
        (isWarehouseDepartment('', c53TargetDept) ? allDepartments.find(d => isQttbDepartment(d)) : null);
      if (matched) {
        updateSharedFilter({ dept: matched.name, location: 'ALL', campus: 'ALL', slipScope: '' });
        setLocalFallbackDeptKey(matched.id || matched.name);
        setViewingSnapshot(null);
      }
      setC53TargetDept('');
    }
  }, [c53TargetDept, allDepartments, assets, setC53TargetDept, updateSharedFilter]);

  // Đồng bộ năm biên bản hiện hành chỉ khi activeReportYear thực sự thay đổi (không ghi đè khi chuyển tab)
  const prevActiveReportYearRef = useRef(activeReportYear);
  useEffect(() => {
    if (prevActiveReportYearRef.current !== activeReportYear) {
      prevActiveReportYearRef.current = activeReportYear;
      updateSharedFilter({ c53Year: activeReportYear });
      setViewingSnapshot(null);
    }
  }, [activeReportYear, updateSharedFilter]);

  const activeDept = useMemo(() => {
    const sharedDept = sharedFilters?.dept;
    if (isSuperAdmin && sharedDept && sharedDept !== 'ALL') {
      const matched =
        findMatchingDepartment(sharedDept, allDepartments, assets) ||
        (isWarehouseDepartment('', sharedDept) ? allDepartments.find(d => isQttbDepartment(d)) : null);
      if (matched) return matched;
    }
    if (localFallbackDeptKey) {
      const found = allDepartments.find(
        d => d.id === localFallbackDeptKey || cleanText(d.name).toLowerCase() === cleanText(localFallbackDeptKey).toLowerCase()
      );
      if (found) return found;
    }
    const sharedLoc = sharedFilters?.location;
    if (sharedLoc && sharedLoc !== 'ALL' && sharedLoc !== 'UNASSIGNED') {
      if (sharedLoc === 'WAREHOUSE' || sharedLoc === 'WAREHOUSE_UNASSIGNED') {
        const qttbDept = allDepartments.find(d => isQttbDepartment(d));
        if (qttbDept) return qttbDept;
      }
      const normTarget = normalizeLocationPath(sharedLoc);
      const assetAtLoc = (assets || []).find(a => {
        const aLoc = normalizeLocationPath(a?.locationPath);
        return aLoc && (aLoc === normTarget || aLoc.startsWith(`${normTarget} > `));
      });
      if (assetAtLoc?.departmentName) {
        const matchedLocDept =
          findMatchingDepartment(assetAtLoc.departmentName, allDepartments, assets) ||
          (isWarehouseDepartment(assetAtLoc.departmentId, assetAtLoc.departmentName)
            ? allDepartments.find(d => isQttbDepartment(d))
            : null);
        if (matchedLocDept) return matchedLocDept;
      }
    }
    return allDepartments[0] || null;
  }, [isSuperAdmin, sharedFilters?.dept, sharedFilters?.location, localFallbackDeptKey, allDepartments, assets]);

  // Danh sách các năm kiểm kê (bao gồm các năm lịch sử trước đây, năm hiện hành, và năm kế tiếp)
  const yearOptions = useMemo(() => {
    const currentRealYear = new Date().getFullYear();
    const minBase = Math.min(currentRealYear - 2, activeLedgerYear - 2, activeReportYear - 2);
    const maxBase = Math.max(currentRealYear + 2, activeLedgerYear + 2, activeReportYear + 2);
    const set = new Set();
    for (let y = minBase; y <= maxBase; y++) set.add(y);
    set.add(selectedYear);
    (c53Events || []).forEach(ev => {
      if (ev?.year && !isNaN(Number(ev.year))) set.add(Number(ev.year));
    });
    (c53Config?.archivedSnapshots || []).forEach(sn => {
      if (sn?.year && !isNaN(Number(sn.year))) set.add(Number(sn.year));
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [c53Events, c53Config?.archivedSnapshots, activeLedgerYear, activeReportYear, selectedYear]);

  const deptLookupKey = useMemo(
    () => cleanText(activeDept?.id || activeDept?.name || 'default').toLowerCase(),
    [activeDept]
  );

  const currentDeptMeta = useMemo(() => {
    const fullKey = `${selectedYear}|||${deptLookupKey}`;
    return (c53Config?.deptMetaByYear || {})[fullKey] || {};
  }, [c53Config?.deptMetaByYear, selectedYear, deptLookupKey]);

  const currentYearCommitteeObj = useMemo(() => {
    return (c53Config?.committeeByYear || {})[String(selectedYear)] || {};
  }, [c53Config?.committeeByYear, selectedYear]);

  const effectiveCommittee = useMemo(() => {
    if (Array.isArray(currentYearCommitteeObj.members) && currentYearCommitteeObj.members.length > 0) {
      return currentYearCommitteeObj.members;
    }
    return DEFAULT_C53_COMMITTEE;
  }, [currentYearCommitteeObj]);

  const effectiveTimeText = useMemo(() => {
    return (
      cleanText(currentDeptMeta.timeText) ||
      cleanText(currentYearCommitteeObj.timeText) ||
      defaultInspectionTimeText(selectedYear)
    );
  }, [currentDeptMeta.timeText, currentYearCommitteeObj.timeText, selectedYear]);

  const effectiveRepInfo = useMemo(() => {
    const def = getDefaultRepresentative(activeDept);
    return {
      repPrefix: currentDeptMeta.repPrefix || def.repPrefix,
      repName: currentDeptMeta.repName || def.repName,
      repPosition: currentDeptMeta.repPosition || def.repPosition,
      signatureTitle: currentDeptMeta.signatureTitle || def.signatureTitle
    };
  }, [activeDept, currentDeptMeta]);

  // Tính toán dữ liệu bảng Form C53-HD của Phòng/Khoa tại Năm Biên bản đang chọn
  const liveFormResult = useMemo(() => {
    return computeDepartmentC53Form({
      dept: activeDept,
      year: selectedYear,
      assets,
      c53Events,
      c53Meta: currentDeptMeta,
      groupMode
    });
  }, [activeDept, selectedYear, assets, c53Events, currentDeptMeta, groupMode]);

  const isViewingSnapshot = Boolean(viewingSnapshot?.snapshotData);
  const displayDept = isViewingSnapshot ? (viewingSnapshot.snapshotData.dept || activeDept) : activeDept;
  const displaySaveYear = isViewingSnapshot
    ? (Number(viewingSnapshot.snapshotData.saveYear || viewingSnapshot.year) || selectedYear)
    : selectedYear;
  const displayCommittee = isViewingSnapshot
    ? (viewingSnapshot.snapshotData.committee || effectiveCommittee)
    : effectiveCommittee;
  const displayTimeText = isViewingSnapshot
    ? (viewingSnapshot.snapshotData.timeText || effectiveTimeText)
    : effectiveTimeText;
  const displayRepInfo = isViewingSnapshot
    ? (viewingSnapshot.snapshotData.repInfo || effectiveRepInfo)
    : effectiveRepInfo;
  const baseFormResult = useMemo(() => {
    if (!isViewingSnapshot) return liveFormResult;
    const rawSections = viewingSnapshot.snapshotData.sections || [];
    const extractedPersonal = [];
    const cleanedSections = rawSections
      .map(sec => {
        const keptRows = [];
        (sec.rows || []).forEach(r => {
          if (r?.assetCategory === 'Tài sản cá nhân') {
            extractedPersonal.push(r);
          } else {
            keptRows.push(r);
          }
        });
        if (keptRows.length === 0) return null;
        return {
          ...sec,
          rows: keptRows.map((r, idx) => ({ ...r, stt: idx + 1 }))
        };
      })
      .filter(Boolean);
    const snapFlatRows = cleanedSections.flatMap(s => s.rows || []);
    const snapPersonalRows = Array.isArray(viewingSnapshot.snapshotData.personalRows)
      ? viewingSnapshot.snapshotData.personalRows
      : extractedPersonal.map((r, idx) => ({ ...r, stt: idx + 1 }));
    const recalculatedTotals = snapFlatRows.reduce(
      (acc, r) => ({
        bookQty: acc.bookQty + (Number(r.bookQty) || 0),
        bookValue: acc.bookValue + (Number(r.bookValue) || 0),
        actualQty: acc.actualQty + (Number(r.actualQty) || 0),
        actualValue: acc.actualValue + (Number(r.actualValue) || 0),
        diffQty: acc.diffQty + (Number(r.diffQty) || 0),
        diffValue: acc.diffValue + (Number(r.diffValue) || 0),
        changedCount: acc.changedCount + (r.isHighlighted ? 1 : 0)
      }),
      { bookQty: 0, bookValue: 0, actualQty: 0, actualValue: 0, diffQty: 0, diffValue: 0, changedCount: 0 }
    );
    return {
      year: displaySaveYear,
      sections: cleanedSections,
      flatRows: snapFlatRows,
      personalRows: snapPersonalRows,
      totals: Array.isArray(viewingSnapshot.snapshotData.personalRows)
        ? (viewingSnapshot.snapshotData.totals || liveFormResult.totals)
        : recalculatedTotals
    };
  }, [isViewingSnapshot, viewingSnapshot, liveFormResult, displaySaveYear]);

  const assetByIdMap = useMemo(() => {
    const map = new Map();
    (assets || []).forEach(a => {
      if (a?.id) map.set(a.id, a);
    });
    return map;
  }, [assets]);

  // Danh sách phòng/vị trí có trong biên bản của đơn vị đang chọn
  const c53RoomOptions = useMemo(() => {
    const roomMap = new Map();
    let unassignedCount = 0;
    const allUnitRows = [...(baseFormResult.flatRows || []), ...(baseFormResult.personalRows || [])];
    allUnitRows.forEach(r => {
      const liveAsset = assetByIdMap.get(r.assetId);
      const isWhRow =
        (liveAsset && isWarehouseDepartment(liveAsset.departmentId, liveAsset.departmentName)) ||
        /^kho(\s|$|-|\()/i.test(removeVietnameseDiacritics(cleanText(r.roomLabel || '')).toLowerCase());

      if (isUnassignedLocationPath(r.locationPath)) {
        if (isWhRow) {
          const existingWh = roomMap.get('WAREHOUSE_UNASSIGNED');
          if (existingWh) existingWh.count += 1;
          else roomMap.set('WAREHOUSE_UNASSIGNED', { value: 'WAREHOUSE_UNASSIGNED', label: 'Kho', fullPath: 'Kho', isKho: true, count: 1 });
        } else {
          unassignedCount += 1;
        }
        return;
      }
      const parts = parseLocationParts(r.locationPath);
      if (parts.length === 0) {
        if (isWhRow) {
          const existingWh = roomMap.get('WAREHOUSE_UNASSIGNED');
          if (existingWh) existingWh.count += 1;
          else roomMap.set('WAREHOUSE_UNASSIGNED', { value: 'WAREHOUSE_UNASSIGNED', label: 'Kho', fullPath: 'Kho', isKho: true, count: 1 });
        } else {
          unassignedCount += 1;
        }
        return;
      }
      const fullPath = parts.join(' > ');
      const normPath = fullPath.toLowerCase();
      const leaf = parts[parts.length - 1];
      const campus = parts.length > 1 ? parts[0] : '';
      const displayLabel =
        campus && campus.toLowerCase() !== leaf.toLowerCase() && !leaf.toLowerCase().includes(`(${campus.toLowerCase()})`)
          ? `${leaf} (${campus})`
          : leaf;
      const isKho = isWhRow || /^kho(\s|$|-|\()/i.test(removeVietnameseDiacritics(cleanText(leaf)).toLowerCase());
      const existing = roomMap.get(normPath);
      if (existing) existing.count += 1;
      else roomMap.set(normPath, { value: normPath, label: displayLabel, leafName: leaf, campusName: campus, fullPath, isKho, count: 1 });
    });
    const list = Array.from(roomMap.values()).sort((a, b) => {
      if (Boolean(a.isKho) !== Boolean(b.isKho)) return a.isKho ? -1 : 1;
      return a.label.localeCompare(b.label, 'vi', { numeric: true });
    });
    return { rooms: list, unassignedCount };
  }, [baseFormResult.flatRows, baseFormResult.personalRows, assetByIdMap]);

  const c53CampusGroups = useMemo(
    () => groupRoomsByCampus(c53RoomOptions.rooms),
    [c53RoomOptions.rooms]
  );

  const hasSubAttributeFilters = useMemo(() => {
    return hasActiveSharedAssetFilters({ ...sharedFilters, dept: 'ALL' });
  }, [sharedFilters]);

  // Áp dụng các bộ lọc đồng bộ (Vị trí, Phân loại, Tìm kiếm, Tình trạng, Trạng thái, ...) lên các dòng C53-HD
  const formResult = useMemo(() => {
    if (!hasSubAttributeFilters) return baseFormResult;

    const filteredSections = (baseFormResult.sections || [])
      .map(sec => {
        const matchedRows = (sec.rows || []).filter(row =>
          matchesC53RowFilter(row, assetByIdMap.get(row.assetId), sharedFilters, { movementFlagsByAssetId })
        );
        if (matchedRows.length === 0) return null;
        return {
          ...sec,
          rows: matchedRows.map((r, idx) => ({ ...r, stt: idx + 1 }))
        };
      })
      .filter(Boolean);

    const flatRows = filteredSections.flatMap(s => s.rows);
    const totals = flatRows.reduce(
      (acc, r) => ({
        bookQty: acc.bookQty + (Number(r.bookQty) || 0),
        bookValue: acc.bookValue + (Number(r.bookValue) || 0),
        actualQty: acc.actualQty + (Number(r.actualQty) || 0),
        actualValue: acc.actualValue + (Number(r.actualValue) || 0),
        diffQty: acc.diffQty + (Number(r.diffQty) || 0),
        diffValue: acc.diffValue + (Number(r.diffValue) || 0),
        changedCount: acc.changedCount + (r.isHighlighted ? 1 : 0)
      }),
      { bookQty: 0, bookValue: 0, actualQty: 0, actualValue: 0, diffQty: 0, diffValue: 0, changedCount: 0 }
    );

    return {
      ...baseFormResult,
      sections: filteredSections,
      flatRows,
      totals
    };
  }, [baseFormResult, hasSubAttributeFilters, assetByIdMap, sharedFilters, movementFlagsByAssetId]);

  // Modal cấu hình Ban kiểm kê & Đại diện đơn vị
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [draftTimeText, setDraftTimeText] = useState('');
  const [draftMembers, setDraftMembers] = useState([]);
  const [draftRep, setDraftRep] = useState({ repPrefix: 'Ông/Bà:', repName: '', repPosition: '', signatureTitle: '' });

  // Modal xem lịch sử các bản chốt sổ & xác nhận Chốt sổ sang năm sau
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isRolloverConfirmOpen, setIsRolloverConfirmOpen] = useState(false);

  // Chỉnh sửa nhanh ô Năm sử dụng / Ghi chú / % Giá trị còn lại ngay trên bảng
  const [editingNoteRow, setEditingNoteRow] = useState(null);
  const [useYearInputVal, setUseYearInputVal] = useState('');
  const [noteInputVal, setNoteInputVal] = useState('');
  const [pctInputVal, setPctInputVal] = useState('');

  const handleOpenConfig = () => {
    if (isViewingSnapshot) {
      showToast('Đang xem bản lưu lịch sử. Hãy quay lại chế độ trực tiếp để chỉnh sửa cấu hình.', 'info');
      return;
    }
    setDraftTimeText(effectiveTimeText);
    setDraftMembers(effectiveCommittee.map(m => ({ ...m })));
    setDraftRep({ ...effectiveRepInfo });
    setIsConfigOpen(true);
  };

  const handleSaveConfig = (e) => {
    e.preventDefault();
    updateC53CommitteeForYear(selectedYear, {
      timeText: draftTimeText,
      members: draftMembers.filter(m => cleanText(m.name))
    });
    updateC53DeptMeta(selectedYear, deptLookupKey, {
      timeText: draftTimeText,
      repPrefix: draftRep.repPrefix,
      repName: draftRep.repName,
      repPosition: draftRep.repPosition,
      signatureTitle: draftRep.signatureTitle
    });
    setIsConfigOpen(false);
  };

  const handleOpenRowEdit = (row) => {
    if (isViewingSnapshot) {
      showToast('Đang xem bản lưu lịch sử. Hãy quay lại chế độ trực tiếp để chỉnh sửa dòng.', 'info');
      return;
    }
    const baseRow = (reportTabMode === 'personal'
      ? personalRows.find(pr => pr.rowKey === row.rowKey)
      : null) || row;
    setEditingNoteRow(baseRow);
    setUseYearInputVal(baseRow.useYear || '');
    setNoteInputVal(baseRow.note || '');
    setPctInputVal(baseRow.bookRemainingPct || '');
  };

  const handleSaveRowEdit = (e) => {
    e.preventDefault();
    if (!editingNoteRow) return;
    const trimmedNote = noteInputVal.trim();
    const trimmedUseYear = useYearInputVal.trim();
    const trimmedPct = pctInputVal.trim();

    updateC53DeptMeta(selectedYear, deptLookupKey, {
      customNotesByRowKey: {
        [editingNoteRow.rowKey]: trimmedNote === (editingNoteRow.autoNote || '') ? null : trimmedNote
      },
      customUseYearByRowKey: {
        [editingNoteRow.rowKey]: trimmedUseYear === (editingNoteRow.autoUseYear || '') ? null : trimmedUseYear
      },
      customRemainingPctByRowKey: {
        [editingNoteRow.rowKey]: trimmedPct === '' ? null : trimmedPct
      }
    });
    showToast(`Đã cập nhật lên Form Năm ${selectedYear}`, 'success');
    setEditingNoteRow(null);
  };

  const handleResetRowNoteToAuto = () => {
    if (!editingNoteRow) return;
    setUseYearInputVal(editingNoteRow.autoUseYear || '');
    setNoteInputVal(editingNoteRow.autoNote || '');
    updateC53DeptMeta(selectedYear, deptLookupKey, {
      customNotesByRowKey: { [editingNoteRow.rowKey]: null },
      customUseYearByRowKey: { [editingNoteRow.rowKey]: null }
    });
    showToast('Đã khôi phục mặc định cho dòng trên Form C53-HD', 'info');
  };

  const exportPayload = {
    dept: displayDept,
    year: displaySaveYear,
    sections: formResult.sections,
    totals: formResult.totals,
    committee: displayCommittee,
    timeText: displayTimeText,
    repInfo: displayRepInfo,
    highlightChanges,
    showCostValues
  };

  // Danh sách Tài sản cá nhân của Phòng/Khoa đang chọn (tách khỏi bảng chính C53-HD)
  const personalRows = useMemo(() => {
    const basePersonal = baseFormResult.personalRows || [];
    const filtered = hasSubAttributeFilters
      ? basePersonal.filter(row =>
          matchesC53RowFilter(row, assetByIdMap.get(row.assetId), sharedFilters, { movementFlagsByAssetId })
        )
      : basePersonal;
    return filtered.map((r, idx) => ({ ...r, stt: idx + 1 }));
  }, [baseFormResult.personalRows, hasSubAttributeFilters, assetByIdMap, sharedFilters, movementFlagsByAssetId]);

  const personalTotals = useMemo(() => {
    return personalRows.reduce(
      (acc, r) => ({
        bookQty: acc.bookQty + (Number(r.bookQty) || 0),
        bookValue: acc.bookValue + (Number(r.bookValue) || 0),
        actualQty: acc.actualQty + (Number(r.actualQty) || 0),
        actualValue: acc.actualValue + (Number(r.actualValue) || 0),
        diffQty: acc.diffQty + (Number(r.diffQty) || 0),
        diffValue: acc.diffValue + (Number(r.diffValue) || 0),
        changedCount: acc.changedCount + (r.isHighlighted ? 1 : 0)
      }),
      { bookQty: 0, bookValue: 0, actualQty: 0, actualValue: 0, diffQty: 0, diffValue: 0, changedCount: 0 }
    );
  }, [personalRows]);

  const personalExportPayload = useMemo(() => {
    const enrichedRows = personalRows.map(r => {
      const userTag = r.currentUser ? `Người sử dụng: ${r.currentUser}` : '';
      let note = cleanText(r.note);
      if (userTag && !note.toLowerCase().includes(r.currentUser.toLowerCase())) {
        note = note ? `${userTag} • ${note}` : userTag;
      }
      return { ...r, note };
    });

    return {
      dept: displayDept,
      year: displaySaveYear,
      rows: enrichedRows,
      highlightChanges
    };
  }, [personalRows, displayDept, displaySaveYear, highlightChanges]);

  const isPersonalMode = reportTabMode === 'personal';
  const activeFlatRows = isPersonalMode ? personalRows : formResult.flatRows;
  const activeTotals = isPersonalMode ? personalTotals : formResult.totals;

  const handlePrint = () => {
    if (isPersonalMode) {
      printPersonalAssetsForm(personalExportPayload);
      return;
    }
    printC53Form(exportPayload);
  };

  const handleExportExcel = () => {
    if (isPersonalMode) {
      const fName = exportPersonalAssetsToExcel(personalExportPayload);
      showToast(`Đã tải xuống file Excel Bảng Tài Sản Cá Nhân: ${fName}`, 'success', {
        title: 'Xuất Excel Tài sản cá nhân thành công'
      });
      return;
    }
    const fName = exportC53ToExcel(exportPayload);
    showToast(`Đã tải xuống file Excel: ${fName} (đã gắn sẵn công thức Chênh lệch = Kiểm kê - Sổ KT)`, 'success', {
      title: 'Xuất Excel C53-HD thành công'
    });
  };

  const handleExportWord = () => {
    if (isPersonalMode) {
      const fName = exportPersonalAssetsToWord(personalExportPayload);
      showToast(`Đã tải xuống file Word Bảng Tài Sản Cá Nhân: ${fName}`, 'success', {
        title: 'Xuất Word Tài sản cá nhân thành công'
      });
      return;
    }
    const fName = exportC53ToWord(exportPayload);
    showToast(`Đã tải xuống file Word: ${fName}`, 'success', {
      title: 'Xuất Word C53-HD thành công'
    });
  };

  const buildCompactSnapshotData = () => ({
    dept: {
      id: activeDept?.id || '',
      name: activeDept?.name || '',
      manager: activeDept?.manager || ''
    },
    dataYear: selectedYear,
    saveYear: selectedYear,
    groupMode,
    sections: (formResult.sections || []).map(sec => ({
      roman: sec.roman,
      title: sec.title,
      rows: (sec.rows || []).map(({ eventsInYear: _dropEvents, ...restRow }) => restRow)
    })),
    personalRows: personalRows.map(({ eventsInYear: _dropEvents, ...restRow }) => restRow),
    totals: formResult.totals,
    committee: effectiveCommittee,
    timeText: effectiveTimeText,
    repInfo: effectiveRepInfo
  });

  const handleSaveHistoryOnly = () => {
    if (!activeDept || isViewingSnapshot) return;
    archiveAndRolloverC53Year({
      year: selectedYear,
      dataYear: selectedYear,
      advanceToNextYear: false,
      deptId: activeDept.id || '',
      deptName: activeDept.name,
      summary: {
        rowCount: formResult.flatRows.length,
        bookQty: formResult.totals.bookQty,
        actualQty: formResult.totals.actualQty,
        diffQty: formResult.totals.diffQty
      },
      snapshotData: buildCompactSnapshotData()
    });
  };

  const handleConfirmRollover = () => {
    archiveAndRolloverC53Year({
      year: selectedYear,
      dataYear: selectedYear,
      advanceToNextYear: true,
      deptId: '',
      deptName: 'Toàn trường',
      summary: {
        rowCount: formResult.flatRows.length,
        bookQty: formResult.totals.bookQty,
        actualQty: formResult.totals.actualQty,
        diffQty: formResult.totals.diffQty
      }
    });
    setIsRolloverConfirmOpen(false);
    setViewingSnapshot(null);
    setSelectedYear(selectedYear + 1);
  };

  const formatNum = (val) => {
    if (!showCostValues) return '';
    const n = Number(val) || 0;
    if (n === 0) return '';
    return new Intl.NumberFormat('vi-VN').format(n);
  };

  const yearStatusBadge = (() => {
    if (isViewingSnapshot) {
      return {
        text: `Bản lưu lịch sử: Năm ${displaySaveYear}`,
        bg: '#fef3c7',
        color: '#92400e',
        border: '#fcd34d'
      };
    }
    if (selectedYear < activeReportYear) {
      return {
        text: `Lịch sử đã giữ nguyên (Năm ${selectedYear})`,
        bg: '#f1f5f9',
        color: '#334155',
        border: '#cbd5e1'
      };
    }
    if (selectedYear === activeReportYear) {
      return {
        text: `Biên bản hiện hành (Năm ${selectedYear}) • Cập nhật năm ${selectedYear - 1} tự động ghi vào năm ${selectedYear}`,
        bg: '#dcfce7',
        color: '#15803d',
        border: '#86efac'
      };
    }
    return {
      text: `Xem trước kết chuyển sang Năm ${selectedYear}`,
      bg: '#eff6ff',
      color: '#1d4ed8',
      border: '#93c5fd'
    };
  })();

  return (
    <div className="page-body">
      <div className="sticky-page-controls no-print">
        {/* Header */}
        <div className="page-header no-print">
        <div>
          <h2 className="page-title">
            <ClipboardCheck size={26} color="#1e3a8a" />
            Biên Bản Kiểm Kê Tài Sản Cố Định (Mẫu C53-HD)
          </h2>
          <p className="page-subtitle">
            Cập nhật tài sản ở năm {activeReportYear - 1} tự động ghi nhận vào Biên bản Năm {activeReportYear}, giữ nguyên dữ liệu Biên bản Năm {activeReportYear - 1}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setIsHistoryOpen(true)}
            title="Xem danh sách các bản lưu lịch sử Form theo từng năm"
          >
            <History size={16} color="#475569" />
            Lịch sử lưu ({c53Config?.archivedSnapshots?.length || 0})
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleOpenConfig}
            title="Chỉnh sửa danh sách Ban kiểm kê, Thời điểm kiểm kê và Đại diện Phòng/Khoa"
          >
            <Settings size={16} color="#1e3a8a" />
            Ban kiểm kê & Đại diện
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportWord}
            disabled={!activeDept}
          >
            <FileText size={16} color="#2563eb" />
            Word (.doc)
          </button>

          <button
            type="button"
            className="btn btn-success"
            onClick={handleExportExcel}
            disabled={!activeDept}
            title="Tải file Excel chuẩn C53-HD có sẵn công thức =Theo kiểm kê - Theo sổ kế toán"
          >
            <FileSpreadsheet size={16} />
            Xuất Excel (.xls)
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePrint}
            disabled={!activeDept}
          >
            <Printer size={16} />
            In A4 / Lưu PDF
          </button>
        </div>
      </div>

      {/* Thanh hiển thị bộ lọc đồng bộ toàn hệ thống */}
      <SharedFilterBar onAfterClear={(key) => { if (key === 'ALL' || key === 'dept') setViewingSnapshot(null); }} />

      {/* Thanh điều khiển chọn Phòng/Khoa, Năm lịch sử & Chốt sổ */}
      {!isControlsCollapsed && (
      <div className="card no-print" style={{ marginBottom: 18, padding: '14px 18px' }}>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
          alignItems: 'end'
        }}>
          {/* Chọn Phòng / Khoa */}
          <div>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontWeight: 700 }}>
              <Building2 size={15} />
              1. Chọn Phòng / Khoa kiểm kê (*)
            </label>
            <select
              className="form-select"
              value={activeDept ? (activeDept.id || activeDept.name) : ''}
              onChange={(e) => {
                const val = e.target.value;
                const chosen = allDepartments.find(
                  d => (d.id || d.name) === val || cleanText(d.name).toLowerCase() === cleanText(val).toLowerCase()
                );
                setLocalFallbackDeptKey(val);
                if (isSuperAdmin && chosen) {
                  updateSharedFilter({
                    dept: chosen.name,
                    location: 'ALL',
                    campus: 'ALL',
                    slipScope: ''
                  });
                }
                setViewingSnapshot(null);
              }}
              disabled={!isSuperAdmin && allDepartments.length <= 1}
              style={{ fontWeight: 700 }}
            >
              {phongList.length > 0 && (
                <optgroup label="── KHỐI PHÒNG / BAN CHỨC NĂNG ──">
                  {phongList.map(d => (
                    <option key={d.id || d.name} value={d.id || d.name}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {khoaList.length > 0 && (
                <optgroup label="── KHỐI KHOA ĐÀO TẠO ──">
                  {khoaList.map(d => (
                    <option key={d.id || d.name} value={d.id || d.name}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          {/* Chọn Năm Biên bản kiểm kê */}
          <div>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontWeight: 700 }}>
              <Calendar size={15} />
              2. Năm Biên bản (Xem hiện tại & lịch sử)
            </label>
            <select
              className="form-select"
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(Number(e.target.value));
                setViewingSnapshot(null);
              }}
              style={{ fontWeight: 700 }}
            >
              {yearOptions.map(y => (
                <option key={y} value={y}>
                  Năm {y}{' '}
                  {y === activeReportYear
                    ? `(Hiện hành — Nhận cập nhật ${y - 1})`
                    : y < activeReportYear
                    ? '(Lịch sử — Giữ nguyên dữ liệu)'
                    : '(Kết chuyển năm sau)'}
                </option>
              ))}
            </select>
          </div>

          {/* Chọn loại bảng xem: Biên bản C53-HD hoặc Tài sản cá nhân */}
          <div>
            <label className="form-label" style={{ fontWeight: 700, color: '#334155' }}>
              3. Chọn loại biên bản xem
            </label>
            <select
              className="form-select"
              value={reportTabMode}
              onChange={(e) => handleReportTabModeChange(e.target.value)}
              style={{
                fontWeight: 700,
                ...(isPersonalMode
                  ? { borderColor: '#f472b6', background: '#fdf2f8', color: '#9d174d' }
                  : {})
              }}
            >
              <option value="c53">
                Biên bản C53-HD ({formResult.flatRows.length} mục)
              </option>
              <option value="personal">
                Tài sản cá nhân ({personalRows.length} mục)
              </option>
            </select>
          </div>

          {/* Nút lưu lịch sử & Chốt sổ chuyển sang năm sau */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleSaveHistoryOnly}
              disabled={!activeDept || isViewingSnapshot}
              title={`Lưu bản ghi lịch sử Biên bản Năm ${selectedYear}`}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              <Archive size={15} />
              Lưu lịch sử
            </button>

            {isSuperAdmin && selectedYear === activeReportYear && !isViewingSnapshot && (
              <button
                type="button"
                className="btn"
                style={{
                  flex: 1.3,
                  justifyContent: 'center',
                  background: '#059669',
                  color: '#ffffff',
                  fontWeight: 700
                }}
                onClick={() => setIsRolloverConfirmOpen(true)}
                title={`Chốt sổ năm ${selectedYear} và chuyển cột Theo kiểm kê sang cột Theo sổ kế toán của năm ${selectedYear + 1}`}
              >
                <ArrowRightCircle size={15} />
                Chốt sang năm {selectedYear + 1}
              </button>
            )}

            {isSuperAdmin && selectedYear < activeReportYear && !isViewingSnapshot && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ color: '#b45309', borderColor: '#fcd34d', background: '#fffbeb' }}
                onClick={() => reopenC53Year(selectedYear)}
                title={`Mở lại kỳ sổ năm ${selectedYear}`}
              >
                <RotateCcw size={15} />
                Mở lại năm {selectedYear}
              </button>
            )}
          </div>
        </div>

        {isViewingSnapshot && (
          <div style={{
            marginTop: 12,
            padding: '10px 14px',
            borderRadius: 8,
            background: '#fffbeb',
            border: '1px solid #fcd34d',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            fontSize: '0.84rem',
            color: '#92400e'
          }}>
            <span>
              Đang xem bản lưu lịch sử <strong>Năm {displaySaveYear}</strong> —{' '}
              <strong>{displayDept?.name}</strong> (Lưu lúc {new Date(viewingSnapshot.savedAt).toLocaleString('vi-VN')})
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setViewingSnapshot(null)}
            >
              Quay lại chế độ trực tiếp
            </button>
          </div>
        )}

        {/* Hàng lọc đồng bộ nhanh (Tìm kiếm, Vị trí / Phòng, Phân loại) */}
        <div style={{
          marginTop: 12,
          paddingTop: 12,
          borderTop: '1px dashed #e2e8f0',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 10,
          alignItems: 'center'
        }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} color="#64748b" style={{ position: 'absolute', left: 10, top: 11 }} />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 32, height: 36, fontSize: '0.84rem' }}
              placeholder="Tìm tên, mã TS, vị trí, người sử dụng..."
              value={sharedFilters?.searchTerm || ''}
              onChange={(e) => updateSharedFilter({ searchTerm: e.target.value })}
            />
          </div>

          <div>
            {(() => {
              const curLoc = sharedFilters?.location || 'ALL';
              const normLoc =
                curLoc === 'ALL' || curLoc === 'UNASSIGNED' || curLoc === 'WAREHOUSE' || curLoc === 'WAREHOUSE_UNASSIGNED'
                  ? curLoc
                  : normalizeLocationPath(curLoc);
              const hasRoomOpt =
                normLoc === 'ALL' ||
                normLoc === 'UNASSIGNED' ||
                c53RoomOptions.rooms.some(r => r.value === normLoc) ||
                c53CampusGroups.some(g => g.hasSubRooms && g.campusValue === normLoc);
              return (
                <select
                  className="form-select"
                  style={{ height: 36, fontSize: '0.84rem' }}
                  value={normLoc}
                  onChange={(e) => updateSharedFilter({
                    location: e.target.value,
                    campus: e.target.value === 'ALL' ? (sharedFilters?.campus || 'ALL') : 'ALL'
                  })}
                  title="Lọc C53-HD theo Vị trí / Phòng (đồng bộ với Danh mục & Tạo phiếu)"
                >
                  <option value="ALL">-- Lọc Vị trí / Phòng (Tất cả) --</option>
                  {!hasRoomOpt && normLoc && (
                    <option value={normLoc}>
                      Khu vực: {normLoc === 'WAREHOUSE' || normLoc === 'WAREHOUSE_UNASSIGNED' ? 'Kho' : curLoc}
                    </option>
                  )}
                  {c53CampusGroups.map(group => (
                    <optgroup
                      key={group.key}
                      label={group.isWarehouseGroup ? '📦 KHO QUẢN LÝ' : `📍 ${group.campus.toUpperCase()}`}
                    >
                      {!group.isWarehouseGroup && group.hasSubRooms && (
                        <option value={group.campusValue}>
                          📍 Tất cả vị trí tại {group.campus} ({group.totalCount})
                        </option>
                      )}
                      {group.items.map(r => (
                        <option key={r.value} value={r.value} title={r.fullPath}>
                          {r.isKho ? `📦 ${r.displayLabel}` : r.displayLabel} ({r.count})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  {c53RoomOptions.unassignedCount > 0 && (
                    <option value="UNASSIGNED">Chưa phân bổ vị trí ({c53RoomOptions.unassignedCount})</option>
                  )}
                </select>
              );
            })()}
          </div>

          <div>
            <select
              className="form-select"
              style={{ height: 36, fontSize: '0.84rem' }}
              value={sharedFilters?.category || 'ALL'}
              onChange={(e) => updateSharedFilter({ category: e.target.value })}
              title="Lọc C53-HD theo Phân loại quản lý (đồng bộ toàn hệ thống)"
            >
              <option value="ALL">-- Lọc Phân loại (Tất cả) --</option>
              {ASSET_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
              <option value="UNCLASSIFIED">{UNCLASSIFIED_CATEGORY_LABEL}</option>
            </select>
          </div>
        </div>

        {/* Hàng tùy chọn hiển thị & Thống kê nhanh */}
        <div style={{
          marginTop: 14,
          paddingTop: 12,
          borderTop: '1px dashed #e2e8f0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          fontSize: '0.83rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <span style={{
              padding: '3px 10px',
              borderRadius: 14,
              fontWeight: 700,
              fontSize: '0.78rem',
              background: yearStatusBadge.bg,
              color: yearStatusBadge.color,
              border: `1px solid ${yearStatusBadge.border}`
            }}>
              {yearStatusBadge.text}
            </span>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600, color: '#334155' }}>
              <input
                type="checkbox"
                checked={highlightChanges}
                onChange={(e) => setHighlightChanges(e.target.checked)}
              />
              Tô vàng dòng mới trong năm / có biến động ({activeTotals.changedCount})
            </label>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600, color: '#334155' }}>
              <input
                type="checkbox"
                checked={showCostValues}
                onChange={(e) => setShowCostValues(e.target.checked)}
              />
              Hiển thị cột Nguyên giá (VNĐ)
            </label>

            {isQttbDepartment(displayDept) && (
              <span
                style={{
                  padding: '3px 10px',
                  borderRadius: 14,
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  background: '#eff6ff',
                  color: '#1d4ed8',
                  border: '1px solid #93c5fd'
                }}
                title="Tài sản ở Kho (Kho Tổng / đơn vị Kho / Trong kho) được tự động gộp chung vào biên bản của P.QTTB"
              >
                Đã gộp tài sản Kho
              </span>
            )}

            {!isPersonalMode && personalRows.length > 0 && (
              <button
                type="button"
                onClick={() => handleReportTabModeChange('personal')}
                style={{
                  padding: '3px 10px',
                  borderRadius: 14,
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  background: '#fdf2f8',
                  color: '#be185d',
                  border: '1px solid #f9a8d4',
                  cursor: 'pointer'
                }}
                title="Chuyển sang xem & xuất Tài sản cá nhân"
              >
                Tài sản cá nhân ({personalRows.length}) →
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', color: '#475569' }}>
            <span>Danh mục: <strong style={{ color: '#0f172a' }}>{activeFlatRows.length}</strong> dòng</span>
            <span>Theo sổ KT: <strong style={{ color: '#1e3a8a' }}>{activeTotals.bookQty}</strong></span>
            <span>Theo kiểm kê: <strong style={{ color: '#059669' }}>{activeTotals.actualQty}</strong></span>
            <span>
              Chênh lệch:{' '}
              <strong style={{ color: activeTotals.diffQty < 0 ? '#dc2626' : activeTotals.diffQty > 0 ? '#15803d' : '#334155' }}>
                {activeTotals.diffQty > 0 ? `+${activeTotals.diffQty}` : activeTotals.diffQty}
              </strong>
            </span>
          </div>
        </div>
      </div>
      )}

      <button
        type="button"
        className="sticky-collapse-pill no-print"
        onClick={() => setIsControlsCollapsed(prev => !prev)}
        title={isControlsCollapsed ? 'Mở rộng thanh điều khiển C53-HD' : 'Thu gọn thanh điều khiển để xem biên bản rộng hơn'}
      >
        {isControlsCollapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        <span>{isControlsCollapsed ? `Mở thanh điều khiển (${activeFlatRows.length} dòng)` : 'Thu gọn thanh điều khiển'}</span>
      </button>
      </div>

      {/* Khung Xem Trước Tờ Giấy A4 Chuẩn Mẫu Số C53-HD */}
      {!displayDept ? (
        <div className="card" style={{ textAlign: 'center', padding: 50, color: '#64748b' }}>
          Chưa có Phòng/Khoa nào trong hệ thống. Hãy thêm Phòng/Khoa hoặc nhập tài sản tại{' '}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ marginLeft: 6 }}
            onClick={() => setActiveTab && setActiveTab('assets')}
          >
            Danh mục tài sản
          </button>
        </div>
      ) : (
        <div style={{ overflowX: 'auto', paddingBottom: 24 }}>
          <div
            style={{
              background: '#ffffff',
              maxWidth: isPersonalMode ? 820 : 1180,
              minWidth: isPersonalMode ? 680 : 980,
              margin: '0 auto',
              padding: '28px 32px 36px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              boxShadow: '0 8px 28px rgba(15, 23, 42, 0.08)',
              fontFamily: "'Times New Roman', 'Tinos', Times, serif",
              color: '#000000',
              fontSize: '12pt',
              lineHeight: 1.38
            }}
          >
            {isPersonalMode ? (
              <>
                {/* Tiêu đề trường bên trái theo mẫu Bảng Tài Sản Cá Nhân */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                  <div style={{ textAlign: 'center', minWidth: 270 }}>
                    <div style={{ fontSize: '11.5pt' }}>TRƯỜNG CAO ĐẲNG BÁCH KHOA</div>
                    <div style={{ fontSize: '11.5pt' }}>NAM SÀI GÒN</div>
                    <div style={{ fontSize: '11.5pt', fontWeight: 'bold' }}>PHÒNG QTTB - CSVC</div>
                  </div>
                  <div />
                </div>

                {/* Tên Bảng Tài Sản Cá Nhân */}
                <div style={{ textAlign: 'center', margin: '12px 0 16px' }}>
                  <div style={{ fontSize: '14.5pt', fontWeight: 'bold', textTransform: 'uppercase' }}>
                    BẢNG TÀI SẢN CÁ NHÂN CỦA {cleanText(displayDept.name).toUpperCase()}
                  </div>
                </div>

                {/* Bảng 4 cột chuẩn đẹp đồng bộ C53: STT | TÊN TÀI SẢN | SỐ LƯỢNG | GHI CHÚ */}
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '11pt',
                    border: '1px solid #000'
                  }}
                >
                  <thead>
                    <tr style={{ fontWeight: 'bold', textAlign: 'center', background: '#ffffff' }}>
                      <th style={{ border: '1px solid #000', padding: '7px 6px', width: 56 }}>STT</th>
                      <th style={{ border: '1px solid #000', padding: '7px 8px', minWidth: 260 }}>TÊN TÀI SẢN</th>
                      <th style={{ border: '1px solid #000', padding: '7px 6px', width: 110 }}>SỐ LƯỢNG</th>
                      <th style={{ border: '1px solid #000', padding: '7px 8px', minWidth: 220 }}>GHI CHÚ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {personalExportPayload.rows.length === 0 ? (
                      <tr>
                        <td colSpan={4} style={{ border: '1px solid #000', padding: '24px', textAlign: 'center', fontStyle: 'italic', color: '#475569' }}>
                          Không có tài sản cá nhân nào ghi nhận trên Biên bản năm {displaySaveYear} của {displayDept.name}.
                        </td>
                      </tr>
                    ) : (
                      personalExportPayload.rows.map(row => {
                        const bgRow = highlightChanges && row.isHighlighted ? '#fef08a' : '#ffffff';
                        return (
                          <tr key={row.rowKey} style={{ background: bgRow }}>
                            <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>{row.stt}</td>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{row.name}</td>
                            <td style={{
                              border: '1px solid #000',
                              padding: '6px',
                              textAlign: 'center',
                              fontWeight: row.diffQty !== 0 ? 'bold' : 'normal',
                              color: row.actualQty === 0 ? '#b91c1c' : '#000'
                            }}>
                              {row.actualQty}
                            </td>
                            <td
                              onClick={() => handleOpenRowEdit(row)}
                              title="Nhấn để chỉnh sửa thêm ghi chú hiển thị trên Form"
                              style={{
                                border: '1px solid #000',
                                padding: '6px 8px',
                                cursor: 'pointer',
                                position: 'relative'
                              }}
                            >
                              <span>{row.note}</span>
                              <Edit3
                                size={11}
                                color="#94a3b8"
                                className="no-print"
                                style={{ marginLeft: 5, verticalAlign: 'middle', opacity: 0.6 }}
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>

                {/* Chân chữ ký 2 cột: P.QTTB và Phòng/Khoa */}
                <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 28, textAlign: 'center', fontWeight: 'bold', fontSize: '11.5pt' }}>
                  <tbody>
                    <tr>
                      <td style={{ width: '50%', verticalAlign: 'top' }}>P.QTTB</td>
                      <td style={{ width: '50%', verticalAlign: 'top' }}>
                        {cleanText(displayDept.name).toUpperCase() || 'PHÒNG / KHOA'}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ height: 80 }}></td>
                      <td style={{ height: 80 }}></td>
                    </tr>
                  </tbody>
                </table>
              </>
            ) : (
              <>
                {/* Quốc hiệu / Tiêu đề trái & Mẫu số C53-HD bên phải */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                  <div style={{ textAlign: 'center', minWidth: 270 }}>
                    <div style={{ fontSize: '11.5pt' }}>TRƯỜNG CAO ĐẲNG BÁCH KHOA</div>
                    <div style={{ fontSize: '11.5pt' }}>NAM SÀI GÒN</div>
                    <div style={{ fontSize: '11.5pt', fontWeight: 'bold' }}>PHÒNG QTTB - CSVC</div>
                  </div>
                  <div style={{ fontWeight: 'bold', fontSize: '11.5pt', textAlign: 'right' }}>
                    Mẫu số: C53-HD
                  </div>
                </div>

                {/* Tên biên bản & Thời điểm kiểm kê */}
                <div style={{ textAlign: 'center', margin: '10px 0 10px' }}>
                  <div style={{ fontSize: '14.5pt', fontWeight: 'bold', textTransform: 'uppercase' }}>
                    BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH
                  </div>
                  <div style={{ fontSize: '11.5pt', marginTop: 2 }}>
                    {displayTimeText}
                  </div>
                </div>

                {/* Ban kiểm kê & Đại diện Phòng/Khoa */}
                <div style={{ fontSize: '11.5pt', marginBottom: 10 }}>
                  <div style={{ fontWeight: 'bold', paddingLeft: 14 }}>Ban kiểm kê gồm:</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {displayCommittee.map((m, idx) => (
                        <tr key={idx}>
                          <td style={{ padding: '1px 6px 1px 22px', width: '35%' }}>{m.prefix} {m.name}</td>
                          <td style={{ padding: '1px 6px', width: '12%' }}>{m.positionLabel || 'Chức vụ'}</td>
                          <td style={{ padding: '1px 6px', width: '34%' }}>{m.position}</td>
                          <td style={{ padding: '1px 6px', width: '19%' }}>{m.role}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div style={{ fontWeight: 'bold', paddingLeft: 14, marginTop: 4 }}>
                    Đại diện {displayDept.name}
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      <tr>
                        <td style={{ padding: '1px 6px 1px 22px', width: '35%' }}>
                          {displayRepInfo.repPrefix} {displayRepInfo.repName}
                        </td>
                        <td style={{ padding: '1px 6px', width: '12%' }}>Chức vụ</td>
                        <td style={{ padding: '1px 6px', width: '53%' }}>{displayRepInfo.repPosition}</td>
                      </tr>
                    </tbody>
                  </table>

                  <div style={{ paddingLeft: 14, marginTop: 3 }}>
                    Đã tiến hành kiểm kê tài sản cố định {displayDept.name} và kết quả như sau:
                  </div>
                </div>

                {/* Bảng dữ liệu chuẩn C53-HD (15 cột) */}
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '10.5pt',
                    border: '1px solid #000'
                  }}
                >
                  <thead>
                    <tr style={{ fontWeight: 'bold', textAlign: 'center' }}>
                      <th rowSpan={2} style={{ border: '1px solid #000', padding: '5px 4px', width: 36 }}>STT</th>
                      <th rowSpan={2} style={{ border: '1px solid #000', padding: '5px 6px', minWidth: 180 }}>DANH MỤC TÀI SẢN</th>
                      <th rowSpan={2} style={{ border: '1px solid #000', padding: '5px 4px', width: 54 }}>NĂM<br />SỬ<br />DỤNG</th>
                      <th rowSpan={2} style={{ border: '1px solid #000', padding: '5px 4px', width: 82 }}>MÃ SỐ<br />TSCĐ</th>
                      <th rowSpan={2} style={{ border: '1px solid #000', padding: '5px 4px', width: 44 }}>ĐVT</th>
                      <th colSpan={3} style={{ border: '1px solid #000', padding: '4px' }}>Theo sổ kế toán</th>
                      <th colSpan={3} style={{ border: '1px solid #000', padding: '4px' }}>Theo kiểm kê</th>
                      <th colSpan={3} style={{ border: '1px solid #000', padding: '4px' }}>Chênh lệch</th>
                      <th rowSpan={2} style={{ border: '1px solid #000', padding: '5px 6px', minWidth: 120 }}>GHI CHÚ</th>
                    </tr>
                    <tr style={{ fontWeight: 'bold', textAlign: 'center', fontSize: '9.5pt' }}>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 44 }}>Số<br />lượng</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 70 }}>Nguyên<br />giá</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 50 }}>Giá trị<br />còn lại<br />%</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 44 }}>Số<br />lượng</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 70 }}>Nguyên<br />giá</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 50 }}>Giá trị<br />còn lại<br />%</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 44 }}>Số<br />lượng</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 70 }}>Nguyên<br />giá</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', width: 50 }}>Giá trị<br />còn lại<br />%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formResult.flatRows.length === 0 ? (
                      <tr>
                        <td colSpan={15} style={{ border: '1px solid #000', padding: '24px', textAlign: 'center', fontStyle: 'italic', color: '#475569' }}>
                          Không có tài sản nào ghi nhận trên Biên bản năm {displaySaveYear} của {displayDept.name}.
                        </td>
                      </tr>
                    ) : (
                      <>
                        {formResult.sections.map((sec, sIdx) => (
                          <React.Fragment key={sec.roman || sIdx}>
                            <tr>
                              <td
                                colSpan={15}
                                style={{
                                  border: '1px solid #000',
                                  padding: '5px 8px',
                                  fontWeight: 'bold',
                                  background: '#ffffff'
                                }}
                              >
                                {sec.title}
                              </td>
                            </tr>
                            {sec.rows.map(row => {
                              const bgRow = highlightChanges && row.isHighlighted ? '#fef08a' : '#ffffff';
                              return (
                                <tr key={row.rowKey} style={{ background: bgRow }}>
                                  <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{row.stt}</td>
                                  <td style={{ border: '1px solid #000', padding: '4px 6px' }}>{row.name}</td>
                                  <td
                                    onClick={() => handleOpenRowEdit(row)}
                                    title="Nhấn để nhập/sửa Năm sử dụng, % giá trị còn lại hoặc Ghi chú"
                                    style={{ border: '1px solid #000', padding: '4px', textAlign: 'center', cursor: 'pointer' }}
                                  >
                                    {row.useYear}
                                  </td>
                                  <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center', fontSize: '9.5pt' }}>{row.code}</td>
                                  <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{row.unit}</td>

                                  {/* Theo sổ kế toán */}
                                  <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{row.bookQty}</td>
                                  <td style={{ border: '1px solid #000', padding: '4px 5px', textAlign: 'right' }}>{formatNum(row.bookValue)}</td>
                                  <td
                                    onClick={() => handleOpenRowEdit(row)}
                                    title="Nhấn để nhập % giá trị còn lại hoặc sửa ghi chú"
                                    style={{ border: '1px solid #000', padding: '4px', textAlign: 'center', cursor: 'pointer' }}
                                  >
                                    {row.bookRemainingPct}
                                  </td>

                                  {/* Theo kiểm kê */}
                                  <td style={{
                                    border: '1px solid #000',
                                    padding: '4px',
                                    textAlign: 'center',
                                    fontWeight: row.diffQty !== 0 ? 'bold' : 'normal',
                                    color: row.actualQty === 0 ? '#b91c1c' : '#000'
                                  }}>
                                    {row.actualQty}
                                  </td>
                                  <td style={{ border: '1px solid #000', padding: '4px 5px', textAlign: 'right' }}>{formatNum(row.actualValue)}</td>
                                  <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{row.actualRemainingPct}</td>

                                  {/* Chênh lệch (= Theo kiểm kê - Theo sổ kế toán) */}
                                  <td
                                    title={`Công thức: Theo kiểm kê (${row.actualQty}) - Theo sổ kế toán (${row.bookQty}) = ${row.diffQty}`}
                                    style={{
                                      border: '1px solid #000',
                                      padding: '4px',
                                      textAlign: 'center',
                                      fontWeight: row.diffQty !== 0 ? 'bold' : 'normal',
                                      color: row.diffQty < 0 ? '#b91c1c' : row.diffQty > 0 ? '#15803d' : '#000'
                                    }}
                                  >
                                    {row.diffQty}
                                  </td>
                                  <td style={{ border: '1px solid #000', padding: '4px 5px', textAlign: 'right' }}>
                                    {row.diffValue !== 0 ? formatNum(row.diffValue) : ''}
                                  </td>
                                  <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'center' }}>{row.diffRemainingPct}</td>

                                  {/* GHI CHÚ */}
                                  <td
                                    onClick={() => handleOpenRowEdit(row)}
                                    title="Nhấn để chỉnh sửa thêm ghi chú hiển thị trên Form"
                                    style={{
                                      border: '1px solid #000',
                                      padding: '4px 6px',
                                      cursor: 'pointer',
                                      position: 'relative'
                                    }}
                                  >
                                    <span>{row.note}</span>
                                    <Edit3
                                      size={11}
                                      color="#94a3b8"
                                      className="no-print"
                                      style={{ marginLeft: 5, verticalAlign: 'middle', opacity: 0.6 }}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                        ))}
                      </>
                    )}
                  </tbody>
                </table>

                {/* Chân chữ ký 4 cột chuẩn Mẫu C53-HD */}
                <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 22, textAlign: 'center', fontWeight: 'bold', fontSize: '11.5pt' }}>
                  <tbody>
                    <tr>
                      <td style={{ width: '25%', verticalAlign: 'top' }}>BAN KIỂM KÊ</td>
                      <td style={{ width: '25%', verticalAlign: 'top' }}>P.KH-TC</td>
                      <td style={{ width: '25%', verticalAlign: 'top' }}>P.QTTB - CSVC</td>
                      <td style={{ width: '25%', verticalAlign: 'top' }}>{displayRepInfo.signatureTitle}</td>
                    </tr>
                    <tr>
                      <td style={{ height: 76 }}></td>
                      <td style={{ height: 76 }}></td>
                      <td style={{ height: 76 }}></td>
                      <td style={{ height: 76 }}></td>
                    </tr>
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Cấu hình Ban kiểm kê & Đại diện Phòng/Khoa */}
      <Modal
        isOpen={isConfigOpen}
        onClose={() => setIsConfigOpen(false)}
        size="lg"
        title={`Cấu Hình Ban Kiểm Kê & Đại Diện (Năm ${selectedYear})`}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDraftMembers(DEFAULT_C53_COMMITTEE.map(m => ({ ...m })))}
            >
              Khôi phục mặc định
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setIsConfigOpen(false)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSaveConfig}>
              <CheckCircle size={16} />
              Lưu cấu hình
            </button>
          </>
        }
      >
        <form onSubmit={handleSaveConfig}>
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Dòng thời điểm kiểm kê</label>
            <input
              type="text"
              className="form-input"
              value={draftTimeText}
              onChange={(e) => setDraftTimeText(e.target.value)}
              placeholder="VD: Thời điểm kiểm kê 13 giờ 00 phút, ngày 09 tháng 12 năm 2026"
            />
          </div>

          <div style={{
            background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8,
            padding: 12, marginBottom: 16
          }}>
            <div style={{ fontWeight: 700, color: '#1e3a8a', fontSize: '0.86rem', marginBottom: 8 }}>
              Đại diện đơn vị được kiểm kê ({activeDept?.name})
            </div>
            <div className="form-grid-4">
              <div>
                <label className="form-label">Danh xưng</label>
                <select
                  className="form-select"
                  value={draftRep.repPrefix}
                  onChange={(e) => setDraftRep(p => ({ ...p, repPrefix: e.target.value }))}
                >
                  <option value="Ông:">Ông:</option>
                  <option value="Bà:">Bà:</option>
                  <option value="Ông/Bà:">Ông/Bà:</option>
                </select>
              </div>
              <div>
                <label className="form-label">Họ và tên đại diện</label>
                <input
                  className="form-input"
                  value={draftRep.repName}
                  onChange={(e) => setDraftRep(p => ({ ...p, repName: e.target.value }))}
                />
              </div>
              <div>
                <label className="form-label">Chức vụ</label>
                <input
                  className="form-input"
                  value={draftRep.repPosition}
                  onChange={(e) => setDraftRep(p => ({ ...p, repPosition: e.target.value }))}
                />
              </div>
              <div>
                <label className="form-label">Tiêu đề ký cuối trang</label>
                <input
                  className="form-input"
                  value={draftRep.signatureTitle}
                  onChange={(e) => setDraftRep(p => ({ ...p, signatureTitle: e.target.value }))}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <label className="form-label" style={{ margin: 0, fontWeight: 700 }}>
              Danh sách thành viên Ban kiểm kê ({draftMembers.length})
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                setDraftMembers(prev => [
                  ...prev,
                  { prefix: 'Ông:', name: '', positionLabel: 'Chức vụ', position: '', role: 'Thành viên' }
                ])
              }
            >
              <Plus size={14} /> Thêm thành viên
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
            {draftMembers.map((m, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: '85px 1.2fr 1.3fr 1fr 34px', gap: 6, alignItems: 'center' }}>
                <select
                  className="form-select"
                  value={m.prefix}
                  onChange={(e) =>
                    setDraftMembers(prev => prev.map((it, i) => (i === idx ? { ...it, prefix: e.target.value } : it)))
                  }
                >
                  <option value="Ông:">Ông:</option>
                  <option value="Bà:">Bà:</option>
                </select>
                <input
                  className="form-input"
                  placeholder="Họ và tên..."
                  value={m.name}
                  onChange={(e) =>
                    setDraftMembers(prev => prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)))
                  }
                />
                <input
                  className="form-input"
                  placeholder="Chức vụ..."
                  value={m.position}
                  onChange={(e) =>
                    setDraftMembers(prev => prev.map((it, i) => (i === idx ? { ...it, position: e.target.value } : it)))
                  }
                />
                <input
                  className="form-input"
                  placeholder="Vai trò..."
                  value={m.role}
                  onChange={(e) =>
                    setDraftMembers(prev => prev.map((it, i) => (i === idx ? { ...it, role: e.target.value } : it)))
                  }
                />
                <button
                  type="button"
                  className="btn-icon"
                  style={{ color: '#dc2626' }}
                  onClick={() => setDraftMembers(prev => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </form>
      </Modal>

      {/* Modal Chỉnh sửa nhanh Năm sử dụng / Ghi chú / Giá trị còn lại % của dòng */}
      <Modal
        isOpen={Boolean(editingNoteRow)}
        onClose={() => setEditingNoteRow(null)}
        title={`Cập Nhật Dòng Trên Form (Năm ${selectedYear}): ${editingNoteRow?.name || ''}`}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={handleResetRowNoteToAuto}>
              Khôi phục tự động
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setEditingNoteRow(null)}>
              Hủy
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSaveRowEdit}>
              Lưu lên Form
            </button>
          </>
        }
      >
        <form onSubmit={handleSaveRowEdit}>
          <div className="form-grid-2" style={{ marginBottom: 14 }}>
            <div>
              <label className="form-label">Năm sử dụng</label>
              <input
                type="text"
                className="form-input"
                value={useYearInputVal}
                onChange={(e) => setUseYearInputVal(e.target.value)}
                placeholder="Để trống nếu không ghi (VD: 2026)"
              />
            </div>
            <div>
              <label className="form-label">Giá trị còn lại (%)</label>
              <input
                type="text"
                className="form-input"
                value={pctInputVal}
                onChange={(e) => setPctInputVal(e.target.value)}
                placeholder="VD: 85% (để trống nếu không ghi)"
              />
            </div>
          </div>
          <div>
            <label className="form-label">Nội dung cột GHI CHÚ</label>
            <textarea
              className="form-input"
              rows={3}
              value={noteInputVal}
              onChange={(e) => setNoteInputVal(e.target.value)}
              placeholder="Để trống mặc định; nhập khi có chỉnh sửa hoặc cần ghi chú thêm..."
            />
          </div>
        </form>
      </Modal>

      {/* Modal Xác nhận Chốt sổ chuyển sang năm mới */}
      <Modal
        isOpen={isRolloverConfirmOpen}
        onClose={() => setIsRolloverConfirmOpen(false)}
        title={`Chốt Sổ Kiểm Kê Năm ${selectedYear} & Chuyển Sang Năm ${selectedYear + 1}`}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setIsRolloverConfirmOpen(false)}>
              Hủy
            </button>
            <button
              type="button"
              className="btn"
              style={{ background: '#059669', color: '#fff', fontWeight: 700 }}
              onClick={handleConfirmRollover}
            >
              <CheckCircle size={16} />
              Xác nhận chốt sổ sang năm {selectedYear + 1}
            </button>
          </>
        }
      >
        <div style={{ fontSize: '0.88rem', color: '#334155', lineHeight: 1.55 }}>
          <p style={{ marginTop: 0 }}>
            Khi thực hiện <strong>Chốt sổ kiểm kê năm {selectedYear}</strong> sang <strong>năm {selectedYear + 1}</strong>, hệ thống sẽ tự động:
          </p>
          <ul style={{ paddingLeft: 20, margin: '8px 0 14px' }}>
            <li><strong>Lưu giữ nguyên vẹn</strong> toàn bộ lịch sử Form C53-HD năm {selectedYear} của tất cả các Phòng/Khoa (bạn có thể chọn lại Năm {selectedYear} để xem/in bất cứ lúc nào).</li>
            <li>Chuyển số lượng ở cột <strong>Theo kiểm kê</strong> của năm {selectedYear} sang làm cột <strong>Theo sổ kế toán</strong> của năm {selectedYear + 1}.</li>
            <li>Các tài sản đã điều chuyển hết, thanh lý hoặc thu hồi có <strong>Theo kiểm kê = 0</strong> ở năm {selectedYear} sẽ tự động biến mất trên Form năm {selectedYear + 1}.</li>
            <li>Các tài sản điều chuyển trong năm {selectedYear} sẽ hoàn tất thời gian chuyển giao 1 năm và cố định hoàn toàn ở vị trí mới trên ảnh quét Mã QR.</li>
          </ul>
        </div>
      </Modal>

      {/* Modal Xem Lịch Sử Các Lần Lưu Biên Bản */}
      <Modal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        size="lg"
        title="Lịch Sử Lưu & Chốt Biên Bản Kiểm Kê C53-HD Theo Năm"
        footer={
          <>
            {(c53Config?.archivedSnapshots?.length || 0) > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2', marginRight: 'auto' }}
                onClick={() => {
                  if (window.confirm(`Bạn có chắc chắn muốn xóa toàn bộ ${c53Config.archivedSnapshots.length} bản ghi lịch sử lưu không?`)) {
                    clearC53ArchivedSnapshots();
                  }
                }}
              >
                <Trash2 size={14} />
                Xóa tất cả
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => setIsHistoryOpen(false)}>
              Đóng
            </button>
          </>
        }
      >
        {(!c53Config?.archivedSnapshots || c53Config.archivedSnapshots.length === 0) ? (
          <div style={{ padding: 28, textAlign: 'center', color: '#64748b' }}>
            Chưa có bản ghi chốt lưu thủ công nào. Bạn vẫn có thể chọn bất kỳ <strong>Năm</strong> nào ở thanh công cụ để xem trực tiếp lịch sử biến động tự động của năm đó!
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
            {c53Config.archivedSnapshots.map(sn => (
              <div
                key={sn.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  background: '#f8fafc'
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, color: '#0f172a' }}>
                    Năm kiểm kê {sn.year} — {sn.deptName}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 2 }}>
                    Người lưu: {sn.savedBy} • Thời gian: {new Date(sn.savedAt).toLocaleString('vi-VN')}
                    {sn.summary?.rowCount !== undefined ? ` • ${sn.summary.rowCount} dòng (KT: ${sn.summary.actualQty ?? 0})` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const targetSaveYear = Number(sn.year);
                      if (sn.deptId || (sn.deptName && sn.deptName !== 'Toàn trường')) {
                        const matchedDept = allDepartments.find(
                          d =>
                            (sn.deptId && cleanText(d.id).toLowerCase() === cleanText(sn.deptId).toLowerCase()) ||
                            (sn.deptName && cleanText(d.name).toLowerCase() === cleanText(sn.deptName).toLowerCase())
                        );
                        if (matchedDept) {
                          setLocalFallbackDeptKey(matchedDept.id || matchedDept.name);
                          if (isSuperAdmin) {
                            updateSharedFilter({ dept: matchedDept.name, location: 'ALL', campus: 'ALL', slipScope: '' });
                          }
                        } else if (sn.deptId) {
                          setLocalFallbackDeptKey(sn.deptId);
                        }
                      }
                      setSelectedYear(targetSaveYear);
                      setViewingSnapshot(sn.snapshotData ? sn : null);
                      setIsHistoryOpen(false);
                    }}
                  >
                    {sn.snapshotData ? `Xem bản lưu ${sn.year}` : `Xem Năm ${sn.year}`}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
                    title="Xóa bản ghi lịch sử lưu này"
                    onClick={() => {
                      if (window.confirm(`Xóa bản ghi lịch sử lưu "Năm ${sn.year} — ${sn.deptName}"?`)) {
                        deleteC53ArchivedSnapshot(sn.id);
                      }
                    }}
                  >
                    <Trash2 size={14} />
                    Xóa
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
