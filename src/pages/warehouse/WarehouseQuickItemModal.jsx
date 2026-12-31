// src/pages/warehouse/WarehouseQuickItemModal.jsx
import React, { useState, useEffect } from 'react';
import { X, PackagePlus } from 'lucide-react';
import { useWarehouse } from '../../context/WarehouseContext';
import { DEFAULT_WAREHOUSE_UNITS, generateWarehouseItemCode } from '../../utils/warehouseHelper';
import { showToast } from '../../utils/toastBus';

/**
 * Modal dùng chung để Tạo mới hoặc Chỉnh sửa Vật tư kho.
 */
export default function WarehouseQuickItemModal({
  isOpen,
  onClose,
  editingItem = null,
  onCreated = null
}) {
  const { items, categories, createItem, updateItem } = useWarehouse();

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState(categories[0] || 'Vật tư điện');
  const [customCategory, setCustomCategory] = useState('');
  const [unit, setUnit] = useState('Cái');
  const [minStock, setMinStock] = useState('0');
  const [unitPrice, setUnitPrice] = useState('');
  const [shelfLocation, setShelfLocation] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (editingItem) {
      setCode(editingItem.code || '');
      setName(editingItem.name || '');
      setCategory(editingItem.category || categories[0] || 'Vật tư điện');
      setCustomCategory('');
      setUnit(editingItem.unit || 'Cái');
      setMinStock(String(editingItem.minStock ?? 0));
      setUnitPrice(editingItem.unitPrice ? String(editingItem.unitPrice) : '');
      setShelfLocation(editingItem.shelfLocation || '');
      setNote(editingItem.note || '');
    } else {
      setCode(generateWarehouseItemCode(items));
      setName('');
      setCategory(categories[0] || 'Vật tư điện');
      setCustomCategory('');
      setUnit('Cái');
      setMinStock('0');
      setUnitPrice('');
      setShelfLocation('');
      setNote('');
    }
  }, [isOpen, editingItem, items, categories]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);

    try {
      const finalCategory = category === '__NEW__' ? customCategory.trim() : category;
      if (!finalCategory) {
        throw new Error('Vui lòng chọn hoặc nhập nhóm vật tư.');
      }

      if (editingItem) {
        await updateItem(editingItem.id, {
          name,
          category: finalCategory,
          unit,
          minStock: Number(minStock) || 0,
          unitPrice: Number(unitPrice) || 0,
          shelfLocation,
          note
        });
        showToast(`Đã cập nhật vật tư "${name}".`, 'success');
      } else {
        const created = await createItem({
          code,
          name,
          category: finalCategory,
          unit,
          initialStock: 0,
          minStock: Number(minStock) || 0,
          unitPrice: Number(unitPrice) || 0,
          shelfLocation,
          note
        });
        showToast(`Đã thêm vật tư "${created.name}" (${created.code}).`, 'success');
        if (onCreated) onCreated(created);
      }
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Không thể lưu thông tin vật tư.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={onClose}>
      <div
        className="card"
        style={{
          maxWidth: 540,
          width: '100%',
          margin: 16,
          maxHeight: '90vh',
          overflowY: 'auto'
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <PackagePlus size={20} color="var(--muji-crimson)" />
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
              {editingItem ? 'Cập nhật Thông tin Vật tư' : 'Thêm Vật tư Kho mới'}
            </h3>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div style={{
            background: 'var(--danger-bg)',
            color: 'var(--danger)',
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            fontSize: '0.84rem',
            marginBottom: 14
          }}>
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-grid-2" style={{ gap: 12 }}>
            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="form-label">Mã vật tư</label>
              <input
                type="text"
                className="form-input"
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase())}
                disabled={Boolean(editingItem)}
                placeholder="Tự động: VT-0001"
              />
            </div>

            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="form-label">Đơn vị tính (*)</label>
              <input
                type="text"
                className="form-input"
                list="wh-unit-datalist"
                value={unit}
                onChange={e => setUnit(e.target.value)}
                placeholder="Cái, Mét, Cuộn, Chai..."
                required
              />
              <datalist id="wh-unit-datalist">
                {DEFAULT_WAREHOUSE_UNITS.map(u => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 12 }}>
            <label className="form-label">Tên vật tư (*)</label>
            <input
              type="text"
              className="form-input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="VD: Bóng đèn LED 18W, Ống PVC Ø27, Nước lau sàn 5L..."
              required
              autoFocus
            />
          </div>

          <div className="form-grid-2" style={{ gap: 12 }}>
            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="form-label">Nhóm vật tư (*)</label>
              <select
                className="form-select"
                value={category}
                onChange={e => setCategory(e.target.value)}
              >
                {categories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
                <option value="__NEW__">+ Nhập nhóm mới...</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="form-label">Định mức cảnh báo (Mặc định &lt; 3)</label>
              <input
                type="number"
                min="0"
                step="any"
                className="form-input"
                value={minStock}
                onChange={e => setMinStock(e.target.value)}
                placeholder="VD: 5 (để 0 = cảnh báo khi < 3)"
              />
            </div>
          </div>

          {category === '__NEW__' && (
            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="form-label">Tên nhóm vật tư mới (*)</label>
              <input
                type="text"
                className="form-input"
                value={customCategory}
                onChange={e => setCustomCategory(e.target.value)}
                placeholder="VD: Phụ kiện khóa cửa, Sơn & Hóa chất..."
                required
              />
            </div>
          )}

          <div className="form-grid-2" style={{ gap: 12 }}>
            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="form-label">Vị trí kệ/ngăn (tùy chọn)</label>
              <input
                type="text"
                className="form-input"
                value={shelfLocation}
                onChange={e => setShelfLocation(e.target.value)}
                placeholder="VD: Kệ A1 - Ngăn 2"
              />
            </div>

            <div className="form-group" style={{ marginBottom: 12 }}>
              <label className="form-label">Đơn giá tham khảo (VNĐ - tùy chọn)</label>
              <input
                type="number"
                min="0"
                step="100"
                className="form-input"
                value={unitPrice}
                onChange={e => setUnitPrice(e.target.value)}
                placeholder="Để trống nếu không theo dõi giá"
              />
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label">Ghi chú (tùy chọn)</label>
            <textarea
              className="form-textarea"
              style={{ minHeight: 62 }}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Quy cách, hãng sản xuất, ghi chú bảo quản..."
            />
          </div>

          {!editingItem && (
            <div style={{
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
              background: 'var(--bg-elevated)',
              padding: '8px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-light)',
              marginBottom: 14
            }}>
              Vật tư mới tạo có số lượng tồn ban đầu là <strong>0</strong>. Sau khi tạo, hãy lập <strong>Phiếu Nhập kho</strong> để tăng tồn thực tế.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Đang lưu...' : (editingItem ? 'Lưu thay đổi' : 'Thêm vật tư')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
