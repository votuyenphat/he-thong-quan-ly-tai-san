// src/pages/AssetChangeModal.jsx
// Hộp thoại thay đổi số lượng / Điều chuyển / Thu hồi / Thanh lý trực tiếp từ Danh mục tài sản
// Tự động tính toán và cập nhật sang Biên bản Kiểm kê Mẫu C53-HD & Lịch sử Mã QR

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Modal from '../components/common/Modal';
import LocationTreeSelector from '../components/common/LocationTreeSelector';
import { useAssets } from '../context/AssetContext';
import { getTodayISO, formatDateVN } from '../utils/c53LedgerHelper';
import { formatShortLocation } from '../utils/inventorySlipHelper';
import { cleanText } from '../utils/normalize';
import {
  ArrowLeftRight,
  RotateCcw,
  FileX,
  PlusCircle,
  MinusCircle,
  Plus,
  Minus,
  Calendar,
  CheckCircle,
  ClipboardCheck
} from 'lucide-react';

const QUICK_INCREASE_OPTIONS = [1, 2, 3, 5, 10, 20, 50];

const REASON_OPTIONS = [
  { id: 'Điều chuyển', label: 'Điều chuyển đi nơi khác (Chọn nhánh điều chuyển)', icon: ArrowLeftRight, color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe', direction: 'down' },
  { id: 'Thanh lý', label: 'Thanh lý tài sản', icon: FileX, color: '#dc2626', bg: '#fef2f2', border: '#fecaca', direction: 'down' },
  { id: 'Thu hồi', label: 'Thu hồi về kho quản lý', icon: RotateCcw, color: '#d97706', bg: '#fffbeb', border: '#fde68a', direction: 'down' },
  { id: 'Tăng bổ sung', label: 'Tăng số lượng (Trang bị thêm / Kiểm kê thừa)', icon: PlusCircle, color: '#059669', bg: '#ecfdf5', border: '#a7f3d0', direction: 'up' },
  { id: 'Hủy / Giảm', label: 'Ghi giảm khác (Hư hỏng hủy bỏ / Thất lạc)', icon: MinusCircle, color: '#475569', bg: '#f8fafc', border: '#cbd5e1', direction: 'down' }
];

export default function AssetChangeModal({ isOpen, onClose, asset, initialReason = 'Điều chuyển' }) {
  const { departments, applyAssetMovement } = useAssets();

  const maxQty = Math.max(1, Number(asset?.quantity) || 1);
  const unit = cleanText(asset?.unit) || 'Cái';

  const [reasonType, setReasonType] = useState(initialReason);
  const [changeQty, setChangeQty] = useState('1');
  const [targetTotalDraft, setTargetTotalDraft] = useState(String(maxQty + 1));
  const [updateDate, setUpdateDate] = useState(getTodayISO());
  const [toDeptId, setToDeptId] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [receiver, setReceiver] = useState('');
  const [liquidationMethod, setLiquidationMethod] = useState('Thanh lý theo quy định');
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const departmentsRef = useRef(departments);
  departmentsRef.current = departments;

  useEffect(() => {
    if (isOpen && asset) {
      const initQty = Math.max(1, Number(asset.quantity) || 1);
      setReasonType(initialReason || 'Điều chuyển');
      setChangeQty('1');
      setTargetTotalDraft(String(initQty + 1));
      setUpdateDate(getTodayISO());
      const deptList = departmentsRef.current || [];
      const defaultOtherDept = deptList.find(d => d.id !== asset.departmentId) || deptList[0];
      setToDeptId(defaultOtherDept?.id || '');
      setToLocation('');
      setReceiver(defaultOtherDept?.manager || '');
      setLiquidationMethod('Thanh lý theo quy định');
      setNote('');
      setErrorMsg('');
    }
  }, [isOpen, asset?.id, initialReason]);

  const selectedToDept = useMemo(
    () => departments.find(d => d.id === toDeptId) || null,
    [departments, toDeptId]
  );

  const handleToDeptChange = (e) => {
    const nextId = e.target.value;
    setToDeptId(nextId);
    const found = departments.find(d => d.id === nextId);
    if (found?.manager) {
      setReceiver(found.manager);
    }
  };

  if (!asset) return null;

  const isIncrease = reasonType === 'Tăng bổ sung';
  const parsedChangeQty = Math.round(Number(changeQty));
  const safeQty = isIncrease
    ? Math.max(1, Math.min(99999, Number.isFinite(parsedChangeQty) && parsedChangeQty > 0 ? parsedChangeQty : 1))
    : Math.max(1, Math.min(maxQty, Number.isFinite(parsedChangeQty) && parsedChangeQty > 0 ? parsedChangeQty : 1));

  const resultingActualQty = isIncrease ? maxQty + safeQty : maxQty - safeQty;
  const previewDiff = isIncrease ? `+${safeQty}` : `-${safeQty}`;
  const dateVN = formatDateVN(updateDate);

  const applyQtyValue = (nextVal) => {
    const clamped = isIncrease
      ? Math.max(1, Math.min(99999, Math.round(Number(nextVal) || 1)))
      : Math.max(1, Math.min(maxQty, Math.round(Number(nextVal) || 1)));
    setChangeQty(String(clamped));
    setTargetTotalDraft(String(maxQty + clamped));
    setErrorMsg('');
  };

  const handleChangeQtyInput = (e) => {
    const raw = e.target.value;
    if (raw === '') {
      setChangeQty('');
      return;
    }
    const digitsOnly = raw.replace(/[^\d]/g, '');
    if (digitsOnly === '') {
      setChangeQty('');
      return;
    }
    let num = parseInt(digitsOnly, 10);
    if (!isIncrease && num > maxQty) num = maxQty;
    if (isIncrease && num > 99999) num = 99999;
    setChangeQty(String(num));
    if (num >= 1) {
      setTargetTotalDraft(String(maxQty + num));
    }
    setErrorMsg('');
  };

  const handleChangeQtyBlur = () => {
    applyQtyValue(changeQty);
  };

  const handleTargetTotalInput = (e) => {
    const raw = e.target.value;
    if (raw === '') {
      setTargetTotalDraft('');
      return;
    }
    const digitsOnly = raw.replace(/[^\d]/g, '');
    setTargetTotalDraft(digitsOnly);
    const num = parseInt(digitsOnly, 10);
    if (Number.isFinite(num) && num > maxQty) {
      const diff = Math.min(99999, num - maxQty);
      setChangeQty(String(diff));
      setErrorMsg('');
    }
  };

  const handleTargetTotalBlur = () => {
    const num = parseInt(targetTotalDraft, 10);
    if (!Number.isFinite(num) || num <= maxQty) {
      setTargetTotalDraft(String(maxQty + safeQty));
      return;
    }
    const diff = Math.min(99999, num - maxQty);
    setChangeQty(String(diff));
    setTargetTotalDraft(String(maxQty + diff));
  };

  const previewNoteText = (() => {
    const extra = cleanText(note) ? `: ${cleanText(note)}` : '';
    if (reasonType === 'Điều chuyển') {
      const destDeptName = selectedToDept?.name || 'Đơn vị nhận';
      const shortLoc = toLocation ? formatShortLocation(toLocation) : '';
      return `Điều chuyển ${safeQty} ${unit} đến ${destDeptName}${shortLoc && shortLoc !== '---' ? ` (${shortLoc})` : ''} (${dateVN})${extra}`;
    }
    if (reasonType === 'Thanh lý') {
      return `Thanh lý ${safeQty} ${unit} (${dateVN})${extra}`;
    }
    if (reasonType === 'Thu hồi') {
      return `Thu hồi ${safeQty} ${unit} về kho (${dateVN})${extra}`;
    }
    if (reasonType === 'Tăng bổ sung') {
      return `Tăng +${safeQty} ${unit} (${dateVN})${extra}`;
    }
    return `Giảm ${safeQty} ${unit} (${dateVN})${extra}`;
  })();

  const handleSubmit = (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!updateDate) {
      setErrorMsg('Vui lòng chọn ngày cập nhật!');
      return;
    }

    const submittedQty = Math.round(Number(changeQty));
    if (!changeQty || !Number.isFinite(submittedQty) || submittedQty < 1) {
      setErrorMsg('Vui lòng nhập số lượng hợp lệ (tối thiểu 1)!');
      return;
    }

    if (!isIncrease && submittedQty > maxQty) {
      setErrorMsg(`Số lượng chuyển / giảm không được vượt quá số lượng hiện tại (${maxQty} ${unit})!`);
      return;
    }

    if (isIncrease && targetTotalDraft !== '' && parseInt(targetTotalDraft, 10) <= maxQty) {
      setErrorMsg(`Tổng số lượng mới phải lớn hơn số lượng hiện tại (${maxQty} ${unit})!`);
      return;
    }

    if (reasonType === 'Điều chuyển') {
      if (!toDeptId) {
        setErrorMsg('Vui lòng chọn Phòng/Khoa tiếp nhận tài sản điều chuyển!');
        return;
      }
      if (!cleanText(toLocation)) {
        setErrorMsg('Vui lòng chọn nhánh vị trí điều chuyển đến trên cây vị trí!');
        return;
      }
    }

    applyAssetMovement({
      assetId: asset.id,
      reasonType,
      changeQty: safeQty,
      updateDate,
      toDepartmentId: toDeptId,
      toDepartmentName: selectedToDept?.name || '',
      toLocation: cleanText(toLocation),
      receiver: cleanText(receiver),
      liquidationMethod,
      note: cleanText(note)
    });

    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={`Cập Nhật Biến Động & Số Lượng: ${asset.code}`}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit}>
            <CheckCircle size={16} />
            Xác nhận cập nhật & Đồng bộ Form C53-HD
          </button>
        </>
      }
    >
      {/* Tóm tắt tài sản đang chọn */}
      <div style={{
        background: '#eff6ff',
        border: '1px solid #bfdbfe',
        borderRadius: 10,
        padding: '12px 16px',
        marginBottom: 16
      }}>
        <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '1rem' }}>
          {asset.name}
        </div>
        <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <span>Mã TS: <strong style={{ color: '#1e3a8a', fontFamily: 'monospace' }}>{asset.code}</strong></span>
          <span>Số lượng hiện tại: <strong style={{ color: '#1d4ed8' }}>{maxQty} {unit}</strong></span>
          <span>Đơn vị: <strong>{asset.departmentName}</strong></span>
          <span>Vị trí: <strong>{asset.locationPath}</strong></span>
        </div>
      </div>

      {errorMsg && (
        <div style={{
          background: '#fef2f2',
          border: '1px solid #fca5a5',
          color: '#b91c1c',
          padding: '10px 14px',
          borderRadius: 8,
          fontSize: '0.85rem',
          fontWeight: 600,
          marginBottom: 14
        }}>
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* Chọn Ngày cập nhật & Số lượng biến động */}
        <div className="form-grid-2" style={{ marginBottom: 16 }}>
          <div>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a' }}>
              <Calendar size={15} />
              Ngày cập nhật biến động (*)
            </label>
            <input
              type="date"
              className="form-input"
              value={updateDate}
              onChange={(e) => setUpdateDate(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{isIncrease ? `Số lượng tăng thêm (${unit}) *` : `Số lượng chuyển / giảm (${unit}) *`}</span>
              {isIncrease ? (
                <span style={{ fontSize: '0.75rem', color: '#059669', fontWeight: 600 }}>
                  Sau tăng: <strong>{resultingActualQty} {unit}</strong>
                </span>
              ) : (
                <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                  Tối đa: <strong>{maxQty} {unit}</strong>
                </span>
              )}
            </label>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyQtyValue(safeQty - 1)}
                disabled={safeQty <= 1}
                title="Giảm 1"
                style={{
                  width: 36,
                  height: 38,
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  opacity: safeQty <= 1 ? 0.45 : 1
                }}
              >
                <Minus size={15} />
              </button>
              <input
                type="text"
                inputMode="numeric"
                className="form-input"
                value={changeQty}
                onChange={handleChangeQtyInput}
                onBlur={handleChangeQtyBlur}
                onFocus={(e) => e.target.select()}
                placeholder="Nhập SL..."
                style={{ textAlign: 'center', fontWeight: 700 }}
                required
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyQtyValue(safeQty + 1)}
                disabled={!isIncrease && safeQty >= maxQty}
                title="Tăng 1"
                style={{
                  width: 36,
                  height: 38,
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  opacity: (!isIncrease && safeQty >= maxQty) ? 0.45 : 1
                }}
              >
                <Plus size={15} />
              </button>
              {!isIncrease && maxQty > 1 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => applyQtyValue(maxQty)}
                  style={{ whiteSpace: 'nowrap', height: 38 }}
                >
                  Chọn hết ({maxQty})
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Chọn Lý do thay đổi */}
        <div style={{ marginBottom: 16 }}>
          <label className="form-label" style={{ fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>
            Chọn lý do thay đổi số lượng (*)
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 8 }}>
            {REASON_OPTIONS.map(opt => {
              const Icon = opt.icon;
              const selected = reasonType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setReasonType(opt.id);
                    if (opt.direction === 'down' && Number(changeQty) > maxQty) {
                      setChangeQty(String(maxQty));
                      setTargetTotalDraft(String(maxQty + maxQty));
                    } else if (opt.direction === 'up') {
                      const cur = Math.max(1, Math.round(Number(changeQty) || 1));
                      setTargetTotalDraft(String(maxQty + cur));
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    border: selected ? `2px solid ${opt.color}` : '1px solid #e2e8f0',
                    background: selected ? opt.bg : '#ffffff',
                    color: selected ? opt.color : '#334155',
                    fontWeight: selected ? 700 : 500,
                    fontSize: '0.83rem',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Icon size={16} color={selected ? opt.color : '#64748b'} style={{ flexShrink: 0 }} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Nếu là TĂNG BỔ SUNG -> chọn nhanh số lượng tăng hoặc nhập tổng số lượng mới */}
        {isIncrease && (
          <div style={{
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            borderRadius: 10,
            padding: 14,
            marginBottom: 16
          }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 10
            }}>
              <div style={{ fontWeight: 700, color: '#065f46', fontSize: '0.88rem' }}>
                Chọn số lượng tăng thêm (nhập tùy ý hoặc chọn nhanh)
              </div>
              <div style={{ fontSize: '0.8rem', color: '#047857', fontWeight: 600 }}>
                {maxQty} + <strong>{safeQty}</strong> = <strong>{resultingActualQty} {unit}</strong>
              </div>
            </div>

            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12
            }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 600, marginRight: 2 }}>
                  Chọn nhanh:
                </span>
                {QUICK_INCREASE_OPTIONS.map(qtyOpt => {
                  const isActive = safeQty === qtyOpt && changeQty !== '';
                  return (
                    <button
                      key={qtyOpt}
                      type="button"
                      onClick={() => applyQtyValue(qtyOpt)}
                      style={{
                        padding: '5px 11px',
                        borderRadius: 999,
                        border: isActive ? '1.5px solid #059669' : '1px solid #6ee7b7',
                        background: isActive ? '#059669' : '#ffffff',
                        color: isActive ? '#ffffff' : '#065f46',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      +{qtyOpt}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <label
                  htmlFor="asset-change-target-total"
                  style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 600, whiteSpace: 'nowrap' }}
                >
                  Hoặc nhập tổng mới:
                </label>
                <input
                  id="asset-change-target-total"
                  type="text"
                  inputMode="numeric"
                  className="form-input"
                  value={targetTotalDraft}
                  onChange={handleTargetTotalInput}
                  onBlur={handleTargetTotalBlur}
                  onFocus={(e) => e.target.select()}
                  style={{
                    width: 84,
                    padding: '5px 8px',
                    textAlign: 'center',
                    fontWeight: 700,
                    borderColor: '#6ee7b7',
                    background: '#ffffff'
                  }}
                  title={`Nhập tổng số lượng mới sau khi tăng (lớn hơn ${maxQty})`}
                />
                <span style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 600 }}>
                  {unit}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Nếu là ĐIỀU CHUYỂN -> bắt buộc chọn Phòng/Khoa đến & Nhánh vị trí điều chuyển */}
        {reasonType === 'Điều chuyển' && (
          <div style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            padding: 14,
            marginBottom: 16
          }}>
            <div style={{ fontWeight: 700, color: '#1e3a8a', fontSize: '0.88rem', marginBottom: 10 }}>
              Thông tin nơi tiếp nhận điều chuyển (*)
            </div>
            <div className="form-grid-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="form-label">Phòng / Khoa tiếp nhận (*)</label>
                <select
                  className="form-select"
                  value={toDeptId}
                  onChange={handleToDeptChange}
                  required
                >
                  <option value="">-- Chọn Phòng/Khoa nhận --</option>
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Người tiếp nhận tại đơn vị mới</label>
                <input
                  type="text"
                  className="form-input"
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                  placeholder="Tên cán bộ nhận bàn giao..."
                />
              </div>
            </div>

            <LocationTreeSelector
              label="Chọn nhánh vị trí điều chuyển đến (*)"
              value={toLocation}
              onChange={(val) => setToLocation(val)}
              placeholder="Nhấn mở sơ đồ cây 4 cấp để chọn Cơ sở > Khu > Tầng > Phòng nhận..."
              required
              marginBottom={0}
            />
          </div>
        )}

        {/* Nếu là THANH LÝ -> chọn hình thức */}
        {reasonType === 'Thanh lý' && (
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Hình thức thanh lý</label>
            <select
              className="form-select"
              value={liquidationMethod}
              onChange={(e) => setLiquidationMethod(e.target.value)}
            >
              <option value="Thanh lý theo quy định">Thanh lý theo quy định</option>
              <option value="Bán thanh lý / đấu giá">Bán thanh lý / đấu giá</option>
              <option value="Tiêu hủy tài sản hỏng">Tiêu hủy tài sản hỏng</option>
            </select>
          </div>
        )}

        {/* Ghi chú chi tiết */}
        <div style={{ marginBottom: 16 }}>
          <label className="form-label">
            Ghi chú chi tiết lý do (Sẽ ghi vào cột GHI CHÚ trên Form C53-HD & Lịch sử tài sản)
          </label>
          <input
            type="text"
            className="form-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              reasonType === 'Điều chuyển'
                ? 'VD: Phục vụ giảng dạy học kỳ mới...'
                : reasonType === 'Thanh lý'
                  ? 'VD: Hư hỏng nặng không khắc phục được...'
                  : 'Nhập thêm chi tiết nếu cần...'
            }
          />
        </div>

        {/* Khung xem trước tác động lên Form C53-HD */}
        <div style={{
          background: '#fefce8',
          border: '1px solid #fde047',
          borderRadius: 10,
          padding: '12px 14px',
          fontSize: '0.82rem',
          color: '#713f12'
        }}>
          <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, color: '#854d0e' }}>
            <ClipboardCheck size={16} />
            Xem trước cập nhật tự động trên Biên bản Kiểm kê (Mẫu C53-HD):
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <div>
              • Cột <strong>Theo kiểm kê</strong> (mới): <strong>{resultingActualQty} {unit}</strong>
              {resultingActualQty === 0 && (
                <span style={{ color: '#b91c1c', fontWeight: 700 }}> (Sang năm sau sẽ tự ẩn khỏi Form)</span>
              )}
            </div>
            <div>
              • Biến động <strong>Chênh lệch</strong>: <strong style={{ color: isIncrease ? '#15803d' : '#b91c1c' }}>{previewDiff} {unit}</strong>
            </div>
          </div>
          <div style={{ marginTop: 6 }}>
            • Nội dung cột <strong>GHI CHÚ</strong>: <em>"{previewNoteText}"</em>
          </div>
        </div>
      </form>
    </Modal>
  );
}
