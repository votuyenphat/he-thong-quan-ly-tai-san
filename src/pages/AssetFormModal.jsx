// src/pages/AssetFormModal.jsx
// Modal chỉnh sửa thông tin tài sản (kèm Ngày cập nhật & Lý do thay đổi số lượng đồng bộ sang Form C53-HD)
import React, { useState, useEffect } from 'react';
import Modal from '../components/common/Modal';
import ManageOptionsModal from '../components/common/ManageOptionsModal';
import LocationTreeSelector from '../components/common/LocationTreeSelector';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { Save, Calendar, AlertCircle } from 'lucide-react';
import { formatVND } from '../utils/formatters';
import { canonicalStatus, canonicalCondition, canonicalAssetCategory, isFrequentlyTransferredCategory, ASSET_CATEGORIES, cleanText, resolveValidYear } from '../utils/normalize';
import { getTodayISO } from '../utils/c53LedgerHelper';
import { inferDepartmentLocationPath } from '../utils/locationTreeHelper';

export default function AssetFormModal({ isOpen, onClose, asset }) {
  const {
    assets,
    locations,
    updateAsset,
    applyAssetMovement,
    departments,
    assetTypeOptions,
    conditionOptions,
    statusOptions
  } = useAssets();
  const { permissions } = useAuth();

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [optionsTab, setOptionsTab] = useState('types');

  const openOptions = (tab) => {
    setOptionsTab(tab);
    setOptionsOpen(true);
  };

  const [formData, setFormData] = useState({
    name: asset?.name || '',
    type: asset?.type || assetTypeOptions[0] || 'Thiết bị CNTT',
    assetCategory: canonicalAssetCategory(asset?.assetCategory),
    brand: asset?.brand || '',
    quantity: asset?.quantity !== undefined ? asset.quantity : 1,
    unit: asset?.unit || 'Cái',
    importYear: asset?.importYear || asset?.purchaseYear || (asset?.purchaseDate ? String(asset.purchaseDate).slice(0, 4) : ''),
    exportYear: asset?.exportYear ?? '',
    c53UseYear: asset?.c53UseYear ?? '',
    cost: asset?.cost || '',
    lifespanYears: asset?.lifespanYears ?? '',
    departmentId: asset?.departmentId || '',
    departmentName: asset?.departmentName || '',
    locationPath: asset?.locationPath || '',
    responsiblePerson: asset?.responsiblePerson || '',
    currentUser: asset?.currentUser || '',
    condition: canonicalCondition(asset?.condition) || conditionOptions[0] || 'Tốt',
    status: canonicalStatus(asset?.status) || statusOptions[0] || 'Đang sử dụng',
    notes: asset?.notes || '',
    fundingSource: asset?.fundingSource || '',
    trainingSuitability: asset?.trainingSuitability || 'Phù hợp đào tạo',
    technicalSpecs: asset?.technicalSpecs || '',
    obsoleteReason: asset?.obsoleteReason || '',
    maintenanceStatus: asset?.maintenanceStatus || 'Bình thường'
  });

  // Trạng thái Ngày cập nhật & Lý do thay đổi số lượng (đồng bộ Form C53-HD)
  const [updateDate, setUpdateDate] = useState(getTodayISO());
  const [qtyReasonType, setQtyReasonType] = useState('Điều chuyển');
  const [toDeptId, setToDeptId] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [receiver, setReceiver] = useState('');
  const [changeReasonNote, setChangeReasonNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (asset && isOpen) {
      setFormData({
        name: asset.name || '',
        type: asset.type || assetTypeOptions[0] || 'Thiết bị CNTT',
        assetCategory: canonicalAssetCategory(asset.assetCategory),
        brand: asset.brand || '',
        quantity: asset.quantity !== undefined ? asset.quantity : 1,
        unit: asset.unit || 'Cái',
        importYear: asset.importYear || asset.purchaseYear || (asset.purchaseDate ? String(asset.purchaseDate).slice(0, 4) : ''),
        exportYear: asset.exportYear ?? '',
        c53UseYear: asset.c53UseYear ?? '',
        cost: asset.cost || '',
        lifespanYears: asset.lifespanYears ?? '',
        departmentId: asset.departmentId || '',
        departmentName: asset.departmentName || '',
        locationPath: asset.locationPath || '',
        responsiblePerson: asset.responsiblePerson || '',
        currentUser: asset.currentUser || '',
        condition: canonicalCondition(asset.condition) || conditionOptions[0] || 'Tốt',
        status: canonicalStatus(asset.status) || statusOptions[0] || 'Đang sử dụng',
        notes: asset.notes || '',
        fundingSource: asset.fundingSource || '',
        trainingSuitability: asset.trainingSuitability || 'Phù hợp đào tạo',
        technicalSpecs: asset.technicalSpecs || '',
        obsoleteReason: asset.obsoleteReason || '',
        maintenanceStatus: asset.maintenanceStatus || 'Bình thường'
      });
      setUpdateDate(getTodayISO());
      setQtyReasonType('Điều chuyển');
      const otherDept = departments.find(d => d.id !== asset.departmentId) || departments[0];
      setToDeptId(otherDept?.id || '');
      setToLocation('');
      setReceiver(otherDept?.manager || '');
      setChangeReasonNote('');
      setErrorMsg('');
    }
  }, [asset, isOpen, assetTypeOptions, conditionOptions, statusOptions, departments]);

  const originalQty = Math.max(1, Number(asset?.quantity) || 1);
  const parsedNewQty = Math.max(0, Math.round(Number(formData.quantity ?? originalQty)));
  const isQtyDecreased = parsedNewQty < originalQty;
  const isQtyIncreased = parsedNewQty > originalQty;
  const qtyDiffAbs = Math.abs(parsedNewQty - originalQty);

  const handleDeptChange = (e) => {
    const deptId = e.target.value;
    const dept = departments.find(d => d.id === deptId);
    setFormData(prev => ({
      ...prev,
      departmentId: deptId,
      departmentName: dept ? dept.name : ''
    }));
  };

  const handleToDeptChange = (e) => {
    const dId = e.target.value;
    setToDeptId(dId);
    const dObj = departments.find(d => d.id === dId);
    if (dObj?.manager) setReceiver(dObj.manager);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!formData.name.trim()) return;
    if (!updateDate) {
      setErrorMsg('Vui lòng chọn ngày cập nhật!');
      return;
    }

    const lifespanVal = formData.lifespanYears === '' ? null : Number(formData.lifespanYears);
    const impYear = resolveValidYear(formData.importYear);
    const expYear = resolveValidYear(formData.exportYear) || impYear || null;
    const c53UseYearVal = resolveValidYear(formData.c53UseYear);

    const isFreqTransfer = isFrequentlyTransferredCategory(formData.assetCategory);
    const resolvedLocation = isFreqTransfer
      ? (cleanText(formData.locationPath) || inferDepartmentLocationPath(formData.departmentName, assets, locations))
      : cleanText(formData.locationPath);
    const normalizedFields = {
      ...formData,
      locationPath: resolvedLocation,
      unit: formData.unit?.trim() || 'Cái',
      cost: Number(formData.cost) || 0,
      lifespanYears: lifespanVal,
      importYear: impYear,
      purchaseYear: impYear,
      exportYear: expYear,
      c53UseYear: c53UseYearVal ? String(c53UseYearVal) : '',
      purchaseDate: impYear ? `${impYear}-01-01` : '',
      importDate: impYear ? `${impYear}-01-01` : ''
    };

    // Nếu có thay đổi số lượng -> bắt buộc xử lý theo lý do và ghi vào Form C53-HD
    if (isQtyDecreased) {
      if (qtyReasonType === 'Điều chuyển') {
        if (!toDeptId) {
          setErrorMsg('Vui lòng chọn Phòng/Khoa tiếp nhận khi điều chuyển!');
          return;
        }
        if (!isFreqTransfer && !cleanText(toLocation)) {
          setErrorMsg('Vui lòng chọn nhánh vị trí điều chuyển đến!');
          return;
        }
      }
      const targetToDept = departments.find(d => d.id === toDeptId);
      const resolvedToLocation = isFreqTransfer
        ? (cleanText(toLocation) || inferDepartmentLocationPath(targetToDept?.name || '', assets, locations))
        : cleanText(toLocation);
      applyAssetMovement({
        assetId: asset.id,
        reasonType: qtyReasonType,
        changeQty: qtyDiffAbs,
        updateDate,
        toDepartmentId: toDeptId,
        toDepartmentName: targetToDept?.name || '',
        toLocation: resolvedToLocation,
        receiver: cleanText(receiver),
        note: cleanText(changeReasonNote),
        updatedFields: normalizedFields
      });
    } else if (isQtyIncreased) {
      applyAssetMovement({
        assetId: asset.id,
        reasonType: 'Tăng bổ sung',
        changeQty: qtyDiffAbs,
        updateDate,
        note: cleanText(changeReasonNote) || 'Bổ sung số lượng kiểm kê',
        updatedFields: normalizedFields
      });
    } else {
      updateAsset(asset.id, {
        ...normalizedFields,
        quantity: Math.max(1, parsedNewQty),
        updateDate,
        changeReasonNote: cleanText(changeReasonNote)
      });
    }

    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 600);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Chỉnh Sửa Tài Sản: ${asset?.code}`}
      size="lg"
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Hủy</button>
          <button
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={saved}
            style={saved ? { background: '#059669' } : {}}
          >
            <Save size={16} />
            {saved ? 'Đã lưu!' : 'Lưu thay đổi'}
          </button>
        </>
      }
    >
      {errorMsg && (
        <div style={{
          background: '#fef2f2',
          border: '1px solid #fca5a5',
          color: '#b91c1c',
          padding: '10px 14px',
          borderRadius: 8,
          fontSize: '0.84rem',
          fontWeight: 600,
          marginBottom: 14,
          display: 'flex',
          alignItems: 'center',
          gap: 8
        }}>
          <AlertCircle size={16} />
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* Dòng 0: Ngày cập nhật & Lý do ghi nhận lịch sử */}
        <div className="form-grid-2" style={{
          marginBottom: 14,
          padding: '10px 14px',
          background: '#eff6ff',
          border: '1px solid #bfdbfe',
          borderRadius: 8
        }}>
          <div>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontWeight: 700 }}>
              <Calendar size={14} />
              Ngày cập nhật (*)
            </label>
            <input
              type="date"
              className="form-input"
              value={updateDate}
              onChange={e => setUpdateDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="form-label" style={{ color: '#1e3a8a', fontWeight: 700 }}>
              Ghi chú cập nhật / Lý do biến động
            </label>
            <input
              type="text"
              className="form-input"
              value={changeReasonNote}
              onChange={e => setChangeReasonNote(e.target.value)}
              placeholder="Ghi nhận vào lịch sử & cột Ghi chú Form C53-HD..."
            />
          </div>
        </div>

        {/* Row 1 */}
        <div className="form-grid-2" style={{ marginBottom: 14 }}>
          <div>
            <label className="form-label">Tên tài sản *</label>
            <input
              className="form-input"
              value={formData.name}
              onChange={e => setFormData(p => ({ ...p, name: e.target.value }))}
              required
            />
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="form-label">Loại tài sản</label>
              <button
                type="button"
                onClick={() => openOptions('types')}
                style={{
                  border: 'none',
                  background: 'none',
                  color: '#2563eb',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                + Tùy biến
              </button>
            </div>
            <select
              className="form-select"
              value={formData.type}
              onChange={e => setFormData(p => ({ ...p, type: e.target.value }))}
            >
              {assetTypeOptions.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>

        {/* Row 2: Phân loại quản lý & Nhãn hiệu */}
        <div className="form-grid-2" style={{ marginBottom: 14 }}>
          <div>
            <label className="form-label" style={{ color: '#1e3a8a', fontWeight: 700 }}>
              Phân loại quản lý
            </label>
            <select
              className="form-select"
              value={formData.assetCategory}
              onChange={e => {
                const nextCat = e.target.value;
                setFormData(p => ({
                  ...p,
                  assetCategory: nextCat
                }));
              }}
            >
              <option value="">-- Không phân loại (Để trống) --</option>
              {ASSET_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="form-label">Nhãn hiệu</label>
            <input className="form-input" value={formData.brand} onChange={e => setFormData(p => ({ ...p, brand: e.target.value }))} />
          </div>
        </div>

        {/* Row 3: Số lượng & Đơn vị & Giá trị */}
        <div className="form-grid-4" style={{ marginBottom: 14 }}>
          <div>
            <label className="form-label">Số lượng (Theo kiểm kê) *</label>
            <input
              className="form-input"
              type="number"
              min={0}
              value={formData.quantity}
              onChange={e => setFormData(p => ({ ...p, quantity: e.target.value }))}
              required
            />
          </div>
          <div>
            <label className="form-label">Đơn vị tính</label>
            <input
              className="form-input"
              value={formData.unit}
              placeholder="Cái, Chiếc, Bộ..."
              onChange={e => setFormData(p => ({ ...p, unit: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label">Đơn giá (VNĐ)</label>
            <input
              className="form-input"
              type="number"
              value={formData.cost}
              onChange={e => setFormData(p => ({ ...p, cost: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label">Thành tiền (Tổng giá trị)</label>
            <div style={{
              height: 38,
              padding: '8px 12px',
              borderRadius: 6,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontWeight: 700,
              color: '#059669',
              display: 'flex',
              alignItems: 'center'
            }}>
              {formatVND((Number(formData.cost) || 0) * Math.max(0, Number(formData.quantity) || 0))}
            </div>
          </div>
        </div>

        {/* Khối chọn Lý do bắt buộc khi thay đổi số lượng */}
        {isQtyDecreased && (
          <div style={{
            background: '#fffbeb',
            border: '1.5px solid #f59e0b',
            borderRadius: 10,
            padding: 14,
            marginBottom: 14
          }}>
            <div style={{ fontWeight: 800, color: '#b45309', fontSize: '0.86rem', marginBottom: 8 }}>
              ⚡ Phát hiện giảm số lượng từ {originalQty} xuống {parsedNewQty} (-{qtyDiffAbs} {formData.unit || 'Cái'}) — Vui lòng chọn lý do (*):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: qtyReasonType === 'Điều chuyển' ? 12 : 4 }}>
              {['Điều chuyển', 'Thanh lý', 'Thu hồi', 'Hủy / Giảm'].map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setQtyReasonType(r)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: 20,
                    border: qtyReasonType === r ? '2px solid #d97706' : '1px solid #cbd5e1',
                    background: qtyReasonType === r ? '#fef3c7' : '#ffffff',
                    color: qtyReasonType === r ? '#92400e' : '#334155',
                    fontWeight: qtyReasonType === r ? 700 : 500,
                    fontSize: '0.82rem',
                    cursor: 'pointer'
                  }}
                >
                  {r === 'Điều chuyển' ? 'Điều chuyển (Chọn nhánh đến)' : r}
                </button>
              ))}
            </div>

            {qtyReasonType === 'Điều chuyển' && (
              <div style={{ marginTop: 8, paddingTop: 10, borderTop: '1px dashed #fcd34d' }}>
                <div className="form-grid-2" style={{ marginBottom: 10 }}>
                  <div>
                    <label className="form-label">Phòng / Khoa tiếp nhận (*)</label>
                    <select className="form-select" value={toDeptId} onChange={handleToDeptChange} required>
                      <option value="">-- Chọn Phòng/Khoa nhận --</option>
                      {departments.map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Người tiếp nhận mới</label>
                    <input
                      className="form-input"
                      value={receiver}
                      onChange={e => setReceiver(e.target.value)}
                      placeholder="Tên người nhận..."
                    />
                  </div>
                </div>
                {isFrequentlyTransferredCategory(formData.assetCategory) ? (
                  <div style={{
                    padding: '8px 12px',
                    borderRadius: 6,
                    background: '#f5f3ff',
                    border: '1px solid #ddd6fe',
                    fontSize: '0.82rem',
                    color: '#5b21b6',
                    fontWeight: 600
                  }}>
                    Vị trí tiếp nhận: {departments.find(d => d.id === toDeptId)?.name || 'Theo Phòng/Khoa tiếp nhận'} (Tài sản hay điều chuyển không gắn vị trí cố định)
                  </div>
                ) : (
                  <LocationTreeSelector
                    label="Chọn nhánh vị trí điều chuyển đến (*)"
                    value={toLocation}
                    onChange={val => setToLocation(val)}
                    placeholder="Chọn Cơ sở > Khu > Tầng > Phòng điều chuyển đến..."
                    required
                    marginBottom={0}
                  />
                )}
              </div>
            )}

            <div style={{ fontSize: '0.78rem', color: '#92400e', marginTop: 8 }}>
              ➜ Trên Form C53-HD năm nay: cột <strong>Theo kiểm kê = {parsedNewQty}</strong>, <strong>Chênh lệch = -{qtyDiffAbs}</strong>
              {parsedNewQty === 0 ? ' (Sang năm sau dòng này sẽ tự biến mất khỏi Form).' : '.'}
            </div>
          </div>
        )}

        {isQtyIncreased && (
          <div style={{
            background: '#ecfdf5',
            border: '1.5px solid #10b981',
            borderRadius: 10,
            padding: '10px 14px',
            marginBottom: 14,
            fontSize: '0.82rem',
            color: '#065f46'
          }}>
            <strong>⚡ Tăng số lượng từ {originalQty} lên {parsedNewQty} (+{qtyDiffAbs} {formData.unit || 'Cái'}):</strong>
            {' '}Cột <strong>Theo kiểm kê</strong> trên Form C53-HD sẽ cập nhật thành <strong>{parsedNewQty}</strong> (Chênh lệch <strong>+{qtyDiffAbs}</strong>). Hãy nhập lý do ở ô "Ghi chú cập nhật" phía trên.
          </div>
        )}

        {/* Row 3b: Năm nhập, Năm xuất, Năm sử dụng (C53) & Thời hạn sử dụng */}
        <div className="form-grid-4" style={{ marginBottom: 14 }}>
          <div>
            <label className="form-label">Năm nhập kho</label>
            <input
              className="form-input"
              type="number"
              min={1990}
              max={2100}
              placeholder="VD: 2026"
              value={formData.importYear}
              onChange={e => setFormData(p => ({ ...p, importYear: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label">Năm xuất kho</label>
            <input
              className="form-input"
              type="number"
              min={1990}
              max={2100}
              placeholder="Theo năm nhập kho"
              value={formData.exportYear}
              onChange={e => setFormData(p => ({ ...p, exportYear: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label">Năm SD (Biên bản C53)</label>
            <input
              className="form-input"
              type="number"
              min={1990}
              max={2100}
              placeholder="Trống = không hiện"
              value={formData.c53UseYear}
              onChange={e => setFormData(p => ({ ...p, c53UseYear: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              Thời hạn SD (năm)
              <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 400 }}>— vô hạn</span>
            </label>
            <input
              className="form-input"
              type="number"
              min={1}
              placeholder="Trống = vô hạn"
              value={formData.lifespanYears}
              onChange={e => setFormData(p => ({ ...p, lifespanYears: e.target.value }))}
            />
          </div>
        </div>

        {/* Row 4 */}
        {!isQtyDecreased && (
          <div className="form-grid-2" style={{ marginBottom: 14 }}>
            <div>
              <label className="form-label">Phòng/Ban quản lý</label>
              <select
                className="form-select"
                value={formData.departmentId}
                onChange={handleDeptChange}
                disabled={!permissions?.isSuperAdmin}
                title={!permissions?.isSuperAdmin ? 'Không thể tự ý đổi phòng/ban quản lý (vui lòng dùng chức năng Điều chuyển tài sản)' : ''}
              >
                <option value="">-- Chọn phòng ban --</option>
                {!permissions?.isSuperAdmin && formData.departmentId && !departments.some(d => d.id === formData.departmentId) && (
                  <option value={formData.departmentId}>{formData.departmentName || formData.departmentId}</option>
                )}
                {departments.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              {isFrequentlyTransferredCategory(formData.assetCategory) ? (
                <div>
                  <label className="form-label">Vị trí cụ thể</label>
                  <div style={{
                    minHeight: 38,
                    padding: '8px 12px',
                    borderRadius: 6,
                    background: '#f5f3ff',
                    border: '1px solid #ddd6fe',
                    color: '#5b21b6',
                    fontWeight: 600,
                    fontSize: '0.86rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8
                  }}>
                    <span>{formData.departmentName || 'Theo Phòng/Ban quản lý'}</span>
                    <span style={{ fontSize: '0.72rem', fontWeight: 500, color: '#7c3aed' }}>
                      Không cố định vị trí
                    </span>
                  </div>
                </div>
              ) : (
                <LocationTreeSelector
                  label="Vị trí cụ thể"
                  value={formData.locationPath}
                  onChange={(val) => setFormData(p => ({ ...p, locationPath: val }))}
                  placeholder="VD: Cơ sở 1 > Khu A > Tầng 1 > Phòng 101"
                  marginBottom={0}
                />
              )}
            </div>
          </div>
        )}

        {/* Row 5 */}
        <div className="form-grid-2" style={{ marginBottom: 14 }}>
          <div>
            <label className="form-label">Người chịu trách nhiệm</label>
            <input
              className="form-input"
              value={formData.responsiblePerson}
              onChange={e => setFormData(p => ({ ...p, responsiblePerson: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label">Người sử dụng</label>
            <input
              className="form-input"
              value={formData.currentUser}
              onChange={e => setFormData(p => ({ ...p, currentUser: e.target.value }))}
            />
          </div>
        </div>

        {/* Row 6 */}
        <div className="form-grid-2" style={{ marginBottom: 14 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="form-label">Tình trạng hiện tại</label>
              <button
                type="button"
                onClick={() => openOptions('conditions')}
                style={{
                  border: 'none',
                  background: 'none',
                  color: '#2563eb',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                + Tùy biến
              </button>
            </div>
            <select
              className="form-select"
              value={formData.condition}
              onChange={e => setFormData(p => ({ ...p, condition: e.target.value }))}
            >
              {conditionOptions.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="form-label">Trạng thái sử dụng</label>
              <button
                type="button"
                onClick={() => openOptions('statuses')}
                style={{
                  border: 'none',
                  background: 'none',
                  color: '#2563eb',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                + Tùy biến
              </button>
            </div>
            <select
              className="form-select"
              value={formData.status}
              onChange={e => setFormData(p => ({ ...p, status: e.target.value }))}
            >
              {statusOptions.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>

        {/* Row 7: Đánh giá Đào tạo & Bảo trì */}
        <div className="form-grid-2" style={{ marginBottom: 14, background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}>
          <div>
            <label className="form-label" style={{ color: '#1e3a8a', fontWeight: 700 }}>
              Mức độ phù hợp đào tạo
            </label>
            <select
              className="form-select"
              value={formData.trainingSuitability}
              onChange={e => setFormData(p => ({ ...p, trainingSuitability: e.target.value }))}
            >
              <option value="Phù hợp đào tạo">✓ Phù hợp đào tạo</option>
              <option value="Cần nâng cấp">⚠ Cần nâng cấp / Bổ sung</option>
              <option value="Lạc hậu / Không phù hợp đào tạo">⛔ Lạc hậu / Không phù hợp đào tạo</option>
            </select>
          </div>
          <div>
            <label className="form-label" style={{ color: '#1e3a8a', fontWeight: 700 }}>
              Tình trạng bảo trì / sửa chữa
            </label>
            <select
              className="form-select"
              value={formData.maintenanceStatus}
              onChange={e => setFormData(p => ({ ...p, maintenanceStatus: e.target.value }))}
            >
              <option value="Bình thường">Bình thường</option>
              <option value="Cần bảo dưỡng định kỳ">Cần bảo dưỡng định kỳ</option>
              <option value="Hỏng chờ sửa chữa">Hỏng chờ sửa chữa</option>
              <option value="Hỏng không thể sửa">Hỏng không thể sửa (Đề xuất hủy/thanh lý)</option>
            </select>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="form-label">Cấu hình / Thông số kỹ thuật</label>
            <input
              className="form-input"
              value={formData.technicalSpecs}
              onChange={e => setFormData(p => ({ ...p, technicalSpecs: e.target.value }))}
              placeholder="VD: Core 2 Duo E7500, RAM 2GB, HDD 160GB, OS Win 7..."
            />
          </div>
          {formData.trainingSuitability === 'Lạc hậu / Không phù hợp đào tạo' && (
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" style={{ color: '#dc2626' }}>
                Lý do không phù hợp cho đào tạo
              </label>
              <input
                className="form-input"
                style={{ borderColor: '#fca5a5', background: '#fff5f5' }}
                value={formData.obsoleteReason}
                onChange={e => setFormData(p => ({ ...p, obsoleteReason: e.target.value }))}
                placeholder="VD: Cấu hình yếu, không cài đặt được AutoCAD 2026 và MATLAB môn Thực hành cơ khí..."
              />
            </div>
          )}
        </div>

        {/* Notes */}
        <div style={{ marginBottom: 4 }}>
          <label className="form-label">Ghi chú cố định của tài sản</label>
          <textarea
            className="form-input"
            rows={2}
            value={formData.notes}
            onChange={e => setFormData(p => ({ ...p, notes: e.target.value }))}
            style={{ resize: 'vertical' }}
          />
        </div>
      </form>

      <ManageOptionsModal
        isOpen={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        initialTab={optionsTab}
      />
    </Modal>
  );
}
