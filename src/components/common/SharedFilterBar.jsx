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
        borderRadius: 12,
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-light)',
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
          color: 'var(--text-main)',
          marginRight: 4
        }}
      >
        <Filter size={14} color="var(--muji-crimson)" />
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
            border: '1px solid var(--border-light)',
            color: 'var(--text-main)',
            fontWeight: 600,
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{chip.label}:</span>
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
              background: 'var(--bg-muted)',
              color: 'var(--text-main)',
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
          padding: '4px 11px',
          borderRadius: 999,
          border: '1px solid rgba(166, 38, 38, 0.22)',
          background: 'var(--danger-bg)',
          color: 'var(--danger)',
          fontWeight: 700,
          fontSize: '0.77rem',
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
