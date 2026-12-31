// src/pages/warehouse/WarehouseOutboundPage.jsx
import React, { useState, useMemo, useRef } from 'react';
import {
  ArrowUpCircle,
  Plus,
  Trash2,
  Search,
  Eye,
  Printer,
  Download,
  AlertTriangle,
  Edit3,
  X
} from 'lucide-react';
import { useWarehouse } from '../../context/WarehouseContext';
import { useAssets } from '../../context/AssetContext';
import { useAuth } from '../../context/AuthContext';
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  WAREHOUSE_PURPOSE_PRESETS,
  generateWarehouseSlipCode,
  getStockAlertStatus,
  getTodayDateISO,
  printWarehouseSlip
} from '../../utils/warehouseHelper';
import { formatDate } from '../../utils/formatters';
import { exportToExcel } from '../../utils/exportExcel';
import { showToast } from '../../utils/toastBus';
import WarehouseSlipDetailModal from './WarehouseSlipDetailModal';

function makeEmptyLine() {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemId: '',
    quantity: ''
  };
}

export default function WarehouseOutboundPage() {
  const { items, slips, outboundSuggestions, createOutboundSlip, updateOutboundSlip, cancelSlip } = useWarehouse();
  const { departments = [] } = useAssets();
  const { permissions } = useAuth();

  const canCreate = permissions.isSuperAdmin || permissions.canOutboundWarehouse;

  const [date, setDate] = useState(getTodayDateISO());
  const [receiverName, setReceiverName] = useState('');
  const [receiverUnit, setReceiverUnit] = useState('');
  const [purpose, setPurpose] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([makeEmptyLine()]);
  const [submitting, setSubmitting] = useState(false);
  const [editingSlip, setEditingSlip] = useState(null);
  const formRef = useRef(null);

  const [searchHistory, setSearchHistory] = useState('');
  const [selectedSlip, setSelectedSlip] = useState(null);

  const oldQtyByItemId = useMemo(() => {
    const map = new Map();
    for (const l of editingSlip?.items || []) {
      map.set(l.itemId, (map.get(l.itemId) || 0) + (Number(l.quantity) || 0));
    }
    return map;
  }, [editingSlip]);

  const availableItems = useMemo(() => {
    return items.filter(it => {
      const extra = oldQtyByItemId.get(it.id) || 0;
      const effectiveStock = (Number(it.currentStock) || 0) + extra;
      return (it.isActive !== false && effectiveStock > 0) || extra > 0;
    });
  }, [items, oldQtyByItemId]);

  const requestedByItemId = useMemo(() => {
    const map = new Map();
    for (const l of lines) {
      if (!l.itemId) continue;
      map.set(l.itemId, (map.get(l.itemId) || 0) + (Number(l.quantity) || 0));
    }
    return map;
  }, [lines]);

  const itemMap = useMemo(
    () => new Map(items.map(it => [it.id, it])),
    [items]
  );

  const unitOptions = useMemo(() => {
    const set = new Set([
      'Tổ Điện nước',
      'Tổ Vệ sinh',
      'Tổ Bảo vệ',
      'Bộ phận Bảo trì'
    ]);
    for (const d of departments) {
      if (d?.name) set.add(d.name);
    }
    for (const u of outboundSuggestions.units || []) {
      set.add(u);
    }
    return Array.from(set);
  }, [departments, outboundSuggestions.units]);

  const previewSlipCode = useMemo(
    () => generateWarehouseSlipCode('OUT', slips, date),
    [slips, date]
  );

  const outboundSlips = useMemo(() => {
    const q = searchHistory.trim().toLowerCase();
    return (slips || [])
      .filter(s => s.type === 'OUT')
      .filter(s => {
        if (!q) return true;
        const itemText = (s.items || []).map(l => `${l.itemCode} ${l.itemName}`).join(' ').toLowerCase();
        return (
          String(s.slipCode || '').toLowerCase().includes(q) ||
          String(s.receiverName || '').toLowerCase().includes(q) ||
          String(s.receiverUnit || '').toLowerCase().includes(q) ||
          String(s.purpose || '').toLowerCase().includes(q) ||
          String(s.note || '').toLowerCase().includes(q) ||
          itemText.includes(q)
        );
      });
  }, [slips, searchHistory]);

  const handleUpdateLine = (key, field, value) => {
    setLines(prev => prev.map(l => (l.key === key ? { ...l, [field]: value } : l)));
  };

  const handleAddLine = () => {
    setLines(prev => [...prev, makeEmptyLine()]);
  };

  const handleRemoveLine = (key) => {
    setLines(prev => (prev.length <= 1 ? prev : prev.filter(l => l.key !== key)));
  };

  const resetForm = () => {
    setEditingSlip(null);
    setLines([makeEmptyLine()]);
    setReceiverName('');
    setReceiverUnit('');
    setPurpose('');
    setNote('');
    setDate(getTodayDateISO());
  };

  const handleStartEdit = (slip) => {
    if (!slip || slip.status !== 'Hoàn thành') return;
    setSelectedSlip(null);
    setEditingSlip(slip);
    setDate(slip.date || getTodayDateISO());
    setReceiverName(slip.receiverName || '');
    setReceiverUnit(slip.receiverUnit || '');
    setPurpose(slip.purpose || '');
    setNote(slip.note || '');
    const mappedLines = (slip.items || []).map((l, idx) => ({
      key: `${slip.id}-${idx}-${Date.now()}`,
      itemId: l.itemId || '',
      quantity: l.quantity !== undefined && l.quantity !== null ? String(l.quantity) : ''
    }));
    setLines(mappedLines.length > 0 ? mappedLines : [makeEmptyLine()]);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingSlip) {
        const updated = await updateOutboundSlip(editingSlip.id, {
          date,
          lines,
          receiverName,
          receiverUnit,
          purpose,
          note
        });
        showToast(`Đã cập nhật Phiếu Xuất kho ${updated.slipCode} thành công!`, 'success');
      } else {
        const created = await createOutboundSlip({
          date,
          lines,
          receiverName,
          receiverUnit,
          purpose,
          note
        });
        showToast(`Đã lập Phiếu Xuất kho ${created.slipCode} thành công!`, 'success');
      }
      resetForm();
    } catch (err) {
      showToast(err?.message || 'Không thể lưu phiếu xuất kho.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportExcel = () => {
    if (outboundSlips.length === 0) {
      showToast('Chưa có phiếu xuất kho nào để xuất.', 'warning');
      return;
    }
    const rows = [];
    for (const s of outboundSlips) {
      for (const l of s.items || []) {
        rows.push({
          'Mã xuất': s.slipCode,
          'Ngày xuất': formatDate(s.date),
          'Mã VT': l.itemCode,
          'Tên vật tư': l.itemName,
          'ĐVT': l.unit,
          'Số lượng xuất': l.quantity,
          'Tên người nhận': s.receiverName || '',
          'Đơn vị nhận': s.receiverUnit || '',
          'Mục đích nhận': s.purpose || '',
          'Ghi chú': s.note || '',
          'Người lập': s.createdBy || '',
          'Trạng thái': s.status
        });
      }
    }
    exportToExcel(rows, `Lich_Su_Xuat_Kho_${getTodayDateISO()}.xlsx`, 'PhieuXuatKho');
  };

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <ArrowUpCircle size={25} color="var(--muji-crimson)" />
            Phiếu Xuất Kho Vật Tư
          </h2>
          <p className="page-subtitle">
            Cấp phát vật tư điện, nước, vệ sinh — kiểm soát không xuất quá tồn và lưu vết người nhận
          </p>
        </div>

        <button type="button" className="btn btn-secondary" onClick={handleExportExcel}>
          <Download size={15} />
          Xuất Excel Xuất kho
        </button>
      </div>

      {/* Form Lập / Sửa Phiếu Xuất kho */}
      {canCreate && (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="card"
          style={{
            padding: 24,
            marginBottom: 24,
            borderColor: editingSlip ? 'var(--muji-crimson)' : undefined,
            boxShadow: editingSlip ? '0 0 0 2px rgba(127, 0, 25, 0.08)' : undefined
          }}
        >
          <div className="card-title" style={{ marginBottom: 16 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {editingSlip ? `Chỉnh sửa Phiếu Xuất Kho: ${editingSlip.slipCode}` : 'Lập Phiếu Xuất Kho Mới'}
              {editingSlip && <span className="badge badge-warning">Đang chỉnh sửa</span>}
            </span>
            {editingSlip && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={resetForm}>
                <X size={14} />
                Hủy sửa
              </button>
            )}
          </div>

          <div className="form-grid-4" style={{ gap: 14, marginBottom: 14 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{editingSlip ? 'Mã xuất (Đang sửa)' : 'Mã xuất (Tự động)'}</label>
              <input
                type="text"
                className="form-input"
                value={editingSlip ? editingSlip.slipCode : previewSlipCode}
                readOnly
                style={{ background: 'var(--bg-elevated)', fontWeight: 700, color: 'var(--muji-crimson)' }}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Ngày xuất (*)</label>
              <input
                type="date"
                className="form-input"
                value={date}
                onChange={e => setDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Tên người nhận (*)</label>
              <input
                type="text"
                className="form-input"
                list="wh-receiver-list"
                value={receiverName}
                onChange={e => setReceiverName(e.target.value)}
                placeholder="VD: Anh Minh, Cô Lan..."
                required
              />
              <datalist id="wh-receiver-list">
                {(outboundSuggestions.receivers || []).map(r => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Đơn vị nhận (*)</label>
              <input
                type="text"
                className="form-input"
                list="wh-unit-receiver-list"
                value={receiverUnit}
                onChange={e => setReceiverUnit(e.target.value)}
                placeholder="Chọn hoặc nhập đơn vị..."
                required
              />
              <datalist id="wh-unit-receiver-list">
                {unitOptions.map(u => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Mục đích nhận + nút gợi ý nhanh */}
          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label">Mục đích nhận (*)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {WAREHOUSE_PURPOSE_PRESETS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPurpose(preset)}
                  style={{
                    border: '1px solid var(--border-light)',
                    background: purpose === preset ? 'var(--muji-crimson-soft)' : 'var(--bg-elevated)',
                    color: purpose === preset ? 'var(--muji-crimson)' : 'var(--text-main)',
                    borderRadius: '999px',
                    padding: '4px 11px',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              className="form-input"
              value={purpose}
              onChange={e => setPurpose(e.target.value)}
              placeholder="VD: Thay bóng đèn hành lang khu A, Sửa đường ống nước tầng 2..."
              required
            />
          </div>

          {/* Danh sách vật tư xuất */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <label className="form-label" style={{ marginBottom: 0 }}>
                Chi tiết Vật tư xuất (*)
              </label>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddLine}>
                <Plus size={14} />
                Thêm dòng vật tư
              </button>
            </div>

            {availableItems.length === 0 ? (
              <div style={{
                padding: '16px',
                background: 'var(--warning-bg)',
                color: 'var(--warning)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.86rem'
              }}>
                Hiện chưa có vật tư nào còn tồn trong kho để xuất. Hãy lập <strong>Phiếu Nhập kho</strong> trước.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: 44 }}>#</th>
                      <th>Tên vật tư (*)</th>
                      <th style={{ width: 140 }}>Tồn hiện tại</th>
                      <th style={{ width: 160 }}>Số lượng xuất (*)</th>
                      <th style={{ width: 220 }}>Cảnh báo</th>
                      <th style={{ width: 52, textAlign: 'center' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, idx) => {
                      const selectedItem = itemMap.get(line.itemId);
                      const qty = Number(line.quantity) || 0;
                      const stock = Number(selectedItem?.currentStock) || 0;
                      const oldQtyInSlip = editingSlip ? (oldQtyByItemId.get(line.itemId) || 0) : 0;
                      const effectiveStock = stock + oldQtyInSlip;
                      const totalRequested = requestedByItemId.get(line.itemId) || qty;
                      const minStock = Number(selectedItem?.minStock) || 0;
                      const overStock = selectedItem && totalRequested > effectiveStock;
                      const remaining = effectiveStock - totalRequested;
                      const projectedStatus = selectedItem
                        ? getStockAlertStatus({ currentStock: remaining, minStock })
                        : 'OK';
                      const willBeLow = selectedItem && !overStock && qty > 0 && projectedStatus !== 'OK';

                      return (
                        <tr key={line.key}>
                          <td>{idx + 1}</td>
                          <td>
                            <select
                              className="form-select"
                              value={line.itemId}
                              onChange={e => handleUpdateLine(line.key, 'itemId', e.target.value)}
                              required
                            >
                              <option value="">-- Chọn vật tư cần xuất --</option>
                              {availableItems.map(it => {
                                const extra = oldQtyByItemId.get(it.id) || 0;
                                const avail = (Number(it.currentStock) || 0) + extra;
                                return (
                                  <option key={it.id} value={it.id}>
                                    {it.name} ({it.code} • {extra > 0 ? `Khả dụng: ${avail}` : `Tồn: ${it.currentStock}`} {it.unit}{getStockAlertStatus(it) === 'LOW_STOCK' ? ' - Sắp hết' : ''})
                                  </option>
                                );
                              })}
                            </select>
                          </td>
                          <td style={{ whiteSpace: 'nowrap', fontSize: '0.85rem' }}>
                            {selectedItem ? (
                              <div>
                                <strong>{effectiveStock} {selectedItem.unit}</strong>
                                {oldQtyInSlip > 0 && (
                                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                    (Tồn: {stock} + Phiếu: {oldQtyInSlip})
                                  </div>
                                )}
                              </div>
                            ) : '---'}
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              className="form-input"
                              style={overStock ? { borderColor: 'var(--danger)' } : undefined}
                              value={line.quantity}
                              onChange={e => handleUpdateLine(line.key, 'quantity', e.target.value)}
                              placeholder="SL xuất"
                              required
                            />
                          </td>
                          <td style={{ fontSize: '0.78rem' }}>
                            {overStock ? (
                              <span style={{ color: 'var(--danger)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <AlertTriangle size={13} /> Vượt quá khả dụng ({effectiveStock})
                              </span>
                            ) : willBeLow ? (
                              <span style={{ color: projectedStatus === 'OUT_OF_STOCK' ? 'var(--danger)' : 'var(--warning)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <AlertTriangle size={13} /> Sau xuất còn {remaining} {selectedItem.unit} ({projectedStatus === 'OUT_OF_STOCK' ? 'Hết hàng' : `Sắp hết < ${DEFAULT_LOW_STOCK_THRESHOLD}`})
                              </span>
                            ) : selectedItem ? (
                              <span style={{ color: 'var(--text-muted)' }}>Hợp lệ</span>
                            ) : '---'}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="btn-icon"
                              disabled={lines.length <= 1}
                              onClick={() => handleRemoveLine(line.key)}
                              title="Xóa dòng"
                            >
                              <Trash2 size={14} color={lines.length <= 1 ? '#ccc' : 'var(--danger)'} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label">Ghi chú</label>
            <textarea
              className="form-textarea"
              style={{ minHeight: 60 }}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Ghi chú thêm (nếu có)..."
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            {editingSlip && (
              <button type="button" className="btn btn-secondary" onClick={resetForm}>
                Hủy chỉnh sửa
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || availableItems.length === 0}
            >
              <ArrowUpCircle size={16} />
              {submitting
                ? 'Đang lưu phiếu...'
                : editingSlip
                  ? 'Lưu thay đổi Phiếu Xuất kho'
                  : 'Hoàn thành Phiếu Xuất kho'}
            </button>
          </div>
        </form>
      )}

      {/* Lịch sử Phiếu Xuất kho */}
      <div className="card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700 }}>
            Lịch sử Phiếu Xuất Kho ({outboundSlips.length})
          </h3>
          <div style={{ position: 'relative', minWidth: 280 }}>
            <Search size={15} color="var(--text-muted)" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 34 }}
              placeholder="Tìm mã xuất, người nhận, đơn vị, vật tư..."
              value={searchHistory}
              onChange={e => setSearchHistory(e.target.value)}
            />
          </div>
        </div>

        {outboundSlips.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Chưa có phiếu xuất kho nào.
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Mã xuất</th>
                  <th>Ngày xuất</th>
                  <th>Vật tư đã xuất</th>
                  <th>Người nhận</th>
                  <th>Đơn vị nhận</th>
                  <th>Mục đích nhận</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: 'center' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {outboundSlips.map(slip => (
                  <tr
                    key={slip.id}
                    style={{
                      opacity: slip.status === 'Đã hủy' ? 0.65 : 1,
                      background: editingSlip?.id === slip.id ? 'var(--warning-bg)' : undefined
                    }}
                  >
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                      <div>{slip.slipCode}</div>
                      {slip.updatedAt && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--info)', fontWeight: 600 }}>Đã chỉnh sửa</div>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(slip.date)}</td>
                    <td>
                      {(slip.items || []).map((l, idx) => (
                        <div key={idx} style={{ fontSize: '0.84rem' }}>
                          <strong>{l.itemName}</strong>: -{l.quantity} {l.unit}
                        </div>
                      ))}
                    </td>
                    <td style={{ fontWeight: 600 }}>{slip.receiverName}</td>
                    <td>{slip.receiverUnit}</td>
                    <td style={{ fontSize: '0.83rem', maxWidth: 220 }}>{slip.purpose}</td>
                    <td>
                      <span className={`badge ${slip.status === 'Hoàn thành' ? 'badge-success' : 'badge-secondary'}`}>
                        {slip.status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Xem chi tiết / Hủy phiếu"
                          onClick={() => setSelectedSlip(slip)}
                        >
                          <Eye size={14} />
                        </button>
                        {canCreate && slip.status === 'Hoàn thành' && (
                          <button
                            type="button"
                            className="btn-icon"
                            title="Chỉnh sửa phiếu xuất"
                            onClick={() => handleStartEdit(slip)}
                          >
                            <Edit3 size={14} color="var(--muji-crimson)" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-icon"
                          title="In phiếu xuất"
                          onClick={() => printWarehouseSlip(slip)}
                        >
                          <Printer size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <WarehouseSlipDetailModal
        slip={selectedSlip}
        onClose={() => setSelectedSlip(null)}
        onCancelSlip={async (id, reason) => {
          await cancelSlip(id, reason);
          if (editingSlip?.id === id) resetForm();
        }}
        onEditSlip={handleStartEdit}
        canCancel={canCreate}
        canEdit={canCreate}
      />
    </div>
  );
}
