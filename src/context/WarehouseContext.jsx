// src/context/WarehouseContext.jsx
// Phân hệ Quản lý Kho Vật tư tiêu hao — Độc lập hoàn toàn với tài sản của các phòng/khoa khác.
// Khởi tạo TRỐNG SẠCH (không có bất kỳ dữ liệu mẫu nào).

import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { idbGet, idbSet } from '../utils/storageHelper';
import {
  isSupabaseEnabled,
  fetchWarehouseFromSupabase,
  pushWarehouseToSupabase,
  subscribeToWarehouseRealtime
} from '../services/supabaseSync';
import {
  fetchWarehouseServerData,
  pushWarehouseServerData
} from '../services/syncService';
import {
  DEFAULT_WAREHOUSE_CATEGORIES,
  generateWarehouseItemCode,
  generateWarehouseSlipCode,
  getStockAlertStatus,
  getTodayDateISO
} from '../utils/warehouseHelper';
import { showToast } from '../utils/toastBus';

const WarehouseContext = createContext();

const IDB_WAREHOUSE_KEY = 'qlts_warehouse_v1_snapshot';

function createEmptyWarehouseState() {
  return {
    items: [],
    slips: [],
    logs: [],
    categories: [...DEFAULT_WAREHOUSE_CATEGORIES],
    lastUpdated: 0
  };
}

