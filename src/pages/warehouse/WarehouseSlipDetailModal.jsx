// src/pages/warehouse/WarehouseSlipDetailModal.jsx
import React, { useState } from 'react';
import { X, Printer, Ban, Edit3 } from 'lucide-react';
import { formatDate } from '../../utils/formatters';
import { printWarehouseSlip } from '../../utils/warehouseHelper';
import { showToast } from '../../utils/toastBus';

export default function WarehouseSlipDetailModal({
  slip,
  onClose,
  onCancelSlip,
  onEditSlip,
  canCancel = false,
  canEdit = false
}) {
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  if (!slip) return null;

  const isOut = slip.type === 'OUT';
  const isAdjust = slip.type === 'ADJUST';
  const title = isOut
    ? 'Chi tiết Phiếu Xuất Kho'
    : isAdjust
      ? 'Chi tiết Phiếu Điều Chỉnh Kiểm Kê'
      : 'Chi tiết Phiếu Nhập Kho';

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    setCancelling(true);
    try {
      await onCancelSlip(slip.id, cancelReason);
      setShowCancelForm(false);
      setCancelReason('');
      onClose();
    } catch (err) {
      showToast(err?.message || 'Không thể hủy phiếu.', 'error');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={onClose}>
      <div
        className="card"
        style={{
          maxWidth: 740,
          width: '100%',
          margin: 16,
          maxHeight: '90vh',
          overflowY: 'auto'
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>{title}</h3>
            <span className={`badge ${slip.status === 'Hoàn thành' ? 'badge-success' : 'badge-secondary'}`}>
              {slip.status}
            </span>
          </div>
          <button type="button" className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '8px 16px',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-light)',
          padding: 14,
          borderRadius: 'var(--radius-md)',
          fontSize: '0.86rem',
          marginBottom: 16
        }}>
          <div><strong>{isOut ? 'Mã xuất' : isAdjust ? 'Mã phiếu' : 'Mã nhập'}:</strong> {slip.slipCode}</div>
          <div><strong>{isOut ? 'Ngày xuất' : isAdjust ? 'Ngày kiểm kê' : 'Ngày nhập'}:</strong> {formatDate(slip.date)}</div>
          <div><strong>Người lập:</strong> {slip.createdBy || '---'}</div>
          {isOut ? (
            <>
              <div><strong>Người nhận:</strong> {slip.receiverName || '---'}</div>
              <div><strong>Đơn vị nhận:</strong> {slip.receiverUnit || '---'}</div>
              <div style={{ gridColumn: '1 / -1' }}><strong>Mục đích nhận:</strong> {slip.purpose || '---'}</div>
            </>
          ) : (
            slip.supplier && (
              <div style={{ gridColumn: '1 / -1' }}><strong>Nguồn nhập / NCC:</strong> {slip.supplier}</div>
            )
          )}
          {slip.note && (
            <div style={{ gridColumn: '1 / -1' }}><strong>Ghi chú:</strong> {slip.note}</div>
          )}
          {slip.updatedAt && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--info)' }}>
              <strong>Chỉnh sửa lần cuối:</strong> {slip.updatedBy || 'Thủ kho'} • {new Date(slip.updatedAt).toLocaleString('vi-VN')}
            </div>
          )}
          {slip.status === 'Đã hủy' && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--danger)' }}>
              <strong>Lý do hủy:</strong> {slip.cancelReason || '---'} ({slip.cancelledBy || ''})
            </div>
          )}
        </div>

        <div className="table-responsive" style={{ marginBottom: 16 }}>
          <table className="table">
            <thead>
              <tr>
                <th>STT</th>
                <th>Mã VT</th>
                <th>Tên vật tư</th>
                <th>ĐVT</th>
                <th style={{ textAlign: 'right' }}>Số lượng</th>
                <th style={{ textAlign: 'right' }}>Tồn trước → sau</th>
                <th style={{ textAlign: 'right' }}>Đơn giá</th>
              </tr>
            </thead>
            <tbody>
              {(slip.items || []).map((line, idx) => (
                <tr key={`${line.itemId}-${idx}`}>
                  <td>{idx + 1}</td>
                  <td style={{ fontWeight: 600 }}>{line.itemCode}</td>
                  <td style={{ fontWeight: 600 }}>{line.itemName}</td>
                  <td>{line.unit}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>
                    {isAdjust
                      ? (line.delta > 0 ? `+${line.delta}` : line.delta)
                      : line.quantity}
                  </td>
                  <td style={{ textAlign: 'right', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {line.stockBefore ?? '-'} → <strong>{line.stockAfter ?? '-'}</strong>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {Number(line.unitPrice) > 0 ? `${Number(line.unitPrice).toLocaleString('vi-VN')} ₫` : '---'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {showCancelForm && (
          <form onSubmit={handleConfirmCancel} style={{
            background: 'var(--danger-bg)',
            border: '1px solid #f5c2c2',
            padding: 14,
            borderRadius: 'var(--radius-md)',
            marginBottom: 14
          }}>
            <label className="form-label" style={{ color: 'var(--danger)' }}>
              Nhập lý do hủy phiếu {slip.slipCode} (*):
            </label>
            <input
              type="text"
              className="form-input"
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              placeholder="VD: Nhập nhầm số lượng, người nhận đổi vật tư..."
              required
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCancelForm(false)}>
                Đóng
              </button>
              <button type="submit" className="btn btn-danger btn-sm" disabled={cancelling}>
                {cancelling ? 'Đang hủy...' : 'Xác nhận hủy & hoàn tồn'}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canEdit && slip.status === 'Hoàn thành' && (slip.type === 'IN' || slip.type === 'OUT') && onEditSlip && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onEditSlip(slip)}
              >
                <Edit3 size={14} />
                Chỉnh sửa phiếu
              </button>
            )}
            {canCancel && slip.status === 'Hoàn thành' && !showCancelForm && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setShowCancelForm(true)}
              >
                <Ban size={14} />
                Hủy phiếu
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => printWarehouseSlip(slip)}
            >
              <Printer size={15} />
              In / Xuất PDF
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
