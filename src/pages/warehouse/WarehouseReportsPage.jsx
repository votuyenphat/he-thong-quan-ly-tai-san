// src/pages/warehouse/WarehouseReportsPage.jsx
import React, { useState, useMemo } from 'react';
import {
  FileBarChart2,
  Download,
  BookOpen,
  Building2,
  Search
} from 'lucide-react';
import { useWarehouse } from '../../context/WarehouseContext';
import {
  computeNxtReport,
  buildItemStockCard,
  getTodayDateISO
} from '../../utils/warehouseHelper';
import { formatDate } from '../../utils/formatters';
import { exportToExcel } from '../../utils/exportExcel';
import { showToast } from '../../utils/toastBus';

function getFirstDayOfMonthISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function WarehouseReportsPage() {
  const { items, slips, categories } = useWarehouse();

  const [activeSubTab, setActiveSubTab] = useState('nxt'); // 'nxt' | 'card' | 'units'
  const [fromDate, setFromDate] = useState(getFirstDayOfMonthISO());
  const [toDate, setToDate] = useState(getTodayDateISO());
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [searchText, setSearchText] = useState('');

  const [selectedItemId, setSelectedItemId] = useState('');

  const nxtRows = useMemo(() => {
    const all = computeNxtReport(items, slips, fromDate, toDate);
    const q = searchText.trim().toLowerCase();
    return all
      .filter(r => (filterCategory === 'ALL' ? true : r.category === filterCategory))
      .filter(r => {
        if (!q) return true;
        return r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q);
      });
  }, [items, slips, fromDate, toDate, filterCategory, searchText]);

  const effectiveItemId = selectedItemId || (items[0]?.id || '');
  const selectedItem = useMemo(
    () => items.find(it => it.id === effectiveItemId) || null,
    [items, effectiveItemId]
  );

  const stockCardRows = useMemo(
    () => buildItemStockCard(effectiveItemId, slips),
    [effectiveItemId, slips]
  );

  const unitSummaryRows = useMemo(() => {
    const start = fromDate || '0000-01-01';
    const end = toDate || '9999-12-31';
    const map = new Map();

    for (const s of slips || []) {
      if (s.type !== 'OUT' || s.status !== 'Hoàn thành') continue;
      const d = String(s.date || '').slice(0, 10);
      if (d < start || d > end) continue;

      const unitName = s.receiverUnit || 'Không rõ đơn vị';
      if (!map.has(unitName)) {
        map.set(unitName, {
          unitName,
          slipCount: 0,
          totalQty: 0,
          itemTotals: new Map()
        });
      }
      const entry = map.get(unitName);
      entry.slipCount += 1;
      for (const l of s.items || []) {
        const qty = Number(l.quantity) || 0;
        entry.totalQty += qty;
        const k = `${l.itemName} (${l.unit})`;
        entry.itemTotals.set(k, (entry.itemTotals.get(k) || 0) + qty);
      }
    }

    return Array.from(map.values())
      .map(e => ({
        unitName: e.unitName,
        slipCount: e.slipCount,
        totalQty: e.totalQty,
        breakdown: Array.from(e.itemTotals.entries())
          .map(([label, q]) => `${label}: ${q}`)
          .join('; ')
      }))
      .sort((a, b) => b.slipCount - a.slipCount);
  }, [slips, fromDate, toDate]);

  const handleExportNxt = () => {
    if (nxtRows.length === 0) {
      showToast('Không có dữ liệu để xuất báo cáo NXT.', 'warning');
      return;
    }
    const rows = nxtRows.map((r, idx) => ({
      'STT': idx + 1,
      'Mã VT': r.code,
      'Tên vật tư': r.name,
      'Nhóm': r.category,
      'ĐVT': r.unit,
      'Tồn đầu kỳ': r.openingStock,
      'Nhập trong kỳ': r.inboundQty,
      'Xuất trong kỳ': r.outboundQty,
      'Điều chỉnh KK': r.adjustDelta,
      'Tồn cuối kỳ': r.closingStock,
      'Đơn giá tham khảo': r.unitPrice,
      'Giá trị tồn cuối (VNĐ)': r.closingValue
    }));
    exportToExcel(rows, `Bao_Cao_NXT_${fromDate}_${toDate}.xlsx`, 'NhapXuatTon');
  };

  const handleExportCard = () => {
    if (!selectedItem || stockCardRows.length === 0) {
      showToast('Chưa có dữ liệu thẻ kho để xuất.', 'warning');
      return;
    }
    const rows = stockCardRows.map((r, idx) => ({
      'STT': idx + 1,
      'Ngày': formatDate(r.date),
      'Mã phiếu': r.slipCode,
      'Loại': r.type === 'IN' ? 'Nhập kho' : r.type === 'OUT' ? 'Xuất kho' : 'Điều chỉnh KK',
      'Chi tiết / Đối tượng': r.type === 'OUT'
        ? `${r.receiverName} (${r.receiverUnit}) - ${r.purpose}`
        : (r.supplier || r.note || '---'),
      'Tồn trước': r.stockBefore ?? '',
      'Biến động': r.delta > 0 ? `+${r.delta}` : r.delta,
      'Tồn sau': r.stockAfter ?? '',
      'Trạng thái': r.status
    }));
    exportToExcel(rows, `The_Kho_${selectedItem.code}.xlsx`, 'TheKho');
  };

  const handleExportUnits = () => {
    if (unitSummaryRows.length === 0) {
      showToast('Không có dữ liệu xuất theo đơn vị trong kỳ.', 'warning');
      return;
    }
    const rows = unitSummaryRows.map((u, idx) => ({
      'STT': idx + 1,
      'Đơn vị nhận': u.unitName,
      'Số phiếu xuất': u.slipCount,
      'Tổng SL vật tư đã nhận': u.totalQty,
      'Chi tiết vật tư': u.breakdown
    }));
    exportToExcel(rows, `Thong_Ke_Xuat_Don_Vi_${fromDate}_${toDate}.xlsx`, 'TheoDonVi');
  };

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <FileBarChart2 size={25} color="var(--muji-crimson)" />
            Báo Cáo Nhập – Xuất – Tồn &amp; Thẻ Kho
          </h2>
          <p className="page-subtitle">
            Tổng hợp số liệu nhập, xuất, tồn đầu kỳ, tồn cuối kỳ và lịch sử chi tiết từng vật tư
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {activeSubTab === 'nxt' && (
            <button type="button" className="btn btn-primary" onClick={handleExportNxt}>
              <Download size={15} />
              Xuất Excel NXT
            </button>
          )}
          {activeSubTab === 'card' && (
            <button type="button" className="btn btn-primary" onClick={handleExportCard}>
              <Download size={15} />
              Xuất Excel Thẻ kho
            </button>
          )}
          {activeSubTab === 'units' && (
            <button type="button" className="btn btn-primary" onClick={handleExportUnits}>
              <Download size={15} />
              Xuất Excel Theo đơn vị
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn ${activeSubTab === 'nxt' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveSubTab('nxt')}
        >
          <FileBarChart2 size={15} />
          Báo cáo Nhập - Xuất - Tồn
        </button>
        <button
          type="button"
          className={`btn ${activeSubTab === 'card' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveSubTab('card')}
        >
          <BookOpen size={15} />
          Thẻ kho (Chi tiết Vật tư)
        </button>
        <button
          type="button"
          className={`btn ${activeSubTab === 'units' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveSubTab('units')}
        >
          <Building2 size={15} />
          Thống kê theo Đơn vị nhận
        </button>
      </div>

      {/* Tab 1: Báo cáo NXT */}
      {activeSubTab === 'nxt' && (
        <>
          <div className="card" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div>
                <label className="form-label">Từ ngày</label>
                <input type="date" className="form-input" value={fromDate} onChange={e => setFromDate(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Đến ngày</label>
                <input type="date" className="form-input" value={toDate} onChange={e => setToDate(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Nhóm vật tư</label>
                <select className="form-select" value={filterCategory} onChange={e => setFilterCategory(e.target.value)}>
                  <option value="ALL">Tất cả nhóm</option>
                  {categories.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Tìm kiếm</label>
                <div style={{ position: 'relative' }}>
                  <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    className="form-input"
                    style={{ paddingLeft: 30 }}
                    placeholder="Tên hoặc mã VT..."
                    value={searchText}
                    onChange={e => setSearchText(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {nxtRows.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--text-muted)' }}>
                Chưa có dữ liệu vật tư trong kỳ báo cáo.
              </div>
            ) : (
              <div className="table-responsive" style={{ border: 'none', borderRadius: 0 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Mã VT</th>
                      <th>Tên vật tư</th>
                      <th>ĐVT</th>
                      <th style={{ textAlign: 'right' }}>Tồn đầu kỳ</th>
                      <th style={{ textAlign: 'right' }}>Nhập kỳ</th>
                      <th style={{ textAlign: 'right' }}>Xuất kỳ</th>
                      <th style={{ textAlign: 'right' }}>Điều chỉnh</th>
                      <th style={{ textAlign: 'right' }}>Tồn cuối kỳ</th>
                      <th style={{ textAlign: 'right' }}>Giá trị tồn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nxtRows.map(r => (
                      <tr key={r.itemId}>
                        <td style={{ fontWeight: 600 }}>{r.code}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{r.name}</div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{r.category}</div>
                        </td>
                        <td>{r.unit}</td>
                        <td style={{ textAlign: 'right' }}>{r.openingStock.toLocaleString('vi-VN')}</td>
                        <td style={{ textAlign: 'right', color: 'var(--success)', fontWeight: 600 }}>
                          {r.inboundQty > 0 ? `+${r.inboundQty.toLocaleString('vi-VN')}` : '0'}
                        </td>
                        <td style={{ textAlign: 'right', color: 'var(--danger)', fontWeight: 600 }}>
                          {r.outboundQty > 0 ? `-${r.outboundQty.toLocaleString('vi-VN')}` : '0'}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {r.adjustDelta !== 0 ? (r.adjustDelta > 0 ? `+${r.adjustDelta}` : r.adjustDelta) : '0'}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 800 }}>
                          {r.closingStock.toLocaleString('vi-VN')}
                        </td>
                        <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                          {r.closingValue > 0 ? `${r.closingValue.toLocaleString('vi-VN')} ₫` : '---'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Tab 2: Thẻ kho chi tiết */}
      {activeSubTab === 'card' && (
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 260 }}>
              <label className="form-label">Chọn vật tư cần xem Thẻ kho</label>
              <select
                className="form-select"
                value={effectiveItemId}
                onChange={e => setSelectedItemId(e.target.value)}
              >
                {items.length === 0 && <option value="">-- Chưa có vật tư nào --</option>}
                {items.map(it => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.code} • Tồn: {it.currentStock} {it.unit})
                  </option>
                ))}
              </select>
            </div>
            {selectedItem && (
              <div style={{
                background: 'var(--bg-elevated)',
                padding: '10px 16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-light)',
                fontSize: '0.86rem'
              }}>
                Tồn hiện tại: <strong>{selectedItem.currentStock} {selectedItem.unit}</strong> • Định mức tối thiểu: <strong>{selectedItem.minStock}</strong>
              </div>
            )}
          </div>

          {stockCardRows.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-muted)' }}>
              Vật tư này chưa có phát sinh nhập hoặc xuất kho nào.
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Mã phiếu</th>
                    <th>Loại</th>
                    <th>Chi tiết / Người nhận</th>
                    <th style={{ textAlign: 'right' }}>Tồn trước</th>
                    <th style={{ textAlign: 'right' }}>Biến động</th>
                    <th style={{ textAlign: 'right' }}>Tồn sau</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {stockCardRows.map((row, idx) => (
                    <tr key={`${row.slipId}-${idx}`} style={{ opacity: row.status === 'Đã hủy' ? 0.55 : 1 }}>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(row.date)}</td>
                      <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{row.slipCode}</td>
                      <td>
                        <span className={`badge ${
                          row.type === 'IN' ? 'badge-success' : row.type === 'OUT' ? 'badge-warning' : 'badge-info'
                        }`}>
                          {row.type === 'IN' ? 'Nhập' : row.type === 'OUT' ? 'Xuất' : 'Kiểm kê'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.83rem' }}>
                        {row.type === 'OUT'
                          ? `${row.receiverName} (${row.receiverUnit}) — ${row.purpose}`
                          : (row.supplier || row.note || '---')}
                      </td>
                      <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{row.stockBefore ?? '-'}</td>
                      <td style={{
                        textAlign: 'right',
                        fontWeight: 700,
                        color: row.delta > 0 ? 'var(--success)' : 'var(--danger)'
                      }}>
                        {row.delta > 0 ? `+${row.delta}` : row.delta}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{row.stockAfter ?? '-'}</td>
                      <td>
                        <span className={`badge ${row.status === 'Hoàn thành' ? 'badge-success' : 'badge-secondary'}`}>
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Thống kê xuất theo Đơn vị nhận */}
      {activeSubTab === 'units' && (
        <>
          <div className="card" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div>
                <label className="form-label">Từ ngày</label>
                <input type="date" className="form-input" value={fromDate} onChange={e => setFromDate(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Đến ngày</label>
                <input type="date" className="form-input" value={toDate} onChange={e => setToDate(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {unitSummaryRows.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--text-muted)' }}>
                Chưa có phiếu xuất kho hoàn thành trong khoảng thời gian đã chọn.
              </div>
            ) : (
              <div className="table-responsive" style={{ border: 'none', borderRadius: 0 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Đơn vị nhận</th>
                      <th style={{ textAlign: 'right' }}>Số lượt xuất</th>
                      <th style={{ textAlign: 'right' }}>Tổng SL vật tư</th>
                      <th>Chi tiết vật tư đã cấp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unitSummaryRows.map(u => (
                      <tr key={u.unitName}>
                        <td style={{ fontWeight: 700 }}>{u.unitName}</td>
                        <td style={{ textAlign: 'right' }}>{u.slipCount}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{u.totalQty.toLocaleString('vi-VN')}</td>
                        <td style={{ fontSize: '0.83rem', color: 'var(--text-muted)' }}>{u.breakdown}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
