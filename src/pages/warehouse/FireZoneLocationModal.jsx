// src/pages/warehouse/FireZoneLocationModal.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { X, Plus, Edit2, Trash2, Map, MapPin, Save } from 'lucide-react';
import { useWarehouseFire } from '../../context/WarehouseFireContext';
import { showToast } from '../../utils/toastBus';

export default function FireZoneLocationModal({ isOpen, onClose, canEdit = true }) {
  const {
    zones,
    locations,
    createZone,
    updateZone,
    deleteZone,
    createLocation,
    updateLocation,
    deleteLocation
  } = useWarehouseFire();

  const [selectedZoneId, setSelectedZoneId] = useState(null);
  const [zoneInput, setZoneInput] = useState({ id: null, name: '' });
  const [locationInput, setLocationInput] = useState({ id: null, name: '' });

  useEffect(() => {
    if (isOpen) {
      setSelectedZoneId(null);
      setZoneInput({ id: null, name: '' });
      setLocationInput({ id: null, name: '' });
    }
  }, [isOpen]);

  const selectedZone = useMemo(
    () => zones.find(z => Number(z.id) === Number(selectedZoneId)) || null,
    [zones, selectedZoneId]
  );

  const zoneLocations = useMemo(() => {
    if (!selectedZone) return [];
    return locations.filter(l => Number(l.zoneId) === Number(selectedZone.id));
  }, [locations, selectedZone]);

  if (!isOpen) return null;

  const handleSaveZone = async () => {
    if (!zoneInput.name.trim()) return;
    try {
      if (zoneInput.id) {
        await updateZone(zoneInput.id, { name: zoneInput.name });
        showToast('Đã cập nhật Khu vực!', 'success');
      } else {
        const created = await createZone({ name: zoneInput.name, description: '' });
        setSelectedZoneId(created.id);
        showToast('Đã thêm Khu vực mới!', 'success');
      }
      setZoneInput({ id: null, name: '' });
    } catch (err) {
      showToast(err?.message || 'Lỗi khi lưu Khu vực', 'error');
    }
  };

  const handleDeleteZone = async (id) => {
    if (!window.confirm('Xóa khu vực này? (Chỉ xóa được khi không còn vị trí bên trong)')) return;
    try {
      await deleteZone(id);
      if (Number(selectedZoneId) === Number(id)) {
        setSelectedZoneId(null);
      }
      showToast('Đã xóa Khu vực', 'info');
    } catch (err) {
      showToast(err?.message || 'Không thể xóa khu vực đang chứa dữ liệu!', 'error');
    }
  };

  const handleSaveLocation = async () => {
    if (!locationInput.name.trim() || !selectedZone) return;
    try {
      if (locationInput.id) {
        await updateLocation(locationInput.id, {
          name: locationInput.name,
          zoneId: selectedZone.id
        });
        showToast('Đã cập nhật Vị trí!', 'success');
      } else {
        await createLocation({
          name: locationInput.name,
          zoneId: selectedZone.id
        });
        showToast('Đã thêm Vị trí mới!', 'success');
      }
      setLocationInput({ id: null, name: '' });
    } catch (err) {
      showToast(err?.message || 'Lỗi khi lưu Vị trí', 'error');
    }
  };

  const handleDeleteLocation = async (id) => {
    if (!window.confirm('Bạn có chắc muốn xóa vị trí này?')) return;
    try {
      await deleteLocation(id);
      showToast('Đã xóa Vị trí', 'info');
    } catch (err) {
      showToast(err?.message || 'Không thể xóa vị trí đang có bình chữa cháy!', 'error');
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }} onClick={onClose}>
      <div
        className="modal-content modal-lg"
        style={{ maxWidth: 880, maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Map size={20} color="var(--muji-crimson)" />
            <span>Quản lý Khu vực &amp; Vị trí PCCC</span>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <div
          className="form-grid-2"
          style={{
            flex: 1,
            minHeight: 360,
            overflow: 'hidden',
            gap: 0,
            padding: 0
          }}
        >
          {/* CỘT TRÁI: KHU VỰC */}
          <div
            style={{
              borderRight: '1px solid var(--border-light)',
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              background: '#ffffff'
            }}
          >
            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 12 }}>
              Danh sách Khu vực ({zones.length})
            </div>

            {canEdit && (
              <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Nhập tên khu vực mới..."
                  value={zoneInput.name}
                  onChange={e => setZoneInput(prev => ({ ...prev, name: e.target.value }))}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveZone();
                    }
                  }}
                />
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveZone} title={zoneInput.id ? 'Lưu' : 'Thêm'}>
                  {zoneInput.id ? <Save size={16} /> : <Plus size={16} />}
                </button>
                {zoneInput.id && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setZoneInput({ id: null, name: '' })}
                    title="Hủy sửa"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            )}

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 4 }}>
              {zones.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem', textAlign: 'center', padding: 24 }}>
                  Chưa có khu vực nào.
                </div>
              ) : (
                zones.map(z => {
                  const isActive = Number(selectedZone?.id) === Number(z.id);
                  const locCount = locations.filter(l => Number(l.zoneId) === Number(z.id)).length;
                  return (
                    <div
                      key={z.id}
                      onClick={() => {
                        setSelectedZoneId(z.id);
                        setLocationInput({ id: null, name: '' });
                      }}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid',
                        borderColor: isActive ? 'var(--muji-crimson)' : 'var(--border-light)',
                        background: isActive ? 'var(--muji-crimson-soft)' : 'var(--bg-elevated)',
                        cursor: 'pointer'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: isActive ? 'var(--muji-crimson)' : 'var(--text-main)' }}>
                          {z.name}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                          {locCount} vị trí
                        </div>
                      </div>

                      {canEdit && (
                        <div style={{ display: 'flex', gap: 4 }} onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => setZoneInput({ id: z.id, name: z.name })}
                            title="Sửa khu vực"
                          >
                            <Edit2 size={14} color="var(--info)" />
                          </button>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => handleDeleteZone(z.id)}
                            title="Xóa khu vực"
                          >
                            <Trash2 size={14} color="var(--danger)" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* CỘT PHẢI: VỊ TRÍ */}
          <div
            style={{
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              background: 'var(--bg-elevated)'
            }}
          >
            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 12 }}>
              Vị trí thuộc{' '}
              {selectedZone ? (
                <span style={{ color: 'var(--muji-crimson)' }}>[{selectedZone.name}] ({zoneLocations.length})</span>
              ) : (
                '...'
              )}
            </div>

            {!selectedZone ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.88rem', fontStyle: 'italic' }}>
                Hãy chọn một Khu vực ở cột bên trái
              </div>
            ) : (
              <>
                {canEdit && (
                  <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Nhập tên vị trí..."
                      value={locationInput.name}
                      onChange={e => setLocationInput(prev => ({ ...prev, name: e.target.value }))}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveLocation();
                        }
                      }}
                    />
                    <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveLocation} title={locationInput.id ? 'Lưu' : 'Thêm'}>
                      {locationInput.id ? <Save size={16} /> : <Plus size={16} />}
                    </button>
                    {locationInput.id && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setLocationInput({ id: null, name: '' })}
                        title="Hủy sửa"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                )}

                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 4 }}>
                  {zoneLocations.length === 0 ? (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem', textAlign: 'center', padding: 24 }}>
                      Chưa có vị trí nào trong khu vực này.
                    </div>
                  ) : (
                    zoneLocations.map(l => (
                      <div
                        key={l.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px 12px',
                          background: '#ffffff',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-light)'
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', fontWeight: 500 }}>
                          <MapPin size={14} color="var(--muji-cedar)" />
                          {l.name}
                        </span>
                        {canEdit && (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() => setLocationInput({ id: l.id, name: l.name })}
                              title="Sửa vị trí"
                            >
                              <Edit2 size={14} color="var(--info)" />
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() => handleDeleteLocation(l.id)}
                              title="Xóa vị trí"
                            >
                              <Trash2 size={14} color="var(--danger)" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
