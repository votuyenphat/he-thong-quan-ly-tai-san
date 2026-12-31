// src/pages/warehouse/WarehouseFirePage.jsx
import React, { useState, useMemo } from 'react';
import {
  Flame,
  ShieldCheck,
  AlertTriangle,
  Timer,
  Plus,
  Search,
  RefreshCw,
  History,
  Trash2,
  Edit3,
  Map,
  MapPin,
  BarChart3,
  Filter,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers
} from 'lucide-react';
import { useWarehouseFire } from '../../context/WarehouseFireContext';
import { useAuth } from '../../context/AuthContext';
import { getTodayDateISO } from '../../utils/warehouseHelper';
import { exportToExcel } from '../../utils/exportExcel';
import { showToast } from '../../utils/toastBus';

import FireCreateEditModal from './FireCreateEditModal';
import FireHistoryModal from './FireHistoryModal';
import FireRechargeModal from './FireRechargeModal';
import FireZoneLocationModal from './FireZoneLocationModal';
import FireAdvancedStatsModal from './FireAdvancedStatsModal';

const statusMap = {
  OK: {
    label: 'AN TOÀN',
    badgeClass: 'badge badge-success',
    icon: ShieldCheck
  },
  WARNING: {
    label: 'SẮP ĐẾN HẠN',
    badgeClass: 'badge badge-warning',
    icon: Timer
  },
  EXPIRED: {
    label: 'QUÁ HẠN NẠP',
    badgeClass: 'badge badge-danger',
    icon: AlertTriangle
  }
};

