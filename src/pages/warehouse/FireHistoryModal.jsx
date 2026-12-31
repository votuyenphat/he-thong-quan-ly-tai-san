// src/pages/warehouse/FireHistoryModal.jsx
import React, { useMemo } from 'react';
import { X, RefreshCw, CalendarClock, Target, StickyNote } from 'lucide-react';
import { useWarehouseFire } from '../../context/WarehouseFireContext';

export default function FireHistoryModal({ isOpen, onClose, extinguisherId, locationName }) {
  const { getHistoryByExtinguisher } = useWarehouseFire();

  const history = useMemo(() => {
    if (!isOpen || !extinguisherId) return [];
    return getHistoryByExtinguisher(extinguisherId);
  }, [isOpen, extinguisherId, getHistoryByExtinguisher]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={onClose}>
      <div
        className="modal-content modal-lg"
        style={{ maxWidth: 680 }}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <RefreshCw size={20} color="var(--success)" />
            <div>
              <div className="modal-title">Lịch sử nạp bình PCCC</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                Vị trí: <strong style={{ color: 'var(--muji-crimson)' }}>{locationName}</strong>
              </div>
            </div>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
          {history.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '36px 16px',
                color: 'var(--text-muted)',
                fontStyle: 'italic',
                background: 'var(--bg-elevated)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-light)'
              }}
            >
              Chưa có ghi nhận lịch sử nạp bình nào cho vị trí này.
            </div>
          ) : (
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 64, textAlign: 'center' }}>STT</th>
                    <th>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <CalendarClock size={13} /> Ngày thực hiện
                      </span>
                    </th>
                    <th>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Target size={13} /> Hạn nạp tới
                      </span>
                    </th>
                    <th>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <StickyNote size={13} /> Ghi chú
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item, idx) => (
                    <tr key={item.id}>
                      <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{idx + 1}</td>
                      <td style={{ fontWeight: 600 }}>{item.rechargeDate || '---'}</td>
                      <td style={{ fontWeight: 700, color: 'var(--success)' }}>
                        {item.nextRechargeDate || '---'}
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        {item.note || 'Nạp định kỳ'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Đóng cửa sổ
          </button>
        </div>
      </div>
    </div>
  );
}
