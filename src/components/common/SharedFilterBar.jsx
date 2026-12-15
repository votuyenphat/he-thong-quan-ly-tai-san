// src/components/common/SharedFilterBar.jsx
// Thanh hiển thị & bỏ nhanh bộ lọc đồng bộ toàn hệ thống trên các trang ngoài Danh mục tài sản

import React, { useMemo } from 'react';
import { useAssets } from '../../context/AssetContext';
import { getActiveSharedFilterChips } from '../../utils/sharedFilterHelper';
import { Filter, X, RotateCcw } from 'lucide-react';

export default function SharedFilterBar({
  excludeKeys = [],
  onAfterClear = null,
  style = null
}) {
  const {
    sharedFilters,
    updateSharedFilter,
    resetSharedFilters,
    c53Config
  } = useAssets();

  const activeLedgerYear = Number(c53Config?.activeLedgerYear) || new Date().getFullYear();

  const chips = useMemo(() => {
    const all = getActiveSharedFilterChips(sharedFilters, activeLedgerYear);
    if (!Array.isArray(excludeKeys) || excludeKeys.length === 0) return all;
    const excl = new Set(excludeKeys);
    return all.filter(c => !excl.has(c.key));
  }, [sharedFilters, activeLedgerYear, excludeKeys]);

  if (chips.length === 0) return null;

  const handleRemoveChip = (key) => {
    if (key === 'searchTerm') {
      updateSharedFilter({ searchTerm: '' });
    } else if (key === 'dept') {
      updateSharedFilter({ dept: 'ALL', location: 'ALL', campus: 'ALL', slipScope: '' });
    } else if (key === 'campus') {
      updateSharedFilter({ campus: 'ALL', slipScope: '' });
    } else if (key === 'location') {
      updateSharedFilter({ location: 'ALL' });
    } else {
      updateSharedFilter({ [key]: 'ALL' });
    }
    if (onAfterClear) onAfterClear(key);
  };

  const handleResetAll = () => {
    resetSharedFilters();
    if (onAfterClear) onAfterClear('ALL');
  };

  return (
    <div
      className="no-print"
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        padding: '10px 14px',
        marginBottom: 16,
        borderRadius: 10,
        background: 'linear-gradient(90deg, #eff6ff 0%, #f8fafc 100%)',
        border: '1px solid #bfdbfe',
        fontSize: '0.82rem',
        ...(style || {})
      }}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          fontWeight: 700,
          color: '#1e3a8a',
          marginRight: 4
        }}
      >
        <Filter size={14} />
        Đang lọc đồng bộ:
      </span>

      {chips.map(chip => (
        <span
          key={chip.key}
          title={chip.title || `${chip.label}: ${chip.value}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '3px 8px 3px 10px',
            borderRadius: 999,
            background: '#ffffff',
            border: '1px solid #93c5fd',
            color: '#1e40af',
            fontWeight: 600,
            boxShadow: '0 1px 2px rgba(30, 58, 138, 0.06)'
          }}
        >
          <span style={{ color: '#64748b', fontWeight: 500 }}>{chip.label}:</span>
          <span style={{ fontWeight: 700 }}>{chip.value}</span>
          <button
            type="button"
            onClick={() => handleRemoveChip(chip.key)}
            title={`Bỏ lọc ${chip.label}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 16,
              height: 16,
              borderRadius: '50%',
              border: 'none',
              background: '#dbeafe',
              color: '#1e40af',
              cursor: 'pointer',
              padding: 0
            }}
          >
            <X size={11} />
          </button>
        </span>
      ))}

      <button
        type="button"
        onClick={handleResetAll}
        style={{
          marginLeft: 'auto',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '4px 10px',
          borderRadius: 999,
          border: '1px solid #fecaca',
          background: '#fee2e2',
          color: '#b91c1c',
          fontWeight: 700,
          fontSize: '0.775rem',
          cursor: 'pointer'
        }}
        title="Xóa toàn bộ bộ lọc đồng bộ trên tất cả các phần"
      >
        <RotateCcw size={12} />
        Xóa tất cả bộ lọc
      </button>
    </div>
  );
}
