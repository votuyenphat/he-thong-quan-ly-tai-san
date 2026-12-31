// src/pages/warehouse/WarehouseInboundPage.jsx
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ArrowDownCircle,
  Plus,
  Trash2,
  PackagePlus,
  Search,
  Eye,
  Printer,
  Download,
  Edit3,
  X
} from 'lucide-react';
import { useWarehouse } from '../../context/WarehouseContext';
import { useAuth } from '../../context/AuthContext';
import { generateWarehouseSlipCode, getTodayDateISO } from '../../utils/warehouseHelper';
import { formatDate } from '../../utils/formatters';
import { exportToExcel } from '../../utils/exportExcel';
import { printWarehouseSlip } from '../../utils/warehouseHelper';
import { showToast } from '../../utils/toastBus';
import WarehouseQuickItemModal from './WarehouseQuickItemModal';
import WarehouseSlipDetailModal from './WarehouseSlipDetailModal';

function makeEmptyLine(itemId = '') {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemId,
    quantity: '',
    unitPrice: ''
  };
}

export default function WarehouseInboundPage({ prefillItemIds = [], onClearPrefill }) {
  const { items, slips, createInboundSlip, updateInboundSlip, cancelSlip } = useWarehouse();
  const { permissions } = useAuth();

  const canCreate = permissions.isSuperAdmin || permissions.canInboundWarehouse;

  const [date, setDate] = useState(getTodayDateISO());
  const [supplier, setSupplier] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([makeEmptyLine()]);
  const [submitting, setSubmitting] = useState(false);
  const [editingSlip, setEditingSlip] = useState(null);
  const formRef = useRef(null);

  const [quickItemModalOpen, setQuickItemModalOpen] = useState(false);
  const [quickTargetLineKey, setQuickTargetLineKey] = useState(null);

  const [searchHistory, setSearchHistory] = useState('');
  const [selectedSlip, setSelectedSlip] = useState(null);

  // Nhận danh sách vật tư gợi ý từ nút "Nhập bù hàng"
  useEffect(() => {
    if (Array.isArray(prefillItemIds) && prefillItemIds.length > 0) {
      const validIds = prefillItemIds.filter(id => items.some(it => it.id === id && it.isActive !== false));
      if (validIds.length > 0) {
        setEditingSlip(null);
        setLines(validIds.map(id => makeEmptyLine(id)));
      }
      if (onClearPrefill) onClearPrefill();
    }
  }, [prefillItemIds, items, onClearPrefill]);

  const editingItemIds = useMemo(
    () => new Set((editingSlip?.items || []).map(l => l.itemId)),
    [editingSlip]
  );

  const activeItems = useMemo(
    () => items.filter(it => it.isActive !== false || editingItemIds.has(it.id)),
    [items, editingItemIds]
  );

  const itemMap = useMemo(
    () => new Map(items.map(it => [it.id, it])),
    [items]
  );

  const previewSlipCode = useMemo(
    () => generateWarehouseSlipCode('IN', slips, date),
    [slips, date]
  );

  const inboundSlips = useMemo(() => {
    const q = searchHistory.trim().toLowerCase();
    return (slips || [])
      .filter(s => s.type === 'IN')
      .filter(s => {
        if (!q) return true;
        const itemText = (s.items || []).map(l => `${l.itemCode} ${l.itemName}`).join(' ').toLowerCase();
        return (
          String(s.slipCode || '').toLowerCase().includes(q) ||
          String(s.supplier || '').toLowerCase().includes(q) ||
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

  const handleQuickItemCreated = (createdItem) => {
    if (!createdItem) return;
    setLines(prev => {
      if (quickTargetLineKey) {
        return prev.map(l => (l.key === quickTargetLineKey ? { ...l, itemId: createdItem.id } : l));
      }
      const emptyIdx = prev.findIndex(l => !l.itemId);
      if (emptyIdx >= 0) {
        const next = [...prev];
        next[emptyIdx] = { ...next[emptyIdx], itemId: createdItem.id };
        return next;
      }
      return [...prev, makeEmptyLine(createdItem.id)];
    });
    setQuickTargetLineKey(null);
  };

  const resetForm = () => {
    setEditingSlip(null);
    setLines([makeEmptyLine()]);
    setSupplier('');
    setNote('');
    setDate(getTodayDateISO());
  };

  const handleStartEdit = (slip) => {
    if (!slip || slip.status !== 'Hoàn thành') return;
    setSelectedSlip(null);
    setEditingSlip(slip);
    setDate(slip.date || getTodayDateISO());
    setSupplier(slip.supplier || '');
    setNote(slip.note || '');
    const mappedLines = (slip.items || []).map((l, idx) => ({
      key: `${slip.id}-${idx}-${Date.now()}`,
      itemId: l.itemId || '',
      quantity: l.quantity !== undefined && l.quantity !== null ? String(l.quantity) : '',
      unitPrice: Number(l.unitPrice) > 0 ? String(l.unitPrice) : ''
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
        const updated = await updateInboundSlip(editingSlip.id, {
          date,
          lines,
          supplier,
          note
        });
        showToast(`Đã cập nhật Phiếu Nhập kho ${updated.slipCode} thành công!`, 'success');
      } else {
        const created = await createInboundSlip({
          date,
          lines,
          supplier,
          note
        });
        showToast(`Đã lập Phiếu Nhập kho ${created.slipCode} thành công!`, 'success');
      }
      resetForm();
    } catch (err) {
      showToast(err?.message || 'Không thể lưu phiếu nhập kho.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportExcel = () => {
    if (inboundSlips.length === 0) {
      showToast('Chưa có phiếu nhập kho nào để xuất.', 'warning');
      return;
    }
    const rows = [];
    for (const s of inboundSlips) {
      for (const l of s.items || []) {
        rows.push({
          'Mã nhập': s.slipCode,
          'Ngày nhập': formatDate(s.date),
          'Mã VT': l.itemCode,
          'Tên vật tư': l.itemName,
          'ĐVT': l.unit,
          'Số lượng nhập': l.quantity,
          'Đơn giá (VNĐ)': Number(l.unitPrice) || 0,
          'Nguồn nhập / NCC': s.supplier || '',
          'Ghi chú': s.note || '',
          'Người lập': s.createdBy || '',
          'Trạng thái': s.status
        });
      }
    }
    exportToExcel(rows, `Lich_Su_Nhap_Kho_${getTodayDateISO()}.xlsx`, 'PhieuNhapKho');
  };

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <ArrowDownCircle size={25} color="var(--success)" />
            Phiếu Nhập Kho Vật Tư
          </h2>
          <p className="page-subtitle">
            Ghi nhận nhập mới vật tư vào kho — tự động sinh mã phiếu và cộng tồn kho tức thời
          </p>
        </div>

        <button type="button" className="btn btn-secondary" onClick={handleExportExcel}>
          <Download size={15} />
          Xuất Excel Nhập kho
        </button>
      </div>

      {/* Form Lập / Sửa Phiếu Nhập kho */}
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
              {editingSlip ? `Chỉnh sửa Phiếu Nhập Kho: ${editingSlip.slipCode}` : 'Lập Phiếu Nhập Kho Mới'}
              {editingSlip && <span className="badge badge-warning">Đang chỉnh sửa</span>}
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {editingSlip && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={resetForm}
                >
                  <X size={14} />
                  Hủy sửa
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setQuickTargetLineKey(null);
                  setQuickItemModalOpen(true);
                }}
              >
                <PackagePlus size={14} />
                Tạo nhanh vật tư mới
              </button>
            </div>
          </div>

          <div className="form-grid-3" style={{ gap: 14, marginBottom: 16 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{editingSlip ? 'Mã nhập (Đang sửa)' : 'Mã nhập (Tự động)'}</label>
              <input
                type="text"
                className="form-input"
                value={editingSlip ? editingSlip.slipCode : previewSlipCode}
                readOnly
                style={{ background: 'var(--bg-elevated)', fontWeight: 700, color: 'var(--muji-crimson)' }}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Ngày nhập (*)</label>
              <input
                type="date"
                className="form-input"
                value={date}
                onChange={e => setDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Nhà cung cấp / Nguồn nhập (tùy chọn)</label>
              <input
                type="text"
                className="form-input"
                value={supplier}
                onChange={e => setSupplier(e.target.value)}
                placeholder="VD: Cửa hàng Điện nước Minh Anh..."
              />
            </div>
          </div>

          {/* Danh sách vật tư nhập */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <label className="form-label" style={{ marginBottom: 0 }}>
                Chi tiết Vật tư nhập (*)
              </label>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddLine}>
                <Plus size={14} />
                Thêm dòng vật tư
              </button>
            </div>

            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>#</th>
                    <th>Tên vật tư (*)</th>
                    <th style={{ width: 120 }}>ĐVT / Tồn</th>
                    <th style={{ width: 140 }}>Số lượng nhập (*)</th>
                    <th style={{ width: 150 }}>Đơn giá (tùy chọn)</th>
                    <th style={{ width: 52, textAlign: 'center' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, idx) => {
                    const selectedItem = itemMap.get(line.itemId);
                    return (
                      <tr key={line.key}>
                        <td>{idx + 1}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <select
                              className="form-select"
                              value={line.itemId}
                              onChange={e => handleUpdateLine(line.key, 'itemId', e.target.value)}
                              required
                            >
                              <option value="">-- Chọn vật tư --</option>
                              {activeItems.map(it => (
                                <option key={it.id} value={it.id}>
                                  {it.name} ({it.code} • Tồn: {it.currentStock} {it.unit})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Tạo nhanh vật tư mới cho dòng này"
                              onClick={() => {
                                setQuickTargetLineKey(line.key);
                                setQuickItemModalOpen(true);
                              }}
                            >
                              <PackagePlus size={15} />
                            </button>
                          </div>
                        </td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {selectedItem ? (
                            <>
                              <strong>{selectedItem.unit}</strong> • Tồn: {selectedItem.currentStock}
                            </>
                          ) : '---'}
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            className="form-input"
                            value={line.quantity}
                            onChange={e => handleUpdateLine(line.key, 'quantity', e.target.value)}
                            placeholder="SL nhập"
                            required
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="100"
                            className="form-input"
                            value={line.unitPrice}
                            onChange={e => handleUpdateLine(line.key, 'unitPrice', e.target.value)}
                            placeholder="VNĐ"
                          />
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
          </div>

          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label">Ghi chú</label>
            <textarea
              className="form-textarea"
              style={{ minHeight: 62 }}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Ghi chú thêm về đợt nhập hàng, số hóa đơn, chứng từ kèm theo..."
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            {editingSlip && (
              <button type="button" className="btn btn-secondary" onClick={resetForm}>
                Hủy chỉnh sửa
              </button>
            )}
            <button type="submit" className={editingSlip ? 'btn btn-primary' : 'btn btn-success'} disabled={submitting}>
              <ArrowDownCircle size={16} />
              {submitting
                ? 'Đang lưu phiếu...'
                : editingSlip
                  ? 'Lưu thay đổi Phiếu Nhập kho'
                  : 'Hoàn thành Phiếu Nhập kho'}
            </button>
          </div>
        </form>
      )}

      {/* Lịch sử Phiếu Nhập kho */}
      <div className="card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700 }}>
            Lịch sử Phiếu Nhập Kho ({inboundSlips.length})
          </h3>
          <div style={{ position: 'relative', minWidth: 260 }}>
            <Search size={15} color="var(--text-muted)" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 34 }}
              placeholder="Tìm mã phiếu, tên vật tư, ghi chú..."
              value={searchHistory}
              onChange={e => setSearchHistory(e.target.value)}
            />
          </div>
        </div>

        {inboundSlips.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Chưa có phiếu nhập kho nào.
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Mã nhập</th>
                  <th>Ngày nhập</th>
                  <th>Danh sách vật tư</th>
                  <th>Nguồn nhập</th>
                  <th>Ghi chú</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: 'center' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {inboundSlips.map(slip => (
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
                          <strong>{l.itemName}</strong>: +{l.quantity} {l.unit}
                        </div>
                      ))}
                    </td>
                    <td>{slip.supplier || '---'}</td>
                    <td style={{ maxWidth: 220, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      {slip.note || '---'}
                    </td>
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
                            title="Chỉnh sửa phiếu nhập"
                            onClick={() => handleStartEdit(slip)}
                          >
                            <Edit3 size={14} color="var(--muji-crimson)" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-icon"
                          title="In phiếu nhập"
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

      <WarehouseQuickItemModal
        isOpen={quickItemModalOpen}
        onClose={() => {
          setQuickItemModalOpen(false);
          setQuickTargetLineKey(null);
        }}
        onCreated={handleQuickItemCreated}
      />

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
