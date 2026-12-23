// src/pages/AssetChangeModal.jsx
// Hộp thoại thay đổi số lượng / Điều chuyển / Thu hồi / Thanh lý trực tiếp từ Danh mục tài sản
// Tự động tính toán và cập nhật sang Biên bản Kiểm kê Mẫu C53-HD & Lịch sử Mã QR

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Modal from '../components/common/Modal';
import LocationTreeSelector from '../components/common/LocationTreeSelector';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { getTodayISO, formatDateVN } from '../utils/c53LedgerHelper';
import { formatShortLocation } from '../utils/inventorySlipHelper';
import { generateAssetCode, formatVND } from '../utils/formatters';
import { cleanText, resolveValidYear, canonicalAssetCategory, isFrequentlyTransferredCategory, ASSET_CATEGORIES } from '../utils/normalize';
import { inferDepartmentLocationPath } from '../utils/locationTreeHelper';
import {
  ArrowLeftRight,
  RotateCcw,
  FileX,
  PlusCircle,
  MinusCircle,
  PackagePlus,
  Plus,
  Minus,
  Calendar,
  CheckCircle,
  ClipboardCheck,
  Copy,
  Edit2,
  Trash2,
  ListPlus
} from 'lucide-react';

const QUICK_INCREASE_OPTIONS = [1, 2, 3, 5, 10, 20, 50];
const UNIT_SUGGESTIONS = ['Cái', 'Bộ', 'Chiếc', 'Máy', 'Thiết bị', 'Hệ thống', 'Quyển', 'm2'];

const isSameAssetDepartment = (dept, targetAsset) => {
  if (!dept || !targetAsset) return false;
  const aId = cleanText(targetAsset.departmentId).toLowerCase();
  const aName = cleanText(targetAsset.departmentName).toLowerCase();
  const dId = cleanText(dept.id).toLowerCase();
  const dName = cleanText(dept.name).toLowerCase();
  return (aId && dId && aId === dId) || (aName && dName && aName === dName);
};

