// src/pages/TrashPage.jsx
import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { formatVND, formatDateTime } from '../utils/formatters';
import {
  TRASH_RETENTION_DAYS,
  getTrashRemainingDays,
  isTrashEntryVisibleToUser
} from '../utils/trashHelper';
import {
  ArchiveRestore,
  RotateCcw,
  Trash2,
  Search,
  Clock,
  Boxes,
  FolderTree,
  MapPin,
  Package,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  User,
  CheckCircle2
} from 'lucide-react';

const TYPE_META = {
  asset: {
    label: 'Tài sản lẻ',
    bg: '#eff6ff',
    color: '#1d4ed8',
    border: '#bfdbfe',
    icon: Package
  },
  asset_batch: {
    label: 'Xóa hàng loạt',
    bg: '#fef3c7',
    color: '#b45309',
    border: '#fde68a',
    icon: Boxes
  },
  department: {
    label: 'Phòng / Ban',
    bg: '#f3e8ff',
    color: '#7e22ce',
    border: '#e9d5ff',
    icon: FolderTree
  },
  location: {
    label: 'Vị trí địa lý',
    bg: '#ecfdf5',
    color: '#047857',
    border: '#a7f3d0',
    icon: MapPin
  }
};

export default function TrashPage({ setActiveTab }) {
  const {
    trash = [],
    restoreTrashEntry,
    restoreTrashAsset,
    permanentlyDeleteTrashEntry,
    emptyTrash
  } = useAssets();
  const { currentUser, isSuperAdmin } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState('ALL');
  const [expandedIds, setExpandedIds] = useState({});

  const visibleEntries = useMemo(() => {
    return (trash || []).filter(entry =>
      isTrashEntryVisibleToUser(entry, currentUser, isSuperAdmin)
    );
  }, [trash, currentUser, isSuperAdmin]);

  const stats = useMemo(() => {
    let totalAssets = 0;
    let deptCount = 0;
    let locCount = 0;
    for (const entry of visibleEntries) {
      totalAssets += Array.isArray(entry.assets) ? entry.assets.length : 0;
      if (entry.department) deptCount += 1;
      if (entry.location) locCount += 1;
    }
    return {
      entryCount: visibleEntries.length,
      totalAssets,
      deptCount,
      locCount
    };
  }, [visibleEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return visibleEntries.filter(entry => {
      if (filterType !== 'ALL' && entry.type !== filterType) {
        return false;
      }
      if (!q) return true;
      if ((entry.title || '').toLowerCase().includes(q)) return true;
      if ((entry.reason || '').toLowerCase().includes(q)) return true;
      if ((entry.deletedBy || '').toLowerCase().includes(q)) return true;
      if ((entry.department?.name || '').toLowerCase().includes(q)) return true;
      if ((entry.location?.deletedFullPath || '').toLowerCase().includes(q)) return true;
      if (
        Array.isArray(entry.assets) &&
        entry.assets.some(
          a =>
            (a?.code || '').toLowerCase().includes(q) ||
            (a?.name || '').toLowerCase().includes(q) ||
            (a?.departmentName || '').toLowerCase().includes(q) ||
            (a?.locationPath || '').toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [visibleEntries, filterType, searchTerm]);

  const toggleExpand = (id) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleRestoreEntry = (entry) => {
    const assetCount = entry.assets?.length || 0;
    const msg =
      assetCount > 0
        ? `Khôi phục "${entry.title}" (${assetCount} tài sản kèm biến động C53-HD liên quan) về lại hệ thống?`
        : `Khôi phục "${entry.title}" về lại hệ thống?`;
    if (!window.confirm(msg)) return;
    restoreTrashEntry(entry.id);
  };

  const handleRestoreSingleAsset = (entry, asset) => {
    if (!window.confirm(`Khôi phục tài sản "${asset.name}" (${asset.code}) về Danh mục tài sản?`)) {
      return;
    }
    restoreTrashAsset(entry.id, asset.id);
  };

  const handlePermanentDelete = (entry) => {
    if (!isSuperAdmin) return;
    const assetCount = entry.assets?.length || 0;
    const msg =
      `XÓA VĨNH VIỄN "${entry.title}"${assetCount > 0 ? ` (${assetCount} tài sản)` : ''}?\n\n` +
      `Cảnh báo: Sau khi xóa vĩnh viễn khỏi Thùng rác, dữ liệu này sẽ KHÔNG THỂ khôi phục lại!`;
    if (!window.confirm(msg)) return;
    permanentlyDeleteTrashEntry(entry.id);
  };

  const handleEmptyTrash = () => {
    if (!isSuperAdmin || visibleEntries.length === 0) return;
    const msg =
      `XÓA VĨNH VIỄN toàn bộ ${stats.entryCount} mục (${stats.totalAssets} tài sản) trong Thùng rác?\n\n` +
      `Cảnh báo: Hành động này không thể hoàn tác!`;
    if (!window.confirm(msg)) return;
    emptyTrash();
  };

  return (
    <div className="page-body">
      {/* Header */}
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <ArchiveRestore size={26} color="#1e3a8a" />
            Thùng Rác & Khôi Phục Dữ Liệu
          </h2>
          <p className="page-subtitle">
            Các tài sản, đợt xóa hàng loạt, phòng ban và vị trí đã xóa được lưu tạm trong {TRASH_RETENTION_DAYS} ngày để khôi phục an toàn
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {setActiveTab && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setActiveTab('assets')}
            >
              <Boxes size={16} />
              Về Danh mục tài sản
            </button>
          )}
          {isSuperAdmin && (
            <button
              type="button"
              className="btn"
              onClick={handleEmptyTrash}
              disabled={stats.entryCount === 0}
              style={{
                background: stats.entryCount === 0 ? '#f1f5f9' : '#fef2f2',
                color: stats.entryCount === 0 ? '#94a3b8' : '#dc2626',
                border: `1px solid ${stats.entryCount === 0 ? '#e2e8f0' : '#fecaca'}`,
                fontWeight: 600,
                cursor: stats.entryCount === 0 ? 'not-allowed' : 'pointer'
              }}
            >
              <Trash2 size={16} />
              Dọn sạch Thùng rác
            </button>
          )}
        </div>
      </div>

      {/* Info Notice Banner */}
      <div style={{
        background: '#fffbeb',
        border: '1px solid #fde68a',
        color: '#92400e',
        borderRadius: '10px',
        padding: '12px 18px',
        marginBottom: '18px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        fontSize: '0.85rem',
        lineHeight: 1.5
      }}>
        <ShieldAlert size={20} color="#d97706" style={{ flexShrink: 0 }} />
        <div>
          <strong>Cơ chế xóa tạm (Soft Delete):</strong> Dữ liệu nằm trong Thùng rác được tách hoàn toàn khỏi <em>Danh mục tài sản, Báo cáo, Kiểm kê và Sổ C53-HD</em>. Khi bấm <strong>Khôi phục</strong>, tài sản cùng toàn bộ lịch sử và biến động C53-HD liên quan sẽ được trả lại nguyên trạng. Sau <strong>{TRASH_RETENTION_DAYS} ngày</strong>, các mục quá hạn sẽ tự động được dọn sạch.
        </div>
      </div>

      {/* Summary KPI Row */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
        gap: 14,
        marginBottom: 18
      }}>
        <div className="card" style={{ padding: '14px 18px', margin: 0 }}>
          <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>MỤC TRONG THÙNG RÁC</div>
          <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#0f172a', marginTop: 4 }}>
            {stats.entryCount}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>Đợt xóa đang lưu tạm</div>
        </div>

        <div className="card" style={{ padding: '14px 18px', margin: 0 }}>
          <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>TÀI SẢN CÓ THỂ KHÔI PHỤC</div>
          <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#2563eb', marginTop: 4 }}>
            {stats.totalAssets}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>Kèm nguyên biến động C53-HD</div>
        </div>

        <div className="card" style={{ padding: '14px 18px', margin: 0 }}>
          <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>PHÒNG BAN & VỊ TRÍ</div>
          <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#7e22ce', marginTop: 4 }}>
            {stats.deptCount + stats.locCount}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>
            {stats.deptCount} phòng ban • {stats.locCount} vị trí
          </div>
        </div>

        <div className="card" style={{ padding: '14px 18px', margin: 0 }}>
          <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>THỜI HẠN LƯU GIỮ</div>
          <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#059669', marginTop: 4 }}>
            {TRASH_RETENTION_DAYS} ngày
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>Tự động dọn khi hết hạn</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card" style={{ marginBottom: 18, padding: '14px 18px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, alignItems: 'center' }}>
          <div style={{ position: 'relative' }}>
            <Search size={16} color="#64748b" style={{ position: 'absolute', left: 12, top: 12 }} />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 36 }}
              placeholder="Tìm theo mã tài sản, tên tài sản, phòng ban, vị trí, người xóa..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div>
            <select
              className="form-select"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
            >
              <option value="ALL">-- Tất cả loại dữ liệu đã xóa ({visibleEntries.length}) --</option>
              <option value="asset_batch">Xóa hàng loạt tài sản</option>
              <option value="asset">Tài sản lẻ</option>
              <option value="department">Phòng / Ban</option>
              <option value="location">Vị trí địa lý</option>
            </select>
          </div>
        </div>
      </div>

      {/* Empty State vs Trash List */}
      {filteredEntries.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '56px 24px', color: '#64748b' }}>
          <div style={{
            width: 64,
            height: 64,
            borderRadius: '50%',
            background: '#ecfdf5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 16px',
            color: '#059669'
          }}>
            <CheckCircle2 size={32} />
          </div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: '#1e293b', marginBottom: 8 }}>
            {visibleEntries.length === 0 ? 'Thùng rác hiện đang trống' : 'Không tìm thấy mục nào khớp bộ lọc'}
          </h3>
          <p style={{ maxWidth: 460, margin: '0 auto', fontSize: '0.875rem', lineHeight: 1.6 }}>
            {visibleEntries.length === 0
              ? 'Mọi tài sản, phòng ban hoặc vị trí khi bị xóa sẽ tự động chuyển vào đây và được lưu giữ an toàn trong 30 ngày.'
              : 'Thử xóa từ khóa tìm kiếm hoặc chọn lại loại dữ liệu để xem toàn bộ danh sách trong Thùng rác.'}
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filteredEntries.map(entry => {
            const meta = TYPE_META[entry.type] || TYPE_META.asset;
            const TypeIcon = meta.icon;
            const entryAssets = Array.isArray(entry.assets) ? entry.assets : [];
            const affectedLocCount = entry.location?.affectedAssetLocations?.length || 0;
            const totalValue = entryAssets.reduce(
              (sum, a) => sum + (Number(a?.cost) || 0) * Math.max(1, Number(a?.quantity) || 1),
              0
            );
            const remainingDays = getTrashRemainingDays(entry);
            const isExpanded = Boolean(expandedIds[entry.id]);

            const badgeColor =
              remainingDays <= 3
                ? { bg: '#fef2f2', color: '#dc2626', border: '#fecaca' }
                : remainingDays <= 7
                  ? { bg: '#fffbeb', color: '#b45309', border: '#fde68a' }
                  : { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' };

            return (
              <div
                key={entry.id}
                className="card"
                style={{ padding: 0, overflow: 'hidden', border: '1px solid #e2e8f0' }}
              >
                {/* Card Summary Header */}
                <div style={{
                  padding: '16px 20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 16,
                  flexWrap: 'wrap'
                }}>
                  <div style={{ flex: '1 1 360px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '3px 10px',
                        borderRadius: '999px',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        background: meta.bg,
                        color: meta.color,
                        border: `1px solid ${meta.border}`
                      }}>
                        <TypeIcon size={13} />
                        {meta.label}
                      </span>

                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '3px 9px',
                        borderRadius: '999px',
                        fontSize: '0.73rem',
                        fontWeight: 600,
                        background: badgeColor.bg,
                        color: badgeColor.color,
                        border: `1px solid ${badgeColor.border}`
                      }}>
                        <Clock size={12} />
                        Còn {remainingDays} ngày
                      </span>

                      {entryAssets.length > 0 && (
                        <span style={{
                          padding: '3px 9px',
                          borderRadius: '999px',
                          fontSize: '0.73rem',
                          fontWeight: 700,
                          background: '#f1f5f9',
                          color: '#334155'
                        }}>
                          {entryAssets.length} tài sản{totalValue > 0 ? ` • ${formatVND(totalValue)}` : ''}
                        </span>
                      )}

                      {affectedLocCount > 0 && (
                        <span style={{
                          padding: '3px 9px',
                          borderRadius: '999px',
                          fontSize: '0.73rem',
                          fontWeight: 600,
                          background: '#eff6ff',
                          color: '#1d4ed8'
                        }}>
                          Ghi nhớ vị trí cũ của {affectedLocCount} tài sản
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: '1rem', fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>
                      {entry.title}
                    </div>

                    {entry.reason && entry.reason !== entry.title && (
                      <div style={{ fontSize: '0.84rem', color: '#475569', marginBottom: 6 }}>
                        {entry.reason}
                      </div>
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontSize: '0.78rem', color: '#64748b' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <User size={13} />
                        {entry.deletedBy || 'Người dùng'}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Clock size={13} />
                        Xóa lúc: {formatDateTime(entry.deletedAt)}
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {entryAssets.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => toggleExpand(entry.id)}
                        style={{ padding: '8px 12px', fontSize: '0.82rem' }}
                      >
                        {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        {isExpanded ? 'Thu gọn' : `Xem ${entryAssets.length} tài sản`}
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn"
                      onClick={() => handleRestoreEntry(entry)}
                      style={{
                        padding: '8px 14px',
                        fontSize: '0.83rem',
                        fontWeight: 700,
                        background: '#059669',
                        color: '#ffffff',
                        border: '1px solid #047857'
                      }}
                    >
                      <RotateCcw size={15} />
                      Khôi phục{entryAssets.length > 1 ? ' toàn bộ' : ''}
                    </button>

                    {isSuperAdmin && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => handlePermanentDelete(entry)}
                        style={{
                          padding: '8px 12px',
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          background: '#ffffff',
                          color: '#dc2626',
                          border: '1px solid #fecaca'
                        }}
                        title="Xóa vĩnh viễn khỏi Thùng rác"
                      >
                        <Trash2 size={15} />
                        Xóa hẳn
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Asset Details Table */}
                {isExpanded && entryAssets.length > 0 && (
                  <div style={{ borderTop: '1px solid #e2e8f0', background: '#f8fafc', padding: '12px 18px' }}>
                    <div style={{ overflowX: 'auto', maxHeight: '360px', overflowY: 'auto' }}>
                      <table className="data-table" style={{ background: '#ffffff', borderRadius: 8 }}>
                        <thead>
                          <tr>
                            <th style={{ width: 46 }}>STT</th>
                            <th>Mã tài sản</th>
                            <th>Tên tài sản</th>
                            <th>Phòng / Ban</th>
                            <th>Vị trí cũ</th>
                            <th style={{ textAlign: 'center' }}>SL</th>
                            <th style={{ textAlign: 'right' }}>Nguyên giá</th>
                            <th style={{ textAlign: 'right', width: 120 }}>Khôi phục lẻ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {entryAssets.map((asset, idx) => (
                            <tr key={asset.id || idx}>
                              <td>{idx + 1}</td>
                              <td style={{ fontWeight: 700, color: '#1e40af', whiteSpace: 'nowrap' }}>
                                {asset.code || '---'}
                              </td>
                              <td style={{ fontWeight: 600, color: '#0f172a' }}>
                                {asset.name || '---'}
                              </td>
                              <td>{asset.departmentName || '---'}</td>
                              <td style={{ fontSize: '0.8rem', color: '#475569' }}>
                                {asset.locationPath || 'Chưa phân vị trí'}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {Math.max(1, Number(asset.quantity) || 1)} {asset.unit || ''}
                              </td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {formatVND(Number(asset.cost) || 0)}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={() => handleRestoreSingleAsset(entry, asset)}
                                  style={{
                                    padding: '4px 10px',
                                    fontSize: '0.76rem',
                                    color: '#047857',
                                    borderColor: '#a7f3d0',
                                    background: '#ecfdf5'
                                  }}
                                >
                                  <RotateCcw size={13} />
                                  Khôi phục
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
