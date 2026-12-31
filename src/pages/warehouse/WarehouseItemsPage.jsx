// src/pages/warehouse/WarehouseItemsPage.jsx
import React, { useState, useMemo, useRef } from 'react';
import {
  Boxes,
  Plus,
  Search,
  Edit3,
  Upload,
  Download,
  SlidersHorizontal,
  Power,
  AlertTriangle,
  X
} from 'lucide-react';
import { useWarehouse } from '../../context/WarehouseContext';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_LOW_STOCK_THRESHOLD, getStockAlertStatus, getTodayDateISO } from '../../utils/warehouseHelper';
import { exportToExcel, exportMultiSheetExcel, parseExcelFile } from '../../utils/exportExcel';
import { showToast } from '../../utils/toastBus';
import WarehouseQuickItemModal from './WarehouseQuickItemModal';

export default function WarehouseItemsPage() {
  const { items, categories, toggleItemActive, importItemsFromExcel, createAdjustSlip } = useWarehouse();
  const { permissions } = useAuth();

  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [filterAlert, setFilterAlert] = useState('ALL');
  const [showInactive, setShowInactive] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustActualQty, setAdjustActualQty] = useState('');
  const [adjustDate, setAdjustDate] = useState(getTodayDateISO());
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustSaving, setAdjustSaving] = useState(false);

  const fileInputRef = useRef(null);

  const canEdit = permissions.isSuperAdmin || permissions.canManageWarehouseItems;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items || [])
      .filter(it => (showInactive ? true : it.isActive !== false))
      .filter(it => (filterCategory === 'ALL' ? true : it.category === filterCategory))
      .filter(it => {
        if (filterAlert === 'ALL') return true;
        const st = getStockAlertStatus(it);
        if (filterAlert === 'ALERT') return st !== 'OK';
        return st === filterAlert;
      })
      .filter(it => {
        if (!q) return true;
        return (
          String(it.code || '').toLowerCase().includes(q) ||
          String(it.name || '').toLowerCase().includes(q) ||
          String(it.shelfLocation || '').toLowerCase().includes(q) ||
          String(it.category || '').toLowerCase().includes(q)
        );
      });
  }, [items, search, filterCategory, filterAlert, showInactive]);

  const handleDownloadTemplate = () => {
    exportMultiSheetExcel([
      {
        name: 'DanhMucVatTu',
        headers: ['Mã vật tư', 'Tên vật tư', 'Nhóm vật tư', 'Đơn vị tính', 'Tồn đầu kỳ', 'Tồn tối thiểu', 'Đơn giá', 'Vị trí kệ', 'Ghi chú'],
        data: []
      },
      {
        name: 'HuongDan',
        data: [
          { 'Cột': 'Mã vật tư', 'Bắt buộc': 'Không (bỏ trống tự sinh VT-0001)', 'Ví dụ': 'VT-DIEN-01' },
          { 'Cột': 'Tên vật tư', 'Bắt buộc': 'Bắt buộc (*)', 'Ví dụ': 'Bóng đèn LED 18W' },
          { 'Cột': 'Nhóm vật tư', 'Bắt buộc': 'Không (mặc định Vật tư khác)', 'Ví dụ': 'Vật tư điện' },
          { 'Cột': 'Đơn vị tính', 'Bắt buộc': 'Bắt buộc (*)', 'Ví dụ': 'Cái' },
          { 'Cột': 'Tồn đầu kỳ', 'Bắt buộc': 'Không (mặc định 0)', 'Ví dụ': '20' },
          { 'Cột': 'Tồn tối thiểu', 'Bắt buộc': 'Không (mặc định 0)', 'Ví dụ': '5' },
          { 'Cột': 'Đơn giá', 'Bắt buộc': 'Không', 'Ví dụ': '45000' },
          { 'Cột': 'Vị trí kệ', 'Bắt buộc': 'Không', 'Ví dụ': 'Kệ A1' },
          { 'Cột': 'Ghi chú', 'Bắt buộc': 'Không', 'Ví dụ': '' }
        ]
      }
    ], 'Mau_Nhap_Danh_Muc_Vat_Tu_Kho.xlsx');
  };

  const handleExportStock = () => {
    if (filteredItems.length === 0) {
      showToast('Không có dữ liệu vật tư để xuất Excel.', 'warning');
      return;
    }
    const rows = filteredItems.map((it, idx) => {
      const st = getStockAlertStatus(it);
      return {
        'STT': idx + 1,
        'Mã vật tư': it.code,
        'Tên vật tư': it.name,
        'Nhóm vật tư': it.category,
        'ĐVT': it.unit,
        'Tồn hiện tại': Number(it.currentStock) || 0,
        'Tồn tối thiểu': Number(it.minStock) || 0,
        'Cảnh báo': st === 'OUT_OF_STOCK' ? 'Hết hàng' : st === 'LOW_STOCK' ? 'Sắp hết' : 'Đủ hàng',
        'Đơn giá (VNĐ)': Number(it.unitPrice) || 0,
        'Vị trí kệ': it.shelfLocation || '',
        'Ghi chú': it.note || ''
      };
    });
    exportToExcel(rows, `Ton_Kho_Vat_Tu_${getTodayDateISO()}.xlsx`, 'TonKho');
  };

  const handleExcelFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const rows = await parseExcelFile(file);
      const res = await importItemsFromExcel(rows);
      showToast(
        `Đã nhập thành công ${res.importedCount} vật tư${res.skipped.length ? ` (bỏ qua ${res.skipped.length} dòng)` : ''}.`,
        'success'
      );
    } catch (err) {
      showToast(err?.message || 'Lỗi nhập file Excel.', 'error');
    }
  };

  const openAdjustModal = (item) => {
    setAdjustTarget(item);
    setAdjustActualQty(String(item.currentStock ?? 0));
    setAdjustDate(getTodayDateISO());
    setAdjustNote('');
  };

  const handleSaveAdjust = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setAdjustSaving(true);
    try {
      await createAdjustSlip({
        date: adjustDate,
        itemId: adjustTarget.id,
        actualQty: Number(adjustActualQty),
        note: adjustNote
      });
      showToast(`Đã điều chỉnh tồn kho cho "${adjustTarget.name}".`, 'success');
      setAdjustTarget(null);
    } catch (err) {
      showToast(err?.message || 'Không thể điều chỉnh tồn kho.', 'error');
    } finally {
      setAdjustSaving(false);
    }
  };

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Boxes size={25} color="var(--muji-crimson)" />
            Danh Mục &amp; Tồn Kho Vật Tư
          </h2>
          <p className="page-subtitle">
            Quản lý vật tư điện, nước, dụng cụ vệ sinh và định mức cảnh báo hết hàng
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadTemplate}>
            <Download size={15} />
            Mẫu Excel
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                Nhập Excel
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: 'none' }}
                onChange={handleExcelFileSelected}
              />
            </>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportStock}>
            <Download size={15} />
            Xuất Tồn kho
          </button>
          {canEdit && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingItem(null);
                setModalOpen(true);
              }}
            >
              <Plus size={16} />
              Thêm Vật tư
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card" style={{ padding: 16, marginBottom: 18 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, alignItems: 'center' }}>
          <div style={{ position: 'relative' }}>
            <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 36 }}
              placeholder="Tìm mã, tên vật tư, vị trí kệ..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <select
            className="form-select"
            value={filterCategory}
            onChange={e => setFilterCategory(e.target.value)}
          >
            <option value="ALL">Tất cả nhóm vật tư</option>
            {categories.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            className="form-select"
            value={filterAlert}
            onChange={e => setFilterAlert(e.target.value)}
          >
            <option value="ALL">Mọi trạng thái tồn</option>
            <option value="ALERT">Cảnh báo (Sắp hết &amp; Hết)</option>
            <option value="OUT_OF_STOCK">Đã hết hàng (= 0)</option>
            <option value="LOW_STOCK">Sắp hết hàng (&lt; {DEFAULT_LOW_STOCK_THRESHOLD} hoặc ≤ định mức)</option>
            <option value="OK">Đủ hàng</option>
          </select>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showInactive}
              onChange={e => setShowInactive(e.target.checked)}
            />
            Hiện vật tư đã ngưng dùng
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {filteredItems.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '44px 20px', color: 'var(--text-muted)' }}>
            {items.length === 0
              ? 'Chưa có vật tư nào trong kho. Hãy bấm "Thêm Vật tư" hoặc "Nhập Excel" để khởi tạo danh mục.'
              : 'Không tìm thấy vật tư phù hợp với bộ lọc.'}
          </div>
        ) : (
          <div className="table-responsive" style={{ border: 'none', borderRadius: 0 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Mã VT</th>
                  <th>Tên vật tư</th>
                  <th>Nhóm</th>
                  <th>ĐVT</th>
                  <th style={{ textAlign: 'right' }}>Tồn hiện tại</th>
                  <th style={{ textAlign: 'right' }}>Tồn tối thiểu</th>
                  <th>Vị trí kệ</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: 'center' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map(item => {
                  const st = getStockAlertStatus(item);
                  return (
                    <tr key={item.id} style={{ opacity: item.isActive === false ? 0.55 : 1 }}>
                      <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{item.code}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.name}</div>
                        {item.note && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{item.note}</div>
                        )}
                      </td>
                      <td>{item.category}</td>
                      <td>{item.unit}</td>
                      <td
                        style={{
                          textAlign: 'right',
                          fontWeight: 700,
                          fontSize: '0.95rem',
                          color: st === 'OUT_OF_STOCK' ? 'var(--danger)' : st === 'LOW_STOCK' ? 'var(--warning)' : 'var(--text-main)'
                        }}
                      >
                        {Number(item.currentStock || 0).toLocaleString('vi-VN')}
                      </td>
                      <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                        {Number(item.minStock) > 0
                          ? Number(item.minStock).toLocaleString('vi-VN')
                          : `< ${DEFAULT_LOW_STOCK_THRESHOLD} (MĐ)`}
                      </td>
                      <td>{item.shelfLocation || '---'}</td>
                      <td>
                        {item.isActive === false ? (
                          <span className="badge badge-secondary">Ngưng dùng</span>
                        ) : st === 'OUT_OF_STOCK' ? (
                          <span className="badge badge-danger">
                            <AlertTriangle size={12} /> Hết hàng
                          </span>
                        ) : st === 'LOW_STOCK' ? (
                          <span className="badge badge-warning">
                            <AlertTriangle size={12} /> Sắp hết
                          </span>
                        ) : (
                          <span className="badge badge-success">Đủ hàng</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        {canEdit && (
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Chỉnh sửa thông tin"
                              onClick={() => {
                                setEditingItem(item);
                                setModalOpen(true);
                              }}
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Kiểm kê điều chỉnh số lượng tồn"
                              onClick={() => openAdjustModal(item)}
                            >
                              <SlidersHorizontal size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              title={item.isActive === false ? 'Kích hoạt lại' : 'Ngưng sử dụng'}
                              onClick={() => toggleItemActive(item.id)}
                            >
                              <Power size={14} color={item.isActive === false ? 'var(--success)' : 'var(--text-muted)'} />
                            </button>
                          </div>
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

      <WarehouseQuickItemModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        editingItem={editingItem}
      />

      {/* Modal Điều chỉnh kiểm kê tồn kho */}
      {adjustTarget && (
        <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={() => setAdjustTarget(null)}>
          <div className="card" style={{ maxWidth: 440, width: '100%', margin: 16 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                Điều chỉnh Kiểm kê Tồn kho
              </h3>
              <button type="button" className="btn-icon" onClick={() => setAdjustTarget(null)}>
                <X size={18} />
              </button>
            </div>

            <div style={{
              background: 'var(--bg-elevated)',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              marginBottom: 14,
              fontSize: '0.85rem'
            }}>
              <div><strong>{adjustTarget.name}</strong> ({adjustTarget.code})</div>
              <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                Tồn sổ sách hiện tại: <strong>{adjustTarget.currentStock} {adjustTarget.unit}</strong>
              </div>
            </div>

            <form onSubmit={handleSaveAdjust}>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <label className="form-label">Ngày kiểm kê (*)</label>
                <input
                  type="date"
                  className="form-input"
                  value={adjustDate}
                  onChange={e => setAdjustDate(e.target.value)}
                  required
                />
              </div>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <label className="form-label">Số lượng đếm thực tế ({adjustTarget.unit}) (*)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="form-input"
                  value={adjustActualQty}
                  onChange={e => setAdjustActualQty(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label className="form-label">Lý do chênh lệch / Ghi chú (*)</label>
                <textarea
                  className="form-textarea"
                  style={{ minHeight: 68 }}
                  value={adjustNote}
                  onChange={e => setAdjustNote(e.target.value)}
                  placeholder="VD: Kiểm kê cuối tháng, vỡ hỏng 1 chai..."
                  required
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setAdjustTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={adjustSaving}>
                  {adjustSaving ? 'Đang lưu...' : 'Xác nhận điều chỉnh'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
