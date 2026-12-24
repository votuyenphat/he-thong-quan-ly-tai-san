// src/pages/DepartmentTree.jsx
// Sơ Đồ Tổ Chức & Cây Phòng / Ban với CRUD
import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { formatVND } from '../utils/formatters';
import { ConditionBadge, StatusBadge } from '../components/common/Badge';
import { cleanText, isEqualNormalized, sortDepartments, sortAssetsAlphabetically, getDepartmentAssetCount, isKhoaDepartment, getAssetDisplayLocation } from '../utils/normalize';
import { findDuplicateDepartmentGroups, detectStaleDepartmentNames } from '../utils/departmentSyncHelper';
import { isAssetActiveInCatalog, matchesDepartment } from '../utils/c53LedgerHelper';
import SharedFilterBar from '../components/common/SharedFilterBar';
import {
  findMatchingDepartment,
  matchesSharedAssetFilter
} from '../utils/sharedFilterHelper';
import {
  FolderTree, Building2, Users, MapPin, Phone, Boxes,
  ChevronRight, Shield, UserCheck, Plus, Edit2, Trash2,
  Save, X, AlertTriangle, Eye, ClipboardCheck,
  ChevronLeft, ChevronsLeft, ChevronsRight, Search, GitMerge
} from 'lucide-react';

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

const EMPTY_DEPT = {
  code: '',
  name: '',
  manager: '',
  assetManager: '',
  location: '',
  phone: '',
  description: ''
};

