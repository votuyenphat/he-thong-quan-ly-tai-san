// src/pages/warehouse/WarehouseOverview.jsx
import React, { useMemo } from 'react';
import {
  Warehouse,
  Package,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Plus,
  FileBarChart2,
  History
} from 'lucide-react';
import { useWarehouse } from '../../context/WarehouseContext';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../utils/formatters';
import { DEFAULT_LOW_STOCK_THRESHOLD } from '../../utils/warehouseHelper';

export default function WarehouseOverview({ setActiveTab, onPrefillInboundItems }) {
  const { items, slips, logs, alertItems, isSyncing } = useWarehouse();
  const { permissions } = useAuth();

  const stats = useMemo(() => {
    const activeItems = items.filter(it => it.isActive !== false);
    const totalQuantity = activeItems.reduce((sum, it) => sum + (Number(it.currentStock) || 0), 0);
    const totalValue = activeItems.reduce(
      (sum, it) => sum + ((Number(it.currentStock) || 0) * (Number(it.unitPrice) || 0)),
      0
    );

    const nowMonth = new Date().toISOString().slice(0, 7); // YYYY-MM
    let monthInSlips = 0;
    let monthOutSlips = 0;
    for (const s of slips) {
      if (s.status !== 'Hoàn thành') continue;
      if (String(s.date || '').startsWith(nowMonth)) {
        if (s.type === 'IN') monthInSlips += 1;
        else if (s.type === 'OUT') monthOutSlips += 1;
      }
    }

    const outOfStockCount = alertItems.filter(a => a.alertStatus === 'OUT_OF_STOCK').length;
    const lowStockCount = alertItems.filter(a => a.alertStatus === 'LOW_STOCK').length;

    return {
      totalItems: activeItems.length,
      totalQuantity,
      totalValue,
      monthInSlips,
      monthOutSlips,
      outOfStockCount,
      lowStockCount
    };
  }, [items, slips, alertItems]);

  const recentSlips = useMemo(() => slips.slice(0, 8), [slips]);

  const handleQuickRestock = () => {
    if (onPrefillInboundItems) {
      onPrefillInboundItems(alertItems.map(it => it.id));
    }
    setActiveTab('wh-inbound');
  };

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Warehouse size={25} color="var(--muji-crimson)" />
            Tổng Quan &amp; Cảnh Báo Kho Vật Tư
          </h2>
          <p className="page-subtitle">
            Kho vật tư điện, nước, dụng cụ vệ sinh — quản lý độc lập hoàn toàn với tài sản phòng/khoa
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {permissions.canInboundWarehouse && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setActiveTab('wh-inbound')}
            >
              <ArrowDownCircle size={16} />
              Lập Phiếu Nhập kho
            </button>
          )}
          {permissions.canOutboundWarehouse && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setActiveTab('wh-outbound')}
            >
              <ArrowUpCircle size={16} />
              Lập Phiếu Xuất kho
            </button>
          )}
          {permissions.canReportWarehouse && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setActiveTab('wh-reports')}
            >
              <FileBarChart2 size={16} />
              Báo cáo NXT
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div
        className="dashboard-grid-kpi"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 16,
          marginBottom: 24
        }}
      >
        <div className="card kpi-card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Danh mục Vật tư
            </span>
            <span className="kpi-icon-badge" style={{ background: 'var(--info-bg)', color: 'var(--info)', padding: 8, borderRadius: 10 }}>
              <Package size={18} />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: 10 }}>
            {stats.totalItems}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Tổng SL đang tồn: <strong>{stats.totalQuantity.toLocaleString('vi-VN')}</strong>
            {stats.totalValue > 0 && ` • ~${stats.totalValue.toLocaleString('vi-VN')} ₫`}
          </div>
        </div>

        <div className="card kpi-card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Cảnh báo Sắp hết / Hết
            </span>
            <span className="kpi-icon-badge" style={{
              background: alertItems.length > 0 ? 'var(--danger-bg)' : 'var(--success-bg)',
              color: alertItems.length > 0 ? 'var(--danger)' : 'var(--success)',
              padding: 8,
              borderRadius: 10
            }}>
              <AlertTriangle size={18} />
            </span>
          </div>
          <div
            className="kpi-value-number"
            style={{
              fontSize: '1.75rem',
              fontWeight: 800,
              marginTop: 10,
              color: alertItems.length > 0 ? 'var(--danger)' : 'var(--success)'
            }}
          >
            {alertItems.length}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Hết hàng: <strong>{stats.outOfStockCount}</strong> • Sắp hết (&lt; {DEFAULT_LOW_STOCK_THRESHOLD}): <strong>{stats.lowStockCount}</strong>
          </div>
        </div>

        <div className="card kpi-card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Phiếu Nhập (Tháng này)
            </span>
            <span className="kpi-icon-badge" style={{ background: 'var(--success-bg)', color: 'var(--success)', padding: 8, borderRadius: 10 }}>
              <ArrowDownCircle size={18} />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: 10 }}>
            {stats.monthInSlips}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Tổng phiếu nhập đã lập: <strong>{slips.filter(s => s.type === 'IN').length}</strong>
          </div>
        </div>

        <div className="card kpi-card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Phiếu Xuất (Tháng này)
            </span>
            <span className="kpi-icon-badge" style={{ background: 'var(--warning-bg)', color: 'var(--warning)', padding: 8, borderRadius: 10 }}>
              <ArrowUpCircle size={18} />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: 10 }}>
            {stats.monthOutSlips}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
            Tổng phiếu xuất đã lập: <strong>{slips.filter(s => s.type === 'OUT').length}</strong>
          </div>
        </div>
      </div>

      {/* Empty State when warehouse has zero items */}
      {!isSyncing && items.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '44px 24px', marginBottom: 24 }}>
          <Package size={42} color="var(--muji-cedar)" style={{ marginBottom: 12 }} />
          <h3 style={{ margin: '0 0 8px', fontSize: '1.12rem', fontWeight: 700 }}>
            Kho vật tư hiện chưa có mặt hàng nào
          </h3>
          <p style={{ margin: '0 auto 18px', maxWidth: 520, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Hệ thống khởi tạo sạch không có dữ liệu mẫu. Bạn có thể thêm từng vật tư hoặc nhập hàng loạt từ file Excel để bắt đầu quản lý nhập – xuất – tồn.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={() => setActiveTab('wh-items')}>
              <Plus size={16} />
              Tạo danh mục vật tư đầu tiên
            </button>
            {permissions.canInboundWarehouse && (
              <button type="button" className="btn btn-secondary" onClick={() => setActiveTab('wh-inbound')}>
                <ArrowDownCircle size={16} />
                Đi tới Phiếu Nhập kho
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 20 }}>
          {/* Panel Cảnh báo sắp hết hàng */}
          <div className="card" style={{ padding: 20 }}>
            <div className="card-title" style={{ marginBottom: 4 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={18} color={alertItems.length > 0 ? 'var(--danger)' : 'var(--success)'} />
                Cảnh báo Vật tư sắp hết / Hết hàng ({alertItems.length})
              </span>
              {alertItems.length > 0 && permissions.canInboundWarehouse && (
                <button type="button" className="btn btn-primary btn-sm" onClick={handleQuickRestock}>
                  <ArrowDownCircle size={14} />
                  Nhập bù hàng
                </button>
              )}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 12 }}>
              Tự động cảnh báo vật tư có số lượng tồn dưới {DEFAULT_LOW_STOCK_THRESHOLD} hoặc ≤ định mức tối thiểu
            </div>

            {alertItems.length === 0 ? (
              <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                Tất cả vật tư hiện đang ở mức tồn kho an toàn (≥ {DEFAULT_LOW_STOCK_THRESHOLD}).
              </div>
            ) : (
              <div className="table-responsive" style={{ maxHeight: 380, overflowY: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Vật tư</th>
                      <th>Nhóm</th>
                      <th style={{ textAlign: 'right' }}>Tồn / Ngưỡng</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alertItems.map(item => (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{item.name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{item.code}</div>
                        </td>
                        <td>{item.category}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <strong style={{ color: item.alertStatus === 'OUT_OF_STOCK' ? 'var(--danger)' : 'var(--warning)' }}>
                            {item.currentStock}
                          </strong>
                          {' / '}
                          {Number(item.minStock) > 0 ? item.minStock : `< ${DEFAULT_LOW_STOCK_THRESHOLD}`} {item.unit}
                        </td>
                        <td>
                          {item.alertStatus === 'OUT_OF_STOCK' ? (
                            <span className="badge badge-danger">Hết hàng</span>
                          ) : (
                            <span className="badge badge-warning">Sắp hết</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Panel Phiếu nhập/xuất gần đây */}
          <div className="card" style={{ padding: 20 }}>
            <div className="card-title" style={{ marginBottom: 12 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <History size={18} color="var(--muji-cedar)" />
                Phiếu Nhập / Xuất gần nhất
              </span>
            </div>

            {recentSlips.length === 0 ? (
              <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                Chưa có phiếu nhập hoặc xuất kho nào.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Mã phiếu</th>
                      <th>Ngày</th>
                      <th>Chi tiết</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentSlips.map(slip => (
                      <tr key={slip.id}>
                        <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          <span className={`badge ${
                            slip.type === 'IN' ? 'badge-success' : slip.type === 'OUT' ? 'badge-warning' : 'badge-info'
                          }`}>
                            {slip.slipCode}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDate(slip.date)}</td>
                        <td>
                          <div style={{ fontSize: '0.82rem' }}>
                            {(slip.items || []).length} mặt hàng
                            {slip.type === 'OUT' && slip.receiverUnit ? ` → ${slip.receiverUnit}` : ''}
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${slip.status === 'Hoàn thành' ? 'badge-success' : 'badge-secondary'}`}>
                            {slip.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Nhật ký gần nhất */}
      {logs.length > 0 && (
        <div className="card" style={{ padding: 20, marginTop: 20 }}>
          <div className="card-title" style={{ marginBottom: 12 }}>
            <span>Nhật ký thao tác Kho gần đây</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {logs.slice(0, 6).map(l => (
              <div
                key={l.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-elevated)',
                  fontSize: '0.82rem',
                  flexWrap: 'wrap'
                }}
              >
                <div>
                  <strong style={{ color: 'var(--muji-crimson)', marginRight: 8 }}>{l.targetCode}</strong>
                  <span>{l.details}</span>
                </div>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                  {l.actorName} • {new Date(l.timestamp).toLocaleString('vi-VN')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
