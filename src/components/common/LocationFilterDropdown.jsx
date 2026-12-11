// src/components/common/LocationFilterDropdown.jsx
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  LEVEL_TYPES,
  normalizeLocationPath,
  parseLocationParts
} from '../../utils/locationTreeHelper';
import { cleanText } from '../../utils/normalize';
import {
  ChevronRight,
  ChevronDown,
  MapPin,
  DoorOpen,
  Search,
  Check,
  X,
  HelpCircle,
  Layers
} from 'lucide-react';

/**
 * Dropdown chọn lọc Vị trí theo cây 4 cấp (Cơ sở > Khu/Tòa > Tầng > Phòng).
 * Hỗ trợ chọn ở mọi cấp (cha hoặc lá), tìm kiếm nhanh và đếm số tài sản theo phạm vi hiện tại.
 */
export default function LocationFilterDropdown({
  value = 'ALL',
  onChange,
  tree = [],
  countsByPath = new Map(),
  unassignedCount = 0,
  totalCount = 0
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [expanded, setExpanded] = useState({});
  const containerRef = useRef(null);

  // Đóng dropdown khi click ra ngoài hoặc nhấn Escape
  useEffect(() => {
    if (!isOpen) return undefined;

    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Tự mở rộng nhánh đang chọn khi mở dropdown
  const handleToggleOpen = () => {
    if (!isOpen) {
      if (value && value !== 'ALL' && value !== 'UNASSIGNED') {
        const parts = parseLocationParts(value).map(p => p.toLowerCase());
        const nextExpanded = {};
        let cur = '';
        for (let i = 0; i < parts.length - 1; i++) {
          cur = cur ? `${cur} > ${parts[i]}` : parts[i];
          nextExpanded[cur] = true;
        }
        setExpanded(nextExpanded);
      } else {
        setExpanded({});
      }
    }
    setIsOpen(prev => !prev);
  };

  const toggleExpandNode = useCallback((normPath) => {
    setExpanded(prev => ({
      ...prev,
      [normPath]: !prev[normPath]
    }));
  }, []);

  const handleSelectValue = useCallback((nextVal) => {
    onChange(nextVal);
    setIsOpen(false);
  }, [onChange]);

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

    for (let i = 0; i < tree.length; i++) {
      visit(tree[i], '');
    }
    return visibleSet;
  }, [tree, searchTerm]);

  const normalizedSelectedValue = useMemo(() => {
    if (!value || value === 'ALL' || value === 'UNASSIGNED') return '';
    return normalizeLocationPath(value);
  }, [value]);

  const displayLabel = useMemo(() => {
    if (!value || value === 'ALL') return '-- Vị trí (Tất cả) --';
    if (value === 'UNASSIGNED') return 'Chưa phân bổ vị trí';
    const parts = parseLocationParts(value);
    if (parts.length <= 2) return parts.join(' > ');
    return `${parts[0]} > ... > ${parts[parts.length - 1]}`;
  }, [value]);

  const isFiltered = value && value !== 'ALL';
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
      <div key={normPath || node.id} style={{ marginLeft: depth > 0 ? 14 : 0, marginTop: 2 }}>
        <div
          onClick={() => handleSelectValue(fullPath)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '6px 8px',
            borderRadius: '6px',
            cursor: 'pointer',
            background: isSelected ? '#1e40af' : 'transparent',
            color: isSelected ? '#ffffff' : '#1e293b',
            transition: 'background-color 0.12s ease'
          }}
          onMouseEnter={(e) => {
            if (!isSelected) e.currentTarget.style.background = '#f1f5f9';
          }}
          onMouseLeave={(e) => {
            if (!isSelected) e.currentTarget.style.background = 'transparent';
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpandNode(normPath);
                }}
                aria-label={isExpanded ? 'Thu gọn' : 'Mở rộng'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 20,
                  height: 20,
                  padding: 0,
                  border: 'none',
                  borderRadius: 4,
                  background: isSelected ? 'rgba(255,255,255,0.18)' : 'transparent',
                  color: isSelected ? '#ffffff' : '#64748b',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <span className={`tree-chevron ${isExpanded ? 'expanded' : ''}`}>
                  <ChevronRight size={14} />
                </span>
              </button>
            ) : (
              <span style={{ width: 20, height: 20, flexShrink: 0 }} />
            )}

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 20,
                height: 20,
                borderRadius: 5,
                flexShrink: 0,
                background: isSelected ? 'rgba(255,255,255,0.2)' : levelConfig.bg,
                color: isSelected ? '#ffffff' : levelConfig.color
              }}
            >
              <IconComponent size={12} />
            </span>

            <span
              style={{
                fontSize: '0.82rem',
                fontWeight: isSelected ? 700 : (depth === 0 ? 600 : 500),
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
              title={fullPath}
            >
              {node.name}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <span
              style={{
                fontSize: '0.7rem',
                padding: '1px 6px',
                borderRadius: 10,
                background: isSelected ? 'rgba(255,255,255,0.24)' : '#e2e8f0',
                color: isSelected ? '#ffffff' : (assetCount > 0 ? '#334155' : '#94a3b8'),
                fontWeight: 600
              }}
            >
              {assetCount}
            </span>
            {isSelected && <Check size={13} />}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div style={{ borderLeft: '1px dashed #cbd5e1', marginLeft: 9, paddingLeft: 4 }}>
            {node.children.map(child => renderTreeNode(child, fullPath, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <button
          type="button"
          className="form-select"
          onClick={handleToggleOpen}
          title={isFiltered && value !== 'UNASSIGNED' ? value : 'Lọc theo cây vị trí 4 cấp (Cơ sở > Khu > Tầng > Phòng)'}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            textAlign: 'left',
            cursor: 'pointer',
            paddingRight: isFiltered ? 30 : 12,
            borderColor: isFiltered ? '#2563eb' : undefined,
            background: isFiltered ? '#eff6ff' : '#ffffff',
            color: isFiltered ? '#1e40af' : 'var(--text-main)',
            fontWeight: isFiltered ? 600 : 400
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
            <MapPin size={14} color={isFiltered ? '#2563eb' : '#64748b'} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {displayLabel}
            </span>
          </span>
          {!isFiltered && <ChevronDown size={15} color="#64748b" style={{ flexShrink: 0 }} />}
        </button>

        {isFiltered && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleSelectValue('ALL');
            }}
            title="Xóa lọc vị trí"
            style={{
              position: 'absolute',
              right: 8,
              top: '50%',
              transform: 'translateY(-50%)',
              border: 'none',
              background: 'none',
              color: '#64748b',
              cursor: 'pointer',
              padding: 2,
              display: 'inline-flex',
              alignItems: 'center'
            }}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            zIndex: 60,
            width: 'min(420px, 90vw)',
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            boxShadow: '0 12px 28px rgba(15, 23, 42, 0.14)',
            padding: 10
          }}
        >
          {/* Search box inside dropdown */}
          <div style={{ position: 'relative', marginBottom: 8 }}>
            <Search size={14} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
            <input
              type="text"
              className="form-input"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm Cơ sở, Khu, Tầng, Phòng..."
              style={{ paddingLeft: 30, paddingRight: searchTerm ? 28 : 10, paddingTop: 6, paddingBottom: 6, fontSize: '0.82rem' }}
              autoFocus
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: 7,
                  border: 'none',
                  background: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer'
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* All & Unassigned shortcuts */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingBottom: 6, marginBottom: 6, borderBottom: '1px solid #e2e8f0' }}>
            <div
              onClick={() => handleSelectValue('ALL')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '6px 8px',
                borderRadius: 6,
                cursor: 'pointer',
                background: value === 'ALL' ? '#1e40af' : 'transparent',
                color: value === 'ALL' ? '#ffffff' : '#0f172a',
                fontSize: '0.82rem',
                fontWeight: 600
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Layers size={14} />
                Tất cả vị trí
              </span>
              <span style={{
                fontSize: '0.7rem',
                padding: '1px 6px',
                borderRadius: 10,
                background: value === 'ALL' ? 'rgba(255,255,255,0.24)' : '#e2e8f0',
                color: value === 'ALL' ? '#ffffff' : '#475569'
              }}>
                {totalCount}
              </span>
            </div>

            <div
              onClick={() => handleSelectValue('UNASSIGNED')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '6px 8px',
                borderRadius: 6,
                cursor: 'pointer',
                background: value === 'UNASSIGNED' ? '#1e40af' : 'transparent',
                color: value === 'UNASSIGNED' ? '#ffffff' : '#64748b',
                fontSize: '0.82rem',
                fontWeight: value === 'UNASSIGNED' ? 700 : 500
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <HelpCircle size={14} />
                Chưa phân bổ vị trí
              </span>
              <span style={{
                fontSize: '0.7rem',
                padding: '1px 6px',
                borderRadius: 10,
                background: value === 'UNASSIGNED' ? 'rgba(255,255,255,0.24)' : '#fef3c7',
                color: value === 'UNASSIGNED' ? '#ffffff' : '#b45309',
                fontWeight: 600
              }}>
                {unassignedCount}
              </span>
            </div>
          </div>

          {/* 4-level location tree */}
          <div style={{ maxHeight: 260, overflowY: 'auto', paddingRight: 2 }}>
            {tree.length === 0 ? (
              <div style={{ padding: '16px 8px', textAlign: 'center', fontSize: '0.8rem', color: '#94a3b8' }}>
                Chưa có dữ liệu vị trí.
              </div>
            ) : (
              tree.map(root => renderTreeNode(root, '', 0))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
