// src/pages/warehouse/FireCreateEditModal.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { X, Save, MapPin, Flame, Hash, Scale, LayoutGrid, StickyNote, Box } from 'lucide-react';
import { useWarehouseFire } from '../../context/WarehouseFireContext';
import { showToast } from '../../utils/toastBus';

export default function FireCreateEditModal({ isOpen, onClose, editData = null }) {
  const { zones, locations, extinguishers, createExtinguisher, updateExtinguisher } = useWarehouseFire();

  const [zoneId, setZoneId] = useState('');
  const [formData, setFormData] = useState({
    locationId: '',
    type: '',
    weight: '',
    quantity: 1,
    unit: 'Bình',
    note: ''
  });
  const [isSaving, setIsSaving] = useState(false);

  const typeSuggestions = useMemo(() => {
    const set = new Set(['CO2', 'Bột', 'Bột BC', 'Bột ABC']);
    for (const fe of extinguishers || []) {
      if (fe.type) set.add(fe.type.trim());
    }
    return Array.from(set);
  }, [extinguishers]);

  const filteredLocations = useMemo(() => {
    if (!zoneId) return [];
    const numZoneId = Number(zoneId);
    return (locations || []).filter(l => Number(l.zoneId) === numZoneId);
  }, [locations, zoneId]);

  useEffect(() => {
    if (!isOpen) return;
    if (editData) {
      setZoneId(editData.zoneId ? String(editData.zoneId) : '');
      setFormData({
        locationId: editData.locationId ? String(editData.locationId) : '',
        type: editData.type || '',
        weight: editData.weight || '',
        quantity: Number(editData.quantity) || 1,
        unit: editData.unit || 'Bình',
        note: editData.note || ''
      });
    } else {
      setZoneId('');
      setFormData({
        locationId: '',
        type: '',
        weight: '',
        quantity: 1,
        unit: 'Bình',
        note: ''
      });
    }
  }, [isOpen, editData]);

  if (!isOpen) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.locationId || !String(formData.type || '').trim()) {
      showToast('Vui lòng chọn Vị trí và nhập Loại bình!', 'error');
      return;
    }
    if ((Number(formData.quantity) || 0) < 1) {
      showToast('Số lượng phải lớn hơn 0!', 'error');
      return;
    }

    setIsSaving(true);
    try {
      if (editData) {
        await updateExtinguisher(editData.id, formData);
        showToast('Cập nhật bình PCCC thành công!', 'success');
      } else {
        await createExtinguisher(formData);
        showToast('Thêm mới bình PCCC thành công!', 'success');
      }
      onClose();
    } catch (err) {
      showToast(err?.message || 'Lỗi khi lưu dữ liệu!', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: 620 }}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Flame size={20} color="var(--muji-crimson)" />
            <span>{editData ? 'Cập nhật bình chữa cháy' : 'Thêm bình chữa cháy mới'}</span>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="form-grid-2" style={{ gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <LayoutGrid size={13} /> Chọn Khu Vực (*)
                </label>
                <select
                  className="form-select"
                  value={zoneId}
                  onChange={e => {
                    setZoneId(e.target.value);
                    setFormData(prev => ({ ...prev, locationId: '' }));
                  }}
                >
                  <option value="">-- Chọn Khu vực --</option>
                  {zones.map(z => (
                    <option key={z.id} value={String(z.id)}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <MapPin size={13} /> Vị trí cụ thể (*)
                </label>
                <select
                  className="form-select"
                  value={formData.locationId}
                  onChange={e => setFormData(prev => ({ ...prev, locationId: e.target.value }))}
                  disabled={!zoneId}
                >
                  <option value="">-- Chọn Vị trí --</option>
                  {filteredLocations.map(l => (
                    <option key={l.id} value={String(l.id)}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-grid-2" style={{ gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Flame size={13} /> Loại bình (*)
                </label>
                <input
                  type="text"
                  className="form-input"
                  list="fire-type-suggestions"
                  value={formData.type}
                  onChange={e => setFormData(prev => ({ ...prev, type: e.target.value }))}
                  placeholder="VD: CO2, Bột..."
                />
                <datalist id="fire-type-suggestions">
                  {typeSuggestions.map(t => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Scale size={13} /> Trọng lượng
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={formData.weight}
                  onChange={e => setFormData(prev => ({ ...prev, weight: e.target.value }))}
                  placeholder="VD: 3, 4, 8..."
                />
              </div>
            </div>

            <div className="form-grid-2" style={{ gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Hash size={13} /> Số lượng (*)
                </label>
                <input
                  type="number"
                  min="1"
                  className="form-input"
                  value={formData.quantity}
                  onChange={e =>
                    setFormData(prev => ({
                      ...prev,
                      quantity: parseInt(e.target.value, 10) || 1
                    }))
                  }
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Box size={13} /> Đơn vị tính
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={formData.unit}
                  onChange={e => setFormData(prev => ({ ...prev, unit: e.target.value }))}
                  placeholder="VD: Bình, Quả..."
                />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <StickyNote size={13} /> Ghi chú
              </label>
              <input
                type="text"
                className="form-input"
                value={formData.note}
                onChange={e => setFormData(prev => ({ ...prev, note: e.target.value }))}
                placeholder="Ghi chú thêm (nếu có)"
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Hủy bỏ
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              <Save size={16} />
              {isSaving ? 'Đang lưu...' : editData ? 'Cập nhật dữ liệu' : 'Lưu bình mới'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
