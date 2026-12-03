// src/pages/InventorySlipGenerator.jsx
// Trang Tạo Phiếu Kiểm Kê Tự Động: Chọn "Vị trí cơ sở - Phòng/Khoa" & "Năm kiểm kê", kèm Mã QR bên phải phiếu

import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { generateAssetCardImageDataUrl } from '../utils/assetCardImage';
import { cleanText, canonicalStatus, removeVietnameseDiacritics } from '../utils/normalize';
import {
  SCHOOL_HEADER_TITLE,
  SLIP_SUBTITLE,
  SLIPS_PER_A4_PAGE,
  PREVIEW_SLIP_WIDTH_PX,
  PREVIEW_SLIP_HEIGHT_PX,
  PREVIEW_SLIP_GAP_PX,
  DEFAULT_SLIP_EXCLUSION_CONFIG,
  loadSlipExclusionConfig,
  saveSlipExclusionConfig,
  evaluateSlipExclusion,
  formatFixedBoxAssetName,
  extractCampusFromLocation,
  formatShortLocation,
  getDefaultInventoryYear,
  buildCampusDepartmentOptions,
  parseScopeSelection,
  generateInventorySlips,
  chunkSlipsIntoRows,
  printInventorySlips,
  exportSlipsToExcel,
  exportSlipsToWord,
  exportSlipsToPdf
} from '../utils/inventorySlipHelper';
import {
  Tags,
  Printer,
  Download,
  FileSpreadsheet,
  FileText,
  Building2,
  Calendar,
  Sparkles,
  Boxes,
  CopyCheck,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Eye,
  QrCode,
  Shield,
  Filter,
  Plus,
  X,
  RotateCcw,
  Search
} from 'lucide-react';

