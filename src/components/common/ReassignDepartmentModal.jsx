// src/components/common/ReassignDepartmentModal.jsx
// Hộp thoại đổi đơn vị quản lý hàng loạt cho toàn bộ tài sản tại 1 vị trí hoặc theo danh sách đang lọc
// Giữ nguyên 100% vị trí vật lý (locationPath) của từng tài sản

import React, { useMemo, useState } from 'react';
import Modal from './Modal';
import { useAssets } from '../../context/AssetContext';
import { getTodayISO, matchesDepartment } from '../../utils/c53LedgerHelper';
import { cleanText, sortDepartments } from '../../utils/normalize';
import { parseLocationParts } from '../../utils/locationTreeHelper';
import {
  Building2,
  CheckCircle,
  MapPin,
  AlertCircle,
  ArrowRight
} from 'lucide-react';

export default function ReassignDepartmentModal(props) {
  if (!props.isOpen) return null;
  return <ReassignDepartmentModalContent {...props} />;
}

function ReassignDepartmentModalContent({
  isOpen,
  onClose,
  targetAssets = [],
  scopeLabel = '',
  modalTitle = '',
  onCompleted = null
}) {
  const {
    assets = [],
    departments = [],
    c53Config = {},
    reassignAssetsDepartment
  } = useAssets();

  const sortedDepartments = useMemo(
    () => sortDepartments(departments, assets),
    [departments, assets]
  );

  const activeLedgerYear = Number(c53Config?.activeLedgerYear) || new Date().getFullYear();
  const activeReportYear =
    Number(c53Config?.activeReportYear) ||
    (Math.max(activeLedgerYear, new Date().getFullYear()) + 1);

  // Thống kê các đơn vị quản lý hiện tại trong nhóm tài sản mục tiêu
  const sourceDeptGroups = useMemo(() => {
    const map = new Map();
    (targetAssets || []).forEach(a => {
      if (!a) return;
      const dName = cleanText(a.departmentName) || 'Chưa gán đơn vị';
      const key = dName.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          key,
          id: cleanText(a.departmentId),
          name: dName,
          count: 1
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [targetAssets]);

  // Gợi ý sẵn đơn vị đích nếu tên vị trí có chứa tên Phòng/Khoa, hoặc chọn đơn vị khác với đơn vị đang chiếm đa số
  const initialDestDept = useMemo(() => {
    if (sortedDepartments.length === 0) return null;
    const pathParts = parseLocationParts(scopeLabel).map(p => p.toLowerCase());
    if (pathParts.length > 0) {
      const matchedFromPath = sortedDepartments.find(d => {
        const dn = cleanText(d.name).toLowerCase();
        return dn && pathParts.some(part => part === dn || part.includes(dn) || dn.includes(part));
      });
      if (matchedFromPath) return matchedFromPath;
    }
    const primarySource = sourceDeptGroups[0];
    if (primarySource) {
      const other = sortedDepartments.find(
        d => !matchesDepartment(primarySource.id, primarySource.name, d)
      );
      if (other) return other;
    }
    return sortedDepartments[0];
  }, [sortedDepartments, scopeLabel, sourceDeptGroups]);

  const [sourceDeptFilter, setSourceDeptFilter] = useState('ALL');
  const [toDeptId, setToDeptId] = useState(() => initialDestDept?.id || '');
  const [c53Mode, setC53Mode] = useState('normalize'); // 'normalize' | 'handover'
  const [updateResponsible, setUpdateResponsible] = useState(true);
  const [updateCurrentUser, setUpdateCurrentUser] = useState(false);
  const [customCurrentUser, setCustomCurrentUser] = useState('');
  const [updateDate, setUpdateDate] = useState(() => getTodayISO());
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const selectedTargetDept = useMemo(
    () => sortedDepartments.find(d => d.id === toDeptId) || null,
    [sortedDepartments, toDeptId]
  );

  // Lọc theo đơn vị nguồn (nếu vị trí có nhiều đơn vị) & loại trừ tài sản đã thuộc đơn vị đích
  const scopedSourceAssets = useMemo(() => {
    if (sourceDeptFilter === 'ALL') return targetAssets || [];
    return (targetAssets || []).filter(a => {
      const dName = (cleanText(a?.departmentName) || 'Chưa gán đơn vị').toLowerCase();
      return dName === sourceDeptFilter;
    });
  }, [targetAssets, sourceDeptFilter]);

  const assetsToUpdate = useMemo(() => {
    if (!selectedTargetDept) return [];
    return scopedSourceAssets.filter(
      a => a && !matchesDepartment(a.departmentId, a.departmentName, selectedTargetDept)
    );
  }, [scopedSourceAssets, selectedTargetDept]);

  const alreadyInTargetCount = scopedSourceAssets.length - assetsToUpdate.length;

  const handleSubmit = (e) => {
    if (e?.preventDefault) e.preventDefault();
    setErrorMsg('');

    if (!selectedTargetDept) {
      setErrorMsg('Vui lòng chọn Đơn vị / Phòng Ban quản lý mới!');
      return;
    }
    if (assetsToUpdate.length === 0) {
      setErrorMsg(`Toàn bộ tài sản đang chọn hiện đã thuộc "${selectedTargetDept.name}".`);
      return;
    }
    if (c53Mode === 'handover' && !updateDate) {
      setErrorMsg('Vui lòng chọn ngày bàn giao!');
      return;
    }

    const res = reassignAssetsDepartment({
      assetIds: assetsToUpdate.map(a => a.id),
      toDepartmentId: selectedTargetDept.id,
      toDepartmentName: selectedTargetDept.name,
      c53Mode,
      updateResponsible,
      updateCurrentUser,
      customCurrentUser,
      updateDate,
      note,
      scopeLabel
    });

    if (res && onCompleted) {
      onCompleted(res);
    }
    onClose();
  };

  const resolvedTitle = modalTitle || `Đổi Đơn Vị Quản Lý (${(targetAssets || []).length} tài sản)`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={resolvedTitle}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Hủy
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={!selectedTargetDept || assetsToUpdate.length === 0}
          >
            <CheckCircle size={16} />
            Xác nhận đổi đơn vị ({assetsToUpdate.length} mã)
          </button>
        </>
      }
    >
      <form onSubmit={handleSubmit}>
        {/* Tóm tắt phạm vi & giữ nguyên vị trí */}
        <div style={{
          background: '#eff6ff',
          border: '1px solid #bfdbfe',
          borderRadius: 10,
          padding: '12px 14px',
          marginBottom: 14,
          fontSize: '0.83rem',
          color: '#1e3a8a'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 4 }}>
            <MapPin size={15} />
            <span>Phạm vi áp dụng: {scopeLabel || `${(targetAssets || []).length} tài sản được chọn`}</span>
          </div>
          <div style={{ color: '#334155', lineHeight: 1.45 }}>
            • <strong>Giữ nguyên 100% vị trí vật lý</strong> của từng tài sản (kể cả khi chọn cả Tầng / Khu / nhiều phòng khác nhau).
          </div>
          {sourceDeptGroups.length > 0 && (
            <div style={{ color: '#475569', marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span>Đơn vị hiện tại:</span>
              {sourceDeptGroups.map(g => (
                <span
                  key={g.key}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #bfdbfe',
                    borderRadius: 999,
                    padding: '1px 8px',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    color: '#1e40af'
                  }}
                >
                  {g.name} ({g.count})
                </span>
              ))}
            </div>
          )}
        </div>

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

        {/* Chọn đơn vị nguồn (nếu có > 1 đơn vị) & đơn vị quản lý mới */}
        <div className={sourceDeptGroups.length > 1 ? 'form-grid-2' : undefined} style={{ marginBottom: 14 }}>
          {sourceDeptGroups.length > 1 && (
            <div>
              <label className="form-label">Áp dụng cho tài sản hiện thuộc</label>
              <select
                className="form-select"
                value={sourceDeptFilter}
                onChange={(e) => {
                  setSourceDeptFilter(e.target.value);
                  setErrorMsg('');
                }}
              >
                <option value="ALL">Tất cả đơn vị ({(targetAssets || []).length} mã)</option>
                {sourceDeptGroups.map(g => (
                  <option key={g.key} value={g.key}>
                    Chỉ tài sản của {g.name} ({g.count} mã)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontWeight: 700 }}>
              <Building2 size={15} />
              Đơn vị / Phòng Ban quản lý mới (*)
            </label>
            <select
              className="form-select"
              value={toDeptId}
              onChange={(e) => {
                setToDeptId(e.target.value);
                setErrorMsg('');
              }}
              style={{ fontWeight: 700 }}
              required
            >
              <option value="">-- Chọn Phòng / Khoa quản lý mới --</option>
              {sortedDepartments.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Chế độ đồng bộ Biên bản C53-HD */}
        <div style={{ marginBottom: 14 }}>
          <label className="form-label" style={{ fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>
            Cách ghi nhận trên Biên bản Kiểm kê (Mẫu C53-HD)
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 10 }}>
            <button
              type="button"
              onClick={() => setC53Mode('normalize')}
              style={{
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: 9,
                cursor: 'pointer',
                border: c53Mode === 'normalize' ? '2px solid #059669' : '1px solid #e2e8f0',
                background: c53Mode === 'normalize' ? '#ecfdf5' : '#ffffff',
                transition: 'all 0.15s ease'
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.84rem', color: c53Mode === 'normalize' ? '#065f46' : '#1e293b' }}>
                1. Chuẩn hóa / Sửa nhầm đơn vị (Khuyên dùng)
              </div>
              <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: 4, lineHeight: 1.4 }}>
                Đưa thẳng tài sản &amp; dữ liệu C53 sang đơn vị mới, không để dòng âm/dư ở đơn vị cũ, không tạo phiếu điều chuyển hay nhãn QR.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setC53Mode('handover')}
              style={{
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: 9,
                cursor: 'pointer',
                border: c53Mode === 'handover' ? '2px solid #2563eb' : '1px solid #e2e8f0',
                background: c53Mode === 'handover' ? '#eff6ff' : '#ffffff',
                transition: 'all 0.15s ease'
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.84rem', color: c53Mode === 'handover' ? '#1e40af' : '#1e293b' }}>
                2. Bàn giao quản lý từ năm {activeReportYear}
              </div>
              <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: 4, lineHeight: 1.4 }}>
                Giữ nguyên sổ C53 năm {activeReportYear - 1} ở đơn vị cũ, ghi chuyển giao sang đơn vị mới tại năm {activeReportYear} (cột Ghi chú C53 để trống).
              </div>
            </button>
          </div>
        </div>

        {/* Tùy chọn cập nhật Người chịu trách nhiệm / Người sử dụng */}
        <div style={{
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: 9,
          padding: '10px 14px',
          marginBottom: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 8
        }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', cursor: 'pointer', color: '#1e293b' }}>
            <input
              type="checkbox"
              checked={updateResponsible}
              onChange={(e) => setUpdateResponsible(e.target.checked)}
              style={{ width: 15, height: 15 }}
            />
            <span>
              Cập nhật <strong>Người chịu trách nhiệm</strong> theo Trưởng đơn vị mới
              {selectedTargetDept?.manager ? (
                <span style={{ color: '#2563eb', fontWeight: 600 }}> ({selectedTargetDept.manager})</span>
              ) : (
                <span style={{ color: '#64748b' }}> (giữ nguyên nếu đơn vị chưa khai báo Trưởng đơn vị)</span>
              )}
            </span>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', cursor: 'pointer', color: '#1e293b' }}>
            <input
              type="checkbox"
              checked={updateCurrentUser}
              onChange={(e) => setUpdateCurrentUser(e.target.checked)}
              style={{ width: 15, height: 15 }}
            />
            <span>
              Đồng thời cập nhật <strong>Người sử dụng trực tiếp</strong> (bỏ tích để giữ nguyên người đang sử dụng)
            </span>
          </label>

          {updateCurrentUser && (
            <div style={{ paddingLeft: 23 }}>
              <input
                type="text"
                className="form-input"
                value={customCurrentUser}
                onChange={(e) => setCustomCurrentUser(e.target.value)}
                placeholder={
                  selectedTargetDept?.manager
                    ? `Để trống sẽ lấy: ${selectedTargetDept.manager}`
                    : 'Nhập tên người sử dụng mới...'
                }
              />
            </div>
          )}
        </div>

        {/* Ngày & Ghi chú nhật ký */}
        <div className={c53Mode === 'handover' ? 'form-grid-2' : undefined} style={{ marginBottom: 14 }}>
          {c53Mode === 'handover' && (
            <div>
              <label className="form-label">Ngày bàn giao quản lý (*)</label>
              <input
                type="date"
                className="form-input"
                value={updateDate}
                onChange={(e) => setUpdateDate(e.target.value)}
                required
              />
            </div>
          )}
          <div>
            <label className="form-label">Ghi chú (lưu vào Lịch sử tài sản & Nhật ký hệ thống)</label>
            <input
              type="text"
              className="form-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Chuẩn hóa lại đơn vị quản lý phòng thực hành..."
            />
          </div>
        </div>

        {/* Xem trước danh sách tài sản sẽ đổi */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, fontSize: '0.8rem' }}>
            <span style={{ fontWeight: 700, color: '#334155' }}>
              Danh sách sẽ cập nhật: <strong style={{ color: '#059669' }}>{assetsToUpdate.length} mã</strong>
              {alreadyInTargetCount > 0 && (
                <span style={{ color: '#64748b', fontWeight: 500 }}>
                  {' '}({alreadyInTargetCount} mã đã thuộc đơn vị này sẽ được giữ nguyên)
                </span>
              )}
            </span>
          </div>

          <div style={{
            border: '1px solid #e2e8f0',
            borderRadius: 8,
            maxHeight: 190,
            overflowY: 'auto',
            overflowX: 'auto'
          }}>
            <table className="table" style={{ margin: 0, fontSize: '0.78rem' }}>
              <thead style={{ background: '#f8fafc', position: 'sticky', top: 0 }}>
                <tr>
                  <th style={{ width: 38, textAlign: 'center' }}>#</th>
                  <th>Mã &amp; Tên tài sản</th>
                  <th>Vị trí (giữ nguyên)</th>
                  <th>Đơn vị quản lý</th>
                </tr>
              </thead>
              <tbody>
                {assetsToUpdate.length === 0 ? (
                  <tr>
                    <td colSpan="4" style={{ textAlign: 'center', padding: 18, color: '#64748b' }}>
                      Không có tài sản nào cần thay đổi sang đơn vị đã chọn.
                    </td>
                  </tr>
                ) : (
                  assetsToUpdate.map((a, idx) => (
                    <tr key={a.id}>
                      <td style={{ textAlign: 'center', color: '#64748b' }}>{idx + 1}</td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{a.name}</div>
                        <div style={{ fontFamily: 'monospace', fontSize: '0.72rem', color: '#2563eb' }}>{a.code}</div>
                      </td>
                      <td style={{ color: '#475569', fontSize: '0.74rem' }}>
                        {cleanText(a.locationPath) || 'Chưa phân vị trí'}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                          <span style={{ color: '#64748b' }}>{cleanText(a.departmentName) || '---'}</span>
                          <ArrowRight size={12} color="#059669" />
                          <strong style={{ color: '#059669' }}>{selectedTargetDept?.name}</strong>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </form>
    </Modal>
  );
}
