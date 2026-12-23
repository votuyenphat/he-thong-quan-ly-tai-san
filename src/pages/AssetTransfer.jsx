// src/pages/AssetTransfer.jsx
import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../utils/formatters';
import { printElement } from '../utils/printHelpers';
import { cleanText } from '../utils/normalize';
import SharedFilterBar from '../components/common/SharedFilterBar';
import TransferCreateModal from '../components/common/TransferCreateModal';
import {
  hasActiveSharedAssetFilters,
  matchesDepartmentFilter,
  matchesSharedAssetFilter
} from '../utils/sharedFilterHelper';
import {
  ArrowLeftRight,
  Plus,
  CheckCircle,
  Clock,
  Printer,
  ShieldCheck,
  Trash2
} from 'lucide-react';

export default function AssetTransfer() {
  const {
    assets,
    departments,
    transfers,
    approveTransfer,
    deleteTransfer,
    sharedFilters,
    movementFlagsByAssetId
  } = useAssets();
  const { permissions, currentUser } = useAuth();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedPrintTransfer, setSelectedPrintTransfer] = useState(null);

  // Lọc danh sách phiếu: theo quyền phòng ban và bộ lọc đồng bộ toàn hệ thống
  const hasNonDeptSharedFilter = useMemo(
    () => hasActiveSharedAssetFilters({ ...sharedFilters, dept: 'ALL' }),
    [sharedFilters]
  );

  const visibleTransfers = useMemo(() => {
    const assetById = new Map();
    const assetByCode = new Map();
    (assets || []).forEach(a => {
      if (a?.id) assetById.set(a.id, a);
      if (a?.code) assetByCode.set(cleanText(a.code).toLowerCase(), a);
    });

    return transfers.filter(t => {
      if (!permissions?.isSuperAdmin) {
        const userDeptId = currentUser?.departmentId;
        const userDeptName = currentUser?.departmentName || currentUser?.department;
        const matchFromId = userDeptId && t.fromDepartmentId && cleanText(t.fromDepartmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchToId = userDeptId && t.toDepartmentId && cleanText(t.toDepartmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchFromName = userDeptName && t.fromDepartmentName && cleanText(t.fromDepartmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        const matchToName = userDeptName && t.toDepartmentName && cleanText(t.toDepartmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        if (!matchFromId && !matchToId && !matchFromName && !matchToName) return false;
      } else if (sharedFilters?.dept && sharedFilters.dept !== 'ALL') {
        const matchFrom = matchesDepartmentFilter(t.fromDepartmentId, t.fromDepartmentName, sharedFilters.dept, departments);
        const matchTo = matchesDepartmentFilter(t.toDepartmentId, t.toDepartmentName, sharedFilters.dept, departments);
        const matchItems = Array.isArray(t.items) && t.items.some(it =>
          matchesDepartmentFilter(it.departmentId, it.departmentName, sharedFilters.dept, departments)
        );
        if (!matchFrom && !matchTo && !matchItems) return false;
      }

      if (hasNonDeptSharedFilter) {
        const itemRefs = Array.isArray(t.items) && t.items.length > 0
          ? t.items.map(it => assetById.get(it.assetId) || assetByCode.get(cleanText(it.assetCode).toLowerCase())).filter(Boolean)
          : [assetById.get(t.assetId) || assetByCode.get(cleanText(t.assetCode).toLowerCase())].filter(Boolean);

        if (itemRefs.length > 0) {
          const anyMatched = itemRefs.some(a =>
            matchesSharedAssetFilter(a, sharedFilters, {
              skipDept: true,
              skipCatalogCheck: true,
              departments,
              movementFlagsByAssetId
            })
          );
          if (!anyMatched) return false;
        } else if (cleanText(sharedFilters?.searchTerm)) {
          const q = cleanText(sharedFilters.searchTerm).toLowerCase();
          const text = [t.code, t.assetCode, t.assetName, t.fromDepartmentName, t.toDepartmentName, t.fromLocation, t.toLocation, t.sender, t.receiver]
            .filter(Boolean).join(' ').toLowerCase();
          if (!text.includes(q)) return false;
        }
      }

      return true;
    });
  }, [transfers, assets, departments, permissions?.isSuperAdmin, currentUser, sharedFilters, hasNonDeptSharedFilter, movementFlagsByAssetId]);

  const handleOpenCreateModal = () => {
    setIsModalOpen(true);
  };

  const handleApprove = (tId) => {
    if (window.confirm('Xác nhận phê duyệt phiếu điều chuyển này? Hệ thống sẽ tự động cập nhật vị trí mới cho toàn bộ tài sản trong phiếu.')) {
      approveTransfer(tId);
    }
  };

  const handleDeleteTransfer = (transfer) => {
    const isApproved = transfer.status === 'Đã duyệt';
    const hasMultiple = transfer.items && transfer.items.length > 1;
    const itemsCountText = hasMultiple ? `${transfer.items.length} tài sản` : `tài sản "${transfer.assetName}" (${transfer.assetCode})`;
    const msg = isApproved
      ? `Xác nhận xóa phiếu điều chuyển "${transfer.code}"?\n\n⚠️ LƯU Ý QUAN TRỌNG: Phiếu này đã được duyệt. Khi xóa, ${itemsCountText} sẽ TỰ ĐỘNG QUAY VỀ VỊ TRÍ BAN ĐẦU:\n• Vị trí cũ: [${transfer.fromLocation || 'Chưa rõ'}]\n• Đơn vị quản lý: [${transfer.fromDepartmentName || 'Chưa rõ'}]`
      : `Xác nhận xóa phiếu điều chuyển "${transfer.code}"?`;

    if (window.confirm(msg)) {
      deleteTransfer(transfer.id);
    }
  };

  const handlePrintSlip = (transfer) => {
    setSelectedPrintTransfer(transfer);
    setTimeout(() => {
      printElement('printable-transfer-slip');
    }, 150);
  };

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <ArrowLeftRight size={26} color="#1e3a8a" />
            Điều Chuyển Vị Trí Tài Sản
          </h2>
          <p className="page-subtitle">
            {permissions?.isSuperAdmin
              ? 'Super Admin lập phiếu sẽ điều chuyển & cập nhật vị trí ngay • Phiếu từ các phòng ban sẽ ở trạng thái Chờ duyệt'
              : 'Quy trình điều chuyển nghiêm ngặt: Lập phiếu đề xuất ➔ Chờ Super Admin phê duyệt ➔ Tự động cập nhật vị trí & ghi lịch sử'}
          </p>
        </div>

        {permissions?.canProposeTransfer && (
          <button className="btn btn-primary" onClick={handleOpenCreateModal}>
            <Plus size={16} />
            Tạo Phiếu Điều Chuyển Mới
          </button>
        )}
      </div>

      {/* Transfers List Table */}
      <SharedFilterBar />
      <div className="card">
        <h3 className="card-title">
          <span>Danh Sách Các Phiếu Điều Chuyển</span>
          <span style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 500 }}>
            Tổng số: {visibleTransfers.length} phiếu
          </span>
        </h3>

        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Số phiếu</th>
                <th>Tài sản điều chuyển</th>
                <th>Từ địa điểm (Ban đầu)</th>
                <th>Đến địa điểm (Mới)</th>
                <th>Người giao / Người nhận</th>
                <th>Ngày lập</th>
                <th style={{ textAlign: 'center' }}>Trạng thái</th>
                <th style={{ textAlign: 'center', width: '190px' }}>Hành động</th>
              </tr>
            </thead>
            <tbody>
              {visibleTransfers.length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>
                    Chưa có phiếu điều chuyển nào phù hợp.
                  </td>
                </tr>
              ) : (
                visibleTransfers.map((t) => {
                  const isIncoming = !permissions?.isSuperAdmin && (
                    (currentUser?.departmentId && t.toDepartmentId && cleanText(t.toDepartmentId).toLowerCase() === cleanText(currentUser.departmentId).toLowerCase()) ||
                    (cleanText(t.toDepartmentName).toLowerCase() === cleanText(currentUser?.departmentName || currentUser?.department).toLowerCase())
                  );
                  return (
                    <tr key={t.id} style={{ background: isIncoming ? '#f0fdf4' : 'transparent' }}>
                      <td>
                        <span style={{ fontWeight: 700, color: '#1e3a8a', fontFamily: 'monospace' }}>
                          {t.code}
                        </span>
                        {isIncoming && (
                          <span style={{
                            display: 'block',
                            background: '#dbeafe',
                            color: '#1e40af',
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 4,
                            marginTop: 4,
                            width: 'fit-content'
                          }}>
                            📥 Chuyển đến phòng
                          </span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>{t.assetName}</span>
                          {t.items && t.items.length > 1 && (
                            <span className="badge badge-info" style={{ fontSize: '0.7rem', padding: '1px 6px' }}>
                              {t.items.length} tài sản
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 2, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.75rem', color: '#64748b', fontFamily: 'monospace' }}>
                            Mã TS: {t.assetCode}
                          </span>
                          <span className="badge badge-warning" style={{ fontSize: '0.7rem', padding: '1px 6px' }}>
                            Tổng SL: {t.quantity || 1} {t.unit || 'cái'}
                          </span>
                        </div>
                        {t.items && t.items.length > 1 && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                            {t.items.slice(0, 6).map((it, idx) => (
                              <span key={idx} style={{
                                background: '#f1f5f9',
                                color: '#475569',
                                fontSize: '0.7rem',
                                padding: '1px 5px',
                                borderRadius: 3,
                                border: '1px solid #e2e8f0'
                              }}>
                                {it.assetCode} ({it.quantity})
                              </span>
                            ))}
                            {t.items.length > 6 && (
                              <span style={{
                                background: '#eff6ff',
                                color: '#1d4ed8',
                                fontSize: '0.7rem',
                                fontWeight: 600,
                                padding: '1px 6px',
                                borderRadius: 3,
                                border: '1px solid #bfdbfe'
                              }}>
                                +{t.items.length - 6} tài sản khác
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    <td>
                      <div style={{ fontWeight: 500, fontSize: '0.825rem', color: '#475569' }}>
                        {t.fromDepartmentName}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                        {t.fromLocation}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: '0.825rem', color: '#2563eb' }}>
                        {t.toDepartmentName}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#2563eb' }}>
                        {t.toLocation}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontSize: '0.825rem' }}>
                        Giao: <strong>{t.sender}</strong>
                      </div>
                      <div style={{ fontSize: '0.825rem', color: '#059669' }}>
                        Nhận: <strong>{t.receiver}</strong>
                      </div>
                    </td>
                    <td style={{ fontSize: '0.825rem' }}>
                      {formatDate(t.date)}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {t.status === 'Đã duyệt' ? (
                        <span className="badge badge-success">
                          <CheckCircle size={13} /> Đã duyệt
                        </span>
                      ) : (
                        <span className="badge badge-warning">
                          <Clock size={13} /> Chờ duyệt
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        {t.status === 'Chờ duyệt' && permissions.canApproveTransfer && (
                          <button
                            className="btn btn-success btn-sm"
                            onClick={() => handleApprove(t.id)}
                            title="Phê duyệt điều chuyển"
                          >
                            <ShieldCheck size={14} /> Duyệt
                          </button>
                        )}
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handlePrintSlip(t)}
                          title="In phiếu điều chuyển A4"
                        >
                          <Printer size={14} /> In phiếu
                        </button>
                        {permissions.canManageAssets && (
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteTransfer(t)}
                            title="Xóa phiếu điều chuyển (hoàn trả tài sản về vị trí ban đầu)"
                            style={{
                              background: '#fee2e2',
                              color: '#dc2626',
                              borderColor: '#fecdd3'
                            }}
                          >
                            <Trash2 size={13} /> Xóa
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Tạo Phiếu Điều Chuyển (Hỗ trợ lọc & chọn hàng loạt) */}
      <TransferCreateModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />

      {/* Hidden Printable Transfer Slip Template */}
      {selectedPrintTransfer && (
        <div style={{ display: 'none' }}>
          <div id="printable-transfer-slip">
            <div className="header">
              <div className="header-left">
                <strong>BỘ GIÁO DỤC VÀ ĐÀO TẠO</strong><br />
                <strong>TRƯỜNG ĐẠI HỌC</strong><br />
                Số: {selectedPrintTransfer.code}
              </div>
              <div className="header-right">
                <strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br />
                Độc lập - Tự do - Hạnh phúc<br />
                <em>Hà Nội, ngày {new Date().getDate()} tháng {new Date().getMonth() + 1} năm {new Date().getFullYear()}</em>
              </div>
            </div>

            <div className="title">BIÊN BẢN ĐIỀU CHUYỂN TÀI SẢN NỘI BỘ</div>

            <p>Hôm nay, đại diện các bên tiến hành bàn giao và tiếp nhận tài sản cố định như sau:</p>

            {selectedPrintTransfer.items && selectedPrintTransfer.items.length > 1 ? (
              <>
                <table style={{ marginTop: '16px', marginBottom: '16px' }}>
                  <tbody>
                    <tr>
                      <td style={{ width: '25%', fontWeight: 'bold' }}>Bên giao (Đơn vị cũ):</td>
                      <td>{selectedPrintTransfer.fromDepartmentName} ({selectedPrintTransfer.fromLocation})</td>
                      <td style={{ width: '20%', fontWeight: 'bold' }}>Đại diện bên giao:</td>
                      <td>{selectedPrintTransfer.sender}</td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 'bold' }}>Bên nhận (Đơn vị mới):</td>
                      <td>{selectedPrintTransfer.toDepartmentName} ({selectedPrintTransfer.toLocation})</td>
                      <td style={{ fontWeight: 'bold' }}>Đại diện bên nhận:</td>
                      <td>{selectedPrintTransfer.receiver}</td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 'bold' }}>Lý do điều chuyển:</td>
                      <td colSpan="3">{selectedPrintTransfer.reason}</td>
                    </tr>
                  </tbody>
                </table>

                <div style={{ fontWeight: 'bold', margin: '14px 0 8px', fontSize: '13px', textTransform: 'uppercase' }}>
                  DANH MỤC CHI TIẾT TÀI SẢN ĐIỀU CHUYỂN ({selectedPrintTransfer.items.length} TÀI SẢN):
                </div>

                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9' }}>
                      <th style={{ border: '1px solid #333', padding: '6px', textAlign: 'center', width: '35px' }}>STT</th>
                      <th style={{ border: '1px solid #333', padding: '6px', width: '100px' }}>Mã TS</th>
                      <th style={{ border: '1px solid #333', padding: '6px' }}>Tên tài sản</th>
                      <th style={{ border: '1px solid #333', padding: '6px', textAlign: 'center', width: '60px' }}>ĐVT</th>
                      <th style={{ border: '1px solid #333', padding: '6px', textAlign: 'center', width: '70px' }}>Số lượng</th>
                      <th style={{ border: '1px solid #333', padding: '6px' }}>Vị trí / Đơn vị ban đầu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedPrintTransfer.items.map((it, idx) => (
                      <tr key={idx}>
                        <td style={{ border: '1px solid #333', padding: '6px', textAlign: 'center' }}>{idx + 1}</td>
                        <td style={{ border: '1px solid #333', padding: '6px', fontFamily: 'monospace' }}>{it.assetCode}</td>
                        <td style={{ border: '1px solid #333', padding: '6px', fontWeight: 'bold' }}>{it.assetName}</td>
                        <td style={{ border: '1px solid #333', padding: '6px', textAlign: 'center' }}>{it.unit || 'cái'}</td>
                        <td style={{ border: '1px solid #333', padding: '6px', textAlign: 'center', fontWeight: 'bold' }}>{it.quantity}</td>
                        <td style={{ border: '1px solid #333', padding: '6px', fontSize: '11px' }}>
                          {it.departmentName} {it.fromLocation ? `(${it.fromLocation})` : ''}
                        </td>
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 'bold', background: '#f8fafc' }}>
                      <td colSpan="4" style={{ border: '1px solid #333', padding: '6px', textAlign: 'right' }}>TỔNG CỘNG:</td>
                      <td style={{ border: '1px solid #333', padding: '6px', textAlign: 'center' }}>
                        {selectedPrintTransfer.items.reduce((s, i) => s + (Number(i.quantity) || 1), 0)}
                      </td>
                      <td style={{ border: '1px solid #333', padding: '6px' }}></td>
                    </tr>
                  </tbody>
                </table>
              </>
            ) : (
              <table style={{ marginTop: '16px' }}>
                <tbody>
                  <tr>
                    <td style={{ width: '30%', fontWeight: 'bold' }}>Tên tài sản:</td>
                    <td><strong>{selectedPrintTransfer.assetName}</strong></td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 'bold' }}>Mã định danh tài sản:</td>
                    <td>{selectedPrintTransfer.assetCode}</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 'bold' }}>Số lượng điều chuyển:</td>
                    <td><strong>{selectedPrintTransfer.quantity || 1} {selectedPrintTransfer.unit || 'cái'}</strong></td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 'bold' }}>Bên giao (Đơn vị cũ):</td>
                    <td>{selectedPrintTransfer.fromDepartmentName} ({selectedPrintTransfer.fromLocation})</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 'bold' }}>Đại diện bên giao:</td>
                    <td>{selectedPrintTransfer.sender}</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 'bold' }}>Bên nhận (Đơn vị mới):</td>
                    <td>{selectedPrintTransfer.toDepartmentName} ({selectedPrintTransfer.toLocation})</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 'bold' }}>Đại diện bên nhận:</td>
                    <td>{selectedPrintTransfer.receiver}</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 'bold' }}>Lý do điều chuyển:</td>
                    <td>{selectedPrintTransfer.reason}</td>
                  </tr>
                </tbody>
              </table>
            )}

            <div className="signatures">
              <div className="sig-block">
                <strong>ĐẠI DIỆN BÊN GIAO</strong><br />
                <em>(Ký, ghi rõ họ tên)</em>
                <div className="sig-space"></div>
                <strong>{selectedPrintTransfer.sender}</strong>
              </div>
              <div className="sig-block">
                <strong>ĐẠI DIỆN BÊN NHẬN</strong><br />
                <em>(Ký, ghi rõ họ tên)</em>
                <div className="sig-space"></div>
                <strong>{selectedPrintTransfer.receiver}</strong>
              </div>
              <div className="sig-block">
                <strong>BAN GIÁM HIỆU PHÊ DUYỆT</strong><br />
                <em>(Ký, đóng dấu)</em>
                <div className="sig-space"></div>
                <strong>{selectedPrintTransfer.approvedBy || 'Hiệu trưởng'}</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
