// src/pages/warehouse/FireRechargeModal.jsx
import React, { useState, useEffect } from 'react';
import { X, Save, Calendar, CalendarClock, StickyNote, RefreshCw } from 'lucide-react';
import { useWarehouseFire } from '../../context/WarehouseFireContext';
import { getTodayDateISO } from '../../utils/warehouseHelper';
import { showToast } from '../../utils/toastBus';

export default function FireRechargeModal({ isOpen, onClose, target = null }) {
  const { rechargeExtinguisher, rechargeByZone } = useWarehouseFire();

  const [rechargeDate, setRechargeDate] = useState(getTodayDateISO());
  const [nextRechargeDate, setNextRechargeDate] = useState('');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRechargeDate(getTodayDateISO());
      setNextRechargeDate('');
      setNote('');
    }
  }, [isOpen, target]);

  if (!isOpen || !target) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    if (!rechargeDate) {
      showToast('Vui lòng chọn ngày nạp thực tế!', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        rechargeDate,
        nextRechargeDate: nextRechargeDate || null,
        note
      };

      if (target.type === 'single') {
        await rechargeExtinguisher(target.id, payload);
        showToast('Đã ghi nhận nạp bình thành công!', 'success');
      } else if (target.type === 'zone') {
        const count = await rechargeByZone(target.id, payload);
        showToast(`Đã nạp ${count} mục bình trong ${target.name} thành công!`, 'success');
      }
      onClose();
    } catch (err) {
      showToast(err?.message || 'Lỗi khi ghi nhận nạp bình!', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: 480 }}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <RefreshCw size={19} color="var(--success)" />
            <span>{target.type === 'zone' ? 'Nạp hàng loạt theo Khu' : 'Ghi nhận nạp bình'}</span>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: '10px 14px',
                background: 'var(--info-bg)',
                color: 'var(--info)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.86rem',
                border: '1px solid rgba(40, 86, 122, 0.16)'
              }}
            >
              Mục tiêu: <strong>{target.name}</strong>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Calendar size={13} /> Ngày nạp thực tế (*)
              </label>
              <input
                type="date"
                className="form-input"
                value={rechargeDate}
                onChange={e => setRechargeDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CalendarClock size={13} /> Hạn nạp tiếp theo (Tùy chọn)
              </label>
              <input
                type="date"
                className="form-input"
                value={nextRechargeDate}
                onChange={e => setNextRechargeDate(e.target.value)}
              />
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4, fontStyle: 'italic' }}>
                * Bỏ trống hệ thống sẽ tự cộng thêm 6 tháng kể từ ngày nạp thực tế.
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <StickyNote size={13} /> Ghi chú
              </label>
              <input
                type="text"
                className="form-input"
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="VD: Nạp định kỳ, thay van..."
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Hủy bỏ
            </button>
            <button type="submit" className="btn btn-success" disabled={isSaving}>
              <Save size={16} />
              {isSaving ? 'Đang lưu...' : 'Xác nhận nạp'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