export default function InventorySlipGenerator() {
  const { assets = [], departments = [], inventorySessions = [], c53Config } = useAssets();
  const { currentUser, permissions } = useAuth();

  // Bộ lọc tự động loại trừ các tài sản không in tem (tự lưu cấu hình vào trình duyệt)
  const [exclusionConfig, setExclusionConfig] = useState(() => loadSlipExclusionConfig());
  const [showExclusionPanel, setShowExclusionPanel] = useState(false);
  const [exclusionPanelTab, setExclusionPanelTab] = useState('excluded'); // 'excluded' | 'included'
  const [customKeywordInput, setCustomKeywordInput] = useState('');
  const [assetFilterSearch, setAssetFilterSearch] = useState('');

  const updateExclusionConfig = (updater) => {
    setExclusionConfig(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveSlipExclusionConfig(next);
      return next;
    });
    setCurrentPage(1);
  };

  const handleAddCustomKeyword = (e) => {
    e.preventDefault();
    const kw = cleanText(customKeywordInput);
    if (!kw) return;
    updateExclusionConfig(prev => {
      const exists = (prev.customKeywords || []).some(k => cleanText(k).toLowerCase() === kw.toLowerCase());
      if (exists) return prev;
      return { ...prev, customKeywords: [...(prev.customKeywords || []), kw] };
    });
    setCustomKeywordInput('');
  };

  const handleRemoveCustomKeyword = (kwToRemove) => {
    updateExclusionConfig(prev => ({
      ...prev,
      customKeywords: (prev.customKeywords || []).filter(k => k !== kwToRemove)
    }));
  };

  const handleForceIncludeAsset = (asset) => {
    const key = cleanText(asset?.id || asset?.code);
    if (!key) return;
    updateExclusionConfig(prev => ({
      ...prev,
      forceExcludeIds: (prev.forceExcludeIds || []).filter(id => id !== key),
      forceIncludeIds: Array.from(new Set([...(prev.forceIncludeIds || []), key]))
    }));
  };

  const handleForceExcludeAsset = (asset) => {
    const key = cleanText(asset?.id || asset?.code);
    if (!key) return;
    updateExclusionConfig(prev => ({
      ...prev,
      forceIncludeIds: (prev.forceIncludeIds || []).filter(id => id !== key),
      forceExcludeIds: Array.from(new Set([...(prev.forceExcludeIds || []), key]))
    }));
  };

  const handleResetExclusionConfig = () => {
    updateExclusionConfig({ ...DEFAULT_SLIP_EXCLUSION_CONFIG });
  };

  // Tổng hợp danh sách lựa chọn "Vị trí cơ sở - Phòng/Khoa" từ dữ liệu hệ thống (tính số phiếu thực in sau lọc)
  const { options: allScopeOptions, campusGroups: allCampusGroups } = useMemo(() => {
    return buildCampusDepartmentOptions(assets, departments, exclusionConfig);
  }, [assets, departments, exclusionConfig]);

  // Nếu là tài khoản Quản lý phòng cụ thể -> chỉ hiển thị đúng phòng/ban được phân quyền (không bao giờ mở toàn trường)
  const { visibleOptions, visibleCampusGroups, allowAllSchool } = useMemo(() => {
    if (permissions?.isSuperAdmin) {
      return {
        visibleOptions: allScopeOptions,
        visibleCampusGroups: allCampusGroups,
        allowAllSchool: true
      };
    }

    const userDeptId = cleanText(currentUser?.departmentId).toLowerCase();
    const userDeptName = cleanText(currentUser?.departmentName || currentUser?.department).toLowerCase();

    if (!userDeptId && !userDeptName) {
      return {
        visibleOptions: [],
        visibleCampusGroups: [],
        allowAllSchool: false
      };
    }

    const filtered = allScopeOptions.filter(
      opt =>
        (userDeptId && cleanText(opt.deptId).toLowerCase() === userDeptId) ||
        (userDeptName && cleanText(opt.deptName).toLowerCase() === userDeptName)
    );

    if (filtered.length === 0) {
      return {
        visibleOptions: [],
        visibleCampusGroups: [],
        allowAllSchool: false
      };
    }

    const groupMap = new Map();
    filtered.forEach(opt => {
      if (!groupMap.has(opt.campus)) groupMap.set(opt.campus, []);
      groupMap.get(opt.campus).push(opt);
    });

    const groups = Array.from(groupMap.entries()).map(([campus, items]) => ({
      campus,
      totalSlips: items.reduce((s, i) => s + i.slipCount, 0),
      items
    }));

    return {
      visibleOptions: filtered,
      visibleCampusGroups: groups,
      allowAllSchool: false
    };
  }, [permissions?.isSuperAdmin, currentUser, allScopeOptions, allCampusGroups]);

  // Danh sách Năm kiểm kê để CHỌN (tự động mặc định năm kế tiếp: năm hiện tại + 1)
  const yearOptions = useMemo(() => {
    const baseYear = new Date().getFullYear();
    const set = new Set();
    for (let y = baseYear - 3; y <= baseYear + 5; y++) {
      set.add(y);
    }
    (inventorySessions || []).forEach(s => {
      if (s?.year && !isNaN(Number(s.year))) set.add(Number(s.year));
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [inventorySessions]);

  // Giá trị khởi tạo từ URL (nếu có), mặc định là năm kế tiếp (VD: 2026 -> kiểm cho năm 2027)
  const initialParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const qScope = params.get('scope') || params.get('dept') || '';
    const qYear = params.get('year');
    return {
      scope: cleanText(qScope),
      year: qYear && !isNaN(Number(qYear)) ? Number(qYear) : getDefaultInventoryYear()
    };
  }, []);

  const [userSelectedScope, setUserSelectedScope] = useState(initialParams.scope);
  const [inventoryYear, setInventoryYear] = useState(initialParams.year);
  const [selectedLocationPath, setSelectedLocationPath] = useState('ALL');
  const [viewMode, setViewMode] = useState('paged'); // 'paged' | 'all'
  const [currentPage, setCurrentPage] = useState(1);

  // Tự động xác định lựa chọn "Vị trí cơ sở - Phòng/Khoa" hiệu lực (kể cả ngay khi dữ liệu Cloud vừa tải về)
  const selectedScope = useMemo(() => {
    if (userSelectedScope) {
      if (userSelectedScope === 'ALL' && allowAllSchool) return 'ALL';
      if (userSelectedScope.startsWith('CAMPUS|||') && allowAllSchool) return userSelectedScope;

      const exact = visibleOptions.find(o => o.value === userSelectedScope);
      if (exact) return exact.value;

      const normInput = cleanText(userSelectedScope).toLowerCase();
      const byDeptOrLabel = visibleOptions.find(
        o =>
          cleanText(o.label).toLowerCase() === normInput ||
          cleanText(o.deptName).toLowerCase() === normInput
      );
      if (byDeptOrLabel) return byDeptOrLabel.value;
    }

    if (visibleOptions.length > 0) {
      // Mặc định chọn "Cơ sở chính - PHÒNG TỔ CHỨC HÀNH CHÍNH" (nếu có) hoặc đơn vị đầu tiên có tài sản
      const tchc = visibleOptions.find(
        o =>
          removeVietnameseDiacritics(o.campus).toLowerCase().includes('co so chinh') &&
          removeVietnameseDiacritics(o.deptName).toLowerCase().includes('to chuc hanh chinh')
      );
      const firstWithSlips = visibleOptions.find(o => o.slipCount > 0);
      const chosen = tchc || firstWithSlips || visibleOptions[0];
      return chosen ? chosen.value : '';
    }

    return '';
  }, [userSelectedScope, visibleOptions, allowAllSchool]);

  const parsedScope = useMemo(() => parseScopeSelection(selectedScope), [selectedScope]);

  const activeScopeOption = useMemo(() => {
    return visibleOptions.find(o => o.value === selectedScope) || null;
  }, [visibleOptions, selectedScope]);

  const handleScopeChange = (e) => {
    setUserSelectedScope(e.target.value);
    setSelectedLocationPath('ALL');
    setCurrentPage(1);
  };

  const handleYearChange = (e) => {
    setInventoryYear(Number(e.target.value));
    setCurrentPage(1);
  };

  // Danh sách các vị trí phòng cụ thể thuộc (Cơ sở - Phòng/Khoa) đang chọn (để chọn lọc nhanh nếu cần)
  const scopeLocations = useMemo(() => {
    const normCampus = cleanText(parsedScope.campus).toLowerCase();
    const normDept = cleanText(parsedScope.deptName).toLowerCase();
    const locMap = new Map();

    assets.forEach(a => {
      if (!a) return;
      const st = canonicalStatus(a.status);
      if (st === 'Đã thanh lý' || st === 'Mất') return;

      if (normCampus && normCampus !== 'all') {
        if (extractCampusFromLocation(a.locationPath).toLowerCase() !== normCampus) return;
      }

      if (normDept && normDept !== 'all') {
        const matchName = cleanText(a.departmentName).toLowerCase() === normDept;
        const matchId = cleanText(a.departmentId).toLowerCase() === normDept;
        if (!matchName && !matchId) return;
      }

      const fullLoc = cleanText(a.locationPath);
      if (fullLoc) {
        const key = fullLoc.toLowerCase();
        if (!locMap.has(key)) {
          locMap.set(key, {
            fullPath: fullLoc,
            shortLabel: formatShortLocation(fullLoc),
            slipCount: 0
          });
        }
        const ex = evaluateSlipExclusion(a, exclusionConfig);
        if (!ex.excluded) {
          locMap.get(key).slipCount += Math.max(1, Math.round(Number(a.quantity) || 1));
        }
      }
    });

    return Array.from(locMap.values());
  }, [assets, parsedScope, exclusionConfig]);

  // Tự động sinh toàn bộ danh sách phiếu kiểm kê + mã QR bên phải (đã lọc bỏ các tài sản không in tem)
  const {
    slips,
    matchedAssets,
    excludedAssets,
    excludedSlipCount,
    totalRawAssets,
    timeText
  } = useMemo(() => {
    if (!selectedScope) {
      return {
        slips: [],
        matchedAssets: [],
        excludedAssets: [],
        excludedSlipCount: 0,
        totalRawAssets: 0,
        timeText: `00 giờ, ngày 01/01/${inventoryYear}`
      };
    }
    return generateInventorySlips({
      assets,
      departments,
      selectedScope,
      inventoryYear,
      selectedLocationPath,
      exclusionConfig
    });
  }, [assets, departments, selectedScope, inventoryYear, selectedLocationPath, exclusionConfig]);

  const filteredExcludedForPanel = useMemo(() => {
    const q = cleanText(assetFilterSearch).toLowerCase();
    if (!q) return excludedAssets;
    return excludedAssets.filter(item =>
      cleanText(item.asset?.name).toLowerCase().includes(q) ||
      cleanText(item.asset?.code).toLowerCase().includes(q) ||
      cleanText(item.asset?.locationPath).toLowerCase().includes(q) ||
      cleanText(item.reason).toLowerCase().includes(q)
    );
  }, [excludedAssets, assetFilterSearch]);

  const filteredIncludedForPanel = useMemo(() => {
    const q = cleanText(assetFilterSearch).toLowerCase();
    if (!q) return matchedAssets;
    return matchedAssets.filter(asset =>
      cleanText(asset?.name).toLowerCase().includes(q) ||
      cleanText(asset?.code).toLowerCase().includes(q) ||
      cleanText(asset?.locationPath).toLowerCase().includes(q)
    );
  }, [matchedAssets, assetFilterSearch]);

  const totalPages = Math.max(1, Math.ceil(slips.length / SLIPS_PER_A4_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const displayedSlips = useMemo(() => {
    if (viewMode === 'all') return slips;
    const start = (safePage - 1) * SLIPS_PER_A4_PAGE;
    return slips.slice(start, start + SLIPS_PER_A4_PAGE);
  }, [slips, viewMode, safePage]);

  const activePreviewCols = Math.min(3, Math.max(1, displayedSlips.length));

  const previewRows = useMemo(() => {
    return chunkSlipsIntoRows(displayedSlips, activePreviewCols);
  }, [displayedSlips, activePreviewCols]);

  const currentSelectionDisplay = useMemo(() => {
    if (activeScopeOption) return activeScopeOption.label;
    if (parsedScope.mode === 'CAMPUS') return `Tất cả phòng/khoa tại ${parsedScope.campus}`;
    if (parsedScope.mode === 'ALL') return 'Toàn bộ các Cơ sở - Phòng/Khoa';
    return selectedScope;
  }, [activeScopeOption, parsedScope, selectedScope]);

  const getSafeFileBaseName = () => {
    const slug = removeVietnameseDiacritics(currentSelectionDisplay || 'Toan_Truong')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `Phieu_Kiem_Ke_${slug}_Nam_${inventoryYear}`;
  };

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [previewCardImgUrl, setPreviewCardImgUrl] = useState('');
  const [previewCardCode, setPreviewCardCode] = useState('');

  const handlePreviewQrImage = async (asset) => {
    if (!asset) return;
    setPreviewCardCode(asset.code || '');
    const refYear = Math.max(Number(inventoryYear) || 0, Number(c53Config?.activeLedgerYear) || 0);
    const pngUrl = await generateAssetCardImageDataUrl(asset, { referenceYear: refYear });
    setPreviewCardImgUrl(pngUrl);
  };

  const handleDownloadPdf = async () => {
    if (slips.length === 0 || isExportingPdf) return;
    try {
      setIsExportingPdf(true);
      await exportSlipsToPdf(slips, `${getSafeFileBaseName()}.pdf`);
    } catch (err) {
      console.error('Lỗi xuất PDF:', err);
      alert('Không thể tạo file PDF. Vui lòng thử lại!');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintAll = () => {
    const title = `Phiếu kiểm kê - ${currentSelectionDisplay} - Năm ${inventoryYear}`;
    printInventorySlips(slips, title);
  };

  const handleExportExcel = () => {
    exportSlipsToExcel(slips, `${getSafeFileBaseName()}.xls`);
  };

  const handleExportWord = () => {
    exportSlipsToWord(slips, `${getSafeFileBaseName()}.doc`);
  };

  if (!permissions?.isSuperAdmin && !permissions?.canCreateInventorySlip) {
    return (
      <div className="page-body" style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%', background: '#fee2e2',
          color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 16px'
        }}>
          <Shield size={32} />
        </div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Chưa Được Cấp Quyền Tạo Phiếu Kiểm Kê</h2>
        <p style={{ color: '#64748b', maxWidth: 460, margin: '8px auto 0' }}>
          Tài khoản của bạn chưa được bật quyền <strong>Tạo phiếu kiểm kê</strong> trong Ma trận phân quyền phòng ban.
        </p>
      </div>
    );
  }

  return (
    <div className="page-body">
      {/* Page Header */}
      <div className="page-header no-print">
        <div>
          <h2 className="page-title">
            <Tags size={26} color="#1e3a8a" />
            Tạo Phiếu Kiểm Kê
          </h2>
          <p className="page-subtitle">
            Chọn Vị trí cơ sở - Phòng/Khoa và Năm kiểm kê — tự động sinh đủ số phiếu kèm Mã QR bên phải và tải về PDF ngay
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => slips[0]?.asset && handlePreviewQrImage(slips[0].asset)}
            disabled={slips.length === 0}
            title="Xem trước ngay tấm hình ảnh thông tin tài sản hiện ra khi quét Mã QR"
            style={{ borderColor: '#93c5fd', color: '#1e3a8a', background: '#eff6ff' }}
          >
            <Eye size={16} color="#1e3a8a" />
            Xem Ảnh Khi Quét QR
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportWord}
            disabled={slips.length === 0}
            title="Tải về file Microsoft Word (.doc) kèm mã QR bên phải từng phiếu"
          >
            <FileText size={16} color="#2563eb" />
            Word (.doc)
          </button>

          <button
            type="button"
            className="btn btn-success"
            onClick={handleExportExcel}
            disabled={slips.length === 0}
            title="Tải về file Excel (.xls) giữ nguyên khung viền 3 cột và mã QR bên phải"
          >
            <FileSpreadsheet size={16} />
            Excel (.xls)
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handlePrintAll}
            disabled={slips.length === 0}
            title="Mở cửa sổ in trực tiếp ra máy in khổ A4"
          >
            <Printer size={16} color="#334155" />
            In A4
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleDownloadPdf}
            disabled={slips.length === 0 || isExportingPdf}
            title="Tải trực tiếp file định dạng PDF (.pdf) chuẩn khổ A4 về máy"
          >
            <Download size={16} />
            {isExportingPdf ? 'Đang tạo file PDF...' : `Tải File PDF (${slips.length} Phiếu)`}
          </button>
        </div>
      </div>

      {/* Khung chọn 100% bằng danh sách thả xuống (Chọn chứ không điền) */}
      <div
        className="card no-print"
        style={{
          marginBottom: 20,
          border: '1px solid #bfdbfe',
          background: 'linear-gradient(180deg, #ffffff 0%, #f8fbff 100%)'
        }}
      >
        <div
          className={scopeLocations.length > 1 ? 'slip-filter-grid-3' : 'slip-filter-grid-2'}
        >
          {/* Chọn 1: Vị trí cơ sở - Phòng / Khoa */}
          <div style={{ minWidth: 0 }}>
            <label
              className="form-label"
              style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontSize: '0.9rem' }}
            >
              <Building2 size={16} color="#1e3a8a" />
              1. Chọn Vị trí cơ sở - Phòng / Khoa (*)
            </label>
            <select
              className="form-select"
              style={{
                fontWeight: 600,
                height: '44px',
                borderColor: '#60a5fa',
                backgroundColor: '#ffffff',
                cursor: 'pointer'
              }}
              value={selectedScope}
              onChange={handleScopeChange}
            >
              {visibleCampusGroups.map(group => (
                <optgroup key={group.campus} label={`📍 ${group.campus.toUpperCase()}`}>
                  {group.items.map(item => (
                    <option key={item.value} value={item.value}>
                      {item.campus} - {item.deptName} ({item.slipCount} phiếu)
                    </option>
                  ))}
                </optgroup>
              ))}

              {allowAllSchool && visibleCampusGroups.length > 0 && (
                <optgroup label="── CHỌN NHANH THEO CƠ SỞ / TOÀN TRƯỜNG ──">
                  {visibleCampusGroups.map(group => (
                    <option key={`campus-${group.campus}`} value={`CAMPUS|||${group.campus}`}>
                      {group.campus} - Tất cả Phòng / Khoa ({group.totalSlips} phiếu)
                    </option>
                  ))}
                  <option value="ALL">Toàn bộ các Cơ sở - Phòng / Khoa</option>
                </optgroup>
              )}
            </select>
          </div>

          {/* Chọn 2: Năm kiểm kê */}
          <div style={{ minWidth: 0 }}>
            <label
              className="form-label"
              style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontSize: '0.9rem' }}
            >
              <Calendar size={16} color="#1e3a8a" />
              2. Chọn Năm kiểm kê (*)
            </label>
            <select
              className="form-select"
              style={{
                fontWeight: 700,
                height: '44px',
                borderColor: '#60a5fa',
                backgroundColor: '#ffffff',
                cursor: 'pointer',
                fontSize: '0.95rem'
              }}
              value={inventoryYear}
              onChange={handleYearChange}
            >
              {yearOptions.map(yr => (
                <option key={yr} value={yr}>
                  Năm kiểm kê {yr} (01/01/{yr})
                </option>
              ))}
            </select>
          </div>

          {/* Chọn 3 (Tự động xuất hiện khi đơn vị có từ 2 phòng trở lên): Chọn phòng cụ thể nếu muốn */}
          {scopeLocations.length > 1 && (
            <div style={{ minWidth: 0 }}>
              <label
                className="form-label"
                style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#334155', fontSize: '0.88rem' }}
              >
                <MapPin size={15} color="#0f766e" />
                Lọc phòng cụ thể (Tùy chọn)
              </label>
              <select
                className="form-select"
                style={{
                  fontWeight: 600,
                  height: '44px',
                  backgroundColor: '#ffffff',
                  cursor: 'pointer'
                }}
                value={selectedLocationPath}
                onChange={(e) => {
                  setSelectedLocationPath(e.target.value);
                  setCurrentPage(1);
                }}
              >
                <option value="ALL">Tất cả phòng của đơn vị ({scopeLocations.length} phòng)</option>
                {scopeLocations.map((loc, idx) => (
                  <option key={idx} value={loc.fullPath}>
                    Phòng / Vị trí: {loc.shortLabel} ({loc.slipCount} phiếu)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Thanh xác nhận thông tin tự động sinh trên phiếu */}
        <div
          style={{
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px dashed #cbd5e1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: '0.84rem',
            color: '#334155'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: '#dbeafe',
                color: '#1e40af',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '0.78rem'
              }}
            >
              <Sparkles size={13} />
              Tự động hoàn tất
            </span>

            <span>
              Mốc thời gian: <strong>{timeText}</strong>
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span>
              Cơ sở trên phiếu:{' '}
              <strong style={{ color: '#1e3a8a' }}>
                {activeScopeOption
                  ? activeScopeOption.campus
                  : parsedScope.mode === 'CAMPUS'
                  ? parsedScope.campus
                  : 'Tự động theo từng tài sản'}
              </strong>
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span>
              Bộ phận trên phiếu:{' '}
              <strong style={{ color: '#1e3a8a' }}>
                {activeScopeOption ? activeScopeOption.deptShort : 'Tự động theo từng đơn vị'}
              </strong>
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0f766e', fontWeight: 600 }}>
              <QrCode size={14} />
              Mã QR bên phải: Quét hiện 1 hình ảnh thông tin tài sản độc lập
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowExclusionPanel(prev => !prev)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: '8px',
              border: showExclusionPanel ? '1px solid #1e3a8a' : '1px solid #f59e0b',
              background: showExclusionPanel ? '#1e3a8a' : '#fffbeb',
              color: showExclusionPanel ? '#ffffff' : '#b45309',
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: 'pointer'
            }}
            title="Xem danh sách các tài sản đã tự động loại trừ không in tem, bật/tắt nhóm lọc hoặc tùy chỉnh từng tài sản"
          >
            <Filter size={14} />
            {showExclusionPanel
              ? 'Thu gọn bộ lọc không in tem'
              : `Bộ lọc không in tem: đã lọc bỏ ${excludedAssets.length} mục (${excludedSlipCount} phiếu)`}
          </button>
        </div>

        {/* Khối quản lý Bộ lọc loại trừ tài sản không in tem */}
        {showExclusionPanel && (
          <div
            style={{
              marginTop: 16,
              padding: '16px',
              background: '#f8fafc',
              borderRadius: '12px',
              border: '1px solid #cbd5e1'
            }}
          >
            {/* Thêm từ khóa loại trừ tùy chỉnh */}
            <form
              onSubmit={handleAddCustomKeyword}
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
                flexWrap: 'wrap',
                marginBottom: 12,
                paddingBottom: 12,
                borderBottom: '1px dashed #cbd5e1'
              }}
            >
              <input
                type="text"
                className="form-input"
                style={{ flex: '1 1 240px', maxWidth: 380, height: 36, fontSize: '0.82rem' }}
                placeholder="Thêm tên tài sản / từ khóa không muốn in (VD: điện thoại bàn, bình chữa cháy)..."
                value={customKeywordInput}
                onChange={(e) => setCustomKeywordInput(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm" style={{ height: 36 }}>
                <Plus size={14} />
                Thêm từ khóa loại trừ
              </button>

              {((exclusionConfig.customKeywords || []).length > 0 ||
                (exclusionConfig.forceIncludeIds || []).length > 0 ||
                (exclusionConfig.forceExcludeIds || []).length > 0) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ height: 36 }}
                  onClick={handleResetExclusionConfig}
                  title="Đưa toàn bộ từ khóa tùy chỉnh và các ngoại lệ về mặc định ban đầu"
                >
                  <RotateCcw size={13} />
                  Khôi phục mặc định
                </button>
              )}

              {(exclusionConfig.customKeywords || []).length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {exclusionConfig.customKeywords.map(kw => (
                    <span
                      key={kw}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '4px 9px',
                        borderRadius: '999px',
                        background: '#fee2e2',
                        color: '#991b1b',
                        fontSize: '0.76rem',
                        fontWeight: 600
                      }}
                    >
                      {kw}
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomKeyword(kw)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#991b1b',
                          cursor: 'pointer',
                          padding: 0,
                          display: 'inline-flex'
                        }}
                        title="Xóa từ khóa này"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </form>

            {/* Danh sách chi tiết Tài sản đã loại trừ / Sẽ in của đơn vị đang chọn */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 10
              }}
            >
              <div style={{ display: 'inline-flex', background: '#ffffff', borderRadius: 8, padding: 3, border: '1px solid #cbd5e1' }}>
                <button
                  type="button"
                  onClick={() => setExclusionPanelTab('excluded')}
                  style={{
                    border: 'none',
                    borderRadius: 6,
                    padding: '5px 12px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: exclusionPanelTab === 'excluded' ? '#dc2626' : 'transparent',
                    color: exclusionPanelTab === 'excluded' ? '#ffffff' : '#475569'
                  }}
                >
                  Đã loại trừ không in ({excludedAssets.length} mục / {excludedSlipCount} phiếu)
                </button>
                <button
                  type="button"
                  onClick={() => setExclusionPanelTab('included')}
                  style={{
                    border: 'none',
                    borderRadius: 6,
                    padding: '5px 12px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: exclusionPanelTab === 'included' ? '#15803d' : 'transparent',
                    color: exclusionPanelTab === 'included' ? '#ffffff' : '#475569'
                  }}
                >
                  Sẽ in phiếu ({matchedAssets.length} mục / {slips.length} phiếu)
                </button>
              </div>

              <div style={{ position: 'relative', minWidth: 230 }}>
                <Search size={14} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                <input
                  type="text"
                  className="form-input"
                  style={{ height: 34, paddingLeft: 30, fontSize: '0.8rem' }}
                  placeholder="Tìm nhanh trong danh sách..."
                  value={assetFilterSearch}
                  onChange={(e) => setAssetFilterSearch(e.target.value)}
                />
              </div>
            </div>

            <div
              style={{
                maxHeight: '260px',
                overflowY: 'auto',
                background: '#ffffff',
                borderRadius: '8px',
                border: '1px solid #e2e8f0'
              }}
            >
              {exclusionPanelTab === 'excluded' ? (
                filteredExcludedForPanel.length === 0 ? (
                  <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                    Không có tài sản nào bị loại trừ trong phạm vi đang chọn.
                  </div>
                ) : (
                  <table className="table" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th style={{ padding: '8px 10px' }}>Tên tài sản</th>
                        <th style={{ padding: '8px 10px' }}>Vị trí</th>
                        <th style={{ padding: '8px 10px', textAlign: 'center' }}>SL</th>
                        <th style={{ padding: '8px 10px' }}>Lý do không in</th>
                        <th style={{ padding: '8px 10px', textAlign: 'center' }}>Tùy chọn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredExcludedForPanel.map(({ asset, qty, reason }) => (
                        <tr key={asset.id || asset.code}>
                          <td style={{ padding: '7px 10px', fontWeight: 600 }}>
                            {asset.name}
                            <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 400 }}>{asset.code}</div>
                          </td>
                          <td style={{ padding: '7px 10px', color: '#475569' }}>{formatShortLocation(asset.locationPath)}</td>
                          <td style={{ padding: '7px 10px', textAlign: 'center', fontWeight: 700 }}>{qty}</td>
                          <td style={{ padding: '7px 10px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '999px',
                                background: '#fef2f2',
                                color: '#b91c1c',
                                fontSize: '0.72rem',
                                fontWeight: 600
                              }}
                            >
                              {reason}
                            </span>
                          </td>
                          <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '3px 8px', fontSize: '0.74rem', color: '#15803d', borderColor: '#bbf7d0' }}
                              onClick={() => handleForceIncludeAsset(asset)}
                            >
                              + Cho in lại
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : filteredIncludedForPanel.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                  Không có tài sản nào phù hợp từ khóa tìm kiếm.
                </div>
              ) : (
                <table className="table" style={{ fontSize: '0.8rem' }}>
                  <thead>
                    <tr>
                      <th style={{ padding: '8px 10px' }}>Tên tài sản</th>
                      <th style={{ padding: '8px 10px' }}>Vị trí</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>SL phiếu</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>Tùy chọn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIncludedForPanel.map(asset => (
                      <tr key={asset.id || asset.code}>
                        <td style={{ padding: '7px 10px', fontWeight: 600 }}>
                          {asset.name}
                          <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 400 }}>{asset.code}</div>
                        </td>
                        <td style={{ padding: '7px 10px', color: '#475569' }}>{formatShortLocation(asset.locationPath)}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'center', fontWeight: 700, color: '#15803d' }}>
                          {Math.max(1, Math.round(Number(asset.quantity) || 1))}
                        </td>
                        <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '3px 8px', fontSize: '0.74rem', color: '#dc2626', borderColor: '#fecaca' }}
                            onClick={() => handleForceExcludeAsset(asset)}
                          >
                            ✕ Bỏ không in
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>

      {/* KPI Quick Summary Cards */}
      <div className="dashboard-grid-kpi no-print" style={{ marginBottom: 20 }}>
        <div className="card" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: '#eff6ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Boxes size={20} color="#1e3a8a" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Đầu mục tài sản sẽ in</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#0f172a' }}>
              {matchedAssets.length}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>
                / {totalRawAssets} danh mục
              </span>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: '#dcfce7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <CopyCheck size={20} color="#15803d" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Tổng số phiếu tạo tự động</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#15803d' }}>
              {slips.length}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>phiếu (= tổng SL)</span>
            </div>
          </div>
        </div>

        <div
          className="card"
          onClick={() => {
            setShowExclusionPanel(true);
            setExclusionPanelTab('excluded');
          }}
          style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}
          title="Bấm để xem chi tiết danh sách tài sản đã loại trừ không in tem"
        >
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: '#fef3c7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Filter size={20} color="#b45309" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Đã lọc bỏ không in tem</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#b45309' }}>
              {excludedSlipCount}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>
                phiếu ({excludedAssets.length} mục)
              </span>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: '#f1f5f9',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <FileText size={20} color="#334155" />
          </div>
          <div>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Số trang in A4 ước tính</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#334155' }}>
              {slips.length === 0 ? 0 : totalPages}{' '}
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>trang (3 cột)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bản xem trước trang giấy A4 */}
      <div className="card" style={{ background: '#f1f5f9', border: '1px solid #cbd5e1' }}>
        <div
          className="no-print"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 16
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Eye size={18} color="#1e3a8a" />
            <span style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.98rem' }}>
              Bản Xem Trước Mẫu Phiếu Kiểm Kê (Chuẩn Khổ A4 - 3 Cột - Có Mã QR Bên Phải)
            </span>
          </div>

          {slips.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  background: '#ffffff',
                  borderRadius: '8px',
                  padding: 3,
                  border: '1px solid #cbd5e1'
                }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode('paged')}
                  style={{
                    border: 'none',
                    borderRadius: '6px',
                    padding: '5px 10px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: viewMode === 'paged' ? '#1e3a8a' : 'transparent',
                    color: viewMode === 'paged' ? '#ffffff' : '#475569'
                  }}
                >
                  Xem theo trang A4 ({SLIPS_PER_A4_PAGE} phiếu/trang)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('all')}
                  style={{
                    border: 'none',
                    borderRadius: '6px',
                    padding: '5px 10px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: viewMode === 'all' ? '#1e3a8a' : 'transparent',
                    color: viewMode === 'all' ? '#ffffff' : '#475569'
                  }}
                >
                  Xem toàn bộ ({slips.length} phiếu)
                </button>
              </div>

              {viewMode === 'paged' && totalPages > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={15} />
                    Trang trước
                  </button>
                  <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0f172a', padding: '0 6px' }}>
                    Trang {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  >
                    Trang sau
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {slips.length === 0 ? (
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '48px 24px',
              textAlign: 'center',
              color: '#64748b',
              border: '1px dashed #cbd5e1'
            }}
          >
            <Tags size={40} color="#94a3b8" style={{ marginBottom: 10 }} />
            <div style={{ fontWeight: 700, fontSize: '1rem', color: '#334155', marginBottom: 4 }}>
              Chưa có tài sản nào thuộc đơn vị đang chọn
            </div>
            <div style={{ fontSize: '0.86rem' }}>
              Vui lòng chọn Vị trí cơ sở - Phòng/Khoa khác trong danh sách phía trên.
            </div>
          </div>
        ) : (
          <>
            {activePreviewCols > 1 && (
              <div
                className="mobile-only-hint no-print"
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  fontSize: '0.76rem',
                  color: '#475569',
                  marginBottom: 8,
                  fontWeight: 500
                }}
              >
                ↔ Vuốt ngang để xem đầy đủ {activePreviewCols} cột phiếu trên khổ A4
              </div>
            )}
            <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            {(() => {
              const tableExactWidthPx =
                activePreviewCols * PREVIEW_SLIP_WIDTH_PX +
                Math.max(0, activePreviewCols - 1) * PREVIEW_SLIP_GAP_PX;
              const sheetExactWidthPx = tableExactWidthPx + 36; // padding 18px mỗi bên

              return (
            <div
              id="inventory-slips-preview-sheet"
              key={`${safePage}-${viewMode}-${slips.length}`}
              className="qr-sheet-stage"
              style={{
                background: '#ffffff',
                width: `${sheetExactWidthPx}px`,
                minWidth: `${sheetExactWidthPx}px`,
                maxWidth: `${sheetExactWidthPx}px`,
                margin: '0 auto',
                padding: '20px 18px',
                boxShadow: '0 6px 20px rgba(15, 23, 42, 0.08)',
                border: '1px solid #cbd5e1',
                boxSizing: 'border-box'
              }}
            >
              <table
                style={{
                  width: `${tableExactWidthPx}px`,
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  fontFamily: "'Times New Roman', Times, serif",
                  color: '#000000',
                  background: '#ffffff'
                }}
              >
                <colgroup>
                  {Array.from({ length: activePreviewCols }, (_, idx) => (
                    <React.Fragment key={idx}>
                      <col style={{ width: `${PREVIEW_SLIP_WIDTH_PX}px` }} />
                      {idx < activePreviewCols - 1 && (
                        <col style={{ width: `${PREVIEW_SLIP_GAP_PX}px` }} />
                      )}
                    </React.Fragment>
                  ))}
                </colgroup>
                <tbody>
                  {previewRows.map((row, rIdx) => {
                    const colIndices = Array.from({ length: activePreviewCols }, (_, i) => i);

                    return (
                      <React.Fragment key={rIdx}>
                        <tr
                          style={{
                            height: `${PREVIEW_SLIP_HEIGHT_PX}px`,
                            breakInside: 'avoid',
                            pageBreakInside: 'avoid'
                          }}
                        >
                          {colIndices.map((colIdx) => {
                            const slip = row[colIdx];
                            const displayAssetName = slip
                              ? formatFixedBoxAssetName(slip.assetName, slip.deptLabel, slip.locLabel)
                              : '';

                            return (
                              <React.Fragment key={colIdx}>
                                <td
                                  style={{
                                    width: `${PREVIEW_SLIP_WIDTH_PX}px`,
                                    height: `${PREVIEW_SLIP_HEIGHT_PX}px`,
                                    maxHeight: `${PREVIEW_SLIP_HEIGHT_PX}px`,
                                    border: slip ? '1px solid #000000' : 'none',
                                    verticalAlign: 'middle',
                                    padding: 0,
                                    fontSize: '12px',
                                    lineHeight: 1.3,
                                    wordWrap: 'break-word',
                                    overflowWrap: 'break-word',
                                    boxSizing: 'border-box'
                                  }}
                                >
                                  {slip ? (
                                    <div
                                      style={{
                                        height: `${PREVIEW_SLIP_HEIGHT_PX - 2}px`,
                                        minHeight: `${PREVIEW_SLIP_HEIGHT_PX - 2}px`,
                                        maxHeight: `${PREVIEW_SLIP_HEIGHT_PX - 2}px`,
                                        padding: '4px 6px 4px 8px',
                                        overflow: 'hidden',
                                        boxSizing: 'border-box',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 6
                                      }}
                                    >
                                      {/* Bên trái: Nội dung chuẩn mẫu tem kiểm kê (giữ nguyên cỡ chữ 12px cho cả tem ít chữ và nhiều chữ) */}
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <div
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 700,
                                            fontSize: '12px',
                                            lineHeight: 1.18,
                                            textTransform: 'uppercase',
                                            whiteSpace: 'nowrap'
                                          }}
                                        >
                                          {SCHOOL_HEADER_TITLE}
                                        </div>
                                        <div
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 400,
                                            fontSize: '12px',
                                            lineHeight: 1.2,
                                            textTransform: 'uppercase',
                                            whiteSpace: 'nowrap'
                                          }}
                                        >
                                          {SLIP_SUBTITLE}
                                        </div>
                                        <div
                                          style={{
                                            textAlign: 'center',
                                            fontWeight: 700,
                                            fontSize: '12px',
                                            lineHeight: 1.2,
                                            marginBottom: '3px'
                                          }}
                                        >
                                          {slip.campusLabel}
                                        </div>
                                        <div style={{ textAlign: 'left', fontWeight: 400, fontSize: '12px', lineHeight: 1.3 }}>
                                          Thời gian: {slip.timeText}
                                        </div>
                                        <div style={{ textAlign: 'left', fontWeight: 400, fontSize: '12px', lineHeight: 1.3 }}>
                                          Bộ phận: {slip.deptLabel} ; Vị trí: {slip.locLabel}
                                        </div>
                                        <div style={{ textAlign: 'left', fontWeight: 400, fontSize: '12px', lineHeight: 1.3 }}>
                                          Tên TS: <strong style={{ fontWeight: 700 }}>{displayAssetName}</strong> ; SL:{' '}
                                          {slip.totalQuantity}
                                        </div>
                                      </div>

                                      {/* Bên phải: Mã QR quét hiển thị 1 hình ảnh thông tin tài sản */}
                                      {slip.qrDataUrl && (
                                        <div
                                          className="qr-thumb-interactive"
                                          onClick={() => slip.asset && handlePreviewQrImage(slip.asset)}
                                          style={{
                                            flexShrink: 0,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            cursor: 'pointer'
                                          }}
                                          title={`Bấm để xem thử hình ảnh thông tin tài sản (${slip.assetCode}) hiển thị khi quét QR`}
                                        >
                                          <img
                                            src={slip.qrDataUrl}
                                            alt={`QR ${slip.assetName}`}
                                            style={{
                                              width: 60,
                                              height: 60,
                                              display: 'block',
                                              imageRendering: 'pixelated'
                                            }}
                                          />
                                        </div>
                                      )}
                                    </div>
                                  ) : null}
                                </td>

                                {colIdx < activePreviewCols - 1 && (
                                  <td
                                    style={{
                                      width: `${PREVIEW_SLIP_GAP_PX}px`,
                                      border: 'none',
                                      padding: 0,
                                      fontSize: '1px',
                                      lineHeight: '1px'
                                    }}
                                  >
                                    &nbsp;
                                  </td>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tr>

                        {rIdx < previewRows.length - 1 && (
                          <tr
                            style={{
                              height: `${PREVIEW_SLIP_GAP_PX}px`,
                              breakInside: 'avoid',
                              pageBreakInside: 'avoid'
                            }}
                          >
                            <td
                              colSpan={activePreviewCols * 2 - 1}
                              style={{
                                border: 'none',
                                height: `${PREVIEW_SLIP_GAP_PX}px`,
                                padding: 0,
                                fontSize: '1px',
                                lineHeight: '1px'
                              }}
                            />
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
              <div
                style={{
                  width: `${tableExactWidthPx}px`,
                  marginTop: 10,
                  textAlign: 'right',
                  fontFamily: "'Times New Roman', Times, serif",
                  fontSize: '12px',
                  lineHeight: 1.2,
                  color: '#0f172a'
                }}
              >
                {viewMode === 'paged'
                  ? `Trang ${safePage} / ${totalPages}`
                  : `Tổng cộng ${totalPages} trang A4 (mỗi trang in được đánh số góc dưới bên phải)`}
              </div>
            </div>
              );
            })()}
            </div>
          </>
        )}
      </div>

      {/* Hộp xem thử đúng bức ảnh PNG độc lập sẽ hiện ra trên điện thoại khi quét Mã QR */}
      {previewCardImgUrl && (
        <div
          className="qr-lightbox-overlay"
          onClick={() => {
            setPreviewCardImgUrl('');
            setPreviewCardCode('');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1500,
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            cursor: 'zoom-out'
          }}
        >
          <div style={{ color: '#e2e8f0', fontSize: '0.85rem', marginBottom: 10, fontWeight: 600 }}>
            Hình ảnh hiển thị khi quét Mã QR ({previewCardCode}) — Nhấn bất kỳ đâu để đóng
          </div>
          <img
            src={previewCardImgUrl}
            alt={`Hình ảnh tài sản ${previewCardCode}`}
            className="qr-lightbox-img"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxHeight: '86vh',
              maxWidth: '94vw',
              width: 'auto',
              height: 'auto',
              borderRadius: '8px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)'
            }}
          />
        </div>
      )}
    </div>
  );
}
