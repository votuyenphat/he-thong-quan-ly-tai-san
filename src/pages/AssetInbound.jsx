// src/pages/AssetInbound.jsx
import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { generateAssetCode, formatVND } from '../utils/formatters';
import { exportMultiSheetExcel, parseExcelFile } from '../utils/exportExcel';
import ManageOptionsModal from '../components/common/ManageOptionsModal';
import LocationTreeSelector from '../components/common/LocationTreeSelector';
import {
  PlusCircle,
  Upload,
  Download,
  CheckCircle,
  Sliders,
  Shield
} from 'lucide-react';
import { cleanText, resolveValidYear, canonicalAssetCategory } from '../utils/normalize';
import { buildEffectiveLocationTree } from '../utils/locationTreeHelper';
import { getTodayISO } from '../utils/c53LedgerHelper';
import {
  buildInboundSchema,
  buildInitialFormDataFromSchema,
  buildResetPatchFromSchema,
  buildExcelSheetsFromSchema,
  parseAndValidateExcelRowsWithSchema,
  getFieldDisplayLabel
} from '../utils/inboundSchema';


export default function AssetInbound({ setActiveTab }) {
  const {
    assets,
    departments,
    locations,
    addAsset,
    importAssetsBatch,
    assetTypeOptions,
    conditionOptions,
    statusOptions
  } = useAssets();
  const { currentUser, permissions } = useAuth();

  const assignedUserDept = useMemo(() => {
    if (permissions?.isSuperAdmin) return null;
    const uDeptId = cleanText(currentUser?.departmentId).toLowerCase();
    const uDeptName = cleanText(currentUser?.departmentName || currentUser?.department).toLowerCase();
    return (
      departments.find(
        d =>
          (uDeptId && cleanText(d.id).toLowerCase() === uDeptId) ||
          (uDeptName && cleanText(d.name).toLowerCase() === uDeptName)
      ) || null
    );
  }, [permissions?.isSuperAdmin, currentUser, departments]);

  const effectiveLocationTree = useMemo(
    () => buildEffectiveLocationTree(locations, assets),
    [locations, assets]
  );

  const [isOptionsModalOpen, setIsOptionsModalOpen] = useState(false);
  const [optionsModalTab, setOptionsModalTab] = useState('types');

  const openOptions = (tab) => {
    setOptionsModalTab(tab);
    setIsOptionsModalOpen(true);
  };

  // Phòng/ban mặc định ban đầu theo phân quyền
  const initialDept = useMemo(
    () =>
      !permissions?.isSuperAdmin
        ? (assignedUserDept || {
            id: currentUser?.departmentId || '',
            name: currentUser?.departmentName || '',
            manager: currentUser?.name || ''
          })
        : departments[0],
    [permissions?.isSuperAdmin, assignedUserDept, currentUser, departments]
  );

  // Schema duy nhất điều khiển đồng thời cả Giao diện Form + Mẫu Excel 3 Sheet + Bộ đọc Import Excel
  const inboundSchema = useMemo(
    () =>
      buildInboundSchema({
        assetTypeOptions,
        conditionOptions,
        statusOptions,
        departments,
        effectiveLocationTree,
        assets,
        initialDept,
        defaultUpdateDate: getTodayISO()
      }),
    [
      assetTypeOptions,
      conditionOptions,
      statusOptions,
      departments,
      effectiveLocationTree,
      assets,
      initialDept
    ]
  );

  const [formData, setFormData] = useState(() =>
    buildInitialFormDataFromSchema(inboundSchema, initialDept)
  );

  // Giữ cố định phòng ban theo quyền được phân công đối với tài khoản quản lý phòng ban
  React.useEffect(() => {
    if (!permissions?.isSuperAdmin) {
      const targetId = assignedUserDept?.id || currentUser?.departmentId || '';
      const targetName = assignedUserDept?.name || currentUser?.departmentName || '';
      if (targetId || targetName) {
        setFormData(prev => {
          if (prev.departmentId === targetId && prev.departmentName === targetName) return prev;
          return {
            ...prev,
            departmentId: targetId,
            departmentName: targetName,
            responsiblePerson: prev.responsiblePerson || assignedUserDept?.manager || ''
          };
        });
      }
    }
  }, [permissions?.isSuperAdmin, assignedUserDept, currentUser]);

  const [notification, setNotification] = useState(null);
  const [isImporting, setIsImporting] = useState(false);

  // Auto generated code preview
  const previewCode = generateAssetCode('TS', assets);

  const handleDeptChange = (e) => {
    const deptId = e.target.value;
    const dept = departments.find(d => d.id === deptId);
    setFormData(prev => ({
      ...prev,
      departmentId: deptId,
      departmentName: dept ? dept.name : '',
      responsiblePerson: dept ? dept.manager : ''
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    // Tự động kiểm tra toàn bộ các trường có required: true trong inboundSchema
    const missingRequired = inboundSchema.allFormFields.some(field => {
      const isReq = field.isRequiredWhen ? field.isRequiredWhen(formData) : field.required;
      if (!isReq || field.inputType === 'computed') return false;
      if (field.visibleWhen && !field.visibleWhen(formData)) return false;
      const val = formData[field.key];
      if (field.dataKind === 'positiveInt') {
        return val === '' || val === null || val === undefined || Number(val) <= 0;
      }
      return !String(val ?? '').trim();
    });
    if (missingRequired) return;

    const newCode = generateAssetCode('TS', assets);
    const impYear = resolveValidYear(formData.importYear);
    const expYear = resolveValidYear(formData.exportYear) || impYear || null;
    const c53UseYear = expYear ? String(expYear) : '';
    const lifespanVal = formData.lifespanYears === '' ? null : (Number(formData.lifespanYears) || null);

    const newAsset = {
      ...formData,
      code: newCode,
      quantity: Math.max(1, Number(formData.quantity) || 1),
      unit: String(formData.unit ?? '').trim() || 'Cái',
      cost: Number(formData.cost) || 0,
      lifespanYears: lifespanVal,
      importYear: impYear,
      purchaseYear: impYear,
      exportYear: expYear,
      c53UseYear,
      purchaseDate: impYear ? `${impYear}-01-01` : '',
      importDate: impYear ? `${impYear}-01-01` : '',
      updateDate: formData.updateDate || getTodayISO(),
      qrValue: newCode,
      locationPath:
        canonicalAssetCategory(formData.assetCategory) === 'Tài sản hay điều chuyển'
          ? ''
          : String(formData.locationPath ?? '').trim(),
      responsiblePerson: String(formData.responsiblePerson ?? '').trim() || currentUser?.name || '',
      currentUser: String(formData.currentUser ?? '').trim() || String(formData.responsiblePerson ?? '').trim() || currentUser?.name || ''
    };

    addAsset(newAsset);
    setNotification(`Đã nhập thành công tài sản mới: "${newAsset.name}" với mã: [${newCode}] (SL: ${newAsset.quantity} ${newAsset.unit})`);

    // Reset các trường nhập đơn chiếc theo cấu hình resetValue trong inboundSchema
    const resetPatch = buildResetPatchFromSchema(inboundSchema);
    setFormData(prev => ({
      ...prev,
      ...resetPatch
    }));

    setTimeout(() => {
      setNotification(null);
    }, 4000);
  };

  // Tải mẫu Excel chuẩn — Sinh tự động 100% từ inboundSchema của trang Nhập tài sản mới
  const handleDownloadSample = () => {
    const sheets = buildExcelSheetsFromSchema(inboundSchema);
    exportMultiSheetExcel(sheets, 'Mau_Nhap_Tai_San_Chuan.xlsx');
  };

  // Nhập hàng loạt từ file Excel — Kiểm tra & chuyển đổi tự động theo inboundSchema
  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      setIsImporting(true);
      const jsonList = await parseExcelFile(file);

      if (!jsonList || jsonList.length === 0) {
        alert('Tập tin Excel chưa có dòng dữ liệu nào. Vui lòng nhập thông tin tài sản từ dòng 2 tại sheet DanhSach_NhapTaiSan!');
        setIsImporting(false);
        return;
      }

      const result = parseAndValidateExcelRowsWithSchema({
        jsonList,
        schema: inboundSchema,
        assets,
        departments,
        permissions,
        assignedUserDept,
        fallbackDeptName: formData.departmentName,
        fallbackDeptId: formData.departmentId,
        fallbackUpdateDate: formData.updateDate || getTodayISO()
      });

      if (!result.ok) {
        alert(result.message);
        setIsImporting(false);
        return;
      }

      importAssetsBatch(result.assets, formData.updateDate || getTodayISO());
      setNotification(`Đã nhập thành công ${result.assets.length} tài sản từ file Excel vào hệ thống!`);
      alert(`Đã nhập thành công ${result.assets.length} tài sản từ file Excel!`);
      setActiveTab('assets');
    } catch (err) {
      console.error(err);
      alert('Đã xảy ra lỗi khi đọc file Excel. Vui lòng kiểm tra lại định dạng tệp!');
    } finally {
      setIsImporting(false);
      e.target.value = '';
    }
  };

  // Render tự động từng trường trên giao diện từ cấu hình inboundSchema
  const renderFormField = (field) => {
    if (field.visibleWhen && !field.visibleWhen(formData)) {
      return null;
    }

    if (field.inputType === 'locationTree') {
      if (canonicalAssetCategory(formData.assetCategory) === 'Tài sản hay điều chuyển') {
        return (
          <div key={field.key} className="form-group">
            <label className="form-label">{field.label}</label>
            <div style={{
              minHeight: 38,
              padding: '8px 12px',
              borderRadius: 6,
              background: '#f5f3ff',
              border: '1px solid #ddd6fe',
              color: '#5b21b6',
              fontWeight: 600,
              fontSize: '0.875rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8
            }}>
              <span>{formData.departmentName || 'Theo Phòng/Ban tiếp nhận'}</span>
              <span style={{ fontSize: '0.72rem', fontWeight: 500, color: '#7c3aed' }}>
                Không cố định vị trí
              </span>
            </div>
          </div>
        );
      }
      return (
        <div key={field.key} className="form-group">
          <LocationTreeSelector
            label={getFieldDisplayLabel(field)}
            value={formData[field.key] ?? ''}
            onChange={(val) => setFormData(prev => ({ ...prev, [field.key]: val }))}
            placeholder={field.placeholder}
            required={Boolean(field.required)}
            marginBottom={0}
          />
        </div>
      );
    }

    if (field.inputType === 'textarea') {
      return (
        <div key={field.key} className="form-group">
          <label className="form-label">{getFieldDisplayLabel(field)}</label>
          <textarea
            className="form-textarea"
            placeholder={field.placeholder}
            value={formData[field.key] ?? ''}
            onChange={(e) => {
              const nextVal = e.target.value;
              setFormData(prev => ({
                ...prev,
                [field.key]: nextVal,
                ...(field.key === 'assetCategory' && canonicalAssetCategory(nextVal) === 'Tài sản hay điều chuyển'
                  ? { locationPath: '' }
                  : {})
              }));
            }}
            required={Boolean(field.required)}
          />
        </div>
      );
    }

    const groupClass = field.colSpan2 ? 'form-group col-span-2' : 'form-group';
    const groupStyle = field.fullRow ? { gridColumn: '1 / -1' } : undefined;
    const labelText = getFieldDisplayLabel(field);

    const renderLabel = () => {
      if (field.customOptionTab) {
        return (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="form-label">{labelText}</label>
            <button
              type="button"
              onClick={() => openOptions(field.customOptionTab)}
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
        );
      }

      if (field.labelHint) {
        return (
          <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {labelText}
            <span style={{ fontSize: '0.725rem', color: '#64748b', fontWeight: 400 }}>{field.labelHint}</span>
          </label>
        );
      }

      const labelStyle = field.dangerStyle
        ? { color: '#dc2626' }
        : field.labelHighlight
          ? { color: '#1e3a8a', fontWeight: 700 }
          : undefined;

      return (
        <label className="form-label" style={labelStyle}>
          {labelText}
        </label>
      );
    };

    return (
      <div key={field.key} className={groupClass} style={groupStyle}>
        {renderLabel()}

        {field.inputType === 'computed' && (
          <div style={{
            height: 38,
            padding: '8px 12px',
            borderRadius: 6,
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            fontWeight: 700,
            color: '#059669',
            display: 'flex',
            alignItems: 'center'
          }}>
            {formatVND((Number(formData.cost) || 0) * Math.max(1, Number(formData.quantity) || 1))}
          </div>
        )}

        {field.inputType === 'departmentSelect' && (
          <select
            className="form-select"
            value={formData.departmentId}
            onChange={handleDeptChange}
            disabled={!permissions?.isSuperAdmin}
            required={Boolean(field.required)}
            title={!permissions?.isSuperAdmin ? `Cố định theo phòng/ban được phân quyền: ${formData.departmentName}` : ''}
          >
            {!permissions?.isSuperAdmin && !departments.some(d => d.id === formData.departmentId) && formData.departmentName && (
              <option value={formData.departmentId}>{formData.departmentName}</option>
            )}
            {departments.map(d => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        )}

        {field.inputType === 'select' && (
          <select
            className="form-select"
            value={formData[field.key] ?? ''}
            onChange={(e) => {
              const nextVal = e.target.value;
              setFormData(prev => ({
                ...prev,
                [field.key]: nextVal,
                ...(field.key === 'assetCategory' && canonicalAssetCategory(nextVal) === 'Tài sản hay điều chuyển'
                  ? { locationPath: '' }
                  : {})
              }));
            }}
            required={Boolean(field.required)}
          >
            {field.allowEmptyOption && (
              <option value="">{field.allowEmptyOption}</option>
            )}
            {field.selectOptions
              ? field.selectOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))
              : (field.options || []).map(opt => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
          </select>
        )}

        {(field.inputType === 'text' || field.inputType === 'number' || field.inputType === 'date') && (
          <input
            type={field.inputType}
            className="form-input"
            min={field.min}
            max={field.max}
            placeholder={field.placeholder}
            style={field.dangerStyle ? { borderColor: '#fca5a5', background: '#fff5f5' } : undefined}
            value={formData[field.key] ?? ''}
            onChange={(e) => {
              const nextVal = e.target.value;
              setFormData(prev => ({
                ...prev,
                [field.key]: nextVal,
                ...(field.key === 'assetCategory' && canonicalAssetCategory(nextVal) === 'Tài sản hay điều chuyển'
                  ? { locationPath: '' }
                  : {})
              }));
            }}
            required={Boolean(field.required)}
          />
        )}
      </div>
    );
  };

  if (!permissions?.canCreateAsset) {
    return (
      <div className="page-body" style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%', background: '#fee2e2',
          color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 16px'
        }}>
          <Shield size={32} />
        </div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Chưa Được Cấp Quyền Nhập Tài Sản</h2>
        <p style={{ color: '#64748b', maxWidth: 460, margin: '8px auto 0' }}>
          Tài khoản của bạn chưa được bật quyền <strong>Thêm tài sản mới / Nhập Excel</strong> trong Ma trận phân quyền.
        </p>
      </div>
    );
  }

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <PlusCircle size={26} color="#1e3a8a" />
            Nhập Tài Sản Mới Vào Hệ Thống
          </h2>
          <p className="page-subtitle">
            Hỗ trợ lập phiếu nhập kho đơn chiếc tự sinh mã và nhập hàng loạt bằng tập tin Excel
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setIsOptionsModalOpen(true)}
            style={{ color: '#1e40af' }}
          >
            <Sliders size={16} />
            Tùy chỉnh danh mục
          </button>
          <button className="btn btn-secondary" onClick={handleDownloadSample}>
            <Download size={16} />
            Tải mẫu Excel chuẩn
          </button>
          <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
            <Upload size={16} />
            <span>{isImporting ? 'Đang nhập...' : 'Import từ file Excel'}</span>
            <input
              type="file"
              accept=".xlsx, .xls"
              style={{ display: 'none' }}
              onChange={handleFileUpload}
              disabled={isImporting}
            />
          </label>
        </div>
      </div>

      {notification && (
        <div style={{
          background: '#dcfce7',
          color: '#15803d',
          padding: '12px 18px',
          borderRadius: '10px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          boxShadow: 'var(--shadow-sm)'
        }}>
          <CheckCircle size={20} />
          <span style={{ fontWeight: 600 }}>{notification}</span>
        </div>
      )}

      {/* Main Entry Form — Kết xuất tự động từ inboundSchema */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            Phiếu Nhập Kho Tài Sản Mới
          </h3>
          <span style={{
            background: '#eff6ff',
            color: '#1e40af',
            fontWeight: 700,
            padding: '6px 14px',
            borderRadius: '20px',
            fontSize: '0.82rem'
          }}>
            Mã dự kiến sinh tự động: {previewCode}
          </span>
        </div>

        <form onSubmit={handleSubmit}>
          {inboundSchema.sections.map((section) => {
            const gridFields = section.fields.filter(f => !f.outsideGrid);
            const outsideFields = section.fields.filter(f => f.outsideGrid);
            return (
              <div key={section.id} style={{ marginBottom: 24 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1e3a8a', marginBottom: 12 }}>
                  {section.title}
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(auto-fit, minmax(${section.gridMinWidth || '240px'}, 1fr))`,
                  gap: 16
                }}>
                  {gridFields.map(field => renderFormField(field))}
                </div>
                {outsideFields.map(field => renderFormField(field))}
              </div>
            );
          })}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setActiveTab('assets')}
            >
              Hủy bỏ
            </button>
            <button type="submit" className="btn btn-primary">
              <PlusCircle size={16} />
              Xác nhận Nhập kho & Sinh mã QR
            </button>
          </div>
        </form>
      </div>

      <ManageOptionsModal
        isOpen={isOptionsModalOpen}
        onClose={() => setIsOptionsModalOpen(false)}
        initialTab={optionsModalTab}
      />

    </div>
  );
}
