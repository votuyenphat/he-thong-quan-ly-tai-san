// src/utils/transferHelper.js
import { cleanText, getAssetDisplayLocation } from './normalize';
import { getTodayISO } from './c53LedgerHelper';

/**
 * Tạo item chuẩn hóa cho phiếu điều chuyển từ 1 bản ghi tài sản.
 */
export function buildTransferItemFromAsset(asset, quantityOverride = null) {
  const maxQty = Math.max(1, Number(asset?.quantity) || 1);
  const rawQty = quantityOverride !== null ? Number(quantityOverride) : maxQty;
  const qty = Number.isFinite(rawQty) ? Math.max(1, Math.min(maxQty, Math.round(rawQty))) : maxQty;

  return {
    assetId: asset.id,
    assetCode: asset.code,
    assetName: asset.name,
    quantity: qty,
    maxQuantity: maxQty,
    unit: asset.unit || 'cái',
    departmentId: asset.departmentId,
    departmentName: asset.departmentName,
    assetCategory: asset.assetCategory || '',
    fromLocation: getAssetDisplayLocation(asset) || 'Chưa phân vị trí',
    fromUser: asset.currentUser || asset.responsiblePerson || '',
    condition: asset.condition || 'Tốt',
    brand: asset.brand || ''
  };
}

/**
 * Tạo payload phiếu điều chuyển hoàn chỉnh từ danh sách item đã chọn.
 */
export function buildTransferSlipPayload({
  code,
  selectedItems,
  targetToDept,
  resolvedToLocation,
  receiver,
  reason,
  updateDate,
  actorName
}) {
  const primary = selectedItems[0];
  const totalQty = selectedItems.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);

  const assetNameDisplay = selectedItems.length === 1
    ? primary.assetName
    : `${primary.assetName} (+${selectedItems.length - 1} tài sản khác)`;
  const assetCodeDisplay = selectedItems.length === 1
    ? primary.assetCode
    : `${primary.assetCode} (+${selectedItems.length - 1})`;

  const uniqueDepts = Array.from(
    new Set(selectedItems.map(i => cleanText(i.departmentName)).filter(Boolean))
  );
  const uniqueLocs = Array.from(
    new Set(selectedItems.map(i => cleanText(i.fromLocation)).filter(Boolean))
  );
  const uniqueSenders = Array.from(
    new Set(selectedItems.map(i => cleanText(i.fromUser)).filter(Boolean))
  );

  const fromDeptSummary = uniqueDepts.length <= 1
    ? (primary.departmentName || '')
    : `${uniqueDepts[0]} (+${uniqueDepts.length - 1} đơn vị)`;
  const fromLocSummary = uniqueLocs.length <= 1
    ? (primary.fromLocation || '')
    : `${uniqueLocs[0]} (+${uniqueLocs.length - 1} vị trí)`;
  const senderSummary = uniqueSenders.length === 1
    ? uniqueSenders[0]
    : (primary.fromUser || cleanText(actorName) || 'Cán bộ bàn giao');

  const effDate = cleanText(updateDate) || getTodayISO();

  return {
    code,
    assetId: primary.assetId,
    assetCode: assetCodeDisplay,
    assetName: assetNameDisplay,
    quantity: totalQty,
    unit: primary.unit || 'cái',
    items: selectedItems.map(i => ({ ...i })),
    fromDepartmentId: uniqueDepts.length <= 1 ? (primary.departmentId || '') : '',
    fromDepartmentName: fromDeptSummary,
    fromLocation: fromLocSummary,
    toDepartmentId: targetToDept?.id || '',
    toDepartmentName: targetToDept?.name || '',
    toLocation: resolvedToLocation,
    sender: senderSummary,
    receiver: cleanText(receiver) || 'Cán bộ tiếp nhận',
    reason: cleanText(reason) || 'Điều chuyển vị trí công tác phục vụ đào tạo',
    date: effDate,
    updateDate: effDate
  };
}
