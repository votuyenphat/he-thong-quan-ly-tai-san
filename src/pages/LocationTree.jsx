// src/pages/LocationTree.jsx
// Cây Vị Trí Địa Lý 4 cấp - Nhận dữ liệu tự động từ tài sản với CRUD đầy đủ (Tối ưu O(N) & Memoized UI)
import React, { useState, useMemo, useCallback, useDeferredValue, useRef, useEffect } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { formatVND } from '../utils/formatters';
import { exportToExcel } from '../utils/exportExcel';
import { ConditionBadge, StatusBadge } from '../components/common/Badge';
import AssetDetailModal from './AssetDetailModal';
import QRModal from '../components/common/QRModal';
import TransferCreateModal from '../components/common/TransferCreateModal';
import ReassignDepartmentModal from '../components/common/ReassignDepartmentModal';
import {
  cleanText,
  canonicalStatus,
  canonicalCondition,
  isFrequentlyTransferredCategory,
  sortAssetsAlphabetically
} from '../utils/normalize';
import { isAssetActiveInCatalog } from '../utils/c53LedgerHelper';
import SharedFilterBar from '../components/common/SharedFilterBar';
import { matchesSharedAssetFilter } from '../utils/sharedFilterHelper';

import {
  MapPin, Building, Building2,
  ChevronRight, Boxes,
  Plus, Edit2, Trash2, Save, X, AlertTriangle,
  RefreshCw, Search, CheckCircle, Check,
  Globe, Download, Eye, QrCode,
  ChevronLeft, ChevronsLeft, ChevronsRight,
  ArrowRight, ArrowLeftRight
} from 'lucide-react';

import {
  LEVEL_TYPES,
  buildEffectiveLocationTree,
  buildLocationAssetIndex,
  normalizeLocationPath,
  parseLocationParts,
  replaceLocationPathPrefix,
  collectLocationParentOptions,
  inferTargetLocationChange
} from '../utils/locationTreeHelper';

const EMPTY_ASSETS = [];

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

