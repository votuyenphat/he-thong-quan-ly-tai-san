// src/components/common/QRModal.jsx
// Hộp thoại Tạo Phiếu Kiểm Kê & In Tem Mã QR cho từng tài sản trong Danh mục Tài sản
// Chỉ hiển thị và xuất đúng số lượng phiếu thực tế, hoàn toàn không để các ô phiếu trắng dư thừa

import React, { useState, useMemo, useEffect } from 'react';
import Modal from './Modal';
import { useAssets } from '../../context/AssetContext';
import { generateAssetCardImageDataUrl } from '../../utils/assetCardImage';
import { showToast } from '../../utils/toastBus';
import { cleanText, removeVietnameseDiacritics } from '../../utils/normalize';
import {
  SCHOOL_HEADER_TITLE,
  SLIP_SUBTITLE,
  SLIPS_PER_A4_PAGE,
  PREVIEW_SLIP_WIDTH_PX,
  PREVIEW_SLIP_HEIGHT_PX,
  PREVIEW_SLIP_GAP_PX,
  getDefaultInventoryYear,
  formatFixedBoxAssetName,
  formatSlipDepartmentLocationLine,
  buildSingleAssetSlips,
  chunkSlipsIntoRows,
  printInventorySlips,
  exportSlipsToExcel,
  exportSlipsToWord,
  exportSlipsToPdf
} from '../../utils/inventorySlipHelper';
import {
  Printer,
  Download,
  FileSpreadsheet,
  FileText,
  Calendar,
  CopyCheck,
  Sparkles,
  QrCode,
  Eye,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

export default function QRModal({ isOpen, onClose, asset }) {
  const { departments = [], inventorySessions = [], c53Config } = useAssets();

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

  const [inventoryYear, setInventoryYear] = useState(() => getDefaultInventoryYear());
  const [copyMode, setCopyMode] = useState('ALL'); // 'ALL' | 'SINGLE'
  const [viewMode, setViewMode] = useState('paged'); // 'paged' | 'all'
  const [currentPage, setCurrentPage] = useState(1);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [previewCardImgUrl, setPreviewCardImgUrl] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCopyMode('ALL');
      setViewMode('paged');
      setCurrentPage(1);
      setPreviewCardImgUrl('');
    }
  }, [isOpen, asset?.id, asset?.code]);

  const assetQty = Math.max(1, Math.round(Number(asset?.quantity) || 1));

  const effectiveCopyCount = useMemo(() => {
    if (copyMode === 'SINGLE') return 1;
    return assetQty;
  }, [copyMode, assetQty]);

  const { slips, timeText, campusLabel, deptLabel, locLabel, hideLocation, totalQuantity } = useMemo(() => {
    return buildSingleAssetSlips({
      asset,
      departments,
      inventoryYear,
      copyCount: effectiveCopyCount
    });
  }, [asset, departments, inventoryYear, effectiveCopyCount]);

  const totalPages = Math.max(1, Math.ceil(slips.length / SLIPS_PER_A4_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const displayedSlips = useMemo(() => {
    if (viewMode === 'all') return slips;
    const start = (safePage - 1) * SLIPS_PER_A4_PAGE;
    return slips.slice(start, start + SLIPS_PER_A4_PAGE);
  }, [slips, viewMode, safePage]);

  // Tự động co số cột vừa khít khi chỉ có 1 hoặc 2 phiếu để không có khoảng trống thừa
  const activeCols = Math.min(3, Math.max(1, displayedSlips.length));

  const previewRows = useMemo(() => {
    return chunkSlipsIntoRows(displayedSlips, activeCols);
  }, [displayedSlips, activeCols]);

  if (!asset) return null;

  const getSafeFileBaseName = () => {
    const rawCode = removeVietnameseDiacritics(cleanText(asset.code || asset.name || 'Tai_San'))
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `Phieu_Kiem_Ke_${rawCode}_Nam_${inventoryYear}`;
  };

  const handlePreviewQrImage = async () => {
    const refYear = Math.max(Number(inventoryYear) || 0, Number(c53Config?.activeLedgerYear) || 0);
    const pngUrl = await generateAssetCardImageDataUrl(asset, { referenceYear: refYear });
    setPreviewCardImgUrl(pngUrl);
  };

  const handleDownloadPdf = async () => {
    if (slips.length === 0 || isExportingPdf) return;
    try {
      setIsExportingPdf(true);
      const pdfName = `${getSafeFileBaseName()}.pdf`;
      await exportSlipsToPdf(slips, pdfName);
      showToast(`Đã tải xuống phiếu kiểm kê ${pdfName}`, 'success', { title: 'Xuất PDF thành công' });
    } catch (err) {
      console.error('Lỗi xuất PDF phiếu kiểm kê tài sản:', err);
      showToast('Không thể tạo file PDF. Vui lòng thử lại!', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintA4 = () => {
    const title = `Phiếu kiểm kê - ${cleanText(asset.code)} - ${cleanText(asset.name)} - Năm ${inventoryYear}`;
    printInventorySlips(slips, title);
  };

  const handleExportExcel = () => {
    const xlsName = `${getSafeFileBaseName()}.xls`;
    exportSlipsToExcel(slips, xlsName);
    showToast(`Đã tải xuống phiếu kiểm kê ${xlsName}`, 'success', { title: 'Xuất Excel thành công' });
  };

  const handleExportWord = () => {
    const docName = `${getSafeFileBaseName()}.doc`;
    exportSlipsToWord(slips, docName);
    showToast(`Đã tải xuống phiếu kiểm kê ${docName}`, 'success', { title: 'Xuất Word thành công' });
  };

  const tableExactWidthPx =
    activeCols * PREVIEW_SLIP_WIDTH_PX + Math.max(0, activeCols - 1) * PREVIEW_SLIP_GAP_PX;
  const sheetExactWidthPx = tableExactWidthPx + 28; // padding 14px mỗi bên

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        size="lg"
        title={`Tạo Phiếu Kiểm Kê & Tem Mã QR: ${asset.code}`}
        footer={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', width: '100%' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Đóng
            </button>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handlePreviewQrImage}
                title="Xem trước tấm hình ảnh thông tin tài sản hiện ra khi quét Mã QR"
                style={{ borderColor: '#93c5fd', color: '#1e3a8a', background: '#eff6ff' }}
              >
                <Eye size={15} color="#1e3a8a" />
                Xem Ảnh Khi Quét QR
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleExportWord}
                disabled={slips.length === 0}
                title="Tải về file Microsoft Word (.doc) kèm mã QR bên phải từng phiếu"
              >
                <FileText size={15} color="#2563eb" />
                Word (.doc)
              </button>

              <button
                type="button"
                className="btn btn-success"
                onClick={handleExportExcel}
                disabled={slips.length === 0}
                title="Tải về file Excel (.xls) kèm mã QR bên phải từng phiếu"
              >
                <FileSpreadsheet size={15} />
                Excel (.xls)
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={handlePrintA4}
                disabled={slips.length === 0}
                title="Mở cửa sổ in trực tiếp ra máy in khổ A4"
              >
                <Printer size={15} color="#334155" />
                In A4
              </button>

              <button
                type="button"
                className="btn btn-primary"
                onClick={handleDownloadPdf}
                disabled={slips.length === 0 || isExportingPdf}
                title="Tải trực tiếp file định dạng PDF (.pdf) chuẩn khổ A4 về máy"
              >
                <Download size={15} />
                {isExportingPdf ? 'Đang tạo PDF...' : `Tải File PDF (${slips.length} Phiếu)`}
              </button>
            </div>
          </div>
        }
      >
        {/* Khung cấu hình Năm kiểm kê & Số lượng phiếu tạo */}
        <div
          style={{
            marginBottom: 16,
            padding: '14px 16px',
            borderRadius: 12,
            border: '1px solid #bfdbfe',
            background: 'linear-gradient(180deg, #ffffff 0%, #f8fbff 100%)'
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 14,
              alignItems: 'end'
            }}
          >
            {/* Chọn Năm kiểm kê */}
            <div>
              <label
                className="form-label"
                style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontSize: '0.86rem' }}
              >
                <Calendar size={15} color="#1e3a8a" />
                1. Chọn Năm kiểm kê (*)
              </label>
              <select
                className="form-select"
                style={{
                  fontWeight: 700,
                  height: '40px',
                  borderColor: '#60a5fa',
                  backgroundColor: '#ffffff',
                  cursor: 'pointer'
                }}
                value={inventoryYear}
                onChange={(e) => {
                  setInventoryYear(Number(e.target.value));
                  setCurrentPage(1);
                }}
              >
                {yearOptions.map(yr => (
                  <option key={yr} value={yr}>
                    Năm kiểm kê {yr} (01/01/{yr})
                  </option>
                ))}
              </select>
            </div>

            {/* Chọn Số lượng phiếu tạo */}
            <div>
              <label
                className="form-label"
                style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e3a8a', fontSize: '0.86rem' }}
              >
                <CopyCheck size={15} color="#15803d" />
                2. Số lượng phiếu kiểm kê cần tạo
              </label>
              <select
                className="form-select"
                style={{
                  fontWeight: 600,
                  height: '40px',
                  borderColor: '#60a5fa',
                  backgroundColor: '#ffffff',
                  cursor: totalQuantity > 1 ? 'pointer' : 'default'
                }}
                value={copyMode}
                disabled={totalQuantity <= 1}
                onChange={(e) => {
                  setCopyMode(e.target.value);
                  setCurrentPage(1);
                }}
              >
                <option value="ALL">
                  Đủ theo số lượng tài sản ({totalQuantity} phiếu)
                </option>
                {totalQuantity > 1 && (
                  <option value="SINGLE">Chỉ 1 phiếu lẻ (in bù tem rách/hỏng)</option>
                )}
              </select>
            </div>
          </div>

          {/* Thanh thông tin tóm tắt tự động trên phiếu */}
          <div
            style={{
              marginTop: 12,
              paddingTop: 10,
              borderTop: '1px dashed #cbd5e1',
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              fontSize: '0.8rem',
              color: '#334155'
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                background: '#dbeafe',
                color: '#1e40af',
                fontWeight: 700,
                padding: '3px 9px',
                borderRadius: '999px',
                fontSize: '0.75rem'
              }}
            >
              <Sparkles size={12} />
              Mẫu phiếu chuẩn
            </span>
            <span>
              Mốc thời gian: <strong>{timeText}</strong>
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span>
              Cơ sở: <strong style={{ color: '#1e3a8a' }}>{campusLabel}</strong> ; Bộ phận:{' '}
              <strong style={{ color: '#1e3a8a' }}>{deptLabel}</strong>
              {hideLocation ? (
                <span style={{ color: '#64748b' }}> (Tài sản hay điều chuyển — tem ẩn vị trí)</span>
              ) : (
                <>
                  {' '}
                  ; Vị trí: <strong style={{ color: '#1e3a8a' }}>{locLabel}</strong>
                </>
              )}
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0f766e', fontWeight: 600 }}>
              <QrCode size={13} />
              Bấm vào Mã QR để xem thử hình ảnh khi quét
            </span>
          </div>
        </div>

        {/* Bản xem trước vừa khít số lượng phiếu thực tế (không để ô phiếu trắng) */}
        <div
          style={{
            background: '#f1f5f9',
            border: '1px solid #cbd5e1',
            borderRadius: 12,
            padding: 14
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 12
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Eye size={16} color="#1e3a8a" />
              <span style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.9rem' }}>
                Bản Xem Trước Phiếu Kiểm Kê ({slips.length} Phiếu - Có Mã QR Bên Phải)
              </span>
            </div>

            {slips.length > SLIPS_PER_A4_PAGE && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div
                  style={{
                    display: 'inline-flex',
                    background: '#ffffff',
                    borderRadius: '8px',
                    padding: 2,
                    border: '1px solid #cbd5e1'
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('paged')}
                    style={{
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 9px',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      background: viewMode === 'paged' ? '#1e3a8a' : 'transparent',
                      color: viewMode === 'paged' ? '#ffffff' : '#475569'
                    }}
                  >
                    Theo trang A4 ({SLIPS_PER_A4_PAGE}/trang)
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('all')}
                    style={{
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 9px',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      background: viewMode === 'all' ? '#1e3a8a' : 'transparent',
                      color: viewMode === 'all' ? '#ffffff' : '#475569'
                    }}
                  >
                    Xem toàn bộ ({slips.length})
                  </button>
                </div>

                {viewMode === 'paged' && totalPages > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a' }}>
                      {safePage}/{totalPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {activeCols > 1 && (
            <div
              className="mobile-only-hint"
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                fontSize: '0.75rem',
                color: '#475569',
                marginBottom: 8,
                fontWeight: 500
              }}
            >
              ↔ Vuốt ngang để xem toàn bộ {activeCols} cột phiếu
            </div>
          )}
          <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <div
              key={`${safePage}-${viewMode}-${inventoryYear}-${copyMode}`}
              className="qr-sheet-stage"
              style={{
                background: '#ffffff',
                width: `${sheetExactWidthPx}px`,
                minWidth: `${sheetExactWidthPx}px`,
                maxWidth: `${sheetExactWidthPx}px`,
                margin: '0 auto',
                padding: '16px 14px',
                boxShadow: '0 4px 14px rgba(15, 23, 42, 0.07)',
                border: '1px solid #cbd5e1',
                borderRadius: 6,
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
                  {Array.from({ length: activeCols }, (_, idx) => (
                    <React.Fragment key={idx}>
                      <col style={{ width: `${PREVIEW_SLIP_WIDTH_PX}px` }} />
                      {idx < activeCols - 1 && (
                        <col style={{ width: `${PREVIEW_SLIP_GAP_PX}px` }} />
                      )}
                    </React.Fragment>
                  ))}
                </colgroup>
                <tbody>
                  {previewRows.map((row, rIdx) => {
                    const colIndices = Array.from({ length: activeCols }, (_, i) => i);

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
                              ? formatFixedBoxAssetName(slip.assetName, slip.deptLabel, slip.locLabel, Boolean(slip.hideLocation))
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
                                      {/* Bên trái: Nội dung chuẩn mẫu tem kiểm kê (cỡ chữ 12px đồng nhất) */}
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
                                          {formatSlipDepartmentLocationLine(slip)}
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
                                          onClick={handlePreviewQrImage}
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

                                {colIdx < activeCols - 1 && (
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
                              colSpan={activeCols * 2 - 1}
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
            </div>
          </div>
        </div>
      </Modal>

      {/* Hộp xem thử đúng bức ảnh PNG độc lập sẽ hiện ra trên điện thoại khi quét Mã QR */}
      {previewCardImgUrl && (
        <div
          className="qr-lightbox-overlay"
          onClick={() => setPreviewCardImgUrl('')}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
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
            Hình ảnh hiển thị khi quét Mã QR ({asset.code}) — Nhấn bất kỳ đâu để đóng
          </div>
          <img
            src={previewCardImgUrl}
            alt={`Hình ảnh tài sản ${asset.code}`}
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
    </>
  );
}
