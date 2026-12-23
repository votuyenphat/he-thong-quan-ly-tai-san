// src/components/common/TransferCreateModal.jsx
import React, { useState, useMemo } from 'react';
import { useAssets } from '../../context/AssetContext';
import { useAuth } from '../../context/AuthContext';
import { generateTransferCode } from '../../utils/formatters';
import {
  cleanText,
  isFrequentlyTransferredCategory,
  sortDepartments,
  sortAssetsAlphabetically
} from '../../utils/normalize';
import {
  inferDepartmentLocationPath,
  isUnassignedLocationPath,
  normalizeLocationPath,
  parseLocationParts
} from '../../utils/locationTreeHelper';
import { getTodayISO, isAssetActiveInCatalog } from '../../utils/c53LedgerHelper';
import {
  hasActiveSharedAssetFilters,
  matchesDepartmentFilter,
  matchesLocationAndCampusFilter,
  matchesSharedAssetFilter,
  findMatchingDepartment
} from '../../utils/sharedFilterHelper';
import { buildTransferItemFromAsset, buildTransferSlipPayload } from '../../utils/transferHelper';
import Modal from './Modal';
import LocationTreeSelector from './LocationTreeSelector';
import {
  ArrowLeftRight,
  CheckCircle,
  CheckSquare,
  Search,
  X,
  Trash2,
  Filter
} from 'lucide-react';

export default function TransferCreateModal(props) {
  if (!props.isOpen) return null;
  return <TransferCreateModalContent {...props} />;
}