function makeUid(prefix = 'wh') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function WarehouseProvider({ children }) {
  const { currentUser, isLoggedIn, permissions } = useAuth();

  const [items, setItems] = useState([]);
  const [slips, setSlips] = useState([]);
  const [logs, setLogs] = useState([]);
  const [categories, setCategories] = useState([...DEFAULT_WAREHOUSE_CATEGORIES]);
  const [lastUpdated, setLastUpdated] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Giữ bản mới nhất để tránh stale closure khi commit tuần tự
  const stateRef = useRef({
    items: [],
    slips: [],
    logs: [],
    categories: [...DEFAULT_WAREHOUSE_CATEGORIES],
    lastUpdated: 0
  });
  const isLocalWriteRef = useRef(false);
  const lastRemoteAppliedRef = useRef(0);

  const canAccessWarehouse = Boolean(
    isLoggedIn && (
      permissions?.isSuperAdmin ||
      permissions?.canViewWarehouse ||
      permissions?.canInboundWarehouse ||
      permissions?.canOutboundWarehouse ||
      permissions?.canManageWarehouseItems ||
      permissions?.canReportWarehouse
    )
  );

  const applySnapshot = useCallback((snapshot) => {
    const nextItems = Array.isArray(snapshot?.items) ? snapshot.items : [];
    const nextSlips = Array.isArray(snapshot?.slips) ? snapshot.slips : [];
    const nextLogs = Array.isArray(snapshot?.logs) ? snapshot.logs : [];
    const nextCats = Array.isArray(snapshot?.categories) && snapshot.categories.length > 0
      ? snapshot.categories
      : [...DEFAULT_WAREHOUSE_CATEGORIES];
    const nextTs = Number(snapshot?.lastUpdated) || 0;

    stateRef.current = {
      items: nextItems,
      slips: nextSlips,
      logs: nextLogs,
      categories: nextCats,
      lastUpdated: nextTs
    };
    setItems(nextItems);
    setSlips(nextSlips);
    setLogs(nextLogs);
    setCategories(nextCats);
    setLastUpdated(nextTs);
  }, []);

  // Đẩy dữ liệu kho lên Cloud / Local Server & lưu IndexedDB
  const persistState = useCallback(async (nextState) => {
    const payload = {
      items: nextState.items,
      slips: nextState.slips,
      logs: nextState.logs.slice(0, 500),
      categories: nextState.categories,
      lastUpdated: nextState.lastUpdated || Date.now()
    };

    stateRef.current = payload;
    setItems(payload.items);
    setSlips(payload.slips);
    setLogs(payload.logs);
    setCategories(payload.categories);
    setLastUpdated(payload.lastUpdated);

    isLocalWriteRef.current = true;
    await idbSet(IDB_WAREHOUSE_KEY, payload);

    try {
      if (isSupabaseEnabled()) {
        await pushWarehouseToSupabase(payload);
      } else {
        await pushWarehouseServerData(payload);
      }
      lastRemoteAppliedRef.current = payload.lastUpdated;
    } catch (err) {
      console.warn('[Warehouse] Lỗi đồng bộ lên server (vẫn đã lưu cục bộ):', err?.message || err);
    } finally {
      setTimeout(() => {
        isLocalWriteRef.current = false;
      }, 400);
    }
  }, []);

  // Khởi tạo dữ liệu khi có quyền truy cập kho (từ IndexedDB -> Supabase/Server)
  useEffect(() => {
    if (!canAccessWarehouse) {
      setIsLoaded(false);
      return;
    }

    let cancelled = false;

    const loadInitial = async () => {
      setIsSyncing(true);
      try {
        const cached = await idbGet(IDB_WAREHOUSE_KEY);
        if (!cancelled && cached && typeof cached === 'object') {
          applySnapshot(cached);
        }

        let remote = null;
        if (isSupabaseEnabled()) {
          remote = await fetchWarehouseFromSupabase();
        } else {
          try {
            remote = await fetchWarehouseServerData();
          } catch {
            remote = null;
          }
        }

        if (cancelled) return;

        if (remote && typeof remote === 'object') {
          const remoteTs = Number(remote.lastUpdated) || 0;
          const localTs = Number(cached?.lastUpdated) || 0;
          // Nếu remote mới hơn hoặc chưa có dữ liệu cục bộ -> lấy remote
          if (remoteTs > localTs || !cached) {
            const normalized = {
              items: Array.isArray(remote.items) ? remote.items : [],
              slips: Array.isArray(remote.slips) ? remote.slips : [],
              logs: Array.isArray(remote.logs) ? remote.logs : [],
              categories: Array.isArray(remote.categories) && remote.categories.length > 0
                ? remote.categories
                : [...DEFAULT_WAREHOUSE_CATEGORIES],
              lastUpdated: remoteTs
            };
            applySnapshot(normalized);
            lastRemoteAppliedRef.current = remoteTs;
            await idbSet(IDB_WAREHOUSE_KEY, normalized);
          } else if (localTs > remoteTs && (cached?.items?.length > 0 || cached?.slips?.length > 0)) {
            // Cục bộ mới hơn -> đẩy lên cloud
            await persistState(cached);
          }
        } else if (!cached) {
          applySnapshot(createEmptyWarehouseState());
        }
      } catch (err) {
        console.warn('[Warehouse] Lỗi khởi tạo dữ liệu kho:', err?.message || err);
      } finally {
        if (!cancelled) {
          setIsLoaded(true);
          setIsSyncing(false);
        }
      }
    };

    loadInitial();
    return () => {
      cancelled = true;
    };
  }, [canAccessWarehouse, applySnapshot, persistState]);

  // Lắng nghe đồng bộ thời gian thực từ Supabase cho warehouse_main
  useEffect(() => {
    if (!canAccessWarehouse || !isSupabaseEnabled()) return () => {};

    const unsubscribe = subscribeToWarehouseRealtime((remote) => {
      if (isLocalWriteRef.current) return;
      const remoteTs = Number(remote?.lastUpdated) || 0;
      if (remoteTs <= stateRef.current.lastUpdated || remoteTs <= lastRemoteAppliedRef.current) {
        return;
      }
      lastRemoteAppliedRef.current = remoteTs;
      const next = {
        items: Array.isArray(remote.items) ? remote.items : [],
        slips: Array.isArray(remote.slips) ? remote.slips : [],
        logs: Array.isArray(remote.logs) ? remote.logs : [],
        categories: Array.isArray(remote.categories) && remote.categories.length > 0
          ? remote.categories
          : [...DEFAULT_WAREHOUSE_CATEGORIES],
        lastUpdated: remoteTs
      };
      applySnapshot(next);
      idbSet(IDB_WAREHOUSE_KEY, next);
    });

    return unsubscribe;
  }, [canAccessWarehouse, applySnapshot]);

  const makeLogEntry = useCallback((action, targetCode, details) => ({
    id: makeUid('wlog'),
    timestamp: new Date().toISOString(),
    actorName: currentUser?.name || currentUser?.email || 'Hệ thống',
    actorEmail: currentUser?.email || '',
    action,
    targetCode,
    details
  }), [currentUser]);

  // 1. Tạo mới vật tư (mặc định tồn = 0; tăng tồn qua Phiếu Nhập kho)
  const createItem = useCallback(async (input) => {
    const curr = stateRef.current;
    const cleanName = String(input?.name || '').trim();
    const cleanUnit = String(input?.unit || '').trim();
    const cleanCat = String(input?.category || 'Vật tư khác').trim();

    if (!cleanName) throw new Error('Vui lòng nhập tên vật tư.');
    if (!cleanUnit) throw new Error('Vui lòng chọn hoặc nhập đơn vị tính.');

    const duplicateName = curr.items.find(
      it => it.name.trim().toLowerCase() === cleanName.toLowerCase() &&
        it.unit.trim().toLowerCase() === cleanUnit.toLowerCase()
    );
    if (duplicateName) {
      throw new Error(`Vật tư "${cleanName}" (${cleanUnit}) đã tồn tại với mã ${duplicateName.code}.`);
    }

    const code = String(input?.code || '').trim().toUpperCase() || generateWarehouseItemCode(curr.items);
    if (curr.items.some(it => String(it.code || '').toUpperCase() === code)) {
      throw new Error(`Mã vật tư "${code}" đã tồn tại.`);
    }

    const nowISO = new Date().toISOString();
    const newItem = {
      id: makeUid('witem'),
      code,
      name: cleanName,
      category: cleanCat,
      unit: cleanUnit,
      currentStock: Math.max(0, Number(input?.initialStock) || 0),
      minStock: Math.max(0, Number(input?.minStock) || 0),
      unitPrice: Math.max(0, Number(input?.unitPrice) || 0),
      shelfLocation: String(input?.shelfLocation || '').trim(),
      note: String(input?.note || '').trim(),
      isActive: true,
      createdAt: nowISO,
      updatedAt: nowISO
    };

    const nextCategories = curr.categories.includes(cleanCat)
      ? curr.categories
      : [...curr.categories, cleanCat];

    const log = makeLogEntry('TAO_VAT_TU', newItem.code, `Thêm vật tư "${newItem.name}" (${newItem.unit})`);

    await persistState({
      ...curr,
      items: [newItem, ...curr.items],
      logs: [log, ...curr.logs],
      categories: nextCategories,
      lastUpdated: Date.now()
    });

    return newItem;
  }, [makeLogEntry, persistState]);

  // 2. Cập nhật thông tin vật tư (không cho sửa trực tiếp currentStock để đảm bảo chuẩn sổ sách)
  const updateItem = useCallback(async (itemId, updates) => {
    const curr = stateRef.current;
    const idx = curr.items.findIndex(it => it.id === itemId);
    if (idx === -1) throw new Error('Không tìm thấy vật tư.');

    const existing = curr.items[idx];
    const cleanName = String(updates?.name ?? existing.name).trim();
    const cleanUnit = String(updates?.unit ?? existing.unit).trim();
    const cleanCat = String(updates?.category ?? existing.category).trim() || 'Vật tư khác';

    if (!cleanName) throw new Error('Tên vật tư không được để trống.');
    if (!cleanUnit) throw new Error('Đơn vị tính không được để trống.');

    const updatedItem = {
      ...existing,
      name: cleanName,
      category: cleanCat,
      unit: cleanUnit,
      minStock: Math.max(0, Number(updates?.minStock ?? existing.minStock) || 0),
      unitPrice: Math.max(0, Number(updates?.unitPrice ?? existing.unitPrice) || 0),
      shelfLocation: String(updates?.shelfLocation ?? existing.shelfLocation ?? '').trim(),
      note: String(updates?.note ?? existing.note ?? '').trim(),
      updatedAt: new Date().toISOString()
    };

    const nextItems = [...curr.items];
    nextItems[idx] = updatedItem;

    const nextCategories = curr.categories.includes(cleanCat)
      ? curr.categories
      : [...curr.categories, cleanCat];

    const log = makeLogEntry('CAP_NHAT_VAT_TU', updatedItem.code, `Cập nhật thông tin "${updatedItem.name}"`);

    await persistState({
      ...curr,
      items: nextItems,
      logs: [log, ...curr.logs],
      categories: nextCategories,
      lastUpdated: Date.now()
    });

    return updatedItem;
  }, [makeLogEntry, persistState]);

  // 3. Khóa / Mở khóa vật tư
  const toggleItemActive = useCallback(async (itemId) => {
    const curr = stateRef.current;
    const idx = curr.items.findIndex(it => it.id === itemId);
    if (idx === -1) return;

    const existing = curr.items[idx];
    const nextActive = !existing.isActive;
    const nextItems = [...curr.items];
    nextItems[idx] = { ...existing, isActive: nextActive, updatedAt: new Date().toISOString() };

    const log = makeLogEntry(
      nextActive ? 'MO_KHOA_VAT_TU' : 'NGUNG_DUNG_VAT_TU',
      existing.code,
      `${nextActive ? 'Kích hoạt lại' : 'Ngưng sử dụng'} "${existing.name}"`
    );

    await persistState({
      ...curr,
      items: nextItems,
      logs: [log, ...curr.logs],
      lastUpdated: Date.now()
    });
  }, [makeLogEntry, persistState]);

  // 4. Import hàng loạt vật tư từ Excel (nếu có tồn đầu kỳ > 0 thì tự lập 1 Phiếu Nhập khởi tạo để khớp NXT)
  const importItemsFromExcel = useCallback(async (rows = []) => {
    const curr = stateRef.current;
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('File Excel không có dữ liệu để nhập.');
    }

    let workingItems = [...curr.items];
    let workingSlips = [...curr.slips];
    let workingCategories = [...curr.categories];
    const newlyCreatedItems = [];
    const initialInboundLines = [];
    const skipped = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const name = String(r['Tên vật tư'] || r['Ten vat tu'] || r.name || '').trim();
      const unit = String(r['Đơn vị tính'] || r['ĐVT'] || r['Don vi tinh'] || r.unit || '').trim();
      const category = String(r['Nhóm vật tư'] || r['Nhom vat tu'] || r.category || 'Vật tư khác').trim() || 'Vật tư khác';
      const minStock = Math.max(0, Number(r['Tồn tối thiểu'] || r['Định mức tối thiểu'] || r.minStock || 0) || 0);
      const initialStock = Math.max(0, Number(r['Tồn đầu kỳ'] || r['Số lượng tồn'] || r.initialStock || 0) || 0);
      const unitPrice = Math.max(0, Number(r['Đơn giá'] || r.unitPrice || 0) || 0);
      const shelfLocation = String(r['Vị trí kệ'] || r.shelfLocation || '').trim();
      const note = String(r['Ghi chú'] || r.note || '').trim();
      const rawCode = String(r['Mã vật tư'] || r.code || '').trim().toUpperCase();

      if (!name || !unit) {
        skipped.push(`Dòng ${i + 2}: thiếu Tên vật tư hoặc Đơn vị tính`);
        continue;
      }

      const dup = workingItems.find(
        it => it.name.trim().toLowerCase() === name.toLowerCase() &&
          it.unit.trim().toLowerCase() === unit.toLowerCase()
      );
      if (dup) {
        skipped.push(`Dòng ${i + 2}: "${name}" (${unit}) đã có (${dup.code})`);
        continue;
      }

      const code = rawCode && !workingItems.some(it => it.code === rawCode)
        ? rawCode
        : generateWarehouseItemCode(workingItems);

      const nowISO = new Date().toISOString();
      const newItem = {
        id: makeUid('witem'),
        code,
        name,
        category,
        unit,
        currentStock: initialStock,
        minStock,
        unitPrice,
        shelfLocation,
        note,
        isActive: true,
        createdAt: nowISO,
        updatedAt: nowISO
      };

      workingItems = [newItem, ...workingItems];
      newlyCreatedItems.push(newItem);
      if (!workingCategories.includes(category)) {
        workingCategories.push(category);
      }

      if (initialStock > 0) {
        initialInboundLines.push({
          itemId: newItem.id,
          itemCode: newItem.code,
          itemName: newItem.name,
          unit: newItem.unit,
          quantity: initialStock,
          unitPrice,
          stockBefore: 0,
          stockAfter: initialStock
        });
      }
    }

    if (newlyCreatedItems.length === 0) {
      throw new Error(skipped.length > 0 ? skipped.slice(0, 3).join('; ') : 'Không có dòng hợp lệ nào được nhập.');
    }

    if (initialInboundLines.length > 0) {
      const today = getTodayDateISO();
      const slipCode = generateWarehouseSlipCode('IN', workingSlips, today);
      const initSlip = {
        id: makeUid('wslip'),
        slipCode,
        type: 'IN',
        date: today,
        supplier: 'Tồn đầu kỳ (Nhập Excel)',
        note: `Khởi tạo tồn đầu kỳ khi import ${initialInboundLines.length} vật tư từ Excel`,
        items: initialInboundLines,
        status: 'Hoàn thành',
        createdBy: currentUser?.name || currentUser?.email || 'Hệ thống',
        createdAt: new Date().toISOString()
      };
      workingSlips = [initSlip, ...workingSlips];
    }

    const log = makeLogEntry(
      'IMPORT_EXCEL',
      `+${newlyCreatedItems.length} VT`,
      `Nhập ${newlyCreatedItems.length} vật tư từ Excel${skipped.length ? ` (bỏ qua ${skipped.length} dòng)` : ''}`
    );

    await persistState({
      ...curr,
      items: workingItems,
      slips: workingSlips,
      logs: [log, ...curr.logs],
      categories: workingCategories,
      lastUpdated: Date.now()
    });

    return { importedCount: newlyCreatedItems.length, skipped };
  }, [currentUser, makeLogEntry, persistState]);

  // 5. Lập Phiếu Nhập kho (hỗ trợ 1 hoặc nhiều dòng vật tư)
  const createInboundSlip = useCallback(async ({ date, lines, supplier = '', note = '' }) => {
    const curr = stateRef.current;
    const cleanDate = String(date || '').trim();
    if (!cleanDate) throw new Error('Vui lòng chọn Ngày nhập (*).');
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new Error('Phiếu nhập phải có ít nhất 1 dòng vật tư.');
    }

    const nextItemsMap = new Map(curr.items.map(it => [it.id, { ...it }]));
    const slipLines = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const item = nextItemsMap.get(line?.itemId);
      if (!item) throw new Error(`Dòng ${i + 1}: Vui lòng chọn Tên vật tư (*).`);
      const qty = Number(line?.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(`Dòng ${i + 1} (${item.name}): Số lượng nhập phải lớn hơn 0.`);
      }

      const price = Math.max(0, Number(line?.unitPrice) || 0);
      const stockBefore = Number(item.currentStock) || 0;
      const stockAfter = stockBefore + qty;
      item.currentStock = stockAfter;
      if (price > 0) item.unitPrice = price;
      item.updatedAt = new Date().toISOString();

      slipLines.push({
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        quantity: qty,
        unitPrice: price,
        stockBefore,
        stockAfter
      });
    }

    const slipCode = generateWarehouseSlipCode('IN', curr.slips, cleanDate);
    const newSlip = {
      id: makeUid('wslip'),
      slipCode,
      type: 'IN',
      date: cleanDate,
      supplier: String(supplier || '').trim(),
      note: String(note || '').trim(),
      items: slipLines,
      status: 'Hoàn thành',
      createdBy: currentUser?.name || currentUser?.email || 'Thủ kho',
      createdAt: new Date().toISOString()
    };

    const nextItems = curr.items.map(it => nextItemsMap.get(it.id) || it);
    const summaryText = slipLines.map(l => `${l.itemName} (+${l.quantity} ${l.unit})`).join(', ');
    const log = makeLogEntry('PHIEU_NHAP', slipCode, `Nhập kho ngày ${cleanDate}: ${summaryText}`);

    await persistState({
      ...curr,
      items: nextItems,
      slips: [newSlip, ...curr.slips],
      logs: [log, ...curr.logs],
      lastUpdated: Date.now()
    });

    return newSlip;
  }, [currentUser, makeLogEntry, persistState]);

  // 6. Lập Phiếu Xuất kho (bắt buộc đầy đủ thông tin người nhận, đơn vị nhận, mục đích)
  const createOutboundSlip = useCallback(async ({
    date,
    lines,
    receiverName,
    receiverUnit,
    purpose,
    note = ''
  }) => {
    const curr = stateRef.current;
    const cleanDate = String(date || '').trim();
    const cleanReceiver = String(receiverName || '').trim();
    const cleanUnit = String(receiverUnit || '').trim();
    const cleanPurpose = String(purpose || '').trim();

    if (!cleanDate) throw new Error('Vui lòng chọn Ngày xuất (*).');
    if (!cleanReceiver) throw new Error('Vui lòng nhập Tên người nhận (*).');
    if (!cleanUnit) throw new Error('Vui lòng nhập hoặc chọn Đơn vị nhận (*).');
    if (!cleanPurpose) throw new Error('Vui lòng nhập hoặc chọn Mục đích nhận (*).');
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new Error('Phiếu xuất phải có ít nhất 1 dòng vật tư.');
    }

    // Kiểm tra tổng lượng xuất theo từng mặt hàng tránh chọn trùng dòng làm vượt tồn
    const requestedPerItem = new Map();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const item = curr.items.find(it => it.id === line?.itemId);
      if (!item) throw new Error(`Dòng ${i + 1}: Vui lòng chọn Tên vật tư (*).`);
      const qty = Number(line?.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(`Dòng ${i + 1} (${item.name}): Số lượng xuất phải lớn hơn 0.`);
      }
      requestedPerItem.set(item.id, (requestedPerItem.get(item.id) || 0) + qty);
    }

    for (const [itemId, totalReq] of requestedPerItem.entries()) {
      const item = curr.items.find(it => it.id === itemId);
      const stock = Number(item?.currentStock) || 0;
      if (totalReq > stock) {
        throw new Error(
          `Vật tư "${item.name}" chỉ còn tồn ${stock} ${item.unit}, không đủ để xuất ${totalReq} ${item.unit}.`
        );
      }
    }

    const nextItemsMap = new Map(curr.items.map(it => [it.id, { ...it }]));
    const slipLines = [];

    for (const line of lines) {
      const item = nextItemsMap.get(line.itemId);
      const qty = Number(line.quantity);
      const stockBefore = Number(item.currentStock) || 0;
      const stockAfter = stockBefore - qty;
      item.currentStock = stockAfter;
      item.updatedAt = new Date().toISOString();

      slipLines.push({
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        quantity: qty,
        unitPrice: Number(item.unitPrice) || 0,
        stockBefore,
        stockAfter
      });
    }

    const slipCode = generateWarehouseSlipCode('OUT', curr.slips, cleanDate);
    const newSlip = {
      id: makeUid('wslip'),
      slipCode,
      type: 'OUT',
      date: cleanDate,
      receiverName: cleanReceiver,
      receiverUnit: cleanUnit,
      purpose: cleanPurpose,
      note: String(note || '').trim(),
      items: slipLines,
      status: 'Hoàn thành',
      createdBy: currentUser?.name || currentUser?.email || 'Thủ kho',
      createdAt: new Date().toISOString()
    };

    const nextItems = curr.items.map(it => nextItemsMap.get(it.id) || it);
    const summaryText = slipLines.map(l => `${l.itemName} (-${l.quantity} ${l.unit})`).join(', ');
    const log = makeLogEntry(
      'PHIEU_XUAT',
      slipCode,
      `Xuất cho ${cleanReceiver} (${cleanUnit}) — ${cleanPurpose}: ${summaryText}`
    );

    await persistState({
      ...curr,
      items: nextItems,
      slips: [newSlip, ...curr.slips],
      logs: [log, ...curr.logs],
      lastUpdated: Date.now()
    });

    return newSlip;
  }, [currentUser, makeLogEntry, persistState]);

  // 6b. Cập nhật Phiếu Nhập kho (hoàn trả số lượng cũ và áp dụng số lượng mới, chặn âm kho)
  const updateInboundSlip = useCallback(async (slipId, { date, lines, supplier = '', note = '' }) => {
    const curr = stateRef.current;
    const slipIdx = curr.slips.findIndex(s => s.id === slipId && s.type === 'IN');
    if (slipIdx === -1) throw new Error('Không tìm thấy phiếu nhập kho cần sửa.');
    const oldSlip = curr.slips[slipIdx];
    if (oldSlip.status !== 'Hoàn thành') {
      throw new Error('Chỉ có thể chỉnh sửa phiếu đang ở trạng thái Hoàn thành.');
    }

    const cleanDate = String(date || '').trim();
    if (!cleanDate) throw new Error('Vui lòng chọn Ngày nhập (*).');
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new Error('Phiếu nhập phải có ít nhất 1 dòng vật tư.');
    }

    const nextItemsMap = new Map(curr.items.map(it => [it.id, { ...it }]));
    const oldLineByItemId = new Map();
    for (const oldLine of oldSlip.items || []) {
      if (!oldLineByItemId.has(oldLine.itemId)) {
        oldLineByItemId.set(oldLine.itemId, oldLine);
      }
      const item = nextItemsMap.get(oldLine.itemId);
      if (item) {
        item.currentStock = (Number(item.currentStock) || 0) - (Number(oldLine.quantity) || 0);
      }
    }

    const nowISO = new Date().toISOString();
    const newSlipLines = [];
    const touchedItemIds = new Set(oldSlip.items?.map(l => l.itemId) || []);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const item = nextItemsMap.get(line?.itemId);
      if (!item) throw new Error(`Dòng ${i + 1}: Vui lòng chọn Tên vật tư (*).`);
      const qty = Number(line?.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(`Dòng ${i + 1} (${item.name}): Số lượng nhập phải lớn hơn 0.`);
      }

      const price = Math.max(0, Number(line?.unitPrice) || 0);
      const rawBefore = Number(item.currentStock) || 0;
      const stockBefore = rawBefore >= 0 ? rawBefore : (Number(oldLineByItemId.get(item.id)?.stockBefore) || 0);
      const stockAfter = stockBefore + qty;

      item.currentStock = rawBefore + qty;
      if (price > 0) item.unitPrice = price;
      item.updatedAt = nowISO;
      touchedItemIds.add(item.id);

      newSlipLines.push({
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        quantity: qty,
        unitPrice: price,
        stockBefore,
        stockAfter
      });
    }

    for (const itemId of touchedItemIds) {
      const item = nextItemsMap.get(itemId);
      if (item && (Number(item.currentStock) || 0) < 0) {
        throw new Error(
          `Không thể cập nhật phiếu ${oldSlip.slipCode} vì vật tư "${item.name}" đã xuất dùng bớt (nếu sửa sẽ âm ${item.currentStock} ${item.unit}).`
        );
      }
      if (item) item.updatedAt = nowISO;
    }

    const updatedSlip = {
      ...oldSlip,
      date: cleanDate,
      supplier: String(supplier || '').trim(),
      note: String(note || '').trim(),
      items: newSlipLines,
      updatedBy: currentUser?.name || currentUser?.email || 'Thủ kho',
      updatedAt: nowISO
    };

    const nextSlips = [...curr.slips];
    nextSlips[slipIdx] = updatedSlip;
    const nextItems = curr.items.map(it => nextItemsMap.get(it.id) || it);
    const summaryText = newSlipLines.map(l => `${l.itemName} (+${l.quantity} ${l.unit})`).join(', ');
    const log = makeLogEntry('SUA_PHIEU_NHAP', oldSlip.slipCode, `Sửa phiếu nhập ngày ${cleanDate}: ${summaryText}`);

    await persistState({
      ...curr,
      items: nextItems,
      slips: nextSlips,
      logs: [log, ...curr.logs],
      lastUpdated: Date.now()
    });

    return updatedSlip;
  }, [currentUser, makeLogEntry, persistState]);

  // 6c. Cập nhật Phiếu Xuất kho (hoàn trả số lượng cũ và áp dụng số lượng mới, chặn âm kho)
  const updateOutboundSlip = useCallback(async (slipId, {
    date,
    lines,
    receiverName,
    receiverUnit,
    purpose,
    note = ''
  }) => {
    const curr = stateRef.current;
    const slipIdx = curr.slips.findIndex(s => s.id === slipId && s.type === 'OUT');
    if (slipIdx === -1) throw new Error('Không tìm thấy phiếu xuất kho cần sửa.');
    const oldSlip = curr.slips[slipIdx];
    if (oldSlip.status !== 'Hoàn thành') {
      throw new Error('Chỉ có thể chỉnh sửa phiếu đang ở trạng thái Hoàn thành.');
    }

    const cleanDate = String(date || '').trim();
    const cleanReceiver = String(receiverName || '').trim();
    const cleanUnit = String(receiverUnit || '').trim();
    const cleanPurpose = String(purpose || '').trim();

    if (!cleanDate) throw new Error('Vui lòng chọn Ngày xuất (*).');
    if (!cleanReceiver) throw new Error('Vui lòng nhập Tên người nhận (*).');
    if (!cleanUnit) throw new Error('Vui lòng nhập hoặc chọn Đơn vị nhận (*).');
    if (!cleanPurpose) throw new Error('Vui lòng nhập hoặc chọn Mục đích nhận (*).');
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new Error('Phiếu xuất phải có ít nhất 1 dòng vật tư.');
    }

    const nextItemsMap = new Map(curr.items.map(it => [it.id, { ...it }]));
    const oldLineByItemId = new Map();
    for (const oldLine of oldSlip.items || []) {
      if (!oldLineByItemId.has(oldLine.itemId)) {
        oldLineByItemId.set(oldLine.itemId, oldLine);
      }
      const item = nextItemsMap.get(oldLine.itemId);
      if (item) {
        item.currentStock = (Number(item.currentStock) || 0) + (Number(oldLine.quantity) || 0);
      }
    }

    const requestedPerItem = new Map();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const item = nextItemsMap.get(line?.itemId);
      if (!item) throw new Error(`Dòng ${i + 1}: Vui lòng chọn Tên vật tư (*).`);
      const qty = Number(line?.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(`Dòng ${i + 1} (${item.name}): Số lượng xuất phải lớn hơn 0.`);
      }
      requestedPerItem.set(item.id, (requestedPerItem.get(item.id) || 0) + qty);
    }

    for (const [itemId, totalReq] of requestedPerItem.entries()) {
      const item = nextItemsMap.get(itemId);
      const stock = Number(item?.currentStock) || 0;
      if (totalReq > stock) {
        throw new Error(
          `Vật tư "${item.name}" chỉ có tối đa ${stock} ${item.unit} khả dụng, không đủ để xuất ${totalReq} ${item.unit}.`
        );
      }
    }

    const nowISO = new Date().toISOString();
    const newSlipLines = [];
    for (const line of lines) {
      const item = nextItemsMap.get(line.itemId);
      const qty = Number(line.quantity);
      const stockBefore = Number(item.currentStock) || 0;
      const stockAfter = stockBefore - qty;
      item.currentStock = stockAfter;
      item.updatedAt = nowISO;

      newSlipLines.push({
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        quantity: qty,
        unitPrice: Number(item.unitPrice) || 0,
        stockBefore,
        stockAfter
      });
    }

    for (const oldLine of oldSlip.items || []) {
      const item = nextItemsMap.get(oldLine.itemId);
      if (item) item.updatedAt = nowISO;
    }

    const updatedSlip = {
      ...oldSlip,
      date: cleanDate,
      receiverName: cleanReceiver,
      receiverUnit: cleanUnit,
      purpose: cleanPurpose,
      note: String(note || '').trim(),
      items: newSlipLines,
      updatedBy: currentUser?.name || currentUser?.email || 'Thủ kho',
      updatedAt: nowISO
    };

    const nextSlips = [...curr.slips];
    nextSlips[slipIdx] = updatedSlip;
    const nextItems = curr.items.map(it => nextItemsMap.get(it.id) || it);
    const summaryText = newSlipLines.map(l => `${l.itemName} (-${l.quantity} ${l.unit})`).join(', ');
    const log = makeLogEntry(
      'SUA_PHIEU_XUAT',
      oldSlip.slipCode,
      `Sửa phiếu xuất cho ${cleanReceiver} (${cleanUnit}) — ${cleanPurpose}: ${summaryText}`
    );

    await persistState({
      ...curr,
      items: nextItems,
      slips: nextSlips,
      logs: [log, ...curr.logs],
      lastUpdated: Date.now()
    });

    return updatedSlip;
  }, [currentUser, makeLogEntry, persistState]);

  // 7. Điều chỉnh tồn kho sau kiểm kê thực tế
  const createAdjustSlip = useCallback(async ({ date, itemId, actualQty, note = '' }) => {
    const curr = stateRef.current;
    const cleanDate = String(date || '').trim() || getTodayDateISO();
    const item = curr.items.find(it => it.id === itemId);
    if (!item) throw new Error('Không tìm thấy vật tư cần điều chỉnh.');

    const targetQty = Number(actualQty);
    if (!Number.isFinite(targetQty) || targetQty < 0) {
      throw new Error('Số lượng tồn thực tế phải >= 0.');
    }

    const stockBefore = Number(item.currentStock) || 0;
    const delta = targetQty - stockBefore;
    if (delta === 0) {
      throw new Error('Số lượng thực tế trùng khớp với sổ sách, không cần điều chỉnh.');
    }

    const slipCode = generateWarehouseSlipCode('ADJUST', curr.slips, cleanDate);
    const newSlip = {
      id: makeUid('wslip'),
      slipCode,
      type: 'ADJUST',
      date: cleanDate,
      note: String(note || '').trim() || 'Điều chỉnh tồn kho theo kiểm kê thực tế',
      items: [{
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        quantity: Math.abs(delta),
        delta,
        unitPrice: Number(item.unitPrice) || 0,
        stockBefore,
        stockAfter: targetQty
      }],
      status: 'Hoàn thành',
      createdBy: currentUser?.name || currentUser?.email || 'Thủ kho',
      createdAt: new Date().toISOString()
    };

    const nextItems = curr.items.map(it =>
      it.id === item.id
        ? { ...it, currentStock: targetQty, updatedAt: new Date().toISOString() }
        : it
    );
    const log = makeLogEntry(
      'DIEU_CHINH_TON',
      slipCode,
      `Kiểm kê "${item.name}": ${stockBefore} → ${targetQty} ${item.unit} (${delta > 0 ? `+${delta}` : delta})`
    );

    await persistState({
      ...curr,
      items: nextItems,
      slips: [newSlip, ...curr.slips],
      logs: [log, ...curr.logs],
      lastUpdated: Date.now()
    });

    return newSlip;
  }, [currentUser, makeLogEntry, persistState]);

  // 8. Hủy phiếu an toàn (hoàn lại tồn kho & chặn hủy phiếu nhập nếu gây âm kho)
  const cancelSlip = useCallback(async (slipId, cancelReason) => {
    const curr = stateRef.current;
    const cleanReason = String(cancelReason || '').trim();
    if (!cleanReason) throw new Error('Vui lòng nhập lý do hủy phiếu.');

    const slipIdx = curr.slips.findIndex(s => s.id === slipId);
    if (slipIdx === -1) throw new Error('Không tìm thấy phiếu.');
    const slip = curr.slips[slipIdx];
    if (slip.status !== 'Hoàn thành') {
      throw new Error('Chỉ có thể hủy phiếu đang ở trạng thái Hoàn thành.');
    }

    const nextItemsMap = new Map(curr.items.map(it => [it.id, { ...it }]));

    // Tính delta đảo ngược cho từng dòng
    for (const line of slip.items || []) {
      const item = nextItemsMap.get(line.itemId);
      if (!item) continue;
      let reverseDelta = 0;
      if (slip.type === 'IN') reverseDelta = -(Number(line.quantity) || 0);
      else if (slip.type === 'OUT') reverseDelta = Number(line.quantity) || 0;
      else if (slip.type === 'ADJUST') reverseDelta = -(Number(line.delta) || 0);

      const projected = (Number(item.currentStock) || 0) + reverseDelta;
      if (projected < 0) {
        throw new Error(
          `Không thể hủy phiếu ${slip.slipCode} vì vật tư "${item.name}" đã xuất dùng bớt (nếu hủy sẽ âm ${projected} ${item.unit}).`
        );
      }
      item.currentStock = projected;
      item.updatedAt = new Date().toISOString();
    }

    const nextSlips = [...curr.slips];
    nextSlips[slipIdx] = {
      ...slip,
      status: 'Đã hủy',
      cancelReason: cleanReason,
      cancelledBy: currentUser?.name || currentUser?.email || 'Thủ kho',
      cancelledAt: new Date().toISOString()
    };

    const nextItems = curr.items.map(it => nextItemsMap.get(it.id) || it);
    const log = makeLogEntry('HUY_PHIEU', slip.slipCode, `Hủy phiếu ${slip.slipCode}: ${cleanReason}`);

    await persistState({
      ...curr,
      items: nextItems,
      slips: nextSlips,
      logs: [log, ...curr.logs],
      lastUpdated: Date.now()
    });

    showToast(`Đã hủy phiếu ${slip.slipCode} và hoàn trả tồn kho.`, 'info');
  }, [currentUser, makeLogEntry, persistState]);

  const addCategory = useCallback(async (categoryName) => {
    const clean = String(categoryName || '').trim();
    if (!clean) return;
    const curr = stateRef.current;
    if (curr.categories.some(c => c.toLowerCase() === clean.toLowerCase())) return;
    await persistState({
      ...curr,
      categories: [...curr.categories, clean],
      lastUpdated: Date.now()
    });
  }, [persistState]);

  // Thống kê nhanh cho Dashboard & Badge Sidebar
  const alertItems = useMemo(() => {
    return (items || [])
      .filter(it => it.isActive !== false)
      .map(it => ({ ...it, alertStatus: getStockAlertStatus(it) }))
      .filter(it => it.alertStatus !== 'OK')
      .sort((a, b) => {
        if (a.alertStatus !== b.alertStatus) {
          return a.alertStatus === 'OUT_OF_STOCK' ? -1 : 1;
        }
        return (Number(a.currentStock) || 0) - (Number(b.currentStock) || 0);
      });
  }, [items]);

  // Gợi ý lịch sử Người nhận / Đơn vị nhận / Mục đích từ các phiếu xuất cũ
  const outboundSuggestions = useMemo(() => {
    const receivers = new Set();
    const units = new Set();
    const purposes = new Set();
    for (const s of slips || []) {
      if (s.type !== 'OUT') continue;
      if (s.receiverName) receivers.add(s.receiverName.trim());
      if (s.receiverUnit) units.add(s.receiverUnit.trim());
      if (s.purpose) purposes.add(s.purpose.trim());
    }
    return {
      receivers: Array.from(receivers),
      units: Array.from(units),
      purposes: Array.from(purposes)
    };
  }, [slips]);

  const value = useMemo(() => ({
    items,
    slips,
    logs,
    categories,
    lastUpdated,
    isLoaded,
    isSyncing,
    alertItems,
    alertCount: alertItems.length,
    outboundSuggestions,
    createItem,
    updateItem,
    toggleItemActive,
    importItemsFromExcel,
    createInboundSlip,
    createOutboundSlip,
    updateInboundSlip,
    updateOutboundSlip,
    createAdjustSlip,
    cancelSlip,
    addCategory
  }), [
    items,
    slips,
    logs,
    categories,
    lastUpdated,
    isLoaded,
    isSyncing,
    alertItems,
    outboundSuggestions,
    createItem,
    updateItem,
    toggleItemActive,
    importItemsFromExcel,
    createInboundSlip,
    createOutboundSlip,
    updateInboundSlip,
    updateOutboundSlip,
    createAdjustSlip,
    cancelSlip,
    addCategory
  ]);

  return (
    <WarehouseContext.Provider value={value}>
      {children}
    </WarehouseContext.Provider>
  );
}

export function useWarehouse() {
  const ctx = useContext(WarehouseContext);
  if (!ctx) {
    throw new Error('useWarehouse must be used within a WarehouseProvider');
  }
  return ctx;
}