export default function DepartmentTree({ setActiveTab }) {
  const {
    departments,
    assets,
    addDepartment,
    updateDepartment,
    mergeDuplicateDepartments,
    deleteDepartment,
    deleteAsset,
    deleteAssetsBatch,
    setC53TargetDept,
    sharedFilters,
    updateSharedFilter,
    movementFlagsByAssetId
  } = useAssets();
  const { currentUser, permissions } = useAuth();
  const canEditDepartments = Boolean(permissions?.canManageDepartments);

  // Sắp xếp danh sách phòng ban: Khối Phòng nhiều vật tư giảm dần -> Khối Khoa vật tư giảm dần
  const sortedDepartments = useMemo(() => {
    return sortDepartments(departments, assets);
  }, [departments, assets]);

  // Phân chia thành Khối Phòng và Khối Khoa để hiển thị trực quan
  const { phongDepartments, khoaDepartments } = useMemo(() => {
    const phong = [];
    const khoa = [];
    sortedDepartments.forEach(d => {
      if (isKhoaDepartment(d.name)) {
        khoa.push(d);
      } else {
        phong.push(d);
      }
    });
    return { phongDepartments: phong, khoaDepartments: khoa };
  }, [sortedDepartments]);

  const [fallbackDeptId, setFallbackDeptId] = useState('');
  const activeDept = useMemo(() => {
    const fallbackFound = fallbackDeptId
      ? sortedDepartments.find(d => d.id === fallbackDeptId) || null
      : null;

    if (permissions?.isSuperAdmin && sharedFilters?.dept && sharedFilters.dept !== 'ALL') {
      if (
        fallbackFound &&
        (isEqualNormalized(fallbackFound.id, sharedFilters.dept) ||
          isEqualNormalized(fallbackFound.name, sharedFilters.dept))
      ) {
        return fallbackFound;
      }
      const matched = findMatchingDepartment(sharedFilters.dept, sortedDepartments, assets);
      if (matched) {
        const found = sortedDepartments.find(
          d => d.id === matched.id || cleanText(d.name).toLowerCase() === cleanText(matched.name).toLowerCase()
        );
        if (found) return found;
      }
    }
    if (fallbackFound) {
      return fallbackFound;
    }
    if (!permissions?.isSuperAdmin && currentUser) {
      const userDeptId = cleanText(currentUser.departmentId).toLowerCase();
      const userDeptName = cleanText(currentUser.departmentName || currentUser.department).toLowerCase();
      const ownDept = sortedDepartments.find(
        d =>
          (userDeptId && cleanText(d.id).toLowerCase() === userDeptId) ||
          (userDeptName && cleanText(d.name).toLowerCase() === userDeptName)
      );
      if (ownDept) return ownDept;
    }
    return sortedDepartments[0] || null;
  }, [sortedDepartments, fallbackDeptId, permissions?.isSuperAdmin, sharedFilters?.dept, assets, currentUser]);

  const selectedDeptId = activeDept?.id || '';
  const setSelectedDeptId = (nextId) => {
    setFallbackDeptId(nextId);
    if (permissions?.isSuperAdmin) {
      const found = sortedDepartments.find(d => d.id === nextId);
      if (found) {
        updateSharedFilter({ dept: found.name, location: 'ALL', campus: 'ALL', slipScope: '' });
      }
    }
  };

  const duplicateDeptGroups = useMemo(() => findDuplicateDepartmentGroups(departments), [departments]);
  const activeDeptHasSameNameSibling = useMemo(() => {
    if (!activeDept?.name) return false;
    return departments.filter(d => d && isEqualNormalized(d.name, activeDept.name)).length > 1;
  }, [departments, activeDept]);

  const deptAssets = useMemo(() => {
    const list = assets.filter(a => {
      const activeIdLow = cleanText(activeDept?.id).toLowerCase();
      const activeNameLow = cleanText(activeDept?.name).toLowerCase();
      const aIdLow = cleanText(a.departmentId).toLowerCase();
      const aNameLow = cleanText(a.departmentName).toLowerCase();

      const matchById = Boolean(activeIdLow && aIdLow === activeIdLow);
      const matchByName = Boolean(
        activeNameLow &&
        aNameLow === activeNameLow &&
        (!activeDeptHasSameNameSibling || !aIdLow)
      );
      if (!matchById && !matchByName) return false;

      return matchesSharedAssetFilter(a, sharedFilters, {
        skipDept: true,
        skipSearch: true,
        departments,
        movementFlagsByAssetId
      });
    });
    return sortAssetsAlphabetically(list, 'asc');
  }, [assets, activeDept, activeDeptHasSameNameSibling, sharedFilters, departments, movementFlagsByAssetId]);
  const deptTotalValue = useMemo(() => {
    return deptAssets.reduce((sum, a) => sum + ((Number(a.cost) || 0) * (Number(a.quantity) || 1)), 0);
  }, [deptAssets]);

  const activeDeptStaleNames = useMemo(() => {
    if (!activeDept) return [];
    const sameNameDepts = departments.filter(d => d.id === activeDept.id || isEqualNormalized(d.name, activeDept.name));
    return detectStaleDepartmentNames(sameNameDepts, departments, assets);
  }, [activeDept, departments, assets]);

  const handleSyncActiveDeptStaleNames = () => {
    if (!canEditDepartments || !activeDept || activeDeptStaleNames.length === 0) return;
    updateDepartment(activeDept.id, {
      ...activeDept,
      extraOldNames: activeDeptStaleNames,
      replaceOldNameEverywhere: true
    });
  };

  // Tìm kiếm & phân trang danh mục tài sản phòng ban (mặc định 50 tài sản/trang)
  const searchQuery = sharedFilters?.searchTerm || '';
  const setSearchQuery = (val) => updateSharedFilter({ searchTerm: val });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const rightPaneRef = React.useRef(null);

  const goToPage = (pageOrUpdater) => {
    setCurrentPage(pageOrUpdater);
    if (rightPaneRef.current && window.innerWidth > 1024) {
      rightPaneRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  };

  const filteredDeptAssets = useMemo(() => {
    if (!searchQuery.trim()) return deptAssets;
    return deptAssets.filter(a =>
      matchesSharedAssetFilter(a, sharedFilters, {
        skipDept: true,
        departments,
        movementFlagsByAssetId
      })
    );
  }, [deptAssets, searchQuery, sharedFilters, departments, movementFlagsByAssetId]);

  // Tự động chuyển về trang 1 khi thay đổi phòng ban, từ khóa tìm kiếm hoặc pageSize
  React.useEffect(() => {
    setCurrentPage(1);
  }, [selectedDeptId, searchQuery, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredDeptAssets.length / pageSize));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredDeptAssets.length);
  const paginatedAssets = useMemo(() => {
    return filteredDeptAssets.slice(startIndex, startIndex + pageSize);
  }, [filteredDeptAssets, startIndex, pageSize]);

  // State: Add / Edit
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editDept, setEditDept] = useState(null); // dept object to edit
  const [formData, setFormData] = useState({ ...EMPTY_DEPT });
  const [deleteConfirm, setDeleteConfirm] = useState(null); // dept id
  const [deleteAlsoAssets, setDeleteAlsoAssets] = useState(false);
  const [isDeleteDeptAssetsOpen, setIsDeleteDeptAssetsOpen] = useState(false);
  const [assetToDelete, setAssetToDelete] = useState(null);
  const [mergeGroupState, setMergeGroupState] = useState(null); // { group, keepId, unifiedName, unifiedCode, extraOldNamesText, replaceOldNameEverywhere }
  const [extraOldNamesText, setExtraOldNamesText] = useState('');
  const [replaceOldNameEverywhere, setReplaceOldNameEverywhere] = useState(true);

  const canDeleteAssetsInActiveDept = Boolean(
    canEditDepartments ||
    (permissions?.canDeleteAsset && activeDept && matchesDepartment(currentUser?.departmentId, currentUser?.departmentName || currentUser?.department, activeDept))
  );

  const deleteTargetDept = useMemo(
    () => (deleteConfirm ? departments.find(d => d.id === deleteConfirm) || null : null),
    [deleteConfirm, departments]
  );

  const deleteTargetAssets = useMemo(() => {
    if (!deleteTargetDept) return [];
    return assets.filter(a => matchesDepartment(a.departmentId, a.departmentName, deleteTargetDept));
  }, [deleteTargetDept, assets]);

  const deleteTargetActiveCount = useMemo(
    () => deleteTargetAssets.filter(a => isAssetActiveInCatalog(a)).length,
    [deleteTargetAssets]
  );

  const deleteTargetTotalValue = useMemo(
    () => deleteTargetAssets.reduce((sum, a) => sum + (Number(a.cost) || 0) * Math.max(1, Number(a.quantity) || 1), 0),
    [deleteTargetAssets]
  );

  const handleDeleteDeptAssetsConfirm = () => {
    if (!canEditDepartments) return;
    if (!activeDept || deptAssets.length === 0) return;
    const assetIds = deptAssets.map(a => a.id);
    deleteAssetsBatch(assetIds, `Xóa toàn bộ ${assetIds.length} tài sản của phòng/ban: ${activeDept.name} (${activeDept.code})`);
    setIsDeleteDeptAssetsOpen(false);
  };

  const handleConfirmDeleteSingleAsset = () => {
    if (!canDeleteAssetsInActiveDept || !assetToDelete) return;
    deleteAsset(assetToDelete.id);
    setAssetToDelete(null);
  };

  const handleOpenAdd = () => {
    if (!canEditDepartments) return;
    setFormData({ ...EMPTY_DEPT });
    setEditDept(null);
    setExtraOldNamesText('');
    setReplaceOldNameEverywhere(true);
    setIsAddOpen(true);
  };

  const handleOpenEdit = (dept, e) => {
    e.stopPropagation();
    if (!canEditDepartments) return;
    setFormData({ ...dept });
    setEditDept(dept);
    const sameNameSiblings = departments.filter(d => d.id === dept.id || isEqualNormalized(d.name, dept.name));
    const detected = detectStaleDepartmentNames(sameNameSiblings, departments, assets);
    setExtraOldNamesText(detected.join(', '));
    setReplaceOldNameEverywhere(true);
    setIsAddOpen(true);
  };

  const matchingExistingDepts = useMemo(() => {
    const targetName = cleanText(formData.name);
    if (!targetName) return [];
    return departments.filter(
      d => (!editDept || d.id !== editDept.id) && isEqualNormalized(d.name, targetName)
    );
  }, [departments, formData.name, editDept]);

  const handleSave = () => {
    if (!canEditDepartments) return;
    if (!formData.name.trim() || !formData.code.trim()) return;
    if (editDept) {
      const extraOldNames = extraOldNamesText
        .split(/[,;]+/)
        .map(s => cleanText(s))
        .filter(Boolean);
      const res = updateDepartment(editDept.id, {
        ...formData,
        extraOldNames,
        replaceOldNameEverywhere
      });
      if (res?.targetDept?.id) {
        setSelectedDeptId(res.targetDept.id);
      }
    } else {
      if (matchingExistingDepts.length > 0) return;
      const created = addDepartment(formData);
      if (created?.id) {
        setSelectedDeptId(created.id);
      }
    }
    setIsAddOpen(false);
    setEditDept(null);
    setFormData({ ...EMPTY_DEPT });
    setExtraOldNamesText('');
  };

  const handleOpenMergeGroup = (group) => {
    if (!canEditDepartments || !group?.items?.length) return;
    const primary = group.items[0];
    const detected = detectStaleDepartmentNames(group.items, departments, assets);
    setMergeGroupState({
      group,
      keepId: primary.id,
      unifiedName: group.name,
      unifiedCode: primary.code || '',
      extraOldNamesText: detected.join(', '),
      replaceOldNameEverywhere: true
    });
  };

  const handleConfirmMergeGroup = () => {
    if (!canEditDepartments || !mergeGroupState) return;
    const { group, keepId, unifiedName, unifiedCode, extraOldNamesText: mergeOldText, replaceOldNameEverywhere: mergeReplaceAll } = mergeGroupState;
    const absorbedIds = group.items.map(d => d.id);
    const extraOldNames = (mergeOldText || '')
      .split(/[,;]+/)
      .map(s => cleanText(s))
      .filter(Boolean);
    const res = mergeDuplicateDepartments(keepId, absorbedIds, {
      name: cleanText(unifiedName) || group.name,
      code: cleanText(unifiedCode) || group.items.find(d => d.id === keepId)?.code || '',
      extraOldNames,
      replaceOldNameEverywhere: Boolean(mergeReplaceAll)
    });
    if (res?.targetDept?.id) {
      setSelectedDeptId(res.targetDept.id);
    }
    setMergeGroupState(null);
  };

  const handleDeleteConfirm = () => {
    if (!canEditDepartments) return;
    if (deleteConfirm) {
      deleteDepartment(deleteConfirm, { deleteAssets: deleteAlsoAssets });
      setDeleteConfirm(null);
      setDeleteAlsoAssets(false);
      if (selectedDeptId === deleteConfirm) {
        const remaining = sortedDepartments.filter(d => d.id !== deleteConfirm);
        setSelectedDeptId(remaining[0]?.id || '');
      }
    }
  };

  const renderDeptCard = (dept) => {
    const isSelected = dept.id === activeDept?.id;
    const count = getDepartmentAssetCount(dept, assets);

    return (
      <div
        key={dept.id}
        className={`dept-tree-card ${isSelected ? 'selected' : ''}`}
        onClick={() => setSelectedDeptId(dept.id)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 14px', borderRadius: '8px', cursor: 'pointer',
          background: isSelected ? 'linear-gradient(135deg, #1e3a8a, #2563eb)' : '#f8fafc',
          color: isSelected ? '#ffffff' : '#0f172a',
          border: isSelected ? '1px solid #1e3a8a' : '1px solid #e2e8f0',
          boxShadow: isSelected ? '0 4px 12px rgba(37, 99, 235, 0.25)' : 'none'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className={`tree-chevron ${isSelected ? 'expanded' : ''}`}>
            <ChevronRight size={14} color={isSelected ? '#ffffff' : '#94a3b8'} />
          </span>
          <div>
            <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{dept.name}</div>
            <div style={{ fontSize: '0.725rem', color: isSelected ? '#cbd5e1' : '#64748b' }}>
              Mã: {dept.code}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{
            fontSize: '0.725rem', fontWeight: 'bold', padding: '2px 8px',
            borderRadius: '12px',
            background: isSelected ? 'rgba(255,255,255,0.2)' : '#e2e8f0',
            color: isSelected ? '#ffffff' : '#475569'
          }}>
            {count} TS
          </span>
          {canEditDepartments && (
            <div style={{ display: 'flex', gap: 2 }} onClick={e => e.stopPropagation()}>
              <button
                title="Sửa"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 3, color: isSelected ? '#bfdbfe' : '#d97706' }}
                onClick={(e) => handleOpenEdit(dept, e)}
              >
                <Edit2 size={13} />
              </button>
              <button
                title="Xóa"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 3, color: isSelected ? '#fca5a5' : '#dc2626' }}
                onClick={(e) => {
                  e.stopPropagation();
                  setDeleteAlsoAssets(false);
                  setDeleteConfirm(dept.id);
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="page-body split-pane-page">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <FolderTree size={24} color="var(--muji-crimson)" />
            Sơ Đồ Tổ Chức & Cây Phòng / Ban
          </h2>
          <p className="page-subtitle">
            Cây phân cấp cơ cấu tổ chức đơn vị, thông tin lãnh đạo và danh mục tài sản trực thuộc
          </p>
        </div>
        {canEditDepartments ? (
          <button className="btn btn-primary" onClick={handleOpenAdd}>
            <Plus size={16} />
            Thêm phòng/ban mới
          </button>
        ) : (
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: '#eff6ff',
            color: '#1e40af',
            border: '1px solid #bfdbfe',
            padding: '7px 14px',
            borderRadius: '999px',
            fontSize: '0.8rem',
            fontWeight: 700
          }}>
            <Eye size={15} />
            Chế độ chỉ xem (Không được chỉnh sửa)
          </span>
        )}
      </div>

      <SharedFilterBar />

      <div className="tree-layout-grid">
        {/* Left: List of departments (Independent Scroll) */}
        <div className="card split-pane-scroll" style={{ padding: '16px', minWidth: 0 }}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, padding: '10px 12px',
            background: '#eff6ff', borderRadius: '8px', color: '#1e3a8a',
            fontWeight: 800, fontSize: '0.9rem', marginBottom: '14px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building2 size={18} />
              <span>ĐƠN VỊ ({departments.length} phòng/ban)</span>
            </div>
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#2563eb' }}>
              Phòng ↓ • Khoa ↓
            </span>
          </div>

          {canEditDepartments && duplicateDeptGroups.length > 0 && (
            <div style={{
              background: '#fffbeb',
              border: '1px solid #fde68a',
              borderRadius: '8px',
              padding: '10px 12px',
              marginBottom: '12px',
              fontSize: '0.78rem',
              color: '#92400e'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 6 }}>
                <AlertTriangle size={14} color="#d97706" />
                <span>Phát hiện {duplicateDeptGroups.length} tên phòng/ban đang bị trùng</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {duplicateDeptGroups.map(group => (
                  <div key={group.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ lineHeight: 1.35 }}>
                      <strong>{group.name}</strong> ({group.items.length} thẻ)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOpenMergeGroup(group)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '4px 10px',
                        borderRadius: 6,
                        border: '1px solid #f59e0b',
                        background: '#fef3c7',
                        color: '#92400e',
                        fontWeight: 700,
                        fontSize: '0.74rem',
                        cursor: 'pointer',
                        flexShrink: 0
                      }}
                    >
                      <GitMerge size={12} />
                      Gộp thành 1
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {sortedDepartments.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px 0', color: '#94a3b8', fontSize: '0.85rem' }}>
              Chưa có phòng ban nào.
              {canEditDepartments && (
                <>
                  <br />
                  Nhấn <strong>Thêm phòng/ban mới</strong> để bắt đầu.
                </>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Khối Phòng / Ban: nhiều vật tư giảm dần */}
              {phongDepartments.length > 0 && (
                <div>
                  <div style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: '#1e40af',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    padding: '6px 10px',
                    background: '#f1f5f9',
                    borderRadius: '6px',
                    marginBottom: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}>
                    <span>📁 KHỐI PHÒNG / BAN ({phongDepartments.length})</span>
                    <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#3b82f6' }}>Nhiều vật tư giảm dần ↓</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {phongDepartments.map(renderDeptCard)}
                  </div>
                </div>
              )}

              {/* Khối Khoa: vật tư giảm dần */}
              {khoaDepartments.length > 0 && (
                <div>
                  <div style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: '#065f46',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    padding: '6px 10px',
                    background: '#ecfdf5',
                    borderRadius: '6px',
                    marginBottom: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}>
                    <span>🎓 KHỐI KHOA ĐÀO TẠO ({khoaDepartments.length})</span>
                    <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#10b981' }}>Vật tư giảm dần ↓</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {khoaDepartments.map(renderDeptCard)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Department Details & Asset List (Independent Scroll) */}
        <div
          ref={rightPaneRef}
          key={activeDept?.id || 'empty-dept'}
          className="pane-fade-switch split-pane-scroll split-pane-right"
          style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}
        >
          {activeDept ? (
            <>
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <span style={{
                      background: '#eff6ff', color: '#1e40af', fontWeight: 700,
                      padding: '4px 10px', borderRadius: '6px', fontSize: '0.75rem'
                    }}>
                      MÃ ĐƠN VỊ: {activeDept.code}
                    </span>
                    <h3 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', marginTop: 6 }}>
                      {activeDept.name}
                    </h3>
                    <p style={{ fontSize: '0.85rem', color: '#64748b', marginTop: 4 }}>
                      {activeDept.description}
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    {setActiveTab && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          setC53TargetDept(activeDept.id || activeDept.name);
                          setActiveTab('c53-form');
                        }}
                        title="Xem Biên bản kiểm kê Mẫu C53-HD của Phòng/Khoa này"
                      >
                        <ClipboardCheck size={16} />
                        Biên bản C53-HD
                      </button>
                    )}
                    <div style={{
                      background: '#f0fdf4', border: '1px solid #bbf7d0',
                      borderRadius: '10px', padding: '10px 16px', textAlign: 'right'
                    }}>
                      <div style={{ fontSize: '0.75rem', color: '#166534', fontWeight: 600 }}>Tổng giá trị tài sản</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#15803d' }}>
                        {formatVND(deptTotalValue)}
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{
                  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 14, marginTop: 18, paddingTop: 18, borderTop: '1px solid #e2e8f0'
                }}>
                  {activeDept.manager && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <UserCheck size={20} color="#2563eb" />
                      <div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Trưởng phòng / Ban</div>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{activeDept.manager}</div>
                      </div>
                    </div>
                  )}
                  {activeDept.assetManager && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Shield size={20} color="#059669" />
                      <div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Người quản lý tài sản</div>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{activeDept.assetManager}</div>
                      </div>
                    </div>
                  )}
                  {activeDept.location && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <MapPin size={20} color="#ea580c" />
                      <div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Địa điểm làm việc</div>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{activeDept.location}</div>
                      </div>
                    </div>
                  )}
                  {activeDept.phone && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Phone size={20} color="#7c3aed" />
                      <div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Điện thoại liên hệ</div>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{activeDept.phone}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {canEditDepartments && activeDeptStaleNames.length > 0 && (
                <div style={{
                  background: '#fffbeb',
                  border: '1px solid #fcd34d',
                  borderRadius: '12px',
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                  color: '#92400e',
                  fontSize: '0.84rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <AlertTriangle size={18} color="#d97706" style={{ flexShrink: 0 }} />
                    <div>
                      <strong>Phát hiện tên Khoa/Phòng cũ còn sót trên tài sản:</strong>{' '}
                      <span>{activeDeptStaleNames.join(', ')}</span>
                      <div style={{ fontSize: '0.76rem', color: '#b45309', marginTop: 2 }}>
                        Bấm nút bên cạnh để đổi toàn bộ Vị trí chi tiết, Người sử dụng, Đơn vị & Cây vị trí sang <strong>{activeDept.name}</strong>.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleSyncActiveDeptStaleNames}
                    style={{ background: '#d97706', borderColor: '#d97706', fontSize: '0.82rem', padding: '7px 14px' }}
                  >
                    <GitMerge size={15} />
                    Đồng bộ sang "{activeDept.name}" ngay
                  </button>
                </div>
              )}

              {/* Assets Table */}
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Boxes size={18} color="#1e3a8a" />
                    <h4 className="card-title" style={{ margin: 0 }}>
                      <span>Danh Sách Tài Sản Trực Thuộc ({filteredDeptAssets.length}{filteredDeptAssets.length !== deptAssets.length ? ` / ${deptAssets.length}` : ''} tài sản)</span>
                    </h4>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {/* Search box */}
                    <div style={{ position: 'relative' }}>
                      <Search size={14} style={{ position: 'absolute', left: 10, top: 9, color: '#94a3b8' }} />
                      <input
                        type="text"
                        className="form-input"
                        style={{ height: 32, paddingLeft: 30, fontSize: '0.8rem', width: 200 }}
                        placeholder="Tìm mã, tên, người dùng..."
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          style={{
                            position: 'absolute',
                            right: 8,
                            top: '50%',
                            transform: 'translateY(-50%)',
                            border: 'none',
                            background: 'transparent',
                            color: '#94a3b8',
                            cursor: 'pointer'
                          }}
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    {canEditDepartments && deptAssets.length > 0 && (
                      <button
                        type="button"
                        className="btn"
                        style={{
                          background: '#fef2f2',
                          color: '#dc2626',
                          border: '1px solid #fecaca',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          height: 32,
                          padding: '0 12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'pointer',
                          borderRadius: 6,
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = '#fee2e2';
                          e.currentTarget.style.borderColor = '#f87171';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = '#fef2f2';
                          e.currentTarget.style.borderColor = '#fecaca';
                        }}
                        onClick={() => setIsDeleteDeptAssetsOpen(true)}
                        title={`Xóa toàn bộ ${deptAssets.length} tài sản đang phân bổ cho phòng ${activeDept.name}`}
                      >
                        <Trash2 size={14} />
                        Xóa toàn bộ tài sản phòng ({deptAssets.length})
                      </button>
                    )}
                  </div>
                </div>

                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: 40, textAlign: 'center' }}>STT</th>
                        <th>Mã tài sản</th>
                        <th>Tên tài sản</th>
                        <th>Vị trí chi tiết</th>
                        <th>Người sử dụng</th>
                        <th style={{ textAlign: 'right' }}>Nguyên giá</th>
                        <th style={{ textAlign: 'center' }}>Tình trạng</th>
                        <th style={{ textAlign: 'center' }}>Trạng thái</th>
                        {canDeleteAssetsInActiveDept && (
                          <th style={{ textAlign: 'center', width: 64 }}>Thao tác</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDeptAssets.length === 0 ? (
                        <tr>
                          <td colSpan={canDeleteAssetsInActiveDept ? 9 : 8} style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>
                            {deptAssets.length === 0
                              ? 'Chưa có tài sản nào được phân bổ cho phòng ban này.'
                              : 'Không có tài sản nào phù hợp với tìm kiếm.'}
                          </td>
                        </tr>
                      ) : (
                        paginatedAssets.map((asset, idx) => (
                          <tr key={asset.id}>
                            <td style={{ textAlign: 'center', fontSize: '0.8rem', color: '#94a3b8' }}>
                              {startIndex + idx + 1}
                            </td>
                            <td>
                              <span style={{ fontWeight: 700, color: '#1e3a8a', fontFamily: 'monospace' }}>
                                {asset.code}
                              </span>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: '#0f172a' }}>{asset.name}</div>
                              <div style={{ fontSize: '0.725rem', color: '#64748b' }}>{asset.brand ? `${asset.brand} • ` : ''}{asset.type}</div>
                            </td>
                            <td style={{ fontSize: '0.8rem', color: '#475569' }}>{getAssetDisplayLocation(asset) || '---'}</td>
                            <td><div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{asset.currentUser}</div></td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatVND(asset.cost)}</td>
                            <td style={{ textAlign: 'center' }}><ConditionBadge condition={asset.condition} /></td>
                            <td style={{ textAlign: 'center' }}><StatusBadge status={asset.status} /></td>
                            {canDeleteAssetsInActiveDept && (
                              <td style={{ textAlign: 'center' }}>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  style={{ color: '#dc2626' }}
                                  onClick={() => setAssetToDelete(asset)}
                                  title="Xóa tài sản (đồng bộ xóa ở cả Cây vị trí)"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Bar */}
                {filteredDeptAssets.length > 0 && (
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
                        Hiển thị <strong>{startIndex + 1}</strong> - <strong>{endIndex}</strong> trên <strong>{filteredDeptAssets.length}</strong> tài sản
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ color: '#64748b' }}>Số lượng/trang:</span>
                        <select
                          className="form-select"
                          style={{ padding: '4px 8px', fontSize: '0.825rem', width: 'auto', height: 'auto' }}
                          value={pageSize}
                          onChange={(e) => setPageSize(Number(e.target.value))}
                        >
                          <option value={25}>25 / trang</option>
                          <option value={50}>50 / trang (Mặc định)</option>
                          <option value={100}>100 / trang</option>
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
              </div>
            </>
          ) : (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 200, color: '#94a3b8' }}>
              <Building2 size={40} style={{ marginBottom: 12, opacity: 0.3 }} />
              <p>Chọn một phòng ban để xem chi tiết</p>
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Department Modal */}
      {isAddOpen && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
        }}>
          <div style={{
            background: '#fff', borderRadius: '16px', padding: '28px', maxWidth: '580px', width: '95%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)', maxHeight: '90vh', overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h3 style={{ fontWeight: 800, color: '#0f172a', fontSize: '1rem', margin: 0 }}>
                {editDept ? 'Chỉnh sửa phòng/ban' : 'Thêm phòng/ban mới'}
              </h3>
              <button style={{ background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => setIsAddOpen(false)}>
                <X size={20} color="#64748b" />
              </button>
            </div>

            <div className="form-grid-2">
              <div>
                <label className="form-label">Mã đơn vị *</label>
                <input className="form-input" value={formData.code} onChange={e => setFormData(p => ({ ...p, code: e.target.value }))} placeholder="VD: P-HC, K-CNTT" required />
              </div>
              <div>
                <label className="form-label">Tên phòng/ban *</label>
                <input className="form-input" value={formData.name} onChange={e => setFormData(p => ({ ...p, name: e.target.value }))} required />
              </div>
              <div>
                <label className="form-label">Trưởng phòng / Lãnh đạo</label>
                <input className="form-input" value={formData.manager} onChange={e => setFormData(p => ({ ...p, manager: e.target.value }))} />
              </div>
              <div>
                <label className="form-label">Người quản lý tài sản</label>
                <input className="form-input" value={formData.assetManager} onChange={e => setFormData(p => ({ ...p, assetManager: e.target.value }))} />
              </div>
              <div>
                <label className="form-label">Địa điểm làm việc</label>
                <input className="form-input" value={formData.location} onChange={e => setFormData(p => ({ ...p, location: e.target.value }))} />
              </div>
              <div>
                <label className="form-label">Điện thoại</label>
                <input className="form-input" value={formData.phone} onChange={e => setFormData(p => ({ ...p, phone: e.target.value }))} />
              </div>
              <div className="col-span-2">
                <label className="form-label">Mô tả chức năng</label>
                <textarea className="form-input" rows={2} value={formData.description} onChange={e => setFormData(p => ({ ...p, description: e.target.value }))} style={{ resize: 'vertical' }} />
              </div>
            </div>

            {editDept && (
              <div style={{
                marginTop: 14,
                padding: '10px 12px',
                borderRadius: 10,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                fontSize: '0.78rem',
                color: '#334155'
              }}>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={replaceOldNameEverywhere}
                    onChange={e => setReplaceOldNameEverywhere(e.target.checked)}
                    style={{ marginTop: 2 }}
                  />
                  <span>
                    Thay thế triệt để tên Khoa/Phòng cũ sang tên mới ở mọi nơi (Đơn vị, Người sử dụng, Vị trí chi tiết, Nguồn điều chuyển, Cây vị trí & Sổ C53-HD)
                  </span>
                </label>
                {replaceOldNameEverywhere && (
                  <div style={{ marginTop: 8 }}>
                    <label className="form-label" style={{ fontSize: '0.74rem', marginBottom: 4 }}>
                      Tên khoa/phòng cũ cần xóa dấu vết thêm (nếu trước đây từng đổi tên, cách nhau bởi dấu phẩy):
                    </label>
                    <input
                      className="form-input"
                      style={{ fontSize: '0.78rem', padding: '6px 10px' }}
                      value={extraOldNamesText}
                      onChange={e => setExtraOldNamesText(e.target.value)}
                      placeholder="VD: KHOA KTCN CS4"
                    />
                  </div>
                )}
              </div>
            )}

            {matchingExistingDepts.length > 0 && (
              <div style={{
                marginTop: 14,
                padding: '10px 12px',
                borderRadius: 10,
                background: editDept ? '#eff6ff' : '#fef2f2',
                border: editDept ? '1px solid #93c5fd' : '1px solid #fecaca',
                color: editDept ? '#1e40af' : '#b91c1c',
                fontSize: '0.8rem',
                lineHeight: 1.45
              }}>
                {editDept ? (
                  <>
                    <strong>Phát hiện trùng tên với thẻ:</strong>{' '}
                    {matchingExistingDepts.map(d => `${d.name} (Mã: ${d.code || '---'})`).join(', ')}.
                    <br />
                    Khi bấm lưu, hệ thống sẽ <strong>gộp thành 1 phòng/ban duy nhất</strong> và đồng bộ toàn bộ tài sản, sổ C53-HD & chứng từ về đơn vị này (các cơ sở vẫn phân biệt qua cột Vị trí & bộ lọc Cơ sở).
                  </>
                ) : (
                  <>
                    <strong>Tên phòng/ban đã tồn tại:</strong>{' '}
                    {matchingExistingDepts.map(d => `${d.name} (Mã: ${d.code || '---'})`).join(', ')}. Vui lòng sửa trực tiếp thẻ đó hoặc dùng tên khác để tránh trùng lặp.
                  </>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
              <button className="btn btn-secondary" onClick={() => setIsAddOpen(false)}>Hủy</button>
              <button
                className="btn btn-primary"
                onClick={handleSave}
                disabled={!editDept && matchingExistingDepts.length > 0}
                style={!editDept && matchingExistingDepts.length > 0 ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
              >
                {editDept && matchingExistingDepts.length > 0 ? <GitMerge size={15} /> : <Save size={15} />}
                {editDept ? (matchingExistingDepts.length > 0 ? 'Lưu & Gộp thành 1' : 'Lưu thay đổi') : 'Thêm phòng/ban'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Duplicate Departments Modal */}
      {mergeGroupState && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
        }}>
          <div style={{
            background: '#fff', borderRadius: '16px', padding: '26px', maxWidth: '520px', width: '94%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.22)'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 40, height: 40, borderRadius: '50%', background: '#eff6ff',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                }}>
                  <GitMerge size={20} color="#2563eb" />
                </div>
                <div>
                  <h3 style={{ fontWeight: 800, fontSize: '1.02rem', margin: 0, color: '#0f172a' }}>
                    Gộp "{mergeGroupState.group.name}" thành 1 phòng/ban
                  </h3>
                  <p style={{ color: '#475569', fontSize: '0.8rem', margin: '3px 0 0' }}>
                    Hợp nhất {mergeGroupState.group.items.length} thẻ trùng tên về 1 đơn vị duy nhất
                  </p>
                </div>
              </div>
              <button style={{ background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => setMergeGroupState(null)}>
                <X size={20} color="#64748b" />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
                Chọn thẻ chính để giữ lại ID (tất cả tài sản ở thẻ khác sẽ gộp vào thẻ này):
              </div>
              {mergeGroupState.group.items.map(item => {
                const isKeep = mergeGroupState.keepId === item.id;
                const itemCount = assets.filter(a => cleanText(a.departmentId).toLowerCase() === cleanText(item.id).toLowerCase()).length;
                return (
                  <label
                    key={item.id}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                      padding: '8px 12px', borderRadius: 8, cursor: 'pointer',
                      border: isKeep ? '2px solid #2563eb' : '1px solid #e2e8f0',
                      background: isKeep ? '#eff6ff' : '#f8fafc'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="radio"
                        name="mergeKeepDept"
                        checked={isKeep}
                        onChange={() => setMergeGroupState(prev => ({
                          ...prev,
                          keepId: item.id,
                          unifiedCode: item.code || prev.unifiedCode
                        }))}
                      />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.83rem', color: '#0f172a' }}>{item.name}</div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>Mã hiện tại: {item.code || '---'}</div>
                      </div>
                    </div>
                    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569' }}>
                      {itemCount} bản ghi theo ID
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="form-grid-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="form-label">Tên phòng/ban mới sau khi gộp *</label>
                <input
                  className="form-input"
                  value={mergeGroupState.unifiedName}
                  onChange={e => setMergeGroupState(prev => ({ ...prev, unifiedName: e.target.value }))}
                  placeholder="VD: KHOA CƠ KHÍ"
                />
              </div>
              <div>
                <label className="form-label">Mã đơn vị sau khi gộp *</label>
                <input
                  className="form-input"
                  value={mergeGroupState.unifiedCode}
                  onChange={e => setMergeGroupState(prev => ({ ...prev, unifiedCode: e.target.value }))}
                  placeholder="VD: KCK hoặc CS CMT8 / CS CAO LỖ"
                />
              </div>
            </div>

            <div style={{
              background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8,
              padding: '9px 12px', fontSize: '0.77rem', color: '#334155', lineHeight: 1.45, marginBottom: 18
            }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontWeight: 600, marginBottom: 8 }}>
                <input
                  type="checkbox"
                  checked={Boolean(mergeGroupState.replaceOldNameEverywhere)}
                  onChange={e => setMergeGroupState(prev => ({ ...prev, replaceOldNameEverywhere: e.target.checked }))}
                  style={{ marginTop: 2 }}
                />
                <span>
                  Không giữ tên Khoa cũ: thay thế triệt để tên cũ ở mọi nơi (Đơn vị, Người sử dụng, Vị trí chi tiết, Nguồn điều chuyển, Cây vị trí & Sổ C53-HD)
                </span>
              </label>
              {mergeGroupState.replaceOldNameEverywhere && (
                <div style={{ marginBottom: 8 }}>
                  <label className="form-label" style={{ fontSize: '0.73rem', marginBottom: 4 }}>
                    Tên khoa/phòng cũ cần đổi hết sang tên mới (nếu có, cách nhau bởi dấu phẩy):
                  </label>
                  <input
                    className="form-input"
                    style={{ fontSize: '0.78rem', padding: '6px 10px' }}
                    value={mergeGroupState.extraOldNamesText}
                    onChange={e => setMergeGroupState(prev => ({ ...prev, extraOldNamesText: e.target.value }))}
                    placeholder="VD: KHOA KTCN CS4"
                  />
                </div>
              )}
              <div style={{ color: '#475569' }}>
                Các cơ sở vẫn phân biệt bình thường bằng cột <strong>Vị trí</strong> và bộ lọc <strong>Cơ sở</strong>.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setMergeGroupState(null)}>Hủy</button>
              <button
                className="btn btn-primary"
                onClick={handleConfirmMergeGroup}
                disabled={!cleanText(mergeGroupState.unifiedCode) || !cleanText(mergeGroupState.unifiedName)}
              >
                <GitMerge size={15} />
                Xác nhận gộp thành 1
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation for Department */}
      {deleteConfirm && deleteTargetDept && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
        }}>
          <div style={{
            background: '#fff', borderRadius: '16px', padding: '26px', maxWidth: '500px', width: '92%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.22)'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
              <div style={{
                width: 42, height: 42, borderRadius: '50%', background: '#fef2f2',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
              }}>
                <AlertTriangle size={20} color="#dc2626" />
              </div>
              <div>
                <h3 style={{ fontWeight: 800, fontSize: '1.05rem', margin: 0, color: '#0f172a' }}>
                  Xóa phòng/ban "{deleteTargetDept.name}"?
                </h3>
                <p style={{ color: '#475569', fontSize: '0.82rem', margin: '4px 0 0', lineHeight: 1.45 }}>
                  {deleteTargetAssets.length === 0
                    ? 'Phòng/ban này hiện chưa có tài sản nào.'
                    : `Phòng/ban này đang có ${deleteTargetActiveCount} tài sản hoạt động (${deleteTargetAssets.length} bản ghi${deleteTargetTotalValue > 0 ? `, tổng nguyên giá ${formatVND(deleteTargetTotalValue)}` : ''}).`}
                </p>
              </div>
            </div>

            {deleteTargetAssets.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
                <div style={{
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  borderRadius: 10,
                  padding: '10px 12px',
                  fontSize: '0.8rem',
                  color: '#92400e',
                  lineHeight: 1.45
                }}>
                  <strong>Cảnh báo:</strong> Nếu chỉ xóa tên phòng/ban mà không xóa tài sản, toàn bộ{' '}
                  <strong>{deleteTargetAssets.length} bản ghi tài sản</strong> vẫn tồn tại trong hệ thống và sẽ{' '}
                  <strong>tự động gộp lại (gây trùng)</strong> nếu bạn import lại Excel hoặc tạo lại phòng ban cùng tên.
                </div>

                <label style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: !deleteAlsoAssets ? '2px solid #2563eb' : '1px solid #e2e8f0',
                  background: !deleteAlsoAssets ? '#eff6ff' : '#f8fafc',
                  cursor: 'pointer'
                }}>
                  <input
                    type="radio"
                    name="deptDeleteMode"
                    checked={!deleteAlsoAssets}
                    onChange={() => setDeleteAlsoAssets(false)}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#0f172a' }}>
                      Chỉ xóa phòng/ban (Giữ lại {deleteTargetAssets.length} tài sản)
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: 2 }}>
                      Tài sản vẫn được giữ trong danh mục tổng để điều chuyển hoặc gán lại phòng ban sau.
                    </div>
                  </div>
                </label>

                <label style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: deleteAlsoAssets ? '2px solid #dc2626' : '1px solid #e2e8f0',
                  background: deleteAlsoAssets ? '#fef2f2' : '#f8fafc',
                  cursor: 'pointer'
                }}>
                  <input
                    type="radio"
                    name="deptDeleteMode"
                    checked={deleteAlsoAssets}
                    onChange={() => setDeleteAlsoAssets(true)}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#b91c1c' }}>
                      Xóa phòng/ban VÀ chuyển toàn bộ {deleteTargetAssets.length} tài sản đi kèm vào Thùng rác
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#991b1b', marginTop: 2 }}>
                      Dùng khi muốn xóa sạch để import lại từ đầu (ẩn khỏi Danh mục & C53-HD, vẫn có thể khôi phục trong Thùng rác 30 ngày).
                    </div>
                  </div>
                </label>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  setDeleteConfirm(null);
                  setDeleteAlsoAssets(false);
                }}
              >
                Hủy
              </button>
              <button
                className="btn"
                style={{ background: '#dc2626', color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}
                onClick={handleDeleteConfirm}
              >
                <Trash2 size={14} />
                {deleteTargetAssets.length > 0 && deleteAlsoAssets
                  ? `Xóa phòng ban & ${deleteTargetAssets.length} tài sản`
                  : 'Xóa phòng ban'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Assets of Department Modal */}
      {isDeleteDeptAssetsOpen && activeDept && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
        }}>
          <div style={{
            background: '#fff', borderRadius: '16px', padding: '24px 28px', maxWidth: '520px', width: '92%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.25)', maxHeight: '90vh', display: 'flex', flexDirection: 'column'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 16 }}>
              <div style={{
                width: 44, height: 44, borderRadius: '50%', background: '#fef2f2',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
              }}>
                <AlertTriangle size={24} color="#dc2626" />
              </div>
              <div>
                <h3 style={{ fontWeight: 800, fontSize: '1.05rem', margin: 0, color: '#991b1b' }}>
                  Xóa toàn bộ tài sản: {activeDept.name}?
                </h3>
                <p style={{ color: '#475569', fontSize: '0.85rem', margin: '6px 0 0', lineHeight: 1.5 }}>
                  Bạn có chắc chắn muốn chuyển tất cả <strong>{deptAssets.length}</strong> tài sản thuộc phòng ban <strong>{activeDept.name}</strong> vào Thùng rác?
                </p>
                <div style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: 8,
                  padding: '10px 12px',
                  marginTop: 10,
                  fontSize: '0.8rem',
                  color: '#b91c1c'
                }}>
                  ⚠️ <strong>Lưu ý:</strong> Tổng giá trị tài sản sẽ bị xóa là <strong>{formatVND(deptTotalValue)}</strong>. Các tài sản sẽ được chuyển vào <strong>Thùng rác</strong> và có thể khôi phục lại trong vòng 30 ngày.
                </div>
              </div>
            </div>

            {/* Danh sách rút gọn tài sản sắp bị xóa */}
            <div style={{
              border: '1px solid #e2e8f0',
              borderRadius: 8,
              padding: '10px 12px',
              maxHeight: 180,
              overflowY: 'auto',
              background: '#f8fafc',
              fontSize: '0.8rem',
              marginBottom: 18
            }}>
              <div style={{ fontWeight: 700, color: '#475569', marginBottom: 6, fontSize: '0.75rem' }}>
                DANH SÁCH TÀI SẢN SẼ BỊ XÓA ({deptAssets.length}):
              </div>
              {deptAssets.map((a, idx) => (
                <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: idx < deptAssets.length - 1 ? '1px solid #e2e8f0' : 'none' }}>
                  <span><strong style={{ color: '#1e3a8a' }}>[{a.code}]</strong> {a.name}</span>
                  <span style={{ color: '#059669', fontWeight: 600 }}>{formatVND(a.cost)}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setIsDeleteDeptAssetsOpen(false)}>
                Hủy bỏ
              </button>
              <button
                className="btn"
                style={{ background: '#dc2626', color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}
                onClick={handleDeleteDeptAssetsConfirm}
              >
                <Trash2 size={16} />
                Xác nhận xóa {deptAssets.length} tài sản
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Single Asset Modal */}
      {assetToDelete && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999
        }}>
          <div style={{
            background: '#fff', borderRadius: '16px', padding: '24px 28px', maxWidth: '460px', width: '92%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.22)'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
              <div style={{
                width: 42, height: 42, borderRadius: '50%', background: '#fef2f2',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
              }}>
                <AlertTriangle size={20} color="#dc2626" />
              </div>
              <div>
                <h3 style={{ fontWeight: 800, fontSize: '1.02rem', margin: 0, color: '#991b1b' }}>
                  Xóa tài sản "{assetToDelete.name}"?
                </h3>
                <p style={{ color: '#475569', fontSize: '0.82rem', margin: '4px 0 0', lineHeight: 1.45 }}>
                  Mã tài sản: <strong>{assetToDelete.code}</strong> • Nguyên giá: <strong>{formatVND(assetToDelete.cost)}</strong>
                </p>
              </div>
            </div>

            <div style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: 8,
              padding: '10px 12px',
              fontSize: '0.8rem',
              color: '#991b1b',
              lineHeight: 1.45,
              marginBottom: 18
            }}>
              Thao tác này sẽ chuyển tài sản vào <strong>Thùng rác</strong> (tạm gỡ khỏi Cây Phòng/Ban, Cây Vị Trí, Danh mục tài sản và Form C53-HD). Bạn có thể khôi phục lại trong vòng 30 ngày.
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setAssetToDelete(null)}>
                Hủy bỏ
              </button>
              <button
                type="button"
                className="btn"
                style={{ background: '#dc2626', color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}
                onClick={handleConfirmDeleteSingleAsset}
              >
                <Trash2 size={14} />
                Xác nhận xóa tài sản
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