function TransferCreateModalContent({
  isOpen,
  onClose,
  initialAssets = null,
  onSubmitted = null,
  modalTitle = ''
}) {
  const {
    assets = [],
    locations = [],
    departments = [],
    transfers = [],
    createTransfer,
    sharedFilters,
    movementFlagsByAssetId
  } = useAssets();
  const { permissions, currentUser } = useAuth();

  const sortedDepartments = useMemo(
    () => sortDepartments(departments, assets),
    [departments, assets]
  );

  const [selectedItems, setSelectedItems] = useState(() => {
    const activeInit = Array.isArray(initialAssets)
      ? initialAssets.filter(isAssetActiveInCatalog)
      : [];
    return activeInit.map(a => buildTransferItemFromAsset(a));
  });
  const [assetSearchTerm, setAssetSearchTerm] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  // Bộ lọc nhanh ngay trong modal (đồng bộ mặc định theo bộ lọc toàn cục khi mở)
  const [sourceDeptFilter, setSourceDeptFilter] = useState(() => {
    if (!permissions?.isSuperAdmin) {
      return currentUser?.departmentName || currentUser?.department || 'ALL';
    }
    const matchedDept = sharedFilters?.dept && sharedFilters.dept !== 'ALL'
      ? findMatchingDepartment(sharedFilters.dept, sortedDepartments, assets)
      : null;
    return matchedDept?.name || sharedFilters?.dept || 'ALL';
  });
  const [sourceLocFilter, setSourceLocFilter] = useState(() => (
    sharedFilters?.location && sharedFilters.location !== 'ALL'
      ? (sharedFilters.location === 'UNASSIGNED' ? 'UNASSIGNED' : normalizeLocationPath(sharedFilters.location))
      : 'ALL'
  ));
  const [sourceCampusFilter, setSourceCampusFilter] = useState(() => sharedFilters?.campus || 'ALL');

  const defaultDestDept = sortedDepartments[0] || departments[0];
  const [toDeptId, setToDeptId] = useState(() => defaultDestDept?.id || '');
  const [toLocation, setToLocation] = useState('');
  const [receiver, setReceiver] = useState(() => defaultDestDept?.manager || '');
  const [reason, setReason] = useState('');
  const [updateDate, setUpdateDate] = useState(() => getTodayISO());

  const targetToDept = useMemo(
    () => departments.find(d => d.id === toDeptId) || null,
    [departments, toDeptId]
  );

  const hasNonDeptLocSharedFilter = useMemo(
    () => hasActiveSharedAssetFilters({
      ...sharedFilters,
      dept: 'ALL',
      location: 'ALL',
      campus: 'ALL',
      searchTerm: ''
    }),
    [sharedFilters]
  );

  // Danh sách tài sản hợp lệ sau khi áp dụng bộ lọc nguồn trong modal
  const deptScopedAssets = useMemo(() => {
    return (assets || []).filter(a => {
      if (!isAssetActiveInCatalog(a)) return false;

      if (!permissions?.isSuperAdmin) {
        const userDeptId = currentUser?.departmentId;
        const userDeptName = currentUser?.departmentName || currentUser?.department;
        const matchDeptId = userDeptId && a.departmentId && cleanText(a.departmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchDeptName = userDeptName && a.departmentName && cleanText(a.departmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        if (!matchDeptId && !matchDeptName) return false;
      } else if (sourceDeptFilter && sourceDeptFilter !== 'ALL') {
        if (!matchesDepartmentFilter(a.departmentId, a.departmentName, sourceDeptFilter, departments, a)) {
          return false;
        }
      }

      if (hasNonDeptLocSharedFilter) {
        return matchesSharedAssetFilter(a, sharedFilters, {
          skipDept: true,
          skipLocation: true,
          skipSearch: true,
          skipCatalogCheck: true,
          departments,
          movementFlagsByAssetId
        });
      }

      return true;
    });
  }, [
    assets,
    departments,
    permissions?.isSuperAdmin,
    currentUser,
    sourceDeptFilter,
    hasNonDeptLocSharedFilter,
    sharedFilters,
    movementFlagsByAssetId
  ]);

  // Danh sách vị trí nguồn khả dụng theo đơn vị nguồn đang chọn
  const { roomOptions: sourceRoomOptions, unassignedCount: sourceUnassignedCount } = useMemo(() => {
    const map = new Map();
    let unassigned = 0;

    deptScopedAssets.forEach(a => {
      if (isFrequentlyTransferredCategory(a)) return;
      if (isUnassignedLocationPath(a.locationPath)) {
        unassigned += 1;
        return;
      }
      const parts = parseLocationParts(a.locationPath);
      if (parts.length === 0) {
        unassigned += 1;
        return;
      }
      const fullPath = parts.join(' > ');
      const norm = fullPath.toLowerCase();
      const leafName = parts[parts.length - 1];
      const campusName = parts[0] || '';
      const existing = map.get(norm);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(norm, { value: norm, leafName, fullPath, campusName, count: 1 });
      }
    });

    const leafCounts = new Map();
    for (const item of map.values()) {
      const k = item.leafName.toLowerCase();
      leafCounts.set(k, (leafCounts.get(k) || 0) + 1);
    }

    const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
    const list = Array.from(map.values()).map(item => ({
      ...item,
      label: (leafCounts.get(item.leafName.toLowerCase()) || 0) > 1 && item.campusName && item.campusName !== item.leafName
        ? `${item.leafName} (${item.campusName})`
        : item.leafName
    }));
    list.sort((a, b) => collator.compare(a.label, b.label));

    return { roomOptions: list, unassignedCount: unassigned };
  }, [deptScopedAssets]);

  // Toàn bộ tài sản phù hợp bộ lọc + từ khóa tìm kiếm trong modal
  const allMatchingAssets = useMemo(() => {
    let available = deptScopedAssets;

    if ((sourceLocFilter && sourceLocFilter !== 'ALL') || (sourceCampusFilter && sourceCampusFilter !== 'ALL')) {
      available = available.filter(a =>
        matchesLocationAndCampusFilter(a, {
          location: sourceLocFilter,
          campus: sourceCampusFilter
        })
      );
    }

    const q = cleanText(assetSearchTerm).toLowerCase();
    if (q) {
      available = available.filter(a =>
        cleanText(a.code).toLowerCase().includes(q) ||
        cleanText(a.name).toLowerCase().includes(q) ||
        cleanText(a.departmentName).toLowerCase().includes(q) ||
        cleanText(a.currentUser).toLowerCase().includes(q) ||
        cleanText(a.locationPath).toLowerCase().includes(q) ||
        cleanText(a.brand).toLowerCase().includes(q)
      );
    }

    return sortAssetsAlphabetically(available, 'asc');
  }, [deptScopedAssets, sourceLocFilter, sourceCampusFilter, assetSearchTerm]);

  const displayedSuggestions = useMemo(
    () => allMatchingAssets.slice(0, 50),
    [allMatchingAssets]
  );

  const selectedIdSet = useMemo(
    () => new Set(selectedItems.map(i => i.assetId)),
    [selectedItems]
  );

  const unaddedMatchingCount = useMemo(
    () => allMatchingAssets.reduce((cnt, a) => (selectedIdSet.has(a.id) ? cnt : cnt + 1), 0),
    [allMatchingAssets, selectedIdSet]
  );

  const handleAddItem = (asset) => {
    setSelectedItems(prev => {
      const existing = prev.find(i => i.assetId === asset.id);
      if (existing) {
        const maxQty = Number(asset.quantity) || 1;
        return prev.map(i => i.assetId === asset.id ? { ...i, quantity: Math.min(maxQty, i.quantity + 1) } : i);
      }
      return [...prev, buildTransferItemFromAsset(asset, 1)];
    });
    setAssetSearchTerm('');
    setIsSearchFocused(false);
  };

  // Chọn hàng loạt toàn bộ tài sản đang khớp bộ lọc hiện tại (với số lượng tối đa của từng tài sản)
  const handleAddAllMatching = () => {
    if (allMatchingAssets.length === 0) return;
    setSelectedItems(prev => {
      const existingIds = new Set(prev.map(i => i.assetId));
      const toAppend = [];
      for (const a of allMatchingAssets) {
        if (!existingIds.has(a.id)) {
          toAppend.push(buildTransferItemFromAsset(a));
          existingIds.add(a.id);
        }
      }
      return toAppend.length > 0 ? [...prev, ...toAppend] : prev;
    });
    setIsSearchFocused(false);
  };

  const handleRemoveItem = (assetId) => {
    setSelectedItems(prev => prev.filter(i => i.assetId !== assetId));
  };

  const handleClearAllItems = () => {
    setSelectedItems([]);
  };

  const handleSetAllMaxQuantity = () => {
    setSelectedItems(prev => prev.map(i => ({ ...i, quantity: i.maxQuantity })));
  };

  const handleUpdateItemQuantity = (assetId, deltaOrValue, isDirect = false) => {
    setSelectedItems(prev => prev.map(i => {
      if (i.assetId === assetId) {
        let newQty = isDirect ? Number(deltaOrValue) : i.quantity + deltaOrValue;
        if (Number.isNaN(newQty) || newQty < 1) newQty = 1;
        if (newQty > i.maxQuantity) newQty = i.maxQuantity;
        return { ...i, quantity: newQty };
      }
      return i;
    }));
  };

  const handleCreateTransferSubmit = (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (selectedItems.length === 0) {
      alert('Vui lòng tìm kiếm hoặc chọn ít nhất 1 tài sản cần điều chuyển!');
      return;
    }
    if (!toDeptId) {
      alert('Vui lòng chọn Phòng/Ban tiếp nhận điều chuyển!');
      return;
    }

    const allSelectedAreFreqTransfer =
      selectedItems.length > 0 &&
      selectedItems.every(i => isFrequentlyTransferredCategory(i.assetCategory));
    if (!allSelectedAreFreqTransfer && !toLocation.trim()) {
      alert('Vui lòng chọn hoặc nhập vị trí phòng ốc mới chi tiết!');
      return;
    }

    const resolvedToLocation = allSelectedAreFreqTransfer
      ? (cleanText(toLocation) || inferDepartmentLocationPath(targetToDept?.name || '', assets, locations))
      : cleanText(toLocation);

    const code = generateTransferCode(transfers);
    const newTransfer = buildTransferSlipPayload({
      code,
      selectedItems,
      targetToDept,
      resolvedToLocation,
      receiver,
      reason,
      updateDate,
      actorName: currentUser?.name
    });

    createTransfer(newTransfer);
    if (onSubmitted) onSubmitted(newTransfer);
    onClose();
  };

  const hasPartialSelectedQty = selectedItems.some(i => i.quantity < i.maxQuantity);
  const resolvedTitle = modalTitle || (
    permissions?.isSuperAdmin
      ? 'Lập Phiếu Điều Chuyển Tài Sản (Thực Hiện Ngay)'
      : 'Lập Phiếu Đề Xuất Điều Chuyển Tài Sản'
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={resolvedTitle}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Hủy</button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleCreateTransferSubmit}
            disabled={selectedItems.length === 0}
          >
            {permissions?.isSuperAdmin ? <CheckCircle size={16} /> : <ArrowLeftRight size={16} />}
            {permissions?.isSuperAdmin
              ? `Xác Nhận Điều Chuyển Ngay (${selectedItems.length} mã)`
              : `Gửi Phiếu Chờ Phê Duyệt (${selectedItems.length} mã)`}
          </button>
        </>
      }
    >
      <form onSubmit={handleCreateTransferSubmit}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 14 }}>
          <div style={{
            padding: '10px 14px',
            borderRadius: 8,
            fontSize: '0.8rem',
            fontWeight: 600,
            background: permissions?.isSuperAdmin ? '#f0fdf4' : '#fffbeb',
            color: permissions?.isSuperAdmin ? '#15803d' : '#b45309',
            border: permissions?.isSuperAdmin ? '1px solid #bbf7d0' : '1px solid #fde68a'
          }}>
            {permissions?.isSuperAdmin
              ? '⚡ Quyền Super Admin: Phiếu sẽ được duyệt tự động và cập nhật ngay đơn vị quản lý & vị trí mới cho toàn bộ tài sản trong phiếu (đồng bộ Form C53-HD).'
              : '⏳ Tài khoản phòng ban: Phiếu điều chuyển sau khi gửi sẽ ở trạng thái "Chờ duyệt" cho đến khi Super Admin phê duyệt.'}
          </div>

          {/* Bộ lọc nhanh theo đơn vị & vị trí nguồn + Chọn tất cả theo bộ lọc */}
          <div style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: 8,
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1e3a8a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Filter size={14} />
                Lọc nhanh & Chọn hàng loạt tài sản cần điều chuyển
              </span>
              <span style={{ fontSize: '0.775rem', color: '#475569' }}>
                Khớp bộ lọc: <strong style={{ color: '#1e3a8a' }}>{allMatchingAssets.length}</strong> mã tài sản
              </span>
            </div>

            <div className="form-grid-2" style={{ gap: 10 }}>
              <div>
                <select
                  className="form-select"
                  value={sourceDeptFilter}
                  onChange={(e) => {
                    setSourceDeptFilter(e.target.value);
                    setSourceLocFilter('ALL');
                    setSourceCampusFilter('ALL');
                  }}
                  disabled={!permissions?.isSuperAdmin}
                  title="Lọc theo đơn vị hiện đang quản lý"
                >
                  <option value="ALL">-- Tất cả Phòng/Ban nguồn --</option>
                  {sortedDepartments.map(d => (
                    <option key={d.id} value={d.name}>{d.name}</option>
                  ))}
                </select>
              </div>

              <div>
                {(() => {
                  const normLocVal =
                    sourceLocFilter === 'ALL' || sourceLocFilter === 'UNASSIGNED'
                      ? sourceLocFilter
                      : normalizeLocationPath(sourceLocFilter);
                  const hasOption =
                    normLocVal === 'ALL' ||
                    normLocVal === 'UNASSIGNED' ||
                    sourceRoomOptions.some(r => r.value === normLocVal);

                  return (
                    <select
                      className="form-select"
                      value={normLocVal}
                      onChange={(e) => {
                        setSourceLocFilter(e.target.value);
                        setSourceCampusFilter('ALL');
                      }}
                      title="Lọc theo vị trí hiện tại"
                    >
                      <option value="ALL">-- Tất cả Vị trí / Phòng nguồn --</option>
                      {!hasOption && normLocVal && (
                        <option value={normLocVal}>Khu vực: {sourceLocFilter}</option>
                      )}
                      {sourceRoomOptions.map(room => (
                        <option key={room.value} value={room.value} title={room.fullPath}>
                          {room.label} ({room.count})
                        </option>
                      ))}
                      {sourceUnassignedCount > 0 && (
                        <option value="UNASSIGNED">Chưa phân bổ vị trí ({sourceUnassignedCount})</option>
                      )}
                    </select>
                  );
                })()}
              </div>
            </div>

            {/* Ô tìm kiếm & nút Thêm tất cả theo bộ lọc */}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', position: 'relative' }}>
              <div style={{ position: 'relative', flex: '1 1 260px' }}>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <Search
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      color: '#64748b',
                      pointerEvents: 'none'
                    }}
                  />
                  <input
                    type="text"
                    className="form-input"
                    style={{ paddingLeft: 36, paddingRight: assetSearchTerm ? 34 : 12, background: '#ffffff' }}
                    placeholder="Tìm thêm theo mã, tên, vị trí, người sử dụng..."
                    value={assetSearchTerm}
                    onChange={(e) => {
                      setAssetSearchTerm(e.target.value);
                      setIsSearchFocused(true);
                    }}
                    onFocus={() => setIsSearchFocused(true)}
                  />
                  {assetSearchTerm && (
                    <button
                      type="button"
                      onClick={() => setAssetSearchTerm('')}
                      style={{
                        position: 'absolute',
                        right: 10,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        border: 'none',
                        background: 'transparent',
                        color: '#94a3b8',
                        cursor: 'pointer'
                      }}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                {isSearchFocused && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      zIndex: 50,
                      marginTop: 4,
                      background: '#ffffff',
                      borderRadius: 8,
                      boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                      border: '1px solid #cbd5e1',
                      maxHeight: 280,
                      overflowY: 'auto'
                    }}
                  >
                    <div style={{
                      padding: '6px 12px',
                      background: '#f1f5f9',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      color: '#475569',
                      borderBottom: '1px solid #e2e8f0',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      position: 'sticky',
                      top: 0,
                      zIndex: 2
                    }}>
                      <span>
                        HIỂN THỊ {displayedSuggestions.length} / {allMatchingAssets.length} TÀI SẢN PHÙ HỢP
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {unaddedMatchingCount > 0 && (
                          <button
                            type="button"
                            onClick={handleAddAllMatching}
                            style={{
                              border: 'none',
                              background: '#1e40af',
                              color: '#fff',
                              borderRadius: 4,
                              padding: '2px 8px',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            + Chọn hết ({unaddedMatchingCount})
                          </button>
                        )}
                        <span style={{ cursor: 'pointer', color: '#64748b' }} onClick={() => setIsSearchFocused(false)}>
                          Đóng [X]
                        </span>
                      </div>
                    </div>

                    {displayedSuggestions.length === 0 ? (
                      <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                        Không tìm thấy tài sản nào phù hợp với bộ lọc hiện tại
                      </div>
                    ) : (
                      displayedSuggestions.map((a) => {
                        const isAlreadySelected = selectedIdSet.has(a.id);
                        return (
                          <div
                            key={a.id}
                            onClick={() => handleAddItem(a)}
                            style={{
                              padding: '9px 14px',
                              borderBottom: '1px solid #f1f5f9',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: 8,
                              background: isAlreadySelected ? '#f0fdf4' : '#ffffff'
                            }}
                          >
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ fontWeight: 600, color: '#1e293b', fontSize: '0.86rem' }}>
                                <span style={{ color: '#2563eb' }}>[{a.code}]</span> {a.name}
                              </span>
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.74rem', color: '#64748b' }}>
                                <span>🏢 {a.departmentName || 'Chưa gán đơn vị'}</span>
                                {!isFrequentlyTransferredCategory(a) && (
                                  <span>📍 {a.locationPath || 'Chưa xếp'}</span>
                                )}
                                <span>👤 {a.currentUser || a.responsiblePerson || 'N/A'}</span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{
                                background: '#fef3c7',
                                color: '#b45309',
                                fontSize: '0.7rem',
                                padding: '2px 6px',
                                borderRadius: 4,
                                fontWeight: 600
                              }}>
                                Có: {a.quantity || 1} {a.unit || 'cái'}
                              </span>
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  background: isAlreadySelected ? '#16a34a' : '#2563eb',
                                  color: '#fff',
                                  padding: '4px 8px',
                                  fontSize: '0.75rem'
                                }}
                              >
                                {isAlreadySelected ? '✓ Đã thêm (+1)' : '+ Chọn'}
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleAddAllMatching}
                disabled={unaddedMatchingCount === 0}
                style={{
                  background: unaddedMatchingCount > 0 ? '#eff6ff' : '#f1f5f9',
                  color: unaddedMatchingCount > 0 ? '#1d4ed8' : '#94a3b8',
                  borderColor: unaddedMatchingCount > 0 ? '#93c5fd' : '#e2e8f0',
                  fontWeight: 700,
                  whiteSpace: 'nowrap'
                }}
                title="Thêm toàn bộ tài sản khớp bộ lọc & từ khóa ở trên vào danh sách điều chuyển với số lượng tối đa"
              >
                <CheckSquare size={15} />
                {unaddedMatchingCount > 0
                  ? `Chọn tất cả theo bộ lọc (+${unaddedMatchingCount})`
                  : (allMatchingAssets.length > 0 ? 'Đã chọn hết theo bộ lọc' : 'Không có TS phù hợp')}
              </button>
            </div>
          </div>

          {/* Bảng danh sách tài sản điều chuyển đã chọn */}
          <div className="form-group" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              <label className="form-label" style={{ marginBottom: 0, fontWeight: 700 }}>
                Danh sách tài sản cần điều chuyển ({selectedItems.length})
              </label>

              {selectedItems.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{
                    background: '#ecfdf5',
                    color: '#065f46',
                    border: '1px solid #a7f3d0',
                    borderRadius: 20,
                    padding: '3px 12px',
                    fontSize: '0.8rem',
                    fontWeight: 700
                  }}>
                    Đã chọn: {selectedItems.length} mã • Tổng SL: {selectedItems.reduce((s, i) => s + i.quantity, 0)}
                  </div>
                  {hasPartialSelectedQty && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleSetAllMaxQuantity}
                      style={{ fontSize: '0.75rem', padding: '3px 10px' }}
                    >
                      Đặt tất cả SL tối đa
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleClearAllItems}
                    style={{ fontSize: '0.75rem', padding: '3px 10px', color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
                  >
                    Xóa hết ({selectedItems.length})
                  </button>
                </div>
              )}
            </div>

            {selectedItems.length === 0 ? (
              <div style={{
                border: '2px dashed #cbd5e1',
                borderRadius: 8,
                padding: '22px',
                textAlign: 'center',
                color: '#64748b',
                background: '#f8fafc'
              }}>
                <p style={{ margin: 0, fontSize: '0.9rem' }}>
                  Chưa có tài sản nào được chọn. Hãy lọc theo Phòng/Ban hoặc Vị trí rồi bấm <strong>Chọn tất cả theo bộ lọc</strong> hoặc tìm từng tài sản ở trên.
                </p>
              </div>
            ) : (
              <div style={{
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                overflowX: 'auto',
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                maxHeight: 260
              }}>
                <table className="table" style={{ margin: 0, fontSize: '0.82rem' }}>
                  <thead style={{ background: '#f8fafc', position: 'sticky', top: 0, zIndex: 10 }}>
                    <tr>
                      <th style={{ width: '40px', textAlign: 'center' }}>#</th>
                      <th>Mã & Tên tài sản</th>
                      <th>Đơn vị & Vị trí hiện tại</th>
                      <th>Người bàn giao</th>
                      <th style={{ textAlign: 'center', width: '185px' }}>Số lượng chuyển</th>
                      <th style={{ width: '48px', textAlign: 'center' }}>Xóa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedItems.map((item, index) => (
                      <tr key={item.assetId}>
                        <td style={{ textAlign: 'center', color: '#64748b' }}>{index + 1}</td>
                        <td>
                          <div style={{ fontWeight: 600, color: '#1e293b' }}>{item.assetName}</div>
                          <div style={{ fontSize: '0.75rem', color: '#2563eb', fontFamily: 'monospace' }}>
                            {item.assetCode}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.775rem', color: '#475569', fontWeight: 600 }}>{item.departmentName}</div>
                          <div style={{ fontSize: '0.725rem', color: '#64748b' }}>{item.fromLocation}</div>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.8rem', color: '#334155' }}>{item.fromUser || 'Chưa gán'}</div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '2px 8px', fontWeight: 700, height: 26 }}
                              onClick={() => handleUpdateItemQuantity(item.assetId, -1)}
                              disabled={item.quantity <= 1}
                            >
                              -
                            </button>
                            <input
                              type="number"
                              className="form-input"
                              style={{
                                width: '54px',
                                textAlign: 'center',
                                padding: '2px 4px',
                                fontWeight: 700,
                                height: 26
                              }}
                              min={1}
                              max={item.maxQuantity}
                              value={item.quantity}
                              onChange={(e) => handleUpdateItemQuantity(item.assetId, e.target.value, true)}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '2px 8px', fontWeight: 700, height: 26 }}
                              onClick={() => handleUpdateItemQuantity(item.assetId, 1)}
                              disabled={item.quantity >= item.maxQuantity}
                            >
                              +
                            </button>
                            {item.maxQuantity > 1 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: '2px 6px', fontSize: '0.7rem', height: 26, whiteSpace: 'nowrap' }}
                                onClick={() => handleUpdateItemQuantity(item.assetId, item.maxQuantity, true)}
                                title={`Chọn tối đa ${item.maxQuantity}`}
                              >
                                Tối đa ({item.maxQuantity})
                              </button>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.assetId)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: '#ef4444',
                              cursor: 'pointer',
                              padding: 4
                            }}
                            title="Xóa khỏi danh sách"
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Đến đơn vị mới */}
          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label">Đến Phòng/Ban mới (*)</label>
              <select
                className="form-select"
                value={toDeptId}
                onChange={(e) => {
                  setToDeptId(e.target.value);
                  const d = departments.find(x => x.id === e.target.value);
                  if (d) setReceiver(d.manager || '');
                }}
              >
                {sortedDepartments.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Người tiếp nhận bàn giao (*)</label>
              <input
                type="text"
                className="form-input"
                placeholder="VD: TS. Phạm Minh Tuấn..."
                value={receiver}
                onChange={(e) => setReceiver(e.target.value)}
                required
              />
            </div>
          </div>

          {selectedItems.length > 0 && selectedItems.every(i => isFrequentlyTransferredCategory(i.assetCategory)) ? (
            <div className="form-group">
              <label className="form-label">Vị trí phòng ốc mới</label>
              <div style={{
                padding: '9px 12px',
                borderRadius: 6,
                background: '#f5f3ff',
                border: '1px solid #ddd6fe',
                color: '#5b21b6',
                fontWeight: 600,
                fontSize: '0.85rem'
              }}>
                {targetToDept?.name || 'Theo Phòng/Ban tiếp nhận'} (Tài sản hay điều chuyển không cố định vị trí phòng)
              </div>
            </div>
          ) : (
            <LocationTreeSelector
              value={toLocation}
              onChange={setToLocation}
              required
              label="Vị trí phòng ốc mới chi tiết (*)"
              placeholder="VD: Cơ sở 1 > KHU A > TẦNG TRỆT > KHO"
            />
          )}

          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label">Ngày cập nhật điều chuyển (*)</label>
              <input
                type="date"
                className="form-input"
                value={updateDate}
                onChange={(e) => setUpdateDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Lý do điều chuyển (*)</label>
              <input
                type="text"
                className="form-input"
                placeholder="Nêu rõ mục đích điều chuyển, số công văn (nếu có)..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}