// Form sửa tên & vị trí cục bộ để gõ phím không gây re-render toàn bộ cây 4 cấp
const InlineEditLocationForm = React.memo(function InlineEditLocationForm({
  initialName,
  initialCode,
  depth = 0,
  oldFullPath = '',
  ancestorPath = '',
  effectiveTree = [],
  isSelected = false,
  onSave,
  onCancel
}) {
  const [name, setName] = useState(initialName || '');
  const [code, setCode] = useState(initialCode || '');
  const [codeTouched, setCodeTouched] = useState(false);
  const [manualParentPath, setManualParentPath] = useState(null);

  const shouldAutoSyncCode = useMemo(() => {
    const initNameClean = cleanText(initialName).toLowerCase();
    const initCodeClean = cleanText(initialCode).toLowerCase();
    if (!initCodeClean) return true;
    return (
      initCodeClean === initNameClean ||
      initCodeClean === initNameClean.slice(0, 10)
    );
  }, [initialName, initialCode]);

  const inferred = useMemo(
    () => inferTargetLocationChange(name, oldFullPath, depth, effectiveTree),
    [name, oldFullPath, depth, effectiveTree]
  );

  const parentOptions = useMemo(
    () => (depth > 0 ? collectLocationParentOptions(effectiveTree, depth, oldFullPath) : []),
    [effectiveTree, depth, oldFullPath]
  );

  const effectiveTargetParent = manualParentPath !== null
    ? manualParentPath
    : inferred.targetParentPath;

  const ancestorNorm = normalizeLocationPath(ancestorPath);
  const targetNorm = normalizeLocationPath(effectiveTargetParent);
  const willMove = depth > 0 && Boolean(targetNorm) && targetNorm !== ancestorNorm;

  const mergedParentOptions = useMemo(() => {
    if (depth <= 0) return [];
    const seen = new Set();
    const list = [];

    const pushOpt = (pathStr, isAutoNew = false) => {
      const norm = normalizeLocationPath(pathStr);
      if (!norm || seen.has(norm)) return;
      seen.add(norm);
      list.push({
        value: pathStr,
        isCurrent: norm === ancestorNorm,
        isAutoNew
      });
    };

    // Nếu nhánh đích tự suy luận chưa tồn tại trên cây, hiển thị lên đầu để tạo mới tự động
    if (inferred.targetParentPath) {
      const existsInTree = parentOptions.some(
        p => normalizeLocationPath(p) === normalizeLocationPath(inferred.targetParentPath)
      );
      if (!existsInTree) {
        pushOpt(inferred.targetParentPath, true);
      }
    }

    if (ancestorPath) {
      const existsInOptions = parentOptions.some(
        p => normalizeLocationPath(p) === ancestorNorm
      );
      if (!existsInOptions) {
        pushOpt(ancestorPath, false);
      }
    }

    for (let i = 0; i < parentOptions.length; i++) {
      pushOpt(parentOptions[i], false);
    }

    return list;
  }, [depth, inferred.targetParentPath, parentOptions, ancestorPath, ancestorNorm]);

  const selectedParentOptionValue = useMemo(() => {
    const match = mergedParentOptions.find(opt => normalizeLocationPath(opt.value) === targetNorm);
    return match ? match.value : effectiveTargetParent;
  }, [mergedParentOptions, targetNorm, effectiveTargetParent]);

  const handleNameChange = (nextVal) => {
    setName(nextVal);
    if (!codeTouched && shouldAutoSyncCode) {
      const parsed = parseLocationParts(nextVal);
      const leaf = parsed.length > 0 ? parsed[parsed.length - 1] : nextVal.trim();
      setCode(leaf.slice(0, 10).toUpperCase());
    }
  };

  const triggerSave = () => {
    if (!name.trim()) return;
    onSave(
      inferred.resolvedName || name,
      code,
      depth > 0 ? selectedParentOptionValue : ''
    );
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerSave();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minWidth: 0 }}
      onClick={e => e.stopPropagation()}
    >
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          className="form-input"
          style={{ height: 28, padding: '2px 8px', fontSize: '0.8rem', flex: 1, minWidth: 90, color: '#0f172a', background: '#ffffff' }}
          value={name}
          onChange={e => handleNameChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Tên mới (VD: D0.4)"
          autoFocus
        />
        <input
          className="form-input"
          style={{ height: 28, padding: '2px 8px', fontSize: '0.8rem', width: 68, color: '#0f172a', background: '#ffffff' }}
          value={code}
          onChange={e => {
            setCodeTouched(true);
            setCode(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Mã"
        />
        <button
          type="button"
          title="Lưu & cập nhật vị trí (Enter)"
          style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', flexShrink: 0 }}
          onClick={triggerSave}
        >
          <Save size={13} />
        </button>
        <button
          type="button"
          title="Hủy (Esc)"
          style={{ background: '#94a3b8', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', flexShrink: 0 }}
          onClick={onCancel}
        >
          <X size={13} />
        </button>
      </div>

      {depth > 0 && mergedParentOptions.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{
              fontSize: '0.68rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              color: willMove
                ? (isSelected ? '#bbf7d0' : '#059669')
                : (isSelected ? 'rgba(255,255,255,0.85)' : '#64748b')
            }}>
              {willMove ? <><ArrowRight size={11} /> Chuyển đến:</> : 'Thuộc:'}
            </span>
            <select
              className="form-select"
              style={{
                height: 24,
                padding: '1px 6px',
                fontSize: '0.72rem',
                flex: 1,
                minWidth: 0,
                color: '#0f172a',
                background: willMove ? '#ecfdf5' : '#ffffff',
                borderColor: willMove ? '#34d399' : '#cbd5e1',
                fontWeight: willMove ? 600 : 400
              }}
              value={selectedParentOptionValue}
              onChange={e => setManualParentPath(e.target.value)}
              onKeyDown={handleKeyDown}
              title="Chọn vị trí cha trên cây (tự động nhận diện theo tên phòng mới hoặc chọn thủ công)"
            >
              {mergedParentOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.isAutoNew
                    ? `✨ ${opt.value} (tự tạo mới)`
                    : opt.isCurrent
                      ? `${opt.value} (hiện tại)`
                      : opt.value}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  );
});

// Form thêm vị trí mới cục bộ để gõ phím không làm re-render cây 4 cấp & bảng tài sản
const InlineAddLocationForm = React.memo(function InlineAddLocationForm({
  placeholder,
  codePlaceholder = 'Mã',
  onSubmit,
  onCancel
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  const triggerSubmit = () => {
    if (!name.trim()) return;
    onSubmit(name, code);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerSubmit();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }} onClick={e => e.stopPropagation()}>
      <input
        className="form-input"
        style={{ height: 30, padding: '2px 10px', fontSize: '0.8rem', flex: 1 }}
        value={name}
        onChange={e => setName(e.target.value)}
        placeholder={placeholder}
        autoFocus
        onKeyDown={handleKeyDown}
      />
      <input
        className="form-input"
        style={{ height: 30, padding: '2px 8px', fontSize: '0.8rem', width: 70 }}
        value={code}
        onChange={e => setCode(e.target.value)}
        placeholder={codePlaceholder}
        onKeyDown={handleKeyDown}
      />
      <button
        type="button"
        style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: '0.8rem' }}
        onClick={triggerSubmit}
      >
        <Save size={13} />
      </button>
      <button
        type="button"
        style={{ background: '#94a3b8', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' }}
        onClick={onCancel}
      >
        <X size={13} />
      </button>
    </div>
  );
});

// Dòng tài sản được memo hóa giúp phân trang & lọc cực mượt
const AssetLocationTableRow = React.memo(function AssetLocationTableRow({
  asset,
  stt,
  canPrintQRForRow,
  canDeleteForRow,
  onViewDetail,
  onOpenQR,
  onDeleteAsset
}) {
  return (
    <tr>
      <td style={{ textAlign: 'center', fontSize: '0.8rem', color: '#94a3b8' }}>
        {stt}
      </td>
      <td>
        <span style={{ fontWeight: 700, color: '#1e3a8a', fontFamily: 'monospace', fontSize: '0.85rem' }}>
          {asset.code}
        </span>
      </td>
      <td>
        <div style={{ fontWeight: 600, color: '#0f172a' }}>{asset.name}</div>
        <div style={{ fontSize: '0.725rem', color: '#64748b' }}>
          {asset.brand ? `${asset.brand} • ` : ''}{asset.type} • SL: {asset.quantity || 1} {asset.unit || 'Cái'}
        </div>
      </td>
      <td style={{ fontSize: '0.8rem', color: '#2563eb', maxWidth: 180 }}>
        {isFrequentlyTransferredCategory(asset) ? (
          <span style={{ color: '#6d28d9', fontWeight: 600 }}>
            {asset.departmentName || 'Theo phòng ban'}
          </span>
        ) : (
          asset.locationPath || <span style={{ color: '#dc2626' }}>Chưa phân vị trí</span>
        )}
      </td>
      <td style={{ fontSize: '0.825rem' }}>{asset.departmentName}</td>
      <td style={{ fontSize: '0.825rem', fontWeight: 600 }}>{asset.currentUser}</td>
      <td style={{ textAlign: 'right', fontWeight: 700 }}>
        {formatVND(asset.cost)}
      </td>
      <td style={{ textAlign: 'center' }}>
        <ConditionBadge condition={asset.condition} />
      </td>
      <td style={{ textAlign: 'center' }}>
        <StatusBadge status={asset.status} />
      </td>
      <td style={{ textAlign: 'center' }}>
        <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
          <button
            type="button"
            className="btn-icon"
            onClick={() => onViewDetail(asset)}
            title="Xem chi tiết tài sản"
          >
            <Eye size={14} />
          </button>
          {canPrintQRForRow && (
            <button
              type="button"
              className="btn-icon"
              onClick={() => onOpenQR(asset)}
              title="In tem mã QR"
            >
              <QrCode size={14} />
            </button>
          )}
          {canDeleteForRow && (
            <button
              type="button"
              className="btn-icon"
              style={{ color: '#dc2626' }}
              onClick={() => onDeleteAsset(asset)}
              title="Xóa tài sản (đồng bộ xóa ở cả Cây Phòng/Ban)"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
});

// Khung sơ đồ cây 4 cấp được memo hóa hoàn toàn tách biệt với khung tìm kiếm/phân trang bên phải
const LocationTreeDiagram = React.memo(function LocationTreeDiagram({
  effectiveTree,
  countsByPath,
  expanded,
  selectedNormPath,
  editingNormPath,
  addingParentNormPath,
  addingDepth,
  canEditLocations,
  onNodeClick,
  onStartAddChild,
  onSubmitAddChild,
  onCancelAdd,
  onStartEditNode,
  onSaveEditNode,
  onCancelEdit,
  onRequestDeleteNode
}) {
  const renderNode = (node, depth, ancestorPath) => {
    const fullPath = ancestorPath ? `${ancestorPath} > ${node.name}` : node.name;
    const normPath = normalizeLocationPath(fullPath);
    const isExpanded = Boolean(expanded[normPath]);
    const isSelected = selectedNormPath === normPath;
    const isEditing = editingNormPath === normPath;
    const isAddingChildHere = addingParentNormPath === normPath;

    const levelInfo = LEVEL_TYPES[depth] || LEVEL_TYPES[3];
    const LevelIcon = levelInfo.icon;
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;

    // Tra cứu O(1) từ Map đã lập chỉ mục sẵn (thay vì quét lại toàn bộ danh sách tài sản)
    const nodeAssetCount = countsByPath.get(normPath) || 0;

    const nodeStyle = {
      display: 'flex',
      alignItems: isEditing ? 'flex-start' : 'center',
      gap: 6,
      padding: '8px 10px',
      borderRadius: '8px',
      cursor: 'pointer',
      fontSize: `${0.86 - depth * 0.02}rem`,
      fontWeight: isSelected ? 700 : (depth === 0 ? 600 : 500),
      background: isSelected
        ? 'linear-gradient(135deg, #1e40af, #2563eb)'
        : (depth === 0 ? '#f8fafc' : 'transparent'),
      color: isSelected
        ? '#ffffff'
        : (depth === 0 ? '#0f172a' : '#334155'),
      border: isSelected
        ? '1px solid #1d4ed8'
        : (depth === 0 ? '1px solid #e2e8f0' : '1px solid transparent'),
      boxShadow: isSelected ? '0 2px 8px rgba(37, 99, 235, 0.28)' : 'none',
      marginBottom: 3
    };

    return (
      <div key={normPath || node.id} style={{ marginBottom: depth === 0 ? 6 : 2 }}>
        <div
          data-location-norm={normPath}
          style={nodeStyle}
          className={`location-tree-node ${isSelected ? 'selected' : ''}`}
          onClick={() => onNodeClick(node, fullPath, depth, hasChildren, levelInfo)}
        >
          {/* Expand toggle */}
          {hasChildren ? (
            <span
              onClick={(e) => {
                e.stopPropagation();
                onNodeClick(node, fullPath, depth, hasChildren, levelInfo);
              }}
              style={{
                flexShrink: 0,
                width: 20,
                height: 20,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 4,
                color: isSelected ? '#ffffff' : '#64748b',
                cursor: 'pointer'
              }}
            >
              <span className={`tree-chevron ${isExpanded ? 'expanded' : ''}`}>
                <ChevronRight size={14} />
              </span>
            </span>
          ) : (
            <span style={{ width: 20, flexShrink: 0 }} />
          )}

          <LevelIcon
            size={15}
            color={isSelected ? '#ffffff' : levelInfo.color}
            style={{ flexShrink: 0 }}
          />

          {/* Name (edit mode or display) */}
          {isEditing ? (
            <InlineEditLocationForm
              initialName={node.name}
              initialCode={node.code || ''}
              depth={depth}
              oldFullPath={fullPath}
              ancestorPath={ancestorPath}
              effectiveTree={effectiveTree}
              isSelected={isSelected}
              onSave={onSaveEditNode}
              onCancel={onCancelEdit}
            />
          ) : (
            <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ wordBreak: 'break-word' }}>{node.name}</span>
              {node.code && (
                <span style={{
                  fontSize: '0.7rem',
                  opacity: isSelected ? 0.9 : 0.6,
                  fontFamily: 'monospace'
                }}>
                  ({node.code})
                </span>
              )}
              {isSelected && (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: '0.68rem',
                  background: 'rgba(255, 255, 255, 0.25)',
                  color: '#ffffff',
                  padding: '2px 6px',
                  borderRadius: 4,
                  fontWeight: 700,
                  marginLeft: 2
                }}>
                  <Check size={11} /> Đang chọn
                </span>
              )}
            </span>
          )}

          {/* Asset count badge */}
          {!isEditing && (
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: '12px',
                background: isSelected ? 'rgba(255, 255, 255, 0.25)' : (nodeAssetCount > 0 ? '#e0f2fe' : '#f1f5f9'),
                color: isSelected ? '#ffffff' : (nodeAssetCount > 0 ? '#0369a1' : '#94a3b8'),
                flexShrink: 0
              }}
              title={`${nodeAssetCount} tài sản đang bố trí tại vị trí này và cấp con`}
            >
              {nodeAssetCount}
            </span>
          )}

          {/* Action buttons */}
          {!isEditing && canEditLocations && (
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
              {depth < 3 && (
                <button
                  type="button"
                  title={`Thêm ${(LEVEL_TYPES[depth + 1] || LEVEL_TYPES[3]).label}`}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '4px 5px',
                    borderRadius: 4,
                    color: isSelected ? '#ffffff' : '#2563eb'
                  }}
                  onClick={() => onStartAddChild(node.id, fullPath, normPath, depth)}
                >
                  <Plus size={13} />
                </button>
              )}
              <button
                type="button"
                title="Sửa tên vị trí"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px 5px',
                  borderRadius: 4,
                  color: isSelected ? '#ffffff' : '#d97706'
                }}
                onClick={() =>
                  onStartEditNode({
                    id: node.id,
                    oldName: node.name,
                    oldFullPath: fullPath,
                    normPath,
                    ancestorPath,
                    depth
                  })
                }
              >
                <Edit2 size={13} />
              </button>
              <button
                type="button"
                title="Xóa vị trí"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px 5px',
                  borderRadius: 4,
                  color: isSelected ? '#fca5a5' : '#dc2626'
                }}
                onClick={() =>
                  onRequestDeleteNode({
                    id: node.id,
                    name: node.name,
                    fullPath,
                    assetCount: nodeAssetCount
                  })
                }
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </div>

        {/* Add child form */}
        {isAddingChildHere && (
          <div style={{ paddingLeft: 24, marginTop: 4, marginBottom: 6 }}>
            <InlineAddLocationForm
              placeholder={`Tên ${(LEVEL_TYPES[(addingDepth ?? depth) + 1] || LEVEL_TYPES[3]).label} mới...`}
              codePlaceholder="Mã"
              onSubmit={onSubmitAddChild}
              onCancel={onCancelAdd}
            />
          </div>
        )}

        {/* Chỉ mount nhánh con vào DOM khi nhánh đang được mở (giảm >90% số node DOM ẩn) */}
        {hasChildren && isExpanded && (
          <div style={{ paddingLeft: 14, borderLeft: '1px dashed #cbd5e1', marginLeft: 10, marginTop: 2 }}>
            {node.children.map(child => renderNode(child, depth + 1, fullPath))}
          </div>
        )}
      </div>
    );
  };

  if (effectiveTree.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '30px 10px', color: '#94a3b8', fontSize: '0.85rem' }}>
        <MapPin size={32} style={{ opacity: 0.4, marginBottom: 8 }} />
        <div>Chưa có dữ liệu vị trí nào.</div>
        {canEditLocations && (
          <div style={{ fontSize: '0.75rem', marginTop: 4 }}>
            Nhấn <strong>"Thêm Cơ sở mới"</strong> hoặc <strong>"Đồng bộ từ tài sản"</strong>.
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {effectiveTree.map(campus => renderNode(campus, 0, ''))}
    </div>
  );
});

