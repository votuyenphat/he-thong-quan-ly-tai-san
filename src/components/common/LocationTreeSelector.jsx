// src/components/common/LocationTreeSelector.jsx
import React, { useState, useMemo, useCallback } from 'react';
import { useAssets } from '../../context/AssetContext';
import { useAuth } from '../../context/AuthContext';
import {
  LEVEL_TYPES,
  buildEffectiveLocationTree,
  buildLocationAssetIndex,
  normalizeLocationPath,
  parseLocationParts
} from '../../utils/locationTreeHelper';
import { cleanText } from '../../utils/normalize';
import {
  ChevronRight,
  MapPin,
  DoorOpen,
  Search,
  Check,
  FolderTree,
  X
} from 'lucide-react';

export default function LocationTreeSelector({
  value,
  onChange,
  placeholder = 'VD: Cơ sở 1 > Khu B > Tầng 2 > Giảng đường B2.01',
  required = false,
  label = 'Vị trí phòng ốc mới chi tiết (*)',
  marginBottom = 16,
  filterDepartmentId = '',
  filterDepartmentName = ''
}) {
  const { locations, assets } = useAssets();
  const { permissions } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [expanded, setExpanded] = useState({});
  const [showAllLocations, setShowAllLocations] = useState(false);

  const hasDeptFilter = Boolean(cleanText(filterDepartmentId) || cleanText(filterDepartmentName));

  // Tài sản thuộc Phòng/Khoa tiếp nhận (dùng để rút gọn cây vị trí chỉ còn vị trí của Phòng/Khoa đó)
  const deptScopedAssets = useMemo(() => {
    if (!hasDeptFilter) return assets;
    const targetId = cleanText(filterDepartmentId).toLowerCase();
    const targetName = cleanText(filterDepartmentName).toLowerCase();
    return (assets || []).filter(a => {
      if (!a) return false;
      const aId = cleanText(a.departmentId).toLowerCase();
      const aName = cleanText(a.departmentName).toLowerCase();
      if (targetId && aId && targetId === aId) return true;
      if (targetName && aName && targetName === aName) return true;
      return false;
    });
  }, [hasDeptFilter, filterDepartmentId, filterDepartmentName, assets]);

  // Cây vị trí đầy đủ (toàn đơn vị) & cây thu gọn theo Phòng/Khoa
  const fullTree = useMemo(() => {
    return buildEffectiveLocationTree(locations, assets);
  }, [locations, assets]);

  const deptOnlyTree = useMemo(() => {
    if (!hasDeptFilter) return fullTree;
    return buildEffectiveLocationTree([], deptScopedAssets);
  }, [hasDeptFilter, deptScopedAssets, fullTree]);

  const hasDeptSpecificLocations = hasDeptFilter && deptOnlyTree.length > 0;
  const isShowingDeptScoped = hasDeptSpecificLocations && !showAllLocations;
  const effectiveTree = isShowingDeptScoped ? deptOnlyTree : fullTree;

  // Chỉ mục đếm tài sản O(N) duy nhất khi mở cây chọn vị trí (tra cứu mỗi node O(1))
  const countsByPath = useMemo(() => {
    if (!isOpen) return new Map();
    return buildLocationAssetIndex(isShowingDeptScoped ? deptScopedAssets : assets).countsByPath;
  }, [isOpen, isShowingDeptScoped, deptScopedAssets, assets]);

  // Tài khoản phòng ban chỉ được chọn từ cây vị trí 4 cấp có sẵn (không tự gõ tạo nhánh mới)
  const restrictToExistingTree = !permissions?.canManageLocations && fullTree.length > 0;

  const buildExpandedForTree = useCallback((treeNodes) => {
    const all = {};
    const traverse = (nodes, parentPath = '') => {
      nodes.forEach(n => {
        const fp = parentPath ? `${parentPath} > ${n.name}` : n.name;
        all[normalizeLocationPath(fp)] = true;
        if (n.children && n.children.length > 0) traverse(n.children, fp);
      });
    };
    traverse(treeNodes, '');
    return all;
  }, []);

  // Khi mở cây vị trí: nếu đang lọc theo Phòng/Khoa thì bung sẵn để chọn nhanh, ngược lại chỉ mở nhánh đang chọn
  const handleToggleOpen = () => {
    if (!isOpen) {
      if (value && value.trim()) {
        const parts = parseLocationParts(value).map(p => p.toLowerCase());
        const initialExpanded = {};
        let cur = '';
        for (let i = 0; i < parts.length; i++) {
          cur = cur ? `${cur} > ${parts[i]}` : parts[i];
          initialExpanded[cur] = true;
        }
        setExpanded(initialExpanded);
      } else if (isShowingDeptScoped) {
        setExpanded(buildExpandedForTree(deptOnlyTree));
      } else {
        setExpanded({});
      }
    }
    setIsOpen(prev => !prev);
  };

  const expandAll = () => {
    setExpanded(buildExpandedForTree(effectiveTree));
  };

  const collapseAll = () => {
    setExpanded({});
  };

  // Khi chọn mục: chọn vị trí và CHỈ MỞ ĐÚNG NHÁNH ĐÓ, đóng tất cả nhánh khác
  const handleSelectNode = useCallback((node, fullPath, hasChildren) => {
    onChange(fullPath);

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
  }, [onChange]);

  // Tính sẵn tập các đường dẫn khớp từ khóa tìm kiếm trong 1 lượt duyệt cây (O(M))
  const matchedPathsSet = useMemo(() => {
    const q = cleanText(searchTerm).toLowerCase();
    if (!q) return null;

    const visibleSet = new Set();
    const visit = (node, parentPath) => {
      const fullPath = parentPath ? `${parentPath} > ${node.name}` : node.name;
      const normPath = normalizeLocationPath(fullPath);
      const selfMatches =
        node.name.toLowerCase().includes(q) ||
        normPath.includes(q);

      let childMatches = false;
      if (Array.isArray(node.children)) {
        for (let i = 0; i < node.children.length; i++) {
          if (visit(node.children[i], fullPath)) {
            childMatches = true;
          }
        }
      }

      if (selfMatches || childMatches) {
        visibleSet.add(normPath);
        return true;
      }
      return false;
    };

    for (let i = 0; i < effectiveTree.length; i++) {
      visit(effectiveTree[i], '');
    }
    return visibleSet;
  }, [effectiveTree, searchTerm]);

  const normalizedSelectedValue = useMemo(() => normalizeLocationPath(value), [value]);
  const hasSearchFilter = Boolean(matchedPathsSet);

  const renderTreeNode = (node, parentPath = '', depth = 0) => {
    const fullPath = parentPath ? `${parentPath} > ${node.name}` : node.name;
    const normPath = normalizeLocationPath(fullPath);
    if (matchedPathsSet && !matchedPathsSet.has(normPath)) return null;

    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    const isExpanded = Boolean(expanded[normPath]) || hasSearchFilter;
    const isSelected = normalizedSelectedValue === normPath;
    const assetCount = countsByPath.get(normPath) || 0;

    const levelConfig = LEVEL_TYPES[depth] || LEVEL_TYPES[3];
    const IconComponent = levelConfig.icon || DoorOpen;

    return (
      <div key={normPath || node.id} style={{ marginLeft: depth > 0 ? 16 : 0, marginTop: 2 }}>
        <div
          onClick={() => handleSelectNode(node, fullPath, hasChildren)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '7px 10px',
            borderRadius: '6px',
            cursor: 'pointer',
            background: isSelected
              ? 'linear-gradient(135deg, #1e40af, #2563eb)'
              : 'transparent',
            color: isSelected ? '#ffffff' : '#1e293b',
            border: isSelected
              ? '1px solid #1d4ed8'
              : '1px solid transparent',
            boxShadow: isSelected ? '0 2px 6px rgba(37, 99, 235, 0.25)' : 'none',
            transition: 'background-color 0.15s ease, border-color 0.15s ease'
          }}
          onMouseEnter={(e) => {
            if (!isSelected) e.currentTarget.style.background = '#f8fafc';
          }}
          onMouseLeave={(e) => {
            if (!isSelected) e.currentTarget.style.background = 'transparent';
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, overflow: 'hidden' }}>
            {hasChildren ? (
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectNode(node, fullPath, hasChildren);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 20,
                  height: 20,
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
              <span style={{ width: 20, height: 20, display: 'inline-block' }} />
            )}

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 22,
                height: 22,
                borderRadius: '5px',
                background: isSelected ? 'rgba(255, 255, 255, 0.2)' : levelConfig.bg,
                color: isSelected ? '#ffffff' : levelConfig.color
              }}
            >
              <IconComponent size={13} />
            </span>

            <span
              style={{
                fontSize: '0.85rem',
                fontWeight: isSelected ? 700 : (depth === 0 ? 600 : 500),
                color: isSelected ? '#ffffff' : '#1e293b',
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden'
              }}
            >
              {node.name}
            </span>

            <span
              style={{
                fontSize: '0.7rem',
                padding: '1px 6px',
                borderRadius: '4px',
                background: isSelected ? 'rgba(255, 255, 255, 0.2)' : '#f1f5f9',
                color: isSelected ? '#ffffff' : '#64748b'
              }}
            >
              {levelConfig.label}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {assetCount > 0 && (
              <span
                title={`${assetCount} tài sản đang đặt tại vị trí này`}
                style={{
                  fontSize: '0.72rem',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  background: isSelected ? 'rgba(255, 255, 255, 0.25)' : '#e2e8f0',
                  color: isSelected ? '#ffffff' : '#475569',
                  fontWeight: 600
                }}
              >
                {assetCount} TS
              </span>
            )}

            {isSelected && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: '0.72rem',
                  color: '#ffffff',
                  fontWeight: 700,
                  background: 'rgba(255, 255, 255, 0.25)',
                  padding: '2px 7px',
                  borderRadius: 4
                }}
              >
                <Check size={12} /> Đã chọn
              </span>
            )}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div style={{ borderLeft: '1px dashed #cbd5e1', marginLeft: 10, paddingLeft: 4, marginTop: 2 }}>
            {node.children.map(child => renderTreeNode(child, fullPath, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="form-group" style={{ marginBottom }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 6, flexWrap: 'wrap' }}>
        <label className="form-label" style={{ marginBottom: 0 }}>
          {label}
        </label>
        <button
          type="button"
          onClick={handleToggleOpen}
          className="btn btn-secondary btn-sm"
          style={{
            fontSize: '0.78rem',
            padding: '3px 10px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: isOpen ? '#eff6ff' : '#ffffff',
            borderColor: isOpen ? '#3b82f6' : '#cbd5e1',
            color: isOpen ? '#1d4ed8' : '#334155'
          }}
        >
          <FolderTree size={14} color={isOpen ? '#2563eb' : '#64748b'} />
          {isOpen
            ? 'Ẩn Cây Vị Trí'
            : (isShowingDeptScoped
              ? `📂 Chọn vị trí thuộc ${filterDepartmentName || 'Phòng/Khoa'}`
              : '📂 Chọn từ Cây Vị Trí (4 Cấp)')}
        </button>
      </div>

      {/* Input hiển thị & cho phép nhập (Super Admin) hoặc bấm chọn từ cây 4 cấp (Phòng/Ban) */}
      <div style={{ position: 'relative' }}>
        <input
          type="text"
          className="form-input"
          placeholder={restrictToExistingTree ? 'Bấm để chọn vị trí có sẵn trên Cây Vị Trí (4 Cấp)...' : placeholder}
          value={value}
          onClick={() => {
            if (restrictToExistingTree && !isOpen) {
              handleToggleOpen();
            }
          }}
          onChange={(e) => {
            if (!restrictToExistingTree) {
              onChange(e.target.value);
            }
          }}
          required={required}
          style={{
            borderColor: value ? '#3b82f6' : undefined,
            background: value ? '#f8fafc' : '#ffffff',
            paddingRight: value ? 36 : 12,
            fontWeight: value ? 600 : 400,
            cursor: restrictToExistingTree ? 'pointer' : 'text'
          }}
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="Xóa vị trí đã chọn"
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

      {/* Hiển thị Breadcrumb vị trí đã chọn */}
      {value && (
        <div
          style={{
            marginTop: 6,
            padding: '6px 12px',
            borderRadius: '6px',
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            fontSize: '0.8rem',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: '#166534'
          }}
        >
          <MapPin size={14} color="#059669" />
          <span>Vị trí đã chọn: <strong>{value}</strong></span>
        </div>
      )}

      {/* Panel Duyệt Cây Vị Trí Địa Lý Thực Tế */}
      {isOpen && (
        <div
          style={{
            marginTop: 8,
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
            padding: '12px',
            maxHeight: '340px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10
          }}
        >
          {/* Header công cụ cây */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94a3b8'
                }}
              />
              <input
                type="text"
                className="form-input"
                style={{ paddingLeft: 30, fontSize: '0.825rem', height: 32 }}
                placeholder="Tìm nhanh cơ sở, khu, tầng, phòng học..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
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

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={expandAll}
              style={{ fontSize: '0.75rem', height: 32, padding: '0 8px', whiteSpace: 'nowrap' }}
            >
              Mở rộng
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={collapseAll}
              style={{ fontSize: '0.75rem', height: 32, padding: '0 8px', whiteSpace: 'nowrap' }}
            >
              Thu gọn
            </button>
          </div>

          {/* Chế độ lọc vị trí theo Phòng/Khoa tiếp nhận hoặc chọn vị trí khác toàn đơn vị */}
          {hasDeptFilter && (
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              padding: '6px 10px',
              borderRadius: 6,
              background: isShowingDeptScoped ? '#eff6ff' : '#f8fafc',
              border: `1px solid ${isShowingDeptScoped ? '#bfdbfe' : '#e2e8f0'}`,
              fontSize: '0.76rem'
            }}>
              <span style={{ color: isShowingDeptScoped ? '#1e40af' : '#475569', fontWeight: 600 }}>
                {!hasDeptSpecificLocations
                  ? `Phòng/Khoa "${filterDepartmentName || 'đã chọn'}" chưa có vị trí riêng — đang hiện toàn đơn vị`
                  : isShowingDeptScoped
                    ? `Đang hiển thị vị trí thuộc: ${filterDepartmentName || 'Phòng/Khoa đã chọn'}`
                    : 'Đang hiển thị tất cả vị trí toàn đơn vị'}
              </span>
              {hasDeptSpecificLocations && (
                <button
                  type="button"
                  onClick={() => {
                    const nextShowAll = !showAllLocations;
                    setShowAllLocations(nextShowAll);
                    setExpanded(nextShowAll ? {} : buildExpandedForTree(deptOnlyTree));
                  }}
                  style={{
                    border: `1px solid ${isShowingDeptScoped ? '#3b82f6' : '#94a3b8'}`,
                    background: '#ffffff',
                    color: isShowingDeptScoped ? '#1d4ed8' : '#334155',
                    borderRadius: 6,
                    padding: '3px 9px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {isShowingDeptScoped
                    ? 'Chọn vị trí khác (Toàn đơn vị)'
                    : `Chỉ hiện vị trí của ${filterDepartmentName || 'Phòng/Khoa'}`}
                </button>
              )}
            </div>
          )}

          <div style={{ fontSize: '0.75rem', color: '#64748b', display: 'flex', justifyContent: 'space-between' }}>
            <span>💡 Bấm vào phòng/tầng bất kỳ để chọn vị trí tự động:</span>
            <span>Tổng số: {effectiveTree.length} cơ sở</span>
          </div>

          {/* Vùng cuộn danh sách cây */}
          <div
            style={{
              overflowY: 'auto',
              maxHeight: '230px',
              paddingRight: 4,
              display: 'flex',
              flexDirection: 'column',
              gap: 2
            }}
          >
            {effectiveTree.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '20px', color: '#94a3b8', fontSize: '0.85rem' }}>
                Chưa có dữ liệu vị trí nào trong hệ thống.
              </div>
            ) : (
              effectiveTree.map(campus => renderTreeNode(campus, '', 0))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