const REASON_OPTIONS = [
  { id: 'Điều chuyển', label: 'Điều chuyển đi nơi khác (Chọn nhánh điều chuyển)', icon: ArrowLeftRight, color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe', direction: 'down' },
  { id: 'Thanh lý', label: 'Thanh lý tài sản', icon: FileX, color: '#dc2626', bg: '#fef2f2', border: '#fecaca', direction: 'down' },
  { id: 'Thu hồi', label: 'Thu hồi về kho quản lý', icon: RotateCcw, color: '#d97706', bg: '#fffbeb', border: '#fde68a', direction: 'down' },
  { id: 'Tăng bổ sung', label: 'Tăng số lượng (Trang bị thêm / Kiểm kê thừa)', icon: PlusCircle, color: '#059669', bg: '#ecfdf5', border: '#a7f3d0', direction: 'up' },
  { id: 'Hủy / Giảm', label: 'Ghi giảm khác (Hư hỏng hủy bỏ / Thất lạc)', icon: MinusCircle, color: '#475569', bg: '#f8fafc', border: '#cbd5e1', direction: 'down' },
  { id: 'Bổ sung tài sản mới', label: 'Bổ sung tài sản mới (Thêm mã TS mới vào sổ)', icon: PackagePlus, color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe', direction: 'new' }
];

export default function AssetChangeModal({ isOpen, onClose, asset, initialReason = 'Điều chuyển' }) {
  const {
    assets,
    locations,
    departments,
    applyAssetMovement,
    addAsset,
    addAssetsBatch,
    assetTypeOptions,
    conditionOptions,
    statusOptions
  } = useAssets();
  const { currentUser, permissions } = useAuth();

  const maxQty = Math.max(1, Number(asset?.quantity) || 1);
  const unit = cleanText(asset?.unit) || 'Cái';
  const canCreateNewAsset = permissions?.canCreateAsset !== false;

  const [reasonType, setReasonType] = useState(initialReason);
  const [subReason, setSubReason] = useState('');
  const [changeQty, setChangeQty] = useState('1');
  const [targetTotalDraft, setTargetTotalDraft] = useState(String(maxQty + 1));
  const [updateDate, setUpdateDate] = useState(getTodayISO());
  const [toDeptId, setToDeptId] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [receiver, setReceiver] = useState('');
  const [liquidationMethod, setLiquidationMethod] = useState('Thanh lý theo quy định');
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [newAssetForm, setNewAssetForm] = useState({
    name: '',
    type: assetTypeOptions[0] || 'Thiết bị CNTT',
    assetCategory: '',
    brand: '',
    unit: 'Cái',
    cost: '',
    importYear: '',
    exportYear: '',
    departmentId: '',
    locationPath: '',
    responsiblePerson: '',
    currentUser: '',
    condition: conditionOptions[0] || 'Tốt',
    status: statusOptions[0] || 'Đang sử dụng'
  });
  const [pendingNewAssets, setPendingNewAssets] = useState([]);
  const [editingQueueIdx, setEditingQueueIdx] = useState(null);

  const departmentsRef = useRef(departments);
  departmentsRef.current = departments;
  const initMetaRef = useRef({
    assetTypeOptions,
    conditionOptions,
    statusOptions,
    isSuperAdmin: permissions?.isSuperAdmin,
    userDeptId: currentUser?.departmentId,
    userName: currentUser?.name
  });
  initMetaRef.current = {
    assetTypeOptions,
    conditionOptions,
    statusOptions,
    isSuperAdmin: permissions?.isSuperAdmin,
    userDeptId: currentUser?.departmentId,
    userName: currentUser?.name
  };

  useEffect(() => {
    if (isOpen && asset) {
      const initQty = Math.max(1, Number(asset.quantity) || 1);
      const meta = initMetaRef.current;
      setReasonType(initialReason || 'Điều chuyển');
      setSubReason('');
      setChangeQty('1');
      setTargetTotalDraft(String(initQty + 1));
      setUpdateDate(getTodayISO());
      const deptList = departmentsRef.current || [];
      const currentAssetDept = deptList.find(d => isSameAssetDepartment(d, asset)) || deptList[0];
      setToDeptId(currentAssetDept?.id || '');
      setToLocation('');
      setReceiver(cleanText(currentAssetDept?.manager) || '');
      setLiquidationMethod('Thanh lý theo quy định');
      setNote('');
      setErrorMsg('');

      const initNewDeptId = meta.isSuperAdmin
        ? (asset.departmentId || deptList[0]?.id || '')
        : (meta.userDeptId || asset.departmentId || deptList[0]?.id || '');
      const initNewDept = deptList.find(d => d.id === initNewDeptId);
      const defaultResp = cleanText(asset.responsiblePerson) || cleanText(initNewDept?.manager) || cleanText(meta.userName);
      setNewAssetForm({
        name: '',
        type: cleanText(asset.type) || meta.assetTypeOptions[0] || 'Thiết bị CNTT',
        assetCategory: canonicalAssetCategory(asset.assetCategory),
        brand: '',
        unit: cleanText(asset.unit) || 'Cái',
        cost: '',
        importYear: '',
        exportYear: '',
        departmentId: initNewDeptId,
        locationPath: cleanText(asset.locationPath),
        responsiblePerson: defaultResp,
        currentUser: cleanText(asset.currentUser) || defaultResp,
        condition: meta.conditionOptions[0] || 'Tốt',
        status: meta.statusOptions[0] || 'Đang sử dụng'
      });
      setPendingNewAssets([]);
      setEditingQueueIdx(null);
    }
  }, [isOpen, asset?.id, initialReason]);

  const selectedToDept = useMemo(
    () => departments.find(d => d.id === toDeptId) || null,
    [departments, toDeptId]
  );

  const orderedTransferDepts = useMemo(() => {
    if (!asset) return departments;
    const current = departments.filter(d => isSameAssetDepartment(d, asset));
    const others = departments.filter(d => !isSameAssetDepartment(d, asset));
    return [...current, ...others];
  }, [departments, asset]);

  const selectedNewDept = useMemo(
    () => departments.find(d => d.id === newAssetForm.departmentId) || null,
    [departments, newAssetForm.departmentId]
  );

  const previewNewCode = useMemo(() => {
    if (editingQueueIdx !== null && pendingNewAssets[editingQueueIdx]?.previewCode) {
      return pendingNewAssets[editingQueueIdx].previewCode;
    }
    const queuedAsCodes = pendingNewAssets.map(item => ({ code: item.previewCode }));
    return generateAssetCode('TS', [...assets, ...queuedAsCodes]);
  }, [assets, pendingNewAssets, editingQueueIdx]);

  const handleToDeptChange = (e) => {
    const nextId = e.target.value;
    if (nextId !== toDeptId) {
      setToLocation('');
    }
    setToDeptId(nextId);
    const found = departments.find(d => d.id === nextId);
    setReceiver(cleanText(found?.manager) || '');
  };

  const handleNewAssetDeptChange = (e) => {
    const nextId = e.target.value;
    const found = departments.find(d => d.id === nextId);
    setNewAssetForm(prev => ({
      ...prev,
      departmentId: nextId,
      responsiblePerson: found?.manager || prev.responsiblePerson,
      currentUser: prev.currentUser || found?.manager || ''
    }));
  };

  if (!asset) return null;

  const isIncrease = reasonType === 'Tăng bổ sung';
  const isReduce = reasonType === 'Hủy / Giảm';
  const isNewAsset = reasonType === 'Bổ sung tài sản mới';
  const isUnlimitedQty = isIncrease || isNewAsset;
  const isDuplicateAdjust = (isIncrease || isReduce) && subReason === 'Trùng/lặp lại';
  const newUnit = cleanText(newAssetForm.unit) || 'Cái';
  const activeUnit = isNewAsset ? newUnit : unit;

  const parsedChangeQty = Math.round(Number(changeQty));
  const safeQty = isUnlimitedQty
    ? Math.max(1, Math.min(99999, Number.isFinite(parsedChangeQty) && parsedChangeQty > 0 ? parsedChangeQty : 1))
    : Math.max(1, Math.min(maxQty, Number.isFinite(parsedChangeQty) && parsedChangeQty > 0 ? parsedChangeQty : 1));

  const resultingActualQty = isIncrease ? maxQty + safeQty : maxQty - safeQty;
  const previewDiff = isIncrease ? `+${safeQty}` : `-${safeQty}`;
  const dateVN = formatDateVN(updateDate);
  const newAssetCostNum = Math.max(0, Number(newAssetForm.cost) || 0);
  const newAssetTotalCost = newAssetCostNum * safeQty;

  const applyQtyValue = (nextVal) => {
    const clamped = isUnlimitedQty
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
    if (!isUnlimitedQty && num > maxQty) num = maxQty;
    if (isUnlimitedQty && num > 99999) num = 99999;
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
      if (subReason === 'Trùng/lặp lại') return '(Không ghi chú vào Form C53-HD)';
      return `Tăng +${safeQty} ${unit} (${dateVN})${extra}`;
    }
    if (reasonType === 'Bổ sung tài sản mới') {
      return `Nhập bổ sung mới ${safeQty} ${newUnit} (${dateVN})${extra}`;
    }
    if (reasonType === 'Hủy / Giảm') {
      if (subReason === 'Trùng/lặp lại') return '(Không ghi chú vào Form C53-HD)';
      if (subReason === 'Hư') {
        const extraDash = cleanText(note) ? ` - ${cleanText(note)}` : '';
        return `Giảm ${safeQty} ${unit} (${dateVN}): Hư${extraDash}`;
      }
    }
    return `Giảm ${safeQty} ${unit} (${dateVN})${extra}`;
  })();

  const buildValidatedNewAssetItem = (formObj, qtyVal, noteVal, previewCode) => {
    if (!canCreateNewAsset) {
      return { error: 'Tài khoản của bạn chưa được cấp quyền bổ sung tài sản mới!' };
    }
    const cleanName = cleanText(formObj.name);
    if (!cleanName) {
      return { error: 'Vui lòng nhập tên tài sản mới!' };
    }
    const parsedQty = Math.round(Number(qtyVal));
    if (!Number.isFinite(parsedQty) || parsedQty < 1) {
      return { error: 'Vui lòng nhập số lượng hợp lệ (tối thiểu 1)!' };
    }

    const resolvedDeptId = formObj.departmentId || asset.departmentId;
    const resolvedDeptObj = departments.find(d => d.id === resolvedDeptId);
    const resolvedDeptName = resolvedDeptObj?.name || asset.departmentName || '';
    if (!resolvedDeptId && !resolvedDeptName) {
      return { error: 'Vui lòng chọn Phòng/Khoa tiếp nhận tài sản mới!' };
    }

    const isFreqTransfer = isFrequentlyTransferredCategory(formObj.assetCategory);
    if (!isFreqTransfer && !cleanText(formObj.locationPath)) {
      return { error: 'Vui lòng chọn vị trí cụ thể cho tài sản mới!' };
    }

    const rawImpYear = cleanText(formObj.importYear);
    const rawExpYear = cleanText(formObj.exportYear);
    const impYear = resolveValidYear(rawImpYear);
    const explicitExpYear = resolveValidYear(rawExpYear);
    if (rawImpYear && !impYear) {
      return { error: 'Năm nhập kho phải là năm hợp lệ (4 chữ số từ 1900 đến 2100)!' };
    }
    if (rawExpYear && !explicitExpYear) {
      return { error: 'Năm sử dụng (C53-HD) phải là năm hợp lệ (4 chữ số từ 1900 đến 2100)!' };
    }

    const expYear = explicitExpYear || impYear || null;
    const c53UseYear = expYear ? String(expYear) : '';
    const resolvedResp = cleanText(formObj.responsiblePerson) || cleanText(resolvedDeptObj?.manager) || cleanText(currentUser?.name);
    const resolvedUser = cleanText(formObj.currentUser) || resolvedResp;
    const resolvedUnit = cleanText(formObj.unit) || 'Cái';
    const resolvedCost = Math.max(0, Number(formObj.cost) || 0);
    const resolvedLocation = isFreqTransfer
      ? (cleanText(formObj.locationPath) || inferDepartmentLocationPath(resolvedDeptName, assets, locations))
      : cleanText(formObj.locationPath);

    return {
      item: {
        draftId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        previewCode,
        formSnapshot: { ...formObj },
        noteText: cleanText(noteVal),
        payload: {
          name: cleanName,
          type: cleanText(formObj.type) || assetTypeOptions[0] || 'Thiết bị CNTT',
          assetCategory: canonicalAssetCategory(formObj.assetCategory),
          brand: cleanText(formObj.brand),
          quantity: parsedQty,
          unit: resolvedUnit,
          cost: resolvedCost,
          lifespanYears: null,
          importYear: impYear,
          purchaseYear: impYear,
          exportYear: expYear,
          c53UseYear,
          purchaseDate: impYear ? `${impYear}-01-01` : '',
          importDate: impYear ? `${impYear}-01-01` : '',
          updateDate,
          departmentId: resolvedDeptId,
          departmentName: resolvedDeptName,
          locationPath: resolvedLocation,
          responsiblePerson: resolvedResp,
          currentUser: resolvedUser,
          condition: cleanText(formObj.condition) || conditionOptions[0] || 'Tốt',
          status: cleanText(formObj.status) || statusOptions[0] || 'Đang sử dụng',
          fundingSource: 'Ngân sách Nhà nước cấp',
          trainingSuitability: 'Phù hợp đào tạo',
          maintenanceStatus: 'Bình thường',
          notes: cleanText(noteVal)
        }
      }
    };
  };

  const handleAddFormToQueue = () => {
    setErrorMsg('');
    const res = buildValidatedNewAssetItem(newAssetForm, changeQty, note, previewNewCode);
    if (res.error) {
      setErrorMsg(res.error);
      return;
    }

    if (editingQueueIdx !== null && pendingNewAssets[editingQueueIdx]) {
      setPendingNewAssets(prev => prev.map((it, idx) => (idx === editingQueueIdx ? res.item : it)));
      setEditingQueueIdx(null);
    } else {
      setPendingNewAssets(prev => [...prev, res.item]);
    }

    // Giữ lại Phòng/Khoa, Vị trí, Loại TS, ĐVT, Năm, Người sử dụng để nhập nối tiếp cực nhanh
    setNewAssetForm(prev => ({
      ...prev,
      name: '',
      brand: '',
      cost: ''
    }));
    setChangeQty('1');
    setNote('');
  };

  const handleEditQueuedItem = (idx) => {
    const target = pendingNewAssets[idx];
    if (!target) return;
    setEditingQueueIdx(idx);
    setNewAssetForm({ ...target.formSnapshot });
    setChangeQty(String(target.payload.quantity || 1));
    setNote(target.noteText || '');
    setErrorMsg('');
  };

  const handleDuplicateQueuedItem = (idx) => {
    const target = pendingNewAssets[idx];
    if (!target) return;
    const nextCode = generateAssetCode('TS', [
      ...assets,
      ...pendingNewAssets.map(item => ({ code: item.previewCode }))
    ]);
    const cloned = {
      ...target,
      draftId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      previewCode: nextCode,
      formSnapshot: { ...target.formSnapshot },
      payload: { ...target.payload }
    };
    setPendingNewAssets(prev => [...prev, cloned]);
  };

  const handleUpdateQueuedItemInline = (idx, patch) => {
    setPendingNewAssets(prev => prev.map((it, i) => {
      if (i !== idx) return it;
      const nextPayload = { ...it.payload, ...patch };
      const nextForm = {
        ...it.formSnapshot,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.unit !== undefined ? { unit: patch.unit } : {}),
        ...(patch.cost !== undefined ? { cost: patch.cost === 0 ? '' : String(patch.cost) } : {})
      };
      return { ...it, formSnapshot: nextForm, payload: nextPayload };
    }));
  };

  const handleRemoveQueuedItem = (idx) => {
    setPendingNewAssets(prev => prev.filter((_, i) => i !== idx));
    if (editingQueueIdx === idx) {
      setEditingQueueIdx(null);
      setNewAssetForm(prev => ({ ...prev, name: '', brand: '', cost: '' }));
      setChangeQty('1');
      setNote('');
    } else if (editingQueueIdx !== null && editingQueueIdx > idx) {
      setEditingQueueIdx(editingQueueIdx - 1);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!updateDate) {
      setErrorMsg('Vui lòng chọn ngày cập nhật!');
      return;
    }

    if (isNewAsset) {
      const hasFormInput = Boolean(cleanText(newAssetForm.name));
      let itemsToCreate = [...pendingNewAssets];

      if (editingQueueIdx !== null) {
        const res = buildValidatedNewAssetItem(newAssetForm, changeQty, note, previewNewCode);
        if (res.error) {
          setErrorMsg(res.error);
          return;
        }
        itemsToCreate = itemsToCreate.map((it, idx) => (idx === editingQueueIdx ? res.item : it));
      } else if (itemsToCreate.length === 0 || hasFormInput) {
        const res = buildValidatedNewAssetItem(newAssetForm, changeQty, note, previewNewCode);
        if (res.error) {
          setErrorMsg(res.error);
          return;
        }
        itemsToCreate.push(res.item);
      }

      if (itemsToCreate.some(it => !cleanText(it.payload.name))) {
        setErrorMsg('Vui lòng nhập đầy đủ Tên tài sản cho tất cả các dòng trong danh sách!');
        return;
      }

      const finalPayloads = itemsToCreate.map(it => ({
        ...it.payload,
        updateDate
      }));

      if (finalPayloads.length === 1) {
        const singleCode = generateAssetCode('TS', assets);
        addAsset({ ...finalPayloads[0], code: singleCode, qrValue: singleCode });
      } else if (typeof addAssetsBatch === 'function') {
        addAssetsBatch(finalPayloads);
      } else {
        const pool = [...assets];
        finalPayloads.forEach(p => {
          const code = generateAssetCode('TS', pool);
          pool.push({ code });
          addAsset({ ...p, code, qrValue: code });
        });
      }

      onClose();
      return;
    }

    const submittedQty = Math.round(Number(changeQty));
    if (!changeQty || !Number.isFinite(submittedQty) || submittedQty < 1) {
      setErrorMsg('Vui lòng nhập số lượng hợp lệ (tối thiểu 1)!');
      return;
    }

    if (!isUnlimitedQty && submittedQty > maxQty) {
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
      if (!isFrequentlyTransferredCategory(asset) && !cleanText(toLocation)) {
        setErrorMsg('Vui lòng chọn nhánh vị trí điều chuyển đến trên cây vị trí!');
        return;
      }
    }

    const resolvedMoveLocation = isFrequentlyTransferredCategory(asset)
      ? (cleanText(toLocation) || inferDepartmentLocationPath(selectedToDept?.name || '', assets, locations))
      : cleanText(toLocation);

    applyAssetMovement({
      assetId: asset.id,
      reasonType,
      subReason: (isIncrease || isReduce) ? subReason : '',
      changeQty: safeQty,
      updateDate,
      toDepartmentId: toDeptId,
      toDepartmentName: selectedToDept?.name || '',
      toLocation: resolvedMoveLocation,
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
            {isNewAsset
              ? (() => {
                const count = pendingNewAssets.length + (editingQueueIdx === null && (pendingNewAssets.length === 0 || cleanText(newAssetForm.name)) ? 1 : 0);
                return count > 1
                  ? `Thêm ${count} tài sản mới & Đồng bộ Form C53-HD`
                  : 'Thêm tài sản mới & Đồng bộ Form C53-HD';
              })()
              : 'Xác nhận cập nhật & Đồng bộ Form C53-HD'}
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
              <span>
                {isNewAsset
                  ? `Số lượng tài sản mới (${activeUnit}) *`
                  : (isIncrease ? `Số lượng tăng thêm (${unit}) *` : `Số lượng chuyển / giảm (${unit}) *`)}
              </span>
              {isNewAsset ? (
                <span style={{ fontSize: '0.75rem', color: '#7c3aed', fontWeight: 700, fontFamily: 'monospace' }}>
                  Mã dự kiến: {previewNewCode}
                </span>
              ) : isIncrease ? (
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
                disabled={!isUnlimitedQty && safeQty >= maxQty}
                title="Tăng 1"
                style={{
                  width: 36,
                  height: 38,
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  opacity: (!isUnlimitedQty && safeQty >= maxQty) ? 0.45 : 1
                }}
              >
                <Plus size={15} />
              </button>
              {!isUnlimitedQty && maxQty > 1 && (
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
              const isDisabledOption = opt.id === 'Bổ sung tài sản mới' && !canCreateNewAsset;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isDisabledOption}
                  title={isDisabledOption ? 'Tài khoản chưa được cấp quyền thêm tài sản mới' : undefined}
                  onClick={() => {
                    if (isDisabledOption) return;
                    setReasonType(opt.id);
                    setSubReason('');
                    setErrorMsg('');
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
                    cursor: isDisabledOption ? 'not-allowed' : 'pointer',
                    opacity: isDisabledOption ? 0.5 : 1,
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

        {/* Nếu là BỔ SUNG TÀI SẢN MỚI -> nhập thông tin tài sản mới để thêm vào danh mục & Form C53-HD */}
        {isNewAsset && (
          <div style={{
            background: '#f5f3ff',
            border: '1px solid #ddd6fe',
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
              marginBottom: 12
            }}>
              <div style={{ fontWeight: 700, color: '#5b21b6', fontSize: '0.88rem' }}>
                Thông tin tài sản mới bổ sung (*)
              </div>
              <span style={{
                fontSize: '0.76rem',
                fontWeight: 700,
                color: '#6d28d9',
                background: '#ede9fe',
                padding: '3px 9px',
                borderRadius: 999,
                fontFamily: 'monospace'
              }}>
                Mã dự kiến: {previewNewCode}
              </span>
            </div>

            <div className="form-grid-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="form-label">Tên tài sản mới (*)</label>
                <input
                  type="text"
                  className="form-input"
                  value={newAssetForm.name}
                  onChange={(e) => {
                    setNewAssetForm(prev => ({ ...prev, name: e.target.value }));
                    setErrorMsg('');
                  }}
                  placeholder="VD: Máy tính để bàn Dell, Bàn làm việc..."
                  required={!isNewAsset || pendingNewAssets.length === 0}
                />
              </div>
              <div>
                <label className="form-label">Loại tài sản</label>
                <select
                  className="form-select"
                  value={newAssetForm.type}
                  onChange={(e) => setNewAssetForm(prev => ({ ...prev, type: e.target.value }))}
                >
                  {assetTypeOptions.map(opt => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-grid-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="form-label">Phân loại quản lý</label>
                <select
                  className="form-select"
                  value={newAssetForm.assetCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setNewAssetForm(prev => ({
                      ...prev,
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
                <label className="form-label">Nhãn hiệu / Hãng SX</label>
                <input
                  type="text"
                  className="form-input"
                  value={newAssetForm.brand}
                  onChange={(e) => setNewAssetForm(prev => ({ ...prev, brand: e.target.value }))}
                  placeholder="VD: Dell, HP, Panasonic, Hòa Phát..."
                />
              </div>
            </div>

            <div className="form-grid-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="form-label">Đơn vị tính</label>
                <input
                  type="text"
                  list="asset-change-unit-suggestions"
                  className="form-input"
                  value={newAssetForm.unit}
                  onChange={(e) => setNewAssetForm(prev => ({ ...prev, unit: e.target.value }))}
                  placeholder="VD: Cái, Bộ, Chiếc..."
                />
                <datalist id="asset-change-unit-suggestions">
                  {UNIT_SUGGESTIONS.map(u => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="form-grid-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Đơn giá mua vào (VNĐ)</span>
                  {newAssetTotalCost > 0 && (
                    <span style={{ fontSize: '0.75rem', color: '#6d28d9', fontWeight: 700 }}>
                      Thành tiền: {formatVND(newAssetTotalCost)}
                    </span>
                  )}
                </label>
                <input
                  type="number"
                  min={0}
                  className="form-input"
                  value={newAssetForm.cost}
                  onChange={(e) => setNewAssetForm(prev => ({ ...prev, cost: e.target.value }))}
                  placeholder="VD: 15000000 (tùy chọn)"
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="form-label">Năm nhập kho</label>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    className="form-input"
                    value={newAssetForm.importYear}
                    onChange={(e) => setNewAssetForm(prev => ({ ...prev, importYear: e.target.value }))}
                    placeholder="VD: 2026"
                  />
                </div>
                <div>
                  <label className="form-label">Năm SD (C53-HD)</label>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    className="form-input"
                    value={newAssetForm.exportYear}
                    onChange={(e) => setNewAssetForm(prev => ({ ...prev, exportYear: e.target.value }))}
                    placeholder="Trống = tự ẩn"
                  />
                </div>
              </div>
            </div>

            <div className="form-grid-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="form-label">Phòng / Khoa tiếp nhận (*)</label>
                <select
                  className="form-select"
                  value={newAssetForm.departmentId}
                  onChange={handleNewAssetDeptChange}
                  disabled={!permissions?.isSuperAdmin}
                  required
                >
                  <option value="">-- Chọn Phòng/Khoa --</option>
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Người chịu trách nhiệm</label>
                <input
                  type="text"
                  className="form-input"
                  value={newAssetForm.responsiblePerson}
                  onChange={(e) => setNewAssetForm(prev => ({ ...prev, responsiblePerson: e.target.value }))}
                  placeholder="Họ tên cán bộ phụ trách..."
                />
              </div>
            </div>

            {isFrequentlyTransferredCategory(newAssetForm.assetCategory) ? (
              <div style={{ marginBottom: 12 }}>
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
                  <span>{selectedNewDept?.name || asset.departmentName || 'Theo Phòng/Khoa tiếp nhận'}</span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 500, color: '#7c3aed' }}>
                    Tài sản hay điều chuyển — không gắn vị trí cố định
                  </span>
                </div>
              </div>
            ) : (
              <LocationTreeSelector
                label="Vị trí cụ thể (*)"
                value={newAssetForm.locationPath}
                onChange={(val) => {
                  setNewAssetForm(prev => ({ ...prev, locationPath: val }));
                  setErrorMsg('');
                }}
                placeholder="Nhấn mở sơ đồ cây 4 cấp để chọn Cơ sở > Khu > Tầng > Phòng..."
                required
                marginBottom={12}
              />
            )}

            <div className="form-grid-2">
              <div>
                <label className="form-label">Người sử dụng trực tiếp</label>
                <input
                  type="text"
                  className="form-input"
                  value={newAssetForm.currentUser}
                  onChange={(e) => setNewAssetForm(prev => ({ ...prev, currentUser: e.target.value }))}
                  placeholder="Họ tên người sử dụng / Kho quản lý..."
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="form-label">Tình trạng</label>
                  <select
                    className="form-select"
                    value={newAssetForm.condition}
                    onChange={(e) => setNewAssetForm(prev => ({ ...prev, condition: e.target.value }))}
                  >
                    {conditionOptions.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="form-label">Trạng thái</label>
                  <select
                    className="form-select"
                    value={newAssetForm.status}
                    onChange={(e) => setNewAssetForm(prev => ({ ...prev, status: e.target.value }))}
                  >
                    {statusOptions.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Thanh thao tác đưa vào danh sách để nhập nhiều tài sản cùng lúc */}
            <div style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: '1px dashed #c4b5fd',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8
            }}>
              <span style={{ fontSize: '0.78rem', color: '#5b21b6' }}>
                Muốn thêm nhiều mã TS cùng lúc? Nhấn <strong>Thêm vào danh sách</strong> để giữ nguyên Phòng/Vị trí và nhập tiếp tài sản khác.
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {editingQueueIdx !== null && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setEditingQueueIdx(null);
                      setNewAssetForm(prev => ({ ...prev, name: '', brand: '', cost: '' }));
                      setChangeQty('1');
                      setNote('');
                    }}
                  >
                    Hủy sửa dòng #{editingQueueIdx + 1}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddFormToQueue}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 14px',
                    borderRadius: 8,
                    border: '1.5px solid #7c3aed',
                    background: '#7c3aed',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer'
                  }}
                >
                  <ListPlus size={15} />
                  {editingQueueIdx !== null
                    ? `Cập nhật dòng #${editingQueueIdx + 1}`
                    : '+ Thêm vào danh sách (Nhập tiếp TS)'}
                </button>
              </div>
            </div>

            {/* Danh sách các tài sản mới đã xếp hàng chờ lưu cùng lúc */}
            {pendingNewAssets.length > 0 && (
              <div style={{
                marginTop: 14,
                background: '#ffffff',
                border: '1px solid #c4b5fd',
                borderRadius: 8,
                overflow: 'hidden'
              }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  padding: '8px 12px',
                  background: '#ede9fe',
                  borderBottom: '1px solid #ddd6fe'
                }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#4c1d95' }}>
                    Danh sách tài sản sẽ bổ sung ({pendingNewAssets.length} mã •{' '}
                    {pendingNewAssets.reduce((s, it) => s + (Number(it.payload.quantity) || 1), 0)} hiện vật)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingNewAssets([]);
                      setEditingQueueIdx(null);
                    }}
                    style={{
                      border: 'none',
                      background: 'none',
                      color: '#b91c1c',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Xóa danh sách
                  </button>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', color: '#475569', borderBottom: '1px solid #e2e8f0' }}>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: 36 }}>#</th>
                        <th style={{ padding: '6px 8px', textAlign: 'left', width: 112 }}>Mã dự kiến</th>
                        <th style={{ padding: '6px 8px', textAlign: 'left', minWidth: 160 }}>Tên tài sản</th>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: 72 }}>SL</th>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: 68 }}>ĐVT</th>
                        <th style={{ padding: '6px 8px', textAlign: 'right', width: 112 }}>Đơn giá (đ)</th>
                        <th style={{ padding: '6px 8px', textAlign: 'left', minWidth: 130 }}>Phòng/Vị trí</th>
                        <th style={{ padding: '6px 8px', textAlign: 'center', width: 92 }}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingNewAssets.map((item, idx) => (
                        <tr
                          key={item.draftId}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            background: editingQueueIdx === idx ? '#f5f3ff' : '#ffffff'
                          }}
                        >
                          <td style={{ padding: '6px 8px', textAlign: 'center', color: '#64748b', fontWeight: 700 }}>
                            {idx + 1}
                          </td>
                          <td style={{ padding: '6px 8px', fontFamily: 'monospace', color: '#6d28d9', fontWeight: 700 }}>
                            {item.previewCode}
                          </td>
                          <td style={{ padding: '6px 8px' }}>
                            <input
                              type="text"
                              className="form-input"
                              style={{ padding: '4px 7px', fontSize: '0.8rem' }}
                              value={item.payload.name}
                              onChange={(e) => handleUpdateQueuedItemInline(idx, { name: e.target.value })}
                              placeholder="Tên tài sản..."
                            />
                          </td>
                          <td style={{ padding: '6px 8px' }}>
                            <input
                              type="number"
                              min={1}
                              max={99999}
                              className="form-input"
                              style={{ padding: '4px 6px', fontSize: '0.8rem', textAlign: 'center' }}
                              value={item.payload.quantity}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(99999, Math.round(Number(e.target.value) || 1)));
                                handleUpdateQueuedItemInline(idx, { quantity: val });
                              }}
                            />
                          </td>
                          <td style={{ padding: '6px 8px' }}>
                            <input
                              type="text"
                              className="form-input"
                              style={{ padding: '4px 6px', fontSize: '0.8rem', textAlign: 'center' }}
                              value={item.payload.unit}
                              onChange={(e) => handleUpdateQueuedItemInline(idx, { unit: e.target.value })}
                            />
                          </td>
                          <td style={{ padding: '6px 8px' }}>
                            <input
                              type="number"
                              min={0}
                              className="form-input"
                              style={{ padding: '4px 6px', fontSize: '0.8rem', textAlign: 'right' }}
                              value={item.payload.cost || ''}
                              placeholder="0"
                              onChange={(e) => handleUpdateQueuedItemInline(idx, { cost: Math.max(0, Number(e.target.value) || 0) })}
                            />
                          </td>
                          <td style={{ padding: '6px 8px', color: '#475569', fontSize: '0.75rem' }}>
                            <div style={{ fontWeight: 600 }}>{item.payload.departmentName}</div>
                            <div style={{ color: '#64748b' }}>{formatShortLocation(item.payload.locationPath)}</div>
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button
                                type="button"
                                className="btn-icon"
                                title="Nhân bản dòng này"
                                onClick={() => handleDuplicateQueuedItem(idx)}
                                style={{ color: '#2563eb' }}
                              >
                                <Copy size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn-icon"
                                title="Nạp lên form để sửa đầy đủ"
                                onClick={() => handleEditQueuedItem(idx)}
                                style={{ color: '#d97706' }}
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn-icon"
                                title="Xóa khỏi danh sách"
                                onClick={() => handleRemoveQueuedItem(idx)}
                                style={{ color: '#dc2626' }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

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

            {/* Lý do tăng số lượng (tùy chọn) */}
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed #6ee7b7' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#065f46', marginBottom: 6 }}>
                Lý do tăng số lượng (tùy chọn — không chọn sẽ xử lý như bình thường):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {[
                  { id: '', label: 'Mặc định (Không nhập lý do)' },
                  { id: 'Trùng/lặp lại', label: 'Trùng/lặp lại (Chỉ tăng SL, không ghi chú C53, Sổ KT = Kiểm kê)' }
                ].map(opt => {
                  const active = subReason === opt.id;
                  return (
                    <button
                      key={opt.id || 'default'}
                      type="button"
                      onClick={() => setSubReason(opt.id)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 8,
                        border: active ? '2px solid #059669' : '1px solid #a7f3d0',
                        background: active ? '#059669' : '#ffffff',
                        color: active ? '#ffffff' : '#065f46',
                        fontWeight: active ? 700 : 500,
                        fontSize: '0.8rem',
                        cursor: 'pointer'
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Nếu là GHI GIẢM KHÁC -> chọn lý do tùy chọn (Hư / Trùng/lặp lại / mặc định) */}
        {isReduce && (
          <div style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            padding: 14,
            marginBottom: 16
          }}>
            <div style={{ fontWeight: 700, color: '#334155', fontSize: '0.86rem', marginBottom: 8 }}>
              Lý do ghi giảm khác (tùy chọn — không chọn sẽ xử lý như bình thường):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {[
                { id: '', label: 'Mặc định (Không nhập lý do)', activeColor: '#475569' },
                { id: 'Hư', label: 'Hư (Nhập vào C53-HD)', activeColor: '#d97706' },
                { id: 'Trùng/lặp lại', label: 'Trùng/lặp lại (Xóa khỏi DS, Sổ KT = Kiểm kê)', activeColor: '#dc2626' }
              ].map(opt => {
                const active = subReason === opt.id;
                return (
                  <button
                    key={opt.id || 'default'}
                    type="button"
                    onClick={() => setSubReason(opt.id)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 8,
                      border: active ? `2px solid ${opt.activeColor}` : '1px solid #cbd5e1',
                      background: active ? opt.activeColor : '#ffffff',
                      color: active ? '#ffffff' : '#334155',
                      fontWeight: active ? 700 : 500,
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {subReason === 'Trùng/lặp lại' && (
              <div style={{ marginTop: 8, fontSize: '0.78rem', color: '#991b1b', fontWeight: 600 }}>
                {resultingActualQty <= 0
                  ? `➜ Giảm hết ${safeQty}/${maxQty} ${unit}: Tài sản này sẽ bị xóa khỏi danh sách và không tạo chênh lệch trên Form C53-HD.`
                  : `➜ Giảm còn ${resultingActualQty} ${unit}: Cột Theo sổ kế toán và Theo kiểm kê đều bằng ${resultingActualQty} ${unit} (Chênh lệch = 0).`}
              </div>
            )}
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
                  {orderedTransferDepts.map(d => (
                    <option key={d.id} value={d.id}>
                      {isSameAssetDepartment(d, asset) ? `${d.name} (Phòng/Khoa đang cập nhật)` : d.name}
                    </option>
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

            {isFrequentlyTransferredCategory(asset) ? (
              <div style={{
                padding: '9px 12px',
                borderRadius: 6,
                background: '#f5f3ff',
                border: '1px solid #ddd6fe',
                color: '#5b21b6',
                fontWeight: 600,
                fontSize: '0.84rem'
              }}>
                Vị trí tiếp nhận: {selectedToDept?.name || 'Theo Phòng/Khoa tiếp nhận'} (Tài sản hay điều chuyển không cố định vị trí phòng)
              </div>
            ) : (
              <LocationTreeSelector
                key={`transfer-loc-${toDeptId || 'none'}`}
                label="Chọn nhánh vị trí điều chuyển đến (*)"
                value={toLocation}
                onChange={(val) => setToLocation(val)}
                placeholder="Nhấn mở để chọn vị trí thuộc Phòng/Khoa tiếp nhận..."
                filterDepartmentId={toDeptId}
                filterDepartmentName={selectedToDept?.name || ''}
                required
                marginBottom={0}
              />
            )}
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
            {isNewAsset
              ? 'Ghi chú tài sản mới (Lưu vào hồ sơ tài sản & lịch sử nhập mới)'
              : 'Ghi chú chi tiết lý do (Sẽ ghi vào cột GHI CHÚ trên Form C53-HD & Lịch sử tài sản)'}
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
                  : isNewAsset
                    ? 'VD: Trang bị bổ sung phục vụ phòng thực hành...'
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
          {isNewAsset ? (() => {
            const includeFormItem = editingQueueIdx === null && (pendingNewAssets.length === 0 || Boolean(cleanText(newAssetForm.name)));
            const totalCount = pendingNewAssets.length + (includeFormItem ? 1 : 0);
            const queuedQty = pendingNewAssets.reduce((sum, it, idx) => {
              if (idx === editingQueueIdx) return sum + safeQty;
              return sum + (Number(it.payload.quantity) || 1);
            }, 0);
            const totalQty = queuedQty + (includeFormItem ? safeQty : 0);

            if (totalCount > 1) {
              return (
                <>
                  <div>
                    • Sẽ thêm đồng loạt <strong style={{ color: '#6d28d9' }}>{totalCount} mã tài sản mới</strong>{' '}
                    (Tổng SL: <strong>{totalQty} hiện vật</strong>) vào Danh mục & Biên bản C53-HD.
                  </div>
                  <div style={{ marginTop: 4 }}>
                    • Trên Form C53-HD năm nay: mỗi mã có <strong>Theo sổ KT = 0</strong>,{' '}
                    <strong>Theo kiểm kê = SL nhập</strong>, <strong>Chênh lệch = +SL nhập</strong>.
                  </div>
                </>
              );
            }

            const singleName = cleanText(newAssetForm.name) || pendingNewAssets[0]?.payload?.name || '(Chưa nhập tên tài sản)';
            const singleCode = pendingNewAssets[0]?.previewCode || previewNewCode;
            const singleQty = pendingNewAssets[0]?.payload?.quantity || safeQty;
            const singleUnit = pendingNewAssets[0]?.payload?.unit || newUnit;
            const singleDept = pendingNewAssets[0]?.payload?.departmentName || selectedNewDept?.name || asset.departmentName || '---';
            const singleLoc = pendingNewAssets[0]?.payload?.locationPath || cleanText(newAssetForm.locationPath) || 'Chưa chọn vị trí';

            return (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                  <div>
                    • Dòng mới: <strong>{singleName}</strong>{' '}
                    <span style={{ fontFamily: 'monospace', color: '#6d28d9' }}>({singleCode})</span>
                  </div>
                  <div>
                    • Theo sổ KT: <strong>0</strong> | Theo kiểm kê: <strong style={{ color: '#6d28d9' }}>{singleQty} {singleUnit}</strong> (Chênh lệch: <strong style={{ color: '#15803d' }}>+{singleQty}</strong>)
                  </div>
                </div>
                <div style={{ marginTop: 6 }}>
                  • Đơn vị / Vị trí: <strong>{singleDept}</strong> —{' '}
                  <em>{singleLoc}</em>
                </div>
              </>
            );
          })() : isReduce && isDuplicateAdjust && resultingActualQty <= 0 ? (
            <div style={{ fontSize: '0.82rem', color: '#991b1b', fontWeight: 600 }}>
              • Tài sản này sẽ bị <strong>xóa khỏi danh sách</strong> (do Trùng/lặp lại) và không ghi nhận chênh lệch trên Form C53-HD.
            </div>
          ) : isDuplicateAdjust ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                <div>
                  • Cột <strong>Theo sổ KT & Theo kiểm kê</strong> (mới): <strong>{resultingActualQty} {unit}</strong>
                </div>
                <div>
                  • Biến động <strong>Chênh lệch</strong>: <strong style={{ color: '#334155' }}>0 {unit}</strong>
                </div>
              </div>
              <div style={{ marginTop: 6 }}>
                • Nội dung cột <strong>GHI CHÚ</strong> trên C53-HD: <em>{previewNoteText}</em>
              </div>
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}