export default function LocationTree() {
  const {
    locations,
    setLocations,
    assets,
    departments = [],
    sharedFilters,
    updateSharedFilter,
    movementFlagsByAssetId,
    addLocation,
    updateLocation,
    deleteLocation,
    deleteAsset,
    deleteAssetsBatch,
    syncLocationsFromAssets
  } = useAssets();
  const { currentUser, permissions } = useAuth();
  const canEditLocations = Boolean(permissions?.canManageLocations);

  // Chỉ đồng bộ & hiển thị các tài sản đang hiện diện hoạt động trong Danh mục (khớp 100% với Cây Phòng/Ban)
  const activeCatalogAssets = useMemo(() => assets.filter(isAssetActiveInCatalog), [assets]);

  // Chỉ mục vị trí & metadata tìm kiếm được lập 1 lần duy nhất O(N) khi danh sách tài sản thay đổi
  const locationIndex = useMemo(() => buildLocationAssetIndex(activeCatalogAssets), [activeCatalogAssets]);

  // Effective location tree automatically including all locations from active assets
  const effectiveTree = useMemo(() => {
    return buildEffectiveLocationTree(locations, activeCatalogAssets);
  }, [locations, activeCatalogAssets]);

  // Chuẩn hóa thông tin phòng ban của người dùng hiện tại 1 lần duy nhất
  const userDeptLower = useMemo(() => ({
    id: cleanText(currentUser?.departmentId).toLowerCase(),
    name: cleanText(currentUser?.departmentName || currentUser?.department).toLowerCase()
  }), [currentUser]);

  const isOwnDeptAsset = useCallback((asset) => {
    if (permissions?.isSuperAdmin) return true;
    if (!asset) return false;
    const meta = locationIndex.searchMeta.get(asset);
    const aDeptId = meta ? meta.deptIdLower : cleanText(asset.departmentId).toLowerCase();
    const aDeptName = meta ? meta.deptNameLower : cleanText(asset.departmentName).toLowerCase();
    return Boolean(
      (userDeptLower.id && aDeptId === userDeptLower.id) ||
      (userDeptLower.name && aDeptName === userDeptLower.name)
    );
  }, [permissions?.isSuperAdmin, userDeptLower, locationIndex]);

  // Selected location synced from sharedFilters (giữ nguyên khi chuyển trang)
  const selectedLocation = useMemo(() => {
    const sharedLoc = sharedFilters?.location || 'ALL';
    const sharedCampus = sharedFilters?.campus || 'ALL';

    if (sharedLoc === 'UNASSIGNED' || sharedLoc === 'WAREHOUSE' || sharedLoc === 'WAREHOUSE_UNASSIGNED') {
      return {
        type: 'UNASSIGNED',
        name: sharedLoc === 'UNASSIGNED' ? 'Chưa phân bổ vị trí cụ thể' : 'Kho (chưa gắn trên cây 4 cấp)',
        fullPath: sharedLoc === 'UNASSIGNED' ? 'Chưa phân vị trí' : 'Kho',
        label: sharedLoc === 'UNASSIGNED' ? 'Chưa phân bổ' : 'Kho'
      };
    }

    const targetRaw = sharedLoc !== 'ALL' ? sharedLoc : (sharedCampus !== 'ALL' ? sharedCampus : '');
    if (targetRaw) {
      const targetNorm = normalizeLocationPath(targetRaw);
      const findNodeInTree = (nodes, parentPath = '', depth = 0) => {
        for (const n of nodes || []) {
          const fp = parentPath ? `${parentPath} > ${n.name}` : n.name;
          if (normalizeLocationPath(fp) === targetNorm) {
            return { node: n, fullPath: fp, depth };
          }
          if (n.children && n.children.length > 0) {
            const sub = findNodeInTree(n.children, fp, depth + 1);
            if (sub) return sub;
          }
        }
        return null;
      };
      const found = findNodeInTree(effectiveTree);
      if (found) {
        const levelInfo = LEVEL_TYPES[found.depth] || LEVEL_TYPES[3];
        return {
          type: 'NODE',
          id: found.node.id,
          name: found.node.name,
          fullPath: found.fullPath,
          depth: found.depth,
          label: levelInfo.label
        };
      }
      const parts = parseLocationParts(targetRaw);
      const depth = Math.max(0, parts.length - 1);
      const levelInfo = LEVEL_TYPES[depth] || LEVEL_TYPES[3];
      return {
        type: 'NODE',
        id: null,
        name: parts[parts.length - 1] || targetRaw,
        fullPath: parts.join(' > ') || targetRaw,
        depth,
        label: levelInfo.label
      };
    }

    return {
      type: 'ALL',
      name: 'Toàn bộ địa bàn đơn vị',
      fullPath: 'Tất cả vị trí',
      label: 'Toàn đơn vị'
    };
  }, [sharedFilters?.location, sharedFilters?.campus, effectiveTree]);

  const setSelectedLocation = useCallback((nextOrUpdater) => {
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(selectedLocation) : nextOrUpdater;
    if (!next || next.type === 'ALL') {
      updateSharedFilter({ location: 'ALL', campus: 'ALL' });
    } else if (next.type === 'UNASSIGNED') {
      updateSharedFilter({ location: 'UNASSIGNED', campus: 'ALL' });
    } else if (next.type === 'NODE' && next.fullPath) {
      const norm = normalizeLocationPath(next.fullPath);
      if (next.depth === 0) {
        updateSharedFilter({ location: norm, campus: next.name });
      } else {
        updateSharedFilter({ location: norm, campus: 'ALL' });
      }
    }
  }, [selectedLocation, updateSharedFilter]);

  const [expanded, setExpanded] = useState(() => {
    const initial = {};
    const target = sharedFilters?.location !== 'ALL' && sharedFilters?.location !== 'UNASSIGNED'
      ? sharedFilters?.location
      : (sharedFilters?.campus !== 'ALL' ? sharedFilters?.campus : '');
    if (target) {
      const parts = normalizeLocationPath(target).split(' > ').filter(Boolean);
      let cur = '';
      for (let i = 0; i < parts.length; i++) {
        cur = cur ? `${cur} > ${parts[i]}` : parts[i];
        initial[cur] = true;
      }
    }
    return initial;
  });

  // Search & Filter state synced with sharedFilters
  const searchQuery = sharedFilters?.searchTerm || '';
  const setSearchQuery = useCallback((val) => updateSharedFilter({ searchTerm: val }), [updateSharedFilter]);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const filterCondition = sharedFilters?.condition || 'ALL';
  const setFilterCondition = useCallback((val) => updateSharedFilter({ condition: val }), [updateSharedFilter]);
  const filterStatus = sharedFilters?.status || 'ALL';
  const setFilterStatus = useCallback((val) => updateSharedFilter({ status: val }), [updateSharedFilter]);

  // Phân trang danh mục tài sản vị trí (mặc định 50 tài sản/trang)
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

  // Edit / Add / Delete state for location nodes & assets
  const [editingNode, setEditingNode] = useState(null); // { id, oldName, oldFullPath, normPath, ancestorPath, depth }
  const [addingTo, setAddingTo] = useState(null); // { parentId, parentFullPath, parentNormPath, depth }
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [deleteAlsoAssets, setDeleteAlsoAssets] = useState(false);
  const [isDeleteLocAssetsOpen, setIsDeleteLocAssetsOpen] = useState(false);
  const [assetToDelete, setAssetToDelete] = useState(null);
  const [notification, setNotification] = useState(null);

  // Asset detail & QR modals
  const [detailAsset, setDetailAsset] = useState(null);
  const [qrAsset, setQrAsset] = useState(null);
  const [isBulkTransferOpen, setIsBulkTransferOpen] = useState(false);
  const [isReassignDeptOpen, setIsReassignDeptOpen] = useState(false);

  const expandAll = useCallback(() => {
    const all = {};
    const traverse = (nodes, parentPath = '') => {
      nodes.forEach(n => {
        const fp = parentPath ? `${parentPath} > ${n.name}` : n.name;
        all[normalizeLocationPath(fp)] = true;
        if (n.children && n.children.length > 0) traverse(n.children, fp);
      });
    };
    traverse(effectiveTree, '');
    setExpanded(all);
  }, [effectiveTree]);

  const collapseAll = useCallback(() => {
    setExpanded({});
  }, []);

  // Khi người dùng bấm vào một node trên cây: chọn node đó, reset về trang 1 ngay trong 1 lần render và chỉ mở đúng nhánh đó
  const handleNodeClick = useCallback((node, fullPath, depth, hasChildren, levelInfo) => {
    setSelectedLocation({
      type: 'NODE',
      id: node.id,
      name: node.name,
      fullPath,
      depth,
      label: levelInfo.label
    });
    setCurrentPage(1);

    const normPath = normalizeLocationPath(fullPath);
    const parts = normPath.split(' > ').filter(Boolean);

    setExpanded(prev => {
      const isCurrentlyExpanded = !!prev[normPath];
      const nextExpanded = {};
      let cur = '';
      const limit = hasChildren && isCurrentlyExpanded ? parts.length - 1 : parts.length;
      for (let i = 0; i < limit; i++) {
        cur = cur ? `${cur} > ${parts[i]}` : parts[i];
        nextExpanded[cur] = true;
      }
      return nextExpanded;
    });
  }, [setSelectedLocation]);

  // Statistics: Unassigned vs Assigned assets (O(1) từ index)
  const unassignedCount = locationIndex.unassignedCount;
  const assetsWithLocationCount = locationIndex.assignedCount;

  // Filter matched assets for currently selected location (O(1) lấy danh sách theo vị trí + lọc siêu tốc bằng metadata tính sẵn)
  const filteredAssets = useMemo(() => {
    if (!selectedLocation) return EMPTY_ASSETS;

    let list;
    if (selectedLocation.type === 'ALL') {
      list = activeCatalogAssets;
    } else if (selectedLocation.type === 'UNASSIGNED') {
      list = locationIndex.unassignedAssets;
    } else {
      const normTarget = normalizeLocationPath(selectedLocation.fullPath);
      list = locationIndex.assetsByPath.get(normTarget) || EMPTY_ASSETS;
    }

    const q = deferredSearchQuery.trim().toLowerCase();
    const condTarget = filterCondition !== 'ALL' ? canonicalCondition(filterCondition).toLowerCase() : '';
    const statusTarget = filterStatus !== 'ALL' ? canonicalStatus(filterStatus).toLowerCase() : '';

    const matched = list.filter(a => {
      const meta = locationIndex.searchMeta.get(a);
      if (q) {
        const matchedText = meta
          ? meta.searchBlob.includes(q)
          : (
              a.code?.toLowerCase().includes(q) ||
              a.name?.toLowerCase().includes(q) ||
              a.currentUser?.toLowerCase().includes(q) ||
              a.departmentName?.toLowerCase().includes(q) ||
              a.brand?.toLowerCase().includes(q) ||
              a.locationPath?.toLowerCase().includes(q)
            );
        if (!matchedText) return false;
      }

      if (condTarget) {
        const c = meta ? meta.condLower : canonicalCondition(a.condition).toLowerCase();
        if (c !== condTarget) return false;
      }

      if (statusTarget) {
        const s = meta ? meta.statusLower : canonicalStatus(a.status).toLowerCase();
        if (s !== statusTarget) return false;
      }

      // Áp dụng thêm các bộ lọc đồng bộ khác từ toàn hệ thống (Phòng/Khoa, Phân loại, Loại TS, Năm nhập, Mức giá, Biến động, Lọc nhanh)
      return matchesSharedAssetFilter(a, sharedFilters, {
        skipDept: !permissions?.isSuperAdmin,
        skipLocation: true,
        skipSearch: true,
        skipCatalogCheck: true,
        departments,
        movementFlagsByAssetId
      });
    });
    return sortAssetsAlphabetically(matched, 'asc');
  }, [activeCatalogAssets, locationIndex, selectedLocation, deferredSearchQuery, filterCondition, filterStatus, sharedFilters, permissions?.isSuperAdmin, departments, movementFlagsByAssetId]);

  const selectedLocationAssets = useMemo(() => {
    if (!selectedLocation) return EMPTY_ASSETS;
    if (selectedLocation.type === 'UNASSIGNED') return locationIndex.unassignedAssets;
    if (selectedLocation.type === 'NODE') {
      const normTarget = normalizeLocationPath(selectedLocation.fullPath);
      return locationIndex.assetsByPath.get(normTarget) || EMPTY_ASSETS;
    }
    return EMPTY_ASSETS;
  }, [selectedLocation, locationIndex]);

  const selectedLocationTotalValue = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < selectedLocationAssets.length; i++) {
      const a = selectedLocationAssets[i];
      sum += (Number(a.cost) || 0) * Math.max(1, Number(a.quantity) || 1);
    }
    return sum;
  }, [selectedLocationAssets]);

  const deleteTargetAssets = useMemo(() => {
    if (!deleteConfirm || typeof deleteConfirm !== 'object' || !deleteConfirm.fullPath) return EMPTY_ASSETS;
    const normDeleted = normalizeLocationPath(deleteConfirm.fullPath);
    if (!normDeleted) return EMPTY_ASSETS;
    return assets.filter(asset => {
      if (!asset?.locationPath) return false;
      const normAsset = normalizeLocationPath(asset.locationPath);
      return normAsset === normDeleted || normAsset.startsWith(`${normDeleted} > `);
    });
  }, [deleteConfirm, assets]);

  const deleteTargetActiveCount = useMemo(
    () => deleteTargetAssets.filter(isAssetActiveInCatalog).length,
    [deleteTargetAssets]
  );

  const deleteTargetTotalValue = useMemo(
    () => deleteTargetAssets.reduce((sum, a) => sum + (Number(a.cost) || 0) * Math.max(1, Number(a.quantity) || 1), 0),
    [deleteTargetAssets]
  );

  // Total value of filtered assets
  const totalValue = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < filteredAssets.length; i++) {
      const a = filteredAssets[i];
      sum += (Number(a.cost) || 0) * (Number(a.quantity) || 1);
    }
    return sum;
  }, [filteredAssets]);

  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / pageSize));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredAssets.length);
  const paginatedAssets = useMemo(() => {
    return filteredAssets.slice(startIndex, startIndex + pageSize);
  }, [filteredAssets, startIndex, pageSize]);

  // Handle Sync locations from assets
  const handleSyncFromAssets = () => {
    if (!canEditLocations) return;
    if (syncLocationsFromAssets) {
      syncLocationsFromAssets(activeCatalogAssets);
      setNotification(`Đã đồng bộ thành công cấu trúc vị trí từ ${activeCatalogAssets.length} tài sản!`);
    } else if (setLocations) {
      const newTree = buildEffectiveLocationTree(locations, activeCatalogAssets);
      setLocations(newTree);
      setNotification(`Đã lưu ${newTree.length} cơ sở vào hệ thống!`);
    }
    setTimeout(() => setNotification(null), 4000);
  };

  // Giữ tham chiếu state/action mới nhất cho các callback ổn định tuyệt đối truyền xuống LocationTreeDiagram
  const crudRef = useRef({ canEditLocations, editingNode, addingTo, updateLocation, addLocation, setSelectedLocation });
  useEffect(() => {
    crudRef.current = { canEditLocations, editingNode, addingTo, updateLocation, addLocation, setSelectedLocation };
  });

  // Node CRUD handlers
  const handleStartEditNode = useCallback((nodeMeta) => {
    setEditingNode(nodeMeta);
  }, []);

  const handleCancelEditNode = useCallback(() => {
    setEditingNode(null);
  }, []);

  const handleSaveEditNode = useCallback((rawName, rawCode, targetParentPath) => {
    const { canEditLocations: canEdit, editingNode: curEditing, updateLocation: doUpdate, setSelectedLocation: updateSelLoc } = crudRef.current;
    if (!canEdit || !curEditing) return;
    const newName = cleanText(rawName);
    if (!newName) return;
    const newCode = cleanText(rawCode);
    const oldFullPath = curEditing.oldFullPath || curEditing.oldName || '';

    const result = doUpdate(
      curEditing.id,
      {
        name: newName,
        code: newCode,
        ...(targetParentPath !== undefined ? { targetParentPath } : {})
      },
      oldFullPath
    );

    if (!result) {
      setEditingNode(null);
      return;
    }

    const finalNewName = result.newName || newName;
    const finalNewFullPath = result.newFullPath || (curEditing.ancestorPath
      ? `${curEditing.ancestorPath} > ${finalNewName}`
      : finalNewName);

    const oldNorm = normalizeLocationPath(result.oldFullPath || oldFullPath);
    const newNorm = normalizeLocationPath(finalNewFullPath);

    // Mở sẵn toàn bộ nhánh cha mới và giữ nguyên trạng thái đóng/mở của nhánh con bên trong
    if (oldNorm && newNorm && oldNorm !== newNorm) {
      const newParts = parseLocationParts(finalNewFullPath);
      setExpanded(prev => {
        const next = {};
        Object.keys(prev).forEach(k => {
          if (!prev[k]) return;
          if (k === oldNorm) {
            next[newNorm] = true;
          } else if (k.startsWith(`${oldNorm} > `)) {
            next[`${newNorm}${k.slice(oldNorm.length)}`] = true;
          } else {
            next[k] = true;
          }
        });
        // Đảm bảo mở toàn bộ các cấp cha dẫn tới vị trí mới (Cơ sở -> Khu -> Tầng)
        let acc = '';
        for (let i = 0; i < newParts.length - 1; i++) {
          acc = acc ? `${acc} > ${newParts[i].toLowerCase()}` : newParts[i].toLowerCase();
          next[acc] = true;
        }
        return next;
      });
    }

    // Cập nhật ngay thông tin vị trí đang được chọn ở khung bên phải (và chọn luôn vị trí mới nếu vừa di chuyển)
    updateSelLoc(prev => {
      if (result.moved) {
        const levelInfo = LEVEL_TYPES[curEditing.depth] || LEVEL_TYPES[3];
        return {
          type: 'NODE',
          id: curEditing.id,
          name: finalNewName,
          fullPath: finalNewFullPath,
          depth: curEditing.depth,
          label: levelInfo.label
        };
      }
      if (prev?.type !== 'NODE' || !prev.fullPath || !oldNorm) return prev;
      const selNorm = normalizeLocationPath(prev.fullPath);
      if (selNorm === oldNorm) {
        return { ...prev, name: finalNewName, fullPath: finalNewFullPath };
      }
      if (selNorm.startsWith(`${oldNorm} > `)) {
        return {
          ...prev,
          fullPath: replaceLocationPathPrefix(prev.fullPath, oldFullPath, finalNewFullPath)
        };
      }
      return prev;
    });

    setEditingNode(null);

    // Cuộn mượt cây vị trí tới đúng nhánh mới vừa chuyển sang để người dùng thấy ngay sự thay đổi
    if (result.moved && newNorm) {
      requestAnimationFrame(() => {
        const nodes = document.querySelectorAll('[data-location-norm]');
        for (let i = 0; i < nodes.length; i++) {
          if (nodes[i].getAttribute('data-location-norm') === newNorm) {
            nodes[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
            break;
          }
        }
      });
    }

    const updatedCount = result.updatedAssetCount || 0;
    if (result.moved) {
      setNotification(
        updatedCount > 0
          ? `Đã chuyển vị trí sang "${finalNewFullPath}" và đồng bộ tự động cho ${updatedCount} tài sản!`
          : `Đã chuyển vị trí sang "${finalNewFullPath}" thành công!`
      );
    } else {
      setNotification(
        updatedCount > 0
          ? `Đã đổi tên thành "${finalNewName}" và đồng bộ tự động cho ${updatedCount} tài sản!`
          : `Đã lưu tên vị trí "${finalNewName}" thành công!`
      );
    }
    setTimeout(() => setNotification(null), 5000);
  }, []);

  const handleStartAddChild = useCallback((parentId, parentFullPath, parentNormPath, depth) => {
    setAddingTo({ parentId, parentFullPath, parentNormPath, depth });
    setExpanded(prev => ({ ...prev, [parentNormPath]: true }));
  }, []);

  const handleCancelAdd = useCallback(() => {
    setAddingTo(null);
  }, []);

  const handleSubmitAdd = useCallback((rawName, rawCode) => {
    const { canEditLocations: canEdit, addingTo: curAdding, addLocation: doAdd } = crudRef.current;
    if (!canEdit || !curAdding) return;
    const cleanName = cleanText(rawName);
    if (!cleanName) return;
    const depth = curAdding.depth + 1;
    const levelInfo = LEVEL_TYPES[depth] || LEVEL_TYPES[3];
    doAdd(
      curAdding.parentId,
      {
        name: cleanName,
        code: cleanText(rawCode),
        type: levelInfo.type,
        children: depth < 3 ? [] : undefined
      },
      curAdding.parentFullPath || ''
    );
    setAddingTo(null);
  }, []);

  const handleRequestDeleteNode = useCallback((nodeMeta) => {
    setDeleteAlsoAssets(false);
    setDeleteConfirm(nodeMeta);
  }, []);

  const handleDeleteConfirm = () => {
    if (!canEditLocations || !deleteConfirm) return;
    const targetId = typeof deleteConfirm === 'object' ? deleteConfirm.id : deleteConfirm;
    const targetFullPath = typeof deleteConfirm === 'object' ? deleteConfirm.fullPath : '';
    deleteLocation(targetId, targetFullPath, { deleteAssets: deleteAlsoAssets });
    setDeleteConfirm(null);
    setDeleteAlsoAssets(false);

    if (selectedLocation?.type === 'NODE') {
      const selNorm = normalizeLocationPath(selectedLocation.fullPath);
      const delNorm = normalizeLocationPath(targetFullPath);
      if (
        selectedLocation.id === targetId ||
        (delNorm && (selNorm === delNorm || selNorm.startsWith(`${delNorm} > `)))
      ) {
        setSelectedLocation({
          type: 'ALL',
          name: 'Toàn bộ địa bàn đơn vị',
          fullPath: 'Tất cả vị trí',
          label: 'Toàn đơn vị'
        });
        setCurrentPage(1);
      }
    }
  };

  const handleDeleteLocAssetsConfirm = () => {
    if (!canEditLocations || selectedLocationAssets.length === 0) return;
    const assetIds = selectedLocationAssets.map(a => a.id);
    deleteAssetsBatch(
      assetIds,
      `Xóa toàn bộ ${assetIds.length} tài sản tại vị trí: ${selectedLocation?.fullPath || selectedLocation?.name}`
    );
    setIsDeleteLocAssetsOpen(false);
    if (selectedLocation?.type === 'UNASSIGNED') {
      setSelectedLocation({
        type: 'ALL',
        name: 'Toàn bộ địa bàn đơn vị',
        fullPath: 'Tất cả vị trí',
        label: 'Toàn đơn vị'
      });
      setCurrentPage(1);
    }
  };

  const handleConfirmDeleteSingleAsset = () => {
    if (!assetToDelete) return;
    const allowed = canEditLocations || (permissions?.canDeleteAsset && isOwnDeptAsset(assetToDelete));
    if (!allowed) return;
    deleteAsset(assetToDelete.id);
    setAssetToDelete(null);
    if (selectedLocation?.type === 'UNASSIGNED' && locationIndex.unassignedAssets.length <= 1) {
      setSelectedLocation({
        type: 'ALL',
        name: 'Toàn bộ địa bàn đơn vị',
        fullPath: 'Tất cả vị trí',
        label: 'Toàn đơn vị'
      });
      setCurrentPage(1);
    }
  };

  const exportableLocationAssets = useMemo(() => {
    if (!permissions?.canExportExcel) return EMPTY_ASSETS;
    if (permissions?.isSuperAdmin) return filteredAssets;
    return filteredAssets.filter(isOwnDeptAsset);
  }, [filteredAssets, permissions?.canExportExcel, permissions?.isSuperAdmin, isOwnDeptAsset]);

  const transferableLocationAssets = useMemo(() => {
    if (!permissions?.canProposeTransfer) return EMPTY_ASSETS;
    return filteredAssets.filter(
      a => isAssetActiveInCatalog(a) && (permissions?.isSuperAdmin || isOwnDeptAsset(a))
    );
  }, [filteredAssets, permissions?.canProposeTransfer, permissions?.isSuperAdmin, isOwnDeptAsset]);

  const reassignableLocationAssets = useMemo(() => {
    if (!permissions?.isSuperAdmin) return EMPTY_ASSETS;
    return filteredAssets.filter(isAssetActiveInCatalog);
  }, [filteredAssets, permissions?.isSuperAdmin]);

  // Export current location assets to Excel (phòng/ban chỉ xuất tài sản thuộc phòng được phân quyền)
  const handleExportLocationExcel = () => {
    if (!permissions?.canExportExcel || exportableLocationAssets.length === 0) return;
    const exportRows = exportableLocationAssets.map((a, idx) => ({
      'STT': idx + 1,
      'Mã tài sản': a.code,
      'Tên tài sản': a.name,
      'Loại tài sản': a.type,
      'Nhãn hiệu': a.brand || '',
      'Số lượng': a.quantity || 1,
      'Đơn vị tính': a.unit || 'Cái',
      'Đơn giá (VNĐ)': a.cost || 0,
      'Tổng giá trị (VNĐ)': (Number(a.cost) || 0) * (Number(a.quantity) || 1),
      'Vị trí cụ thể': isFrequentlyTransferredCategory(a)
        ? (a.departmentName || 'Theo phòng ban')
        : (a.locationPath || 'Chưa phân vị trí'),
      'Phòng ban quản lý': a.departmentName || '',
      'Người sử dụng': a.currentUser || '',
      'Tình trạng': a.condition || '',
      'Trạng thái': a.status || ''
    }));

    const filename = `Tai_San_${(selectedLocation.name || 'Vi_Tri').replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().getFullYear()}.xlsx`;
    exportToExcel(exportRows, filename, 'TaiSan_ViTri');
  };

  const selectedNormPath = useMemo(() => {
    return selectedLocation?.type === 'NODE' ? normalizeLocationPath(selectedLocation.fullPath) : '';
  }, [selectedLocation]);

  const editingNormPath = editingNode?.normPath || '';
  const addingParentNormPath = addingTo?.parentNormPath || '';
  const addingDepth = addingTo?.depth;

  return (
    <div className="page-body split-pane-page">
      {/* Header */}
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <MapPin size={24} color="var(--muji-crimson)" />
            Cây Vị Trí Địa Lý Thực Tế (4 Cấp)
          </h2>
          <p className="page-subtitle">
            Cấu trúc: Cơ sở ➔ Khu/Tòa ➔ Tầng ➔ Phòng | Tự động đồng bộ với vị trí tài sản
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {canEditLocations ? (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleSyncFromAssets}
                style={{ color: '#059669', borderColor: '#a7f3d0' }}
                title="Quét toàn bộ vị trí từ danh sách tài sản hiện có vào cây địa lý"
              >
                <RefreshCw size={16} />
                Đồng bộ từ tài sản ({assetsWithLocationCount} TS)
              </button>

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setAddingTo({ parentId: null, parentFullPath: '', parentNormPath: '', depth: -1 })}
              >
                <Plus size={16} />
                Thêm Cơ sở mới
              </button>
            </>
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
              Cây 4 cấp: Chỉ được xem (Không được chỉnh sửa)
            </span>
          )}
        </div>
      </div>

      {/* Notification */}
      {notification && (
        <div style={{
          background: '#dcfce7',
          color: '#15803d',
          padding: '12px 18px',
          borderRadius: '10px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          boxShadow: 'var(--shadow-sm)'
        }}>
          <CheckCircle size={20} />
          <span style={{ fontWeight: 600 }}>{notification}</span>
        </div>
      )}

      <SharedFilterBar onAfterClear={() => setCurrentPage(1)} />

      {/* Main Grid: Tree Left (Independent Scroll) | Details Right (Independent Scroll) */}
      <div className="location-layout-grid">
        {/* Left: Tree */}
        <div className="card split-pane-scroll" style={{ padding: '16px', minWidth: 0 }}>
          {/* Header of Tree */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 12,
            paddingBottom: 8,
            borderBottom: '1px solid #f1f5f9'
          }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Building size={16} color="#2563eb" />
              SƠ ĐỒ ĐỊA BÀN ({effectiveTree.length} cơ sở)
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={expandAll}
                style={{ fontSize: '0.72rem', height: 26, padding: '0 8px' }}
                title="Mở rộng tất cả các cấp"
              >
                Mở tất cả
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={collapseAll}
                style={{ fontSize: '0.72rem', height: 26, padding: '0 8px' }}
                title="Thu gọn tất cả"
              >
                Thu gọn
              </button>
            </div>
          </div>

          {/* Quick Select Buttons: ALL & UNASSIGNED */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                borderRadius: '8px',
                cursor: 'pointer',
                background: selectedLocation?.type === 'ALL' ? '#1e3a8a' : '#f8fafc',
                color: selectedLocation?.type === 'ALL' ? '#ffffff' : '#1e293b',
                fontWeight: 700,
                fontSize: '0.85rem',
                border: '1px solid',
                borderColor: selectedLocation?.type === 'ALL' ? '#1e3a8a' : '#e2e8f0'
              }}
              onClick={() => {
                setSelectedLocation({
                  type: 'ALL',
                  name: 'Toàn bộ địa bàn đơn vị',
                  fullPath: 'Tất cả vị trí',
                  label: 'Toàn đơn vị'
                });
                setCurrentPage(1);
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Globe size={16} color={selectedLocation?.type === 'ALL' ? '#fff' : '#2563eb'} />
                <span>Tất cả tài sản</span>
              </div>
              <span style={{
                fontSize: '0.75rem',
                padding: '2px 8px',
                borderRadius: '10px',
                background: selectedLocation?.type === 'ALL' ? 'rgba(255,255,255,0.2)' : '#e2e8f0',
                color: selectedLocation?.type === 'ALL' ? '#fff' : '#475569'
              }}>
                {activeCatalogAssets.length}
              </span>
            </div>

            {unassignedCount > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  background: selectedLocation?.type === 'UNASSIGNED' ? '#dc2626' : '#fff1f2',
                  color: selectedLocation?.type === 'UNASSIGNED' ? '#ffffff' : '#991b1b',
                  fontWeight: 600,
                  fontSize: '0.825rem',
                  border: '1px solid',
                  borderColor: selectedLocation?.type === 'UNASSIGNED' ? '#dc2626' : '#fecdd3'
                }}
                onClick={() => {
                  setSelectedLocation({
                    type: 'UNASSIGNED',
                    name: 'Chưa phân bổ vị trí cụ thể',
                    fullPath: 'Chưa phân vị trí',
                    label: 'Chưa phân bổ'
                  });
                  setCurrentPage(1);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AlertTriangle size={15} color={selectedLocation?.type === 'UNASSIGNED' ? '#fff' : '#dc2626'} />
                  <span>Chưa phân vị trí</span>
                </div>
                <span style={{
                  fontSize: '0.75rem',
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: selectedLocation?.type === 'UNASSIGNED' ? 'rgba(255,255,255,0.25)' : '#fee2e2',
                  color: selectedLocation?.type === 'UNASSIGNED' ? '#fff' : '#b91c1c'
                }}>
                  {unassignedCount}
                </span>
              </div>
            )}
          </div>

          {/* Add top-level form */}
          {addingTo?.parentId === null && (
            <div style={{ marginBottom: 10 }}>
              <InlineAddLocationForm
                placeholder="Tên Cơ sở mới..."
                codePlaceholder="Mã CS"
                onSubmit={handleSubmitAdd}
                onCancel={handleCancelAdd}
              />
            </div>
          )}

          {/* The tree nodes (Memoized & O(1) lookups) */}
          <LocationTreeDiagram
            effectiveTree={effectiveTree}
            countsByPath={locationIndex.countsByPath}
            expanded={expanded}
            selectedNormPath={selectedNormPath}
            editingNormPath={editingNormPath}
            addingParentNormPath={addingParentNormPath}
            addingDepth={addingDepth}
            canEditLocations={canEditLocations}
            onNodeClick={handleNodeClick}
            onStartAddChild={handleStartAddChild}
            onSubmitAddChild={handleSubmitAdd}
            onCancelAdd={handleCancelAdd}
            onStartEditNode={handleStartEditNode}
            onSaveEditNode={handleSaveEditNode}
            onCancelEdit={handleCancelEditNode}
            onRequestDeleteNode={handleRequestDeleteNode}
          />
        </div>

        {/* Right: Location Details & Assets Table (Independent Scroll) */}
        <div
          ref={rightPaneRef}
          className="split-pane-scroll split-pane-right"
          style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}
        >
          {selectedLocation ? (
            <>
              {/* Location Summary Card */}
              <div className="card" style={{ padding: '18px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
                  <div>
                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      color: '#2563eb',
                      background: '#eff6ff',
                      padding: '3px 10px',
                      borderRadius: '12px',
                      marginBottom: 4
                    }}>
                      <MapPin size={12} />
                      {selectedLocation.label ? selectedLocation.label.toUpperCase() : 'VỊ TRÍ ĐỊA LÝ'}
                    </div>
                    <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                      {selectedLocation.name}
                    </h3>
                    <div style={{ fontSize: '0.825rem', color: '#64748b', marginTop: 3 }}>
                      <strong>Đường dẫn:</strong> {selectedLocation.fullPath}
                    </div>
                  </div>

                  {/* Summary Stats */}
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{
                      textAlign: 'right',
                      background: '#f8fafc',
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0'
                    }}>
                      <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Tổng số tài sản</div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#1e3a8a' }}>
                        {filteredAssets.length} <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>tài sản</span>
                      </div>
                    </div>

                    <div style={{
                      textAlign: 'right',
                      background: '#f0fdf4',
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: '1px solid #bbf7d0'
                    }}>
                      <div style={{ fontSize: '0.72rem', color: '#15803d' }}>Tổng giá trị bố trí</div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#15803d' }}>
                        {formatVND(totalValue)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Assets List Card */}
              <div className="card">
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 16,
                  flexWrap: 'wrap',
                  gap: 12
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Boxes size={18} color="#1e3a8a" />
                    <h4 className="card-title" style={{ margin: 0 }}>
                      Danh Mục Tài Sản Tại Vị Trí Này ({filteredAssets.length})
                    </h4>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {/* Search box */}
                    <div style={{ position: 'relative' }}>
                      <Search size={14} style={{ position: 'absolute', left: 10, top: 9, color: '#94a3b8' }} />
                      <input
                        type="text"
                        className="form-input"
                        style={{ height: 32, paddingLeft: 30, fontSize: '0.8rem', width: 180 }}
                        placeholder="Tìm mã, tên, người..."
                        value={searchQuery}
                        onChange={e => {
                          setSearchQuery(e.target.value);
                          setCurrentPage(1);
                        }}
                      />
                    </div>

                    {/* Condition filter */}
                    <select
                      className="form-select"
                      style={{ height: 32, fontSize: '0.8rem', padding: '2px 8px' }}
                      value={filterCondition}
                      onChange={e => {
                        setFilterCondition(e.target.value);
                        setCurrentPage(1);
                      }}
                    >
                      <option value="ALL">Tất cả tình trạng</option>
                      <option value="Tốt">Tốt</option>
                      <option value="Khá">Khá</option>
                      <option value="Hỏng nhẹ">Hỏng nhẹ</option>
                      <option value="Hỏng nặng">Hỏng nặng</option>
                      <option value="Không sử dụng được">Không sử dụng được</option>
                    </select>

                    {/* Status filter */}
                    <select
                      className="form-select"
                      style={{ height: 32, fontSize: '0.8rem', padding: '2px 8px' }}
                      value={filterStatus}
                      onChange={e => {
                        setFilterStatus(e.target.value);
                        setCurrentPage(1);
                      }}
                    >
                      <option value="ALL">Tất cả trạng thái</option>
                      <option value="Đang sử dụng">Đang sử dụng</option>
                      <option value="Trong kho">Trong kho</option>
                      <option value="Điều chuyển">Điều chuyển</option>
                      <option value="Chờ thanh lý">Chờ thanh lý</option>
                    </select>

                    {/* Export Excel button */}
                    {permissions?.canExportExcel && exportableLocationAssets.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 32, padding: '0 10px', fontSize: '0.8rem' }}
                        onClick={handleExportLocationExcel}
                        title={
                          permissions?.isSuperAdmin
                            ? 'Xuất bảng Excel tài sản vị trí này'
                            : `Xuất Excel tài sản thuộc ${currentUser?.departmentName || 'phòng/ban được phân quyền'} tại vị trí này`
                        }
                      >
                        <Download size={14} />
                        {permissions?.isSuperAdmin ? 'Xuất Excel' : `Xuất Excel phòng (${exportableLocationAssets.length})`}
                      </button>
                    )}

                    {/* Bulk reassign managing department while preserving physical location */}
                    {permissions?.isSuperAdmin && reassignableLocationAssets.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{
                          height: 32,
                          padding: '0 10px',
                          fontSize: '0.8rem',
                          background: '#ecfdf5',
                          color: '#065f46',
                          borderColor: '#6ee7b7',
                          fontWeight: 700
                        }}
                        onClick={() => setIsReassignDeptOpen(true)}
                        title={`Đổi đơn vị quản lý cho ${reassignableLocationAssets.length} tài sản tại vị trí này (giữ nguyên vị trí phòng)`}
                      >
                        <Building2 size={14} />
                        Đổi đơn vị quản lý ({reassignableLocationAssets.length})
                      </button>
                    )}

                    {/* Bulk transfer assets matching current location & filters */}
                    {permissions?.canProposeTransfer && transferableLocationAssets.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{
                          height: 32,
                          padding: '0 10px',
                          fontSize: '0.8rem',
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          borderColor: '#93c5fd',
                          fontWeight: 700
                        }}
                        onClick={() => setIsBulkTransferOpen(true)}
                        title={`Điều chuyển hàng loạt ${transferableLocationAssets.length} tài sản đang hiển thị`}
                      >
                        <ArrowLeftRight size={14} />
                        Điều chuyển ({transferableLocationAssets.length})
                      </button>
                    )}

                    {/* Bulk delete all assets at selected location */}
                    {canEditLocations && selectedLocation?.type !== 'ALL' && selectedLocationAssets.length > 0 && (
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
                        onClick={() => setIsDeleteLocAssetsOpen(true)}
                        title={`Xóa toàn bộ ${selectedLocationAssets.length} tài sản tại vị trí ${selectedLocation?.name}`}
                      >
                        <Trash2 size={14} />
                        Xóa toàn bộ tài sản vị trí ({selectedLocationAssets.length})
                      </button>
                    )}
                  </div>
                </div>

                {/* Table */}
                <div className="table-container">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: 40, textAlign: 'center' }}>STT</th>
                        <th>Mã tài sản</th>
                        <th>Tên tài sản</th>
                        <th>Vị trí chi tiết</th>
                        <th>Đơn vị quản lý</th>
                        <th>Người sử dụng</th>
                        <th style={{ textAlign: 'right' }}>Nguyên giá</th>
                        <th style={{ textAlign: 'center' }}>Tình trạng</th>
                        <th style={{ textAlign: 'center' }}>Trạng thái</th>
                        <th style={{ textAlign: 'center', width: 96 }}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAssets.length === 0 ? (
                        <tr>
                          <td colSpan="10" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                            <Boxes size={32} color="#cbd5e1" style={{ marginBottom: 8 }} />
                            <div>Không có tài sản nào phù hợp tại vị trí này.</div>
                          </td>
                        </tr>
                      ) : (
                        paginatedAssets.map((asset, idx) => (
                          <AssetLocationTableRow
                            key={asset.id}
                            asset={asset}
                            stt={startIndex + idx + 1}
                            canPrintQRForRow={Boolean(permissions?.canPrintQR && isOwnDeptAsset(asset))}
                            canDeleteForRow={Boolean(canEditLocations || (permissions?.canDeleteAsset && isOwnDeptAsset(asset)))}
                            onViewDetail={setDetailAsset}
                            onOpenQR={setQrAsset}
                            onDeleteAsset={setAssetToDelete}
                          />
                        ))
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
                          onChange={(e) => {
                            setPageSize(Number(e.target.value));
                            setCurrentPage(1);
                          }}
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
            <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 250, color: '#94a3b8' }}>
              <MapPin size={44} style={{ marginBottom: 12, opacity: 0.3 }} />
              <p style={{ fontSize: '0.9rem', margin: 0 }}>Chọn một vị trí trong cây bên trái để xem danh mục tài sản</p>
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal for Location Node */}
      {deleteConfirm && (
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
                <h3 style={{ fontWeight: 800, color: '#0f172a', fontSize: '1.05rem', margin: 0 }}>
                  Xóa vị trí "{typeof deleteConfirm === 'object' ? deleteConfirm.name : deleteConfirm}"?
                </h3>
                <p style={{ color: '#475569', fontSize: '0.82rem', margin: '4px 0 0', lineHeight: 1.45 }}>
                  {deleteTargetAssets.length === 0
                    ? 'Toàn bộ các vị trí cấp con bên trong cũng sẽ bị xóa khỏi cây địa lý.'
                    : `Vị trí này (gồm cả cấp con) đang có ${deleteTargetActiveCount} tài sản hoạt động (${deleteTargetAssets.length} bản ghi${deleteTargetTotalValue > 0 ? `, tổng nguyên giá ${formatVND(deleteTargetTotalValue)}` : ''}).`}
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
                  <strong>Lưu ý đồng bộ:</strong> Nếu chọn xóa kèm tài sản, toàn bộ{' '}
                  <strong>{deleteTargetAssets.length} bản ghi tài sản</strong> tại vị trí này sẽ bị xóa đồng thời khỏi{' '}
                  <strong>Cây Phòng/Ban</strong>, <strong>Danh mục tài sản</strong> và <strong>Form C53-HD</strong>.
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
                    name="locDeleteMode"
                    checked={!deleteAlsoAssets}
                    onChange={() => setDeleteAlsoAssets(false)}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#0f172a' }}>
                      Chỉ xóa vị trí trên cây (Giữ lại {deleteTargetAssets.length} tài sản)
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: 2 }}>
                      Tài sản vẫn được giữ ở Cây Phòng/Ban và chuyển về vị trí cấp cha hoặc Chưa phân vị trí.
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
                    name="locDeleteMode"
                    checked={deleteAlsoAssets}
                    onChange={() => setDeleteAlsoAssets(true)}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#b91c1c' }}>
                      Xóa vị trí VÀ chuyển toàn bộ {deleteTargetAssets.length} tài sản đi kèm vào Thùng rác
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#991b1b', marginTop: 2 }}>
                      Tạm gỡ khỏi Cây Phòng/Ban, Danh mục & Form C53-HD (vẫn có thể khôi phục trong Thùng rác 30 ngày).
                    </div>
                  </div>
                </label>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setDeleteConfirm(null);
                  setDeleteAlsoAssets(false);
                }}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn"
                style={{ background: '#dc2626', color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}
                onClick={handleDeleteConfirm}
              >
                <Trash2 size={14} />
                {deleteTargetAssets.length > 0 && deleteAlsoAssets
                  ? `Xóa vị trí & ${deleteTargetAssets.length} tài sản`
                  : 'Xóa vị trí'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Assets at Selected Location Modal */}
      {isDeleteLocAssetsOpen && selectedLocation && selectedLocation.type !== 'ALL' && (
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
                  Xóa toàn bộ tài sản: {selectedLocation.name}?
                </h3>
                <p style={{ color: '#475569', fontSize: '0.85rem', margin: '6px 0 0', lineHeight: 1.5 }}>
                  Bạn có chắc chắn muốn chuyển tất cả <strong>{selectedLocationAssets.length}</strong> tài sản tại{' '}
                  <strong>{selectedLocation.fullPath}</strong> vào Thùng rác?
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
                  ⚠️ <strong>Lưu ý:</strong> Tổng giá trị tài sản sẽ bị xóa là <strong>{formatVND(selectedLocationTotalValue)}</strong>. Các tài sản sẽ được chuyển vào <strong>Thùng rác</strong> (tạm gỡ khỏi Cây Vị Trí, Cây Phòng/Ban và Form C53-HD) và có thể khôi phục lại trong vòng 30 ngày.
                </div>
              </div>
            </div>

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
                DANH SÁCH TÀI SẢN SẼ BỊ XÓA ({selectedLocationAssets.length}):
              </div>
              {selectedLocationAssets.map((a, idx) => (
                <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: idx < selectedLocationAssets.length - 1 ? '1px solid #e2e8f0' : 'none' }}>
                  <span><strong style={{ color: '#1e3a8a' }}>[{a.code}]</strong> {a.name}</span>
                  <span style={{ color: '#059669', fontWeight: 600 }}>{formatVND(a.cost)}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setIsDeleteLocAssetsOpen(false)}>
                Hủy bỏ
              </button>
              <button
                type="button"
                className="btn"
                style={{ background: '#dc2626', color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}
                onClick={handleDeleteLocAssetsConfirm}
              >
                <Trash2 size={16} />
                Xác nhận xóa {selectedLocationAssets.length} tài sản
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
                  Mã tài sản: <strong>{assetToDelete.code}</strong> • Phòng/Ban: <strong>{assetToDelete.departmentName || '---'}</strong>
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
              Thao tác này sẽ chuyển tài sản vào <strong>Thùng rác</strong> (tạm gỡ khỏi <strong>Cây Vị Trí</strong>, <strong>Cây Phòng/Ban</strong>, <strong>Danh mục tài sản</strong> và <strong>Form C53-HD</strong>). Bạn có thể khôi phục lại trong vòng 30 ngày.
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

      {/* Asset Detail Modal */}
      {detailAsset && (
        <AssetDetailModal
          isOpen={Boolean(detailAsset)}
          onClose={() => setDetailAsset(null)}
          asset={detailAsset}
          onOpenQR={(a) => {
            setDetailAsset(null);
            setQrAsset(a);
          }}
        />
      )}

      {/* QR Modal */}
      {qrAsset && (
        <QRModal
          isOpen={Boolean(qrAsset)}
          onClose={() => setQrAsset(null)}
          asset={qrAsset}
        />
      )}

      {/* Bulk Transfer Modal */}
      {permissions?.canProposeTransfer && (
        <TransferCreateModal
          isOpen={isBulkTransferOpen}
          onClose={() => setIsBulkTransferOpen(false)}
          initialAssets={transferableLocationAssets}
          modalTitle={`Điều Chuyển Hàng Loạt (${transferableLocationAssets.length} tài sản)`}
        />
      )}

      {/* Bulk Reassign Managing Department Modal */}
      {permissions?.isSuperAdmin && (
        <ReassignDepartmentModal
          isOpen={isReassignDeptOpen}
          onClose={() => setIsReassignDeptOpen(false)}
          targetAssets={reassignableLocationAssets}
          scopeLabel={selectedLocation?.fullPath || 'Vị trí đang chọn'}
          modalTitle={`Đổi Đơn Vị Quản Lý (${reassignableLocationAssets.length} tài sản)`}
        />
      )}
    </div>
  );
}
