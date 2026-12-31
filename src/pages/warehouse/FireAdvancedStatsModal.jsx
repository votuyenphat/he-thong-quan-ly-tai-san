// src/pages/warehouse/FireAdvancedStatsModal.jsx
import React from 'react';
import { X, BarChart3, CalendarClock, ShieldAlert, Download } from 'lucide-react';
import { useWarehouseFire } from '../../context/WarehouseFireContext';
import { getTodayDateISO } from '../../utils/warehouseHelper';
import { exportToExcel } from '../../utils/exportExcel';

export default function FireAdvancedStatsModal({ isOpen, onClose }) {
  const { advancedStats } = useWarehouseFire();

  if (!isOpen) return null;

  const today = getTodayDateISO();

  const handleExportReport = () => {
    if (!advancedStats.length) return;
    const rows = advancedStats.map((item, idx) => ({
      'STT': idx + 1,
      'Khu vực': item.zoneName,
      'Loại bình': item.type,
      'Tổng số lượng': item.totalQuantity,
      'Ngày nạp gần nhất': item.maxLastRechargeDate || '',
      'Hạn nạp tới (Sớm nhất)': item.minNextRechargeDate || '',
      'Tình trạng': item.minNextRechargeDate && item.minNextRechargeDate <= today ? 'Có bình quá hạn' : 'Còn hạn'
    }));
    exportToExcel(rows, `Bao_Cao_PCCC_Theo_Khu_${today}.xlsx`, 'ThongKePCCC');
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={onClose}>
      <div
        className="modal-content modal-lg"
        style={{ maxWidth: 840, maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BarChart3 size={20} color="var(--muji-crimson)" />
            <span>Thống kê chi tiết PCCC theo Khu vực</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {advancedStats.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportReport}>
                <Download size={14} /> Xuất Excel
              </button>
            )}
            <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', flex: 1 }}>
          {advancedStats.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '36px 16px',
                color: 'var(--text-muted)',
                fontStyle: 'italic',
                background: 'var(--bg-elevated)',
                borderRadius: 'var(--radius-md)'
              }}
            >
              Chưa có dữ liệu thống kê.
            </div>
          ) : (
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Khu vực</th>
                    <th>Loại bình</th>
                    <th style={{ textAlign: 'center' }}>Tổng số lượng</th>
                    <th>Ngày nạp gần nhất</th>
                    <th>Hạn nạp tới (Sớm nhất)</th>
                  </tr>
                </thead>
                <tbody>
                  {advancedStats.map((item, idx) => {
                    const isExpired = Boolean(item.minNextRechargeDate && item.minNextRechargeDate <= today);
                    return (
                      <tr key={`${item.zoneName}-${item.type}-${idx}`}>
                        <td style={{ fontWeight: 700 }}>{item.zoneName}</td>
                        <td style={{ fontWeight: 600, color: 'var(--info)' }}>{item.type}</td>
                        <td style={{ textAlign: 'center', fontWeight: 800, fontSize: '1rem' }}>
                          {item.totalQuantity}
                        </td>
                        <td style={{ color: 'var(--text-muted)' }}>
                          {item.maxLastRechargeDate || '---'}
                        </td>
                        <td>
                          {item.minNextRechargeDate ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                fontWeight: 700,
                                color: isExpired ? 'var(--danger)' : 'var(--success)'
                              }}
                            >
                              {isExpired ? <ShieldAlert size={14} /> : <CalendarClock size={14} />}
                              {item.minNextRechargeDate}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-light)' }}>---</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Đóng bảng thống kê
          </button>
        </div>
      </div>
    </div>
  );
}