export default function WarehouseFirePage() {
  const {
    zones,
    extinguishers,
    stats,
    isSyncing,
    deleteExtinguisher
  } = useWarehouseFire();
  const { permissions } = useAuth();

  const canManageFire = Boolean(
    permissions?.isSuperAdmin ||
    permissions?.canManageWarehouseItems ||
    permissions?.canInboundWarehouse
  );

  // Tìm kiếm & Bộ lọc
  const [searchTerm, setSearchTerm] = useState('');
  const [filterZone, setFilterZone] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterWeight, setFilterWeight] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Phân trang
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);

  // Modals
  const [isCreateEditOpen, setIsCreateEditOpen] = useState(false);
  const [selectedExtinguisher, setSelectedExtinguisher] = useState(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState({ id: null, location: '' });
  const [isRechargeOpen, setIsRechargeOpen] = useState(false);
  const [rechargeTarget, setRechargeTarget] = useState(null);
  const [selectedZoneForRecharge, setSelectedZoneForRecharge] = useState('');
  const [isZoneManagerOpen, setIsZoneManagerOpen] = useState(false);
  const [isAdvancedStatsOpen, setIsAdvancedStatsOpen] = useState(false);

  const typeOptions = useMemo(() => {
    const set = new Set(['Bột', 'CO2']);
    for (const fe of extinguishers || []) {
      if (fe.type) set.add(fe.type.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [extinguishers]);

  const quantityStats = useMemo(() => {
    let okQty = 0;
    let warnQty = 0;
    let expQty = 0;
    for (const fe of extinguishers || []) {
      const q = Number(fe.quantity) || 0;
      if (fe.status === 'EXPIRED') expQty += q;
      else if (fe.status === 'WARNING') warnQty += q;
      else okQty += q;
    }
    return { okQty, warnQty, expQty, totalQty: okQty + warnQty + expQty };
  }, [extinguishers]);

  const filteredData = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    const weightFilter = filterWeight.trim().toLowerCase();

    return (extinguishers || []).filter(item => {
      if (kw) {
        const matchKw =
          String(item.type || '').toLowerCase().includes(kw) ||
          String(item.locationName || '').toLowerCase().includes(kw) ||
          String(item.zoneName || '').toLowerCase().includes(kw) ||
          String(item.note || '').toLowerCase().includes(kw);
        if (!matchKw) return false;
      }
      if (filterZone && String(item.zoneId) !== String(filterZone)) return false;
      if (filterType && !String(item.type || '').toLowerCase().includes(filterType.toLowerCase())) return false;
      if (filterStatus && item.status !== filterStatus) return false;
      if (weightFilter && String(item.weight || '').trim().toLowerCase() !== weightFilter) return false;
      return true;
    });
  }, [extinguishers, searchTerm, filterZone, filterType, filterStatus, filterWeight]);

  const totalElements = filteredData.length;
  const totalPages = Math.max(1, Math.ceil(totalElements / size));
  const safePage = Math.min(page, totalPages - 1);

  const pagedData = useMemo(() => {
    const start = safePage * size;
    return filteredData.slice(start, start + size);
  }, [filteredData, safePage, size]);

  const handleDelete = async (item) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa bình PCCC tại "${item.zoneName} - ${item.locationName}"?`)) {
      return;
    }
    try {
      await deleteExtinguisher(item.id);
      showToast('Đã xóa bình PCCC thành công!', 'info');
    } catch (err) {
      showToast(err?.message || 'Lỗi khi xóa dữ liệu', 'error');
    }
  };

  const handleBulkRecharge = () => {
    if (!selectedZoneForRecharge) {
      showToast('Vui lòng chọn Khu vực để nạp hàng loạt!', 'error');
      return;
    }
    const zone = zones.find(z => String(z.id) === String(selectedZoneForRecharge));
    if (!zone) return;
    setRechargeTarget({
      type: 'zone',
      id: zone.id,
      name: `Toàn bộ Khu: ${zone.name}`
    });
    setIsRechargeOpen(true);
  };

  const handleExportExcel = () => {
    if (filteredData.length === 0) {
      showToast('Không có dữ liệu PCCC để xuất Excel.', 'warning');
      return;
    }
    const rows = filteredData.map((item, idx) => ({
      'STT': idx + 1,
      'Khu vực': item.zoneName,
      'Vị trí': item.locationName,
      'Loại bình': item.type,
      'Trọng lượng': item.weight || '',
      'Số lượng': Number(item.quantity) || 0,
      'ĐVT': item.unit || 'Bình',
      'Ngày nạp gần nhất': item.lastRechargeDate || '',
      'Hạn nạp tiếp theo': item.nextRechargeDate || '',
      'Trạng thái': (statusMap[item.status] || statusMap.OK).label,
      'Ghi chú': item.note || ''
    }));
    exportToExcel(rows, `Danh_Sach_PCCC_${getTodayDateISO()}.xlsx`, 'PCCC');
  };

  const hasActiveFilters = Boolean(searchTerm || filterZone || filterType || filterWeight || filterStatus);

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Flame size={25} color="var(--muji-crimson)" />
            Quản Lý Phòng Cháy Chữa Cháy (PCCC)
          </h2>
          <p className="page-subtitle">
            Theo dõi bình chữa cháy theo khu vực, hạn nạp định kỳ và lịch sử bảo dưỡng ({quantityStats.totalQty} bình tại {extinguishers.length} điểm)
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={handleExportExcel}>
            <Download size={16} /> Xuất Excel
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setIsAdvancedStatsOpen(true)}>
            <BarChart3 size={16} /> Xem báo cáo
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setIsZoneManagerOpen(true)}>
            <Map size={16} /> Quản lý khu
          </button>
          {canManageFire && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setSelectedExtinguisher(null);
                setIsCreateEditOpen(true);
              }}
            >
              <Plus size={16} /> Thêm bình
            </button>
          )}
        </div>
      </div>

      {/* 3 Thẻ thống kê trạng thái */}
      <div
        className="dashboard-grid-kpi"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 16,
          marginBottom: 20
        }}
      >
        <div
          className="card kpi-card"
          style={{
            padding: 18,
            cursor: 'pointer',
            borderColor: filterStatus === 'OK' ? 'var(--success)' : undefined
          }}
          onClick={() => {
            setFilterStatus(prev => (prev === 'OK' ? '' : 'OK'));
            setPage(0);
          }}
          title="Nhấn để lọc Bình An Toàn"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              Bình An Toàn
            </span>
            <span style={{ background: 'var(--success-bg)', color: 'var(--success)', padding: 8, borderRadius: 10 }}>
              <ShieldCheck size={20} />
            </span>
          </div>
          <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--success)', marginTop: 8 }}>
            {stats.ok}
          </div>
          <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Tổng số lượng: <strong>{quantityStats.okQty}</strong> bình
          </div>
        </div>

        <div
          className="card kpi-card"
          style={{
            padding: 18,
            cursor: 'pointer',
            borderColor: filterStatus === 'WARNING' ? 'var(--warning)' : undefined
          }}
          onClick={() => {
            setFilterStatus(prev => (prev === 'WARNING' ? '' : 'WARNING'));
            setPage(0);
          }}
          title="Nhấn để lọc Bình Sắp Đến Hạn"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              Sắp đến hạn
            </span>
            <span style={{ background: 'var(--warning-bg)', color: 'var(--warning)', padding: 8, borderRadius: 10 }}>
              <Timer size={20} />
            </span>
          </div>
          <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--warning)', marginTop: 8 }}>
            {stats.warning}
          </div>
          <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Tổng số lượng: <strong>{quantityStats.warnQty}</strong> bình
          </div>
        </div>

        <div
          className="card kpi-card"
          style={{
            padding: 18,
            cursor: 'pointer',
            borderColor: filterStatus === 'EXPIRED' ? 'var(--danger)' : undefined
          }}
          onClick={() => {
            setFilterStatus(prev => (prev === 'EXPIRED' ? '' : 'EXPIRED'));
            setPage(0);
          }}
          title="Nhấn để lọc Bình Quá Hạn Nạp"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              Quá hạn nạp
            </span>
            <span style={{ background: 'var(--danger-bg)', color: 'var(--danger)', padding: 8, borderRadius: 10 }}>
              <AlertTriangle size={20} />
            </span>
          </div>
          <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--danger)', marginTop: 8 }}>
            {stats.expired}
          </div>
          <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Tổng số lượng: <strong>{quantityStats.expQty}</strong> bình
          </div>
        </div>
      </div>

      {/* Thanh công cụ tìm kiếm, nạp cả khu và bộ lọc */}
      <div className="card" style={{ padding: 16, marginBottom: 20 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
            <Search
              size={16}
              color="var(--text-light)"
              style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 36 }}
              placeholder="Tìm theo vị trí, tên khu, loại bình..."
              value={searchTerm}
              onChange={e => {
                setSearchTerm(e.target.value);
                setPage(0);
              }}
            />
          </div>

          {canManageFire && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-light)',
                borderRadius: 'var(--radius-md)',
                padding: '4px 6px'
              }}
            >
              <select
                className="form-select"
                style={{ border: 'none', background: 'transparent', minWidth: 190, padding: '6px 8px' }}
                value={selectedZoneForRecharge}
                onChange={e => setSelectedZoneForRecharge(e.target.value)}
              >
                <option value="">-- Chọn Khu để nạp --</option>
                {zones.map(z => (
                  <option key={z.id} value={String(z.id)}>
                    {z.name}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-success btn-sm" onClick={handleBulkRecharge}>
                <Layers size={14} /> Nạp cả khu
              </button>
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 10,
            marginTop: 14,
            paddingTop: 14,
            borderTop: '1px solid var(--border-subtle)'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>
            <Filter size={14} /> LỌC THEO:
          </span>

          <select
            className="form-select"
            style={{ width: 'auto', minWidth: 180 }}
            value={filterZone}
            onChange={e => {
              setFilterZone(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Tất cả Khu vực</option>
            {zones.map(z => (
              <option key={z.id} value={String(z.id)}>
                {z.name}
              </option>
            ))}
          </select>

          <select
            className="form-select"
            style={{ width: 'auto', minWidth: 150 }}
            value={filterType}
            onChange={e => {
              setFilterType(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Tất cả Loại bình</option>
            {typeOptions.map(t => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            className="form-select"
            style={{ width: 'auto', minWidth: 165 }}
            value={filterStatus}
            onChange={e => {
              setFilterStatus(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Tất cả Trạng thái</option>
            <option value="OK">An toàn</option>
            <option value="WARNING">Sắp đến hạn</option>
            <option value="EXPIRED">Quá hạn nạp</option>
          </select>

          <input
            type="text"
            className="form-input"
            style={{ width: 175 }}
            placeholder="Trọng lượng (VD: 4, 8)..."
            value={filterWeight}
            onChange={e => {
              setFilterWeight(e.target.value);
              setPage(0);
            }}
          />

          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ color: 'var(--danger)' }}
              onClick={() => {
                setSearchTerm('');
                setFilterZone('');
                setFilterType('');
                setFilterWeight('');
                setFilterStatus('');
                setPage(0);
              }}
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {/* Bảng dữ liệu chính */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-container" style={{ border: 'none', borderRadius: 0 }}>
          {isSyncing && extinguishers.length === 0 ? (
            <div style={{ padding: '48px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Đang tải dữ liệu PCCC...
            </div>
          ) : (
            <table className="table" style={{ minWidth: 960 }}>
              <thead>
                <tr>
                  <th>Khu vực / Vị trí</th>
                  <th>Loại &amp; Trọng lượng</th>
                  <th style={{ textAlign: 'center' }}>Số lượng</th>
                  <th>Ngày nạp gần nhất</th>
                  <th>Hạn nạp tiếp theo</th>
                  <th>Trạng thái</th>
                  <th>Ghi chú</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {pagedData.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      Không tìm thấy dữ liệu phù hợp với bộ lọc.
                    </td>
                  </tr>
                ) : (
                  pagedData.map(item => {
                    const st = statusMap[item.status] || statusMap.OK;
                    const StatusIcon = st.icon;
                    return (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{item.zoneName}</div>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                            <MapPin size={12} /> {item.locationName}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{item.type}</div>
                          {item.weight && (
                            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                              {item.weight}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 800, fontSize: '0.96rem' }}>
                          {item.quantity}{' '}
                          <span style={{ fontSize: '0.74rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                            {item.unit || 'Bình'}
                          </span>
                        </td>
                        <td style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                          {item.lastRechargeDate || '---'}
                        </td>
                        <td
                          style={{
                            fontWeight: 700,
                            fontSize: '0.84rem',
                            color: item.status === 'EXPIRED' ? 'var(--danger)' : 'var(--text-main)'
                          }}
                        >
                          {item.nextRechargeDate || '---'}
                        </td>
                        <td>
                          <span className={st.badgeClass} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <StatusIcon size={12} />
                            {st.label}
                          </span>
                        </td>
                        <td
                          style={{
                            color: 'var(--text-muted)',
                            fontSize: '0.8rem',
                            fontStyle: 'italic',
                            maxWidth: 180,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                          title={item.note || ''}
                        >
                          {item.note || '-'}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: 4 }}>
                            {canManageFire && (
                              <button
                                type="button"
                                className="btn-icon"
                                title="Nạp bình"
                                onClick={() => {
                                  setRechargeTarget({
                                    type: 'single',
                                    id: item.id,
                                    name: `${item.type} (${item.zoneName} - ${item.locationName})`
                                  });
                                  setIsRechargeOpen(true);
                                }}
                              >
                                <RefreshCw size={16} color="var(--success)" />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-icon"
                              title="Lịch sử nạp"
                              onClick={() => {
                                setHistoryTarget({
                                  id: item.id,
                                  location: `${item.zoneName} - ${item.locationName}`
                                });
                                setIsHistoryOpen(true);
                              }}
                            >
                              <History size={16} color="var(--info)" />
                            </button>
                            {canManageFire && (
                              <>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  title="Sửa thông tin"
                                  onClick={() => {
                                    setSelectedExtinguisher(item);
                                    setIsCreateEditOpen(true);
                                  }}
                                >
                                  <Edit3 size={16} color="var(--muji-cedar)" />
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  title="Xóa bình"
                                  onClick={() => handleDelete(item)}
                                >
                                  <Trash2 size={16} color="var(--danger)" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Phân trang */}
        {totalElements > 0 && (
          <div
            style={{
              padding: '12px 18px',
              borderTop: '1px solid var(--border-light)',
              background: 'var(--bg-elevated)',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              fontSize: '0.84rem'
            }}
          >
            <span style={{ color: 'var(--text-muted)' }}>
              Hiển thị <strong>{pagedData.length}</strong> trong tổng số <strong>{totalElements}</strong> bản ghi
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ color: 'var(--text-muted)' }}>Số dòng/trang:</span>
              <select
                className="form-select"
                style={{ width: 'auto', padding: '4px 10px', marginRight: 8 }}
                value={size}
                onChange={e => {
                  setSize(Number(e.target.value));
                  setPage(0);
                }}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={safePage === 0}
                onClick={() => setPage(p => Math.max(0, p - 1))}
                aria-label="Trang trước"
              >
                <ChevronLeft size={16} />
              </button>
              <span style={{ fontWeight: 700, padding: '0 8px' }}>
                Trang {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                aria-label="Trang sau"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      <FireCreateEditModal
        isOpen={isCreateEditOpen}
        onClose={() => setIsCreateEditOpen(false)}
        editData={selectedExtinguisher}
      />
      <FireHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        extinguisherId={historyTarget.id}
        locationName={historyTarget.location}
      />
      <FireRechargeModal
        isOpen={isRechargeOpen}
        onClose={() => setIsRechargeOpen(false)}
        target={rechargeTarget}
      />
      <FireZoneLocationModal
        isOpen={isZoneManagerOpen}
        onClose={() => setIsZoneManagerOpen(false)}
        canEdit={canManageFire}
      />
      <FireAdvancedStatsModal
        isOpen={isAdvancedStatsOpen}
        onClose={() => setIsAdvancedStatsOpen(false)}
      />
    </div>
  );
}
