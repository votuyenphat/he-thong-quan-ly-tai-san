// src/utils/warehouseHelper.js

export const DEFAULT_WAREHOUSE_CATEGORIES = [
  'Vật tư điện',
  'Vật tư nước',
  'Dụng cụ vệ sinh',
  'Vật tư khác'
];

export const DEFAULT_WAREHOUSE_UNITS = [
  'Cái',
  'Chiếc',
  'Bộ',
  'Mét',
  'Cuộn',
  'Hộp',
  'Chai',
  'Can',
  'Bịch',
  'Thùng',
  'Kg',
  'Cây'
];

export const WAREHOUSE_PURPOSE_PRESETS = [
  'Sửa chữa điện',
  'Sửa chữa nước',
  'Vệ sinh định kỳ',
  'Thay thế hư hỏng',
  'Cấp phát sử dụng',
  'Bảo trì thiết bị'
];

export function getTodayDateISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateWarehouseItemCode(existingItems = []) {
  const prefix = 'VT-';
  let maxNum = 0;
  for (const item of existingItems) {
    const code = String(item?.code || '').trim().toUpperCase();
    if (code.startsWith(prefix)) {
      const n = parseInt(code.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
}

/**
 * Sinh mã phiếu tự động theo định dạng PNK-YYYYMM-001 / PXK-YYYYMM-001 / PKK-YYYYMM-001.
 * Dùng max + 1 thay vì đếm độ dài để không trùng khi có phiếu bị hủy/xóa.
 */
export function generateWarehouseSlipCode(type = 'IN', existingSlips = [], dateStr = '') {
  const prefixMap = {
    IN: 'PNK',
    OUT: 'PXK',
    ADJUST: 'PKK'
  };
  const prefixType = prefixMap[type] || 'PK';
  const refDate = dateStr && /^\d{4}-\d{2}/.test(dateStr)
    ? dateStr.slice(0, 7).replace('-', '')
    : `${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  const fullPrefix = `${prefixType}-${refDate}-`;
  let maxNum = 0;
  for (const slip of existingSlips) {
    const code = String(slip?.slipCode || '').trim().toUpperCase();
    if (code.startsWith(fullPrefix)) {
      const n = parseInt(code.slice(fullPrefix.length), 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `${fullPrefix}${String(maxNum + 1).padStart(3, '0')}`;
}

export const DEFAULT_LOW_STOCK_THRESHOLD = 3;

/**
 * Trạng thái cảnh báo tồn kho:
 * - OUT_OF_STOCK: <= 0
 * - LOW_STOCK: > 0 và (currentStock < 3 hoặc (minStock > 0 và currentStock <= minStock))
 * - OK: đủ hàng
 */
export function getStockAlertStatus(item) {
  const stock = Number(item?.currentStock) || 0;
  const min = Number(item?.minStock) || 0;
  if (stock <= 0) return 'OUT_OF_STOCK';
  if (stock < DEFAULT_LOW_STOCK_THRESHOLD || (min > 0 && stock <= min)) return 'LOW_STOCK';
  return 'OK';
}

export function getSlipLineSignedDelta(slipType, line) {
  if (slipType === 'IN') return Math.abs(Number(line?.quantity) || 0);
  if (slipType === 'OUT') return -Math.abs(Number(line?.quantity) || 0);
  if (slipType === 'ADJUST') return Number(line?.delta) || 0;
  return 0;
}

/**
 * Tính báo cáo Nhập - Xuất - Tồn (NXT) trong khoảng [fromDate, toDate] (YYYY-MM-DD).
 * Công thức nhất quán tuyệt đối với tồn hiện tại:
 *   closingStock = currentStock - tổng biến động sau toDate
 *   openingStock = closingStock - (inbound - outbound + adjust trong kỳ)
 */
export function computeNxtReport(items = [], slips = [], fromDate = '', toDate = '') {
  const validSlips = (slips || []).filter(s => s && s.status === 'Hoàn thành');
  const start = fromDate || '0000-01-01';
  const end = toDate || '9999-12-31';

  const statsByItem = new Map();
  for (const item of items || []) {
    statsByItem.set(item.id, {
      item,
      afterEndDelta: 0,
      inboundQty: 0,
      inboundValue: 0,
      outboundQty: 0,
      outboundValue: 0,
      adjustDelta: 0
    });
  }

  for (const slip of validSlips) {
    const sDate = String(slip.date || '').slice(0, 10);
    if (!sDate) continue;

    for (const line of slip.items || []) {
      const entry = statsByItem.get(line.itemId);
      if (!entry) continue;

      const delta = getSlipLineSignedDelta(slip.type, line);
      const qty = Math.abs(Number(line.quantity) || 0);
      const unitPrice = Number(line.unitPrice) || 0;

      if (sDate > end) {
        entry.afterEndDelta += delta;
      } else if (sDate >= start && sDate <= end) {
        if (slip.type === 'IN') {
          entry.inboundQty += qty;
          entry.inboundValue += qty * unitPrice;
        } else if (slip.type === 'OUT') {
          entry.outboundQty += qty;
          entry.outboundValue += qty * (unitPrice || Number(entry.item.unitPrice) || 0);
        } else if (slip.type === 'ADJUST') {
          entry.adjustDelta += delta;
        }
      }
    }
  }

  return Array.from(statsByItem.values()).map(({
    item,
    afterEndDelta,
    inboundQty,
    inboundValue,
    outboundQty,
    outboundValue,
    adjustDelta
  }) => {
    const current = Number(item.currentStock) || 0;
    const closingStock = current - afterEndDelta;
    const periodNet = inboundQty - outboundQty + adjustDelta;
    const openingStock = closingStock - periodNet;
    const refPrice = Number(item.unitPrice) || 0;

    return {
      itemId: item.id,
      code: item.code,
      name: item.name,
      category: item.category,
      unit: item.unit,
      minStock: Number(item.minStock) || 0,
      unitPrice: refPrice,
      openingStock,
      inboundQty,
      inboundValue,
      outboundQty,
      outboundValue,
      adjustDelta,
      closingStock,
      closingValue: closingStock * refPrice,
      alertStatus: getStockAlertStatus(item)
    };
  });
}

/**
 * Xây dựng Thẻ kho (lịch sử nhập/xuất/điều chỉnh chi tiết của 1 vật tư)
 */
export function buildItemStockCard(itemId, slips = []) {
  if (!itemId) return [];
  const rows = [];
  for (const slip of slips || []) {
    if (!slip) continue;
    for (const line of slip.items || []) {
      if (line.itemId !== itemId) continue;
      rows.push({
        slipId: slip.id,
        slipCode: slip.slipCode,
        type: slip.type,
        date: slip.date,
        createdAt: slip.createdAt,
        status: slip.status,
        quantity: Number(line.quantity) || 0,
        delta: getSlipLineSignedDelta(slip.type, line),
        stockBefore: line.stockBefore,
        stockAfter: line.stockAfter,
        unitPrice: Number(line.unitPrice) || 0,
        receiverName: slip.receiverName || '',
        receiverUnit: slip.receiverUnit || '',
        purpose: slip.purpose || '',
        supplier: slip.supplier || '',
        note: slip.note || '',
        cancelReason: slip.cancelReason || '',
        createdBy: slip.createdBy || ''
      });
    }
  }
  return rows.sort((a, b) => {
    const da = String(b.date || '').localeCompare(String(a.date || ''));
    if (da !== 0) return da;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDateDisplay(dateStr) {
  if (!dateStr) return '---';
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return dateStr;
}

/**
 * Mở cửa sổ in mẫu Phiếu Nhập kho / Phiếu Xuất kho chuẩn A4/A5
 */
export function printWarehouseSlip(slip) {
  if (!slip) return;
  const isOut = slip.type === 'OUT';
  const isAdjust = slip.type === 'ADJUST';
  const title = isOut
    ? 'PHIẾU XUẤT KHO VẬT TƯ'
    : isAdjust
      ? 'PHIẾU ĐIỀU CHỈNH KIỂM KÊ KHO'
      : 'PHIẾU NHẬP KHO VẬT TƯ';

  const rowsHtml = (slip.items || []).map((line, idx) => {
    const qtyVal = isAdjust ? (line.delta >= 0 ? `+${line.delta}` : `${line.delta}`) : line.quantity;
    const price = Number(line.unitPrice) || 0;
    const amount = price > 0 && !isAdjust ? price * (Number(line.quantity) || 0) : 0;
    return `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td>${escapeHtml(line.itemCode || '')}</td>
        <td><strong>${escapeHtml(line.itemName || '')}</strong></td>
        <td style="text-align:center;">${escapeHtml(line.unit || '')}</td>
        <td style="text-align:right; font-weight:700;">${escapeHtml(qtyVal)}</td>
        <td style="text-align:right;">${price > 0 ? price.toLocaleString('vi-VN') : '-'}</td>
        <td style="text-align:right;">${amount > 0 ? amount.toLocaleString('vi-VN') : '-'}</td>
      </tr>
    `;
  }).join('');

  const totalAmount = (slip.items || []).reduce((acc, l) => {
    const p = Number(l.unitPrice) || 0;
    return acc + (p > 0 && !isAdjust ? p * (Number(l.quantity) || 0) : 0);
  }, 0);

  const metaHtml = isOut
    ? `
      <div><strong>Mã xuất:</strong> ${escapeHtml(slip.slipCode)}</div>
      <div><strong>Ngày xuất:</strong> ${escapeHtml(formatDateDisplay(slip.date))}</div>
      <div><strong>Người nhận:</strong> ${escapeHtml(slip.receiverName || '---')}</div>
      <div><strong>Đơn vị nhận:</strong> ${escapeHtml(slip.receiverUnit || '---')}</div>
      <div style="grid-column: 1 / -1;"><strong>Mục đích nhận:</strong> ${escapeHtml(slip.purpose || '---')}</div>
      ${slip.note ? `<div style="grid-column: 1 / -1;"><strong>Ghi chú:</strong> ${escapeHtml(slip.note)}</div>` : ''}
    `
    : `
      <div><strong>${isAdjust ? 'Mã phiếu' : 'Mã nhập'}:</strong> ${escapeHtml(slip.slipCode)}</div>
      <div><strong>${isAdjust ? 'Ngày kiểm kê' : 'Ngày nhập'}:</strong> ${escapeHtml(formatDateDisplay(slip.date))}</div>
      ${slip.supplier ? `<div style="grid-column: 1 / -1;"><strong>Nguồn nhập / NCC:</strong> ${escapeHtml(slip.supplier)}</div>` : ''}
      ${slip.note ? `<div style="grid-column: 1 / -1;"><strong>Ghi chú:</strong> ${escapeHtml(slip.note)}</div>` : ''}
    `;

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(slip.slipCode)} - ${title}</title>
  <style>
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #1d1b18; padding: 28px; font-size: 13px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1d1b18; padding-bottom: 12px; margin-bottom: 16px; }
    .org { font-weight: 700; font-size: 14px; }
    .sub { color: #555; font-size: 12px; }
    h1 { text-align: center; font-size: 18px; margin: 12px 0 4px; letter-spacing: 0.5px; }
    .status { text-align: center; font-size: 12px; color: #666; margin-bottom: 16px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; background: #faf8f4; border: 1px solid #e4dfd3; padding: 12px 14px; border-radius: 6px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
    th, td { border: 1px solid #cfc8b8; padding: 8px 10px; }
    th { background: #f2efe8; font-size: 12px; }
    .signs { display: grid; grid-template-columns: repeat(${isOut ? 3 : 2}, 1fr); gap: 20px; margin-top: 28px; text-align: center; }
    .sign-title { font-weight: 700; margin-bottom: 56px; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="org">KHO VẬT TƯ TIÊU HAO</div>
      <div class="sub">Hệ thống Quản lý Kho Độc lập</div>
    </div>
    <div style="text-align:right;">
      <div><strong>Số phiếu:</strong> ${escapeHtml(slip.slipCode)}</div>
      <div class="sub">Ngày in: ${escapeHtml(formatDateDisplay(getTodayDateISO()))}</div>
    </div>
  </div>
  <h1>${title}</h1>
  <div class="status">Trạng thái: <strong>${escapeHtml(slip.status || 'Hoàn thành')}</strong>${slip.status === 'Đã hủy' && slip.cancelReason ? ` — Lý do hủy: ${escapeHtml(slip.cancelReason)}` : ''}</div>
  <div class="meta">${metaHtml}</div>
  <table>
    <thead>
      <tr>
        <th style="width:42px;">STT</th>
        <th style="width:110px;">Mã VT</th>
        <th>Tên vật tư</th>
        <th style="width:70px;">ĐVT</th>
        <th style="width:90px;">Số lượng</th>
        <th style="width:105px;">Đơn giá</th>
        <th style="width:115px;">Thành tiền</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      ${totalAmount > 0 ? `
        <tr>
          <td colspan="6" style="text-align:right; font-weight:700;">Tổng giá trị:</td>
          <td style="text-align:right; font-weight:700;">${totalAmount.toLocaleString('vi-VN')} ₫</td>
        </tr>
      ` : ''}
    </tbody>
  </table>
  <div class="signs">
    <div>
      <div class="sign-title">Người lập phiếu</div>
      <div>${escapeHtml(slip.createdBy || '')}</div>
    </div>
    <div>
      <div class="sign-title">Thủ kho</div>
      <div>(Ký, ghi rõ họ tên)</div>
    </div>
    ${isOut ? `
      <div>
        <div class="sign-title">Người nhận</div>
        <div>${escapeHtml(slip.receiverName || '')}</div>
      </div>
    ` : ''}
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=860,height=680');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}
