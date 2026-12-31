// src/context/WarehouseFireContext.jsx
// Phân hệ Quản lý Phòng cháy chữa cháy (PCCC) thuộc mục Quản lý Kho.
// Đồng bộ độc lập qua bản ghi 'warehouse_fire' trên Supabase & IndexedDB.

import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { idbGet, idbSet } from '../utils/storageHelper';
import {
  isSupabaseEnabled,
  fetchWarehouseFireFromSupabase,
  pushWarehouseFireToSupabase,
  subscribeToWarehouseFireRealtime
} from '../services/supabaseSync';
import {
  fetchWarehouseFireServerData,
  pushWarehouseFireServerData
} from '../services/syncService';
import { getTodayDateISO } from '../utils/warehouseHelper';

const WarehouseFireContext = createContext();

const IDB_WAREHOUSE_FIRE_KEY = 'qlts_warehouse_fire_v1_snapshot';
export const FIRE_WARNING_DAYS = 15;

function createEmptyFireState() {
  return {
    zones: [],
    locations: [],
    extinguishers: [],
    histories: [],
    lastUpdated: 0
  };
}

function getNextNumericId(list) {
  let max = 0;
  for (const item of list || []) {
    const n = Number(item?.id);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max + 1;
}

export function addDaysISO(dateISO, days) {
  if (!dateISO) return '';
  const parts = String(dateISO).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const d = new Date(parts[0], parts[1] - 1, parts[2] + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addMonthsISO(dateISO, months) {
  if (!dateISO) return '';
  const parts = String(dateISO).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const d = new Date(parts[0], parts[1] - 1 + months, parts[2]);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Tính trạng thái bảo dưỡng PCCC theo chuẩn FireExtinguisherService.java (warningDays = 15):
 * - EXPIRED: nextRechargeDate <= today
 * - WARNING: today < nextRechargeDate < today + 15 ngày
 * - OK: còn lại hoặc chưa đặt hạn nạp
 */
export function calculateExtinguisherStatus(nextRechargeDate, warningDays = FIRE_WARNING_DAYS) {
  if (!nextRechargeDate) return 'OK';
  const today = getTodayDateISO();
  const warnLimit = addDaysISO(today, warningDays);
  if (nextRechargeDate <= today) return 'EXPIRED';
  if (nextRechargeDate < warnLimit) return 'WARNING';
  return 'OK';
}

export function WarehouseFireProvider({ children }) {
  const { isLoggedIn, permissions } = useAuth();

  const [zones, setZones] = useState([]);
  const [locations, setLocations] = useState([]);
  const [extinguishers, setExtinguishers] = useState([]);
  const [histories, setHistories] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const stateRef = useRef(createEmptyFireState());
  const isLocalWriteRef = useRef(false);
  const lastRemoteAppliedRef = useRef(0);

  const canAccessWarehouse = Boolean(
    isLoggedIn && (
      permissions?.isSuperAdmin ||
      permissions?.canAccessWarehouse ||
      permissions?.canViewWarehouse ||
      permissions?.canInboundWarehouse ||
      permissions?.canOutboundWarehouse ||
      permissions?.canManageWarehouseItems ||
      permissions?.canReportWarehouse
    )
  );

  const applySnapshot = useCallback((snapshot) => {
    const next = {
      zones: Array.isArray(snapshot?.zones) ? snapshot.zones : [],
      locations: Array.isArray(snapshot?.locations) ? snapshot.locations : [],
      extinguishers: Array.isArray(snapshot?.extinguishers) ? snapshot.extinguishers : [],
      histories: Array.isArray(snapshot?.histories) ? snapshot.histories : [],
      lastUpdated: Number(snapshot?.lastUpdated) || 0
    };
    stateRef.current = next;
    setZones(next.zones);
    setLocations(next.locations);
    setExtinguishers(next.extinguishers);
    setHistories(next.histories);
    setLastUpdated(next.lastUpdated);
  }, []);

  const persistState = useCallback(async (nextState) => {
    const payload = {
      zones: nextState.zones,
      locations: nextState.locations,
      extinguishers: nextState.extinguishers,
      histories: nextState.histories,
      lastUpdated: nextState.lastUpdated || Date.now()
    };

    stateRef.current = payload;
    setZones(payload.zones);
    setLocations(payload.locations);
    setExtinguishers(payload.extinguishers);
    setHistories(payload.histories);
    setLastUpdated(payload.lastUpdated);

    isLocalWriteRef.current = true;
    await idbSet(IDB_WAREHOUSE_FIRE_KEY, payload);

    try {
      if (isSupabaseEnabled()) {
        await pushWarehouseFireToSupabase(payload);
      } else {
        await pushWarehouseFireServerData(payload);
      }
      lastRemoteAppliedRef.current = payload.lastUpdated;
    } catch (err) {
      console.warn('[WarehouseFire] Lỗi đồng bộ lên server (đã lưu cục bộ):', err?.message || err);
    } finally {
      setTimeout(() => {
        isLocalWriteRef.current = false;
      }, 400);
    }
  }, []);

  useEffect(() => {
    if (!canAccessWarehouse) {
      setIsLoaded(false);
      return;
    }

    let cancelled = false;

    const loadInitial = async () => {
      setIsSyncing(true);
      try {
        const cached = await idbGet(IDB_WAREHOUSE_FIRE_KEY);
        if (!cancelled && cached && typeof cached === 'object') {
          applySnapshot(cached);
        }

        let remote = null;
        if (isSupabaseEnabled()) {
          remote = await fetchWarehouseFireFromSupabase();
        } else {
          try {
            remote = await fetchWarehouseFireServerData();
          } catch {
            remote = null;
          }
        }

        if (cancelled) return;

        if (remote && typeof remote === 'object') {
          const remoteTs = Number(remote.lastUpdated) || 0;
          const localTs = Number(cached?.lastUpdated) || 0;
          if (remoteTs > localTs || !cached) {
            applySnapshot(remote);
            lastRemoteAppliedRef.current = remoteTs;
            await idbSet(IDB_WAREHOUSE_FIRE_KEY, remote);
          } else if (
            localTs > remoteTs &&
            ((cached?.extinguishers?.length || 0) > 0 || (cached?.zones?.length || 0) > 0)
          ) {
            await persistState(cached);
          }
        } else if (!cached) {
          applySnapshot(createEmptyFireState());
        }
      } catch (err) {
        console.warn('[WarehouseFire] Lỗi khởi tạo dữ liệu PCCC:', err?.message || err);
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

  useEffect(() => {
    if (!canAccessWarehouse || !isSupabaseEnabled()) return () => {};

    const unsubscribe = subscribeToWarehouseFireRealtime((remote) => {
      if (isLocalWriteRef.current) return;
      const remoteTs = Number(remote?.lastUpdated) || 0;
      if (remoteTs <= stateRef.current.lastUpdated || remoteTs <= lastRemoteAppliedRef.current) {
        return;
      }
      lastRemoteAppliedRef.current = remoteTs;
      applySnapshot(remote);
      idbSet(IDB_WAREHOUSE_FIRE_KEY, remote);
    });

    return unsubscribe;
  }, [canAccessWarehouse, applySnapshot]);

  // --- CRUD KHU VỰC (ZONE) ---
  const createZone = useCallback(async ({ name, description = '' }) => {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Vui lòng nhập tên khu vực.');
    const curr = stateRef.current;
    if (curr.zones.some(z => String(z.name || '').trim().toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`Khu vực "${cleanName}" đã tồn tại.`);
    }
    const nextZone = {
      id: getNextNumericId(curr.zones),
      name: cleanName,
      description: String(description || '').trim()
    };
    await persistState({
      ...curr,
      zones: [...curr.zones, nextZone],
      lastUpdated: Date.now()
    });
    return nextZone;
  }, [persistState]);

  const updateZone = useCallback(async (id, { name, description }) => {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Vui lòng nhập tên khu vực.');
    const curr = stateRef.current;
    const numId = Number(id);
    if (curr.zones.some(z => Number(z.id) !== numId && String(z.name || '').trim().toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`Khu vực "${cleanName}" đã tồn tại.`);
    }
    const nextZones = curr.zones.map(z =>
      Number(z.id) === numId
        ? { ...z, name: cleanName, description: description !== undefined ? String(description).trim() : (z.description || '') }
        : z
    );
    await persistState({ ...curr, zones: nextZones, lastUpdated: Date.now() });
  }, [persistState]);

  const deleteZone = useCallback(async (id) => {
    const curr = stateRef.current;
    const numId = Number(id);
    const hasLoc = curr.locations.some(l => Number(l.zoneId) === numId);
    if (hasLoc) {
      throw new Error('Không thể xóa: Khu vực này đang chứa vị trí.');
    }
    await persistState({
      ...curr,
      zones: curr.zones.filter(z => Number(z.id) !== numId),
      lastUpdated: Date.now()
    });
  }, [persistState]);

  // --- CRUD VỊ TRÍ (LOCATION) ---
  const createLocation = useCallback(async ({ name, zoneId }) => {
    const cleanName = String(name || '').trim();
    const numZoneId = Number(zoneId);
    if (!cleanName || !numZoneId) throw new Error('Vui lòng chọn khu vực và nhập tên vị trí.');
    const curr = stateRef.current;
    const nextLoc = {
      id: getNextNumericId(curr.locations),
      name: cleanName,
      zoneId: numZoneId
    };
    await persistState({
      ...curr,
      locations: [...curr.locations, nextLoc],
      lastUpdated: Date.now()
    });
    return nextLoc;
  }, [persistState]);

  const updateLocation = useCallback(async (id, { name, zoneId }) => {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Vui lòng nhập tên vị trí.');
    const curr = stateRef.current;
    const numId = Number(id);
    const nextLocations = curr.locations.map(l =>
      Number(l.id) === numId
        ? { ...l, name: cleanName, zoneId: zoneId ? Number(zoneId) : l.zoneId }
        : l
    );
    await persistState({ ...curr, locations: nextLocations, lastUpdated: Date.now() });
  }, [persistState]);

  const deleteLocation = useCallback(async (id) => {
    const curr = stateRef.current;
    const numId = Number(id);
    const hasExt = curr.extinguishers.some(e => Number(e.locationId) === numId);
    if (hasExt) {
      throw new Error('Không thể xóa: Vị trí này đang có bình chữa cháy.');
    }
    await persistState({
      ...curr,
      locations: curr.locations.filter(l => Number(l.id) !== numId),
      lastUpdated: Date.now()
    });
  }, [persistState]);

  // --- CRUD BÌNH CHỮA CHÁY ---
  const createExtinguisher = useCallback(async (input) => {
    const curr = stateRef.current;
    const locationId = Number(input?.locationId);
    const type = String(input?.type || '').trim();
    const quantity = Math.max(1, parseInt(input?.quantity, 10) || 1);
    if (!locationId || !type) {
      throw new Error('Vui lòng chọn Vị trí và nhập Loại bình.');
    }
    const nextItem = {
      id: getNextNumericId(curr.extinguishers),
      locationId,
      type,
      weight: String(input?.weight || '').trim(),
      quantity,
      unit: String(input?.unit || 'Bình').trim() || 'Bình',
      note: String(input?.note || '').trim(),
      lastRechargeDate: null,
      nextRechargeDate: null,
      status: 'OK'
    };
    await persistState({
      ...curr,
      extinguishers: [...curr.extinguishers, nextItem],
      lastUpdated: Date.now()
    });
    return nextItem;
  }, [persistState]);

  const updateExtinguisher = useCallback(async (id, input) => {
    const curr = stateRef.current;
    const numId = Number(id);
    const locationId = Number(input?.locationId);
    const type = String(input?.type || '').trim();
    const quantity = Math.max(1, parseInt(input?.quantity, 10) || 1);
    if (!locationId || !type) {
      throw new Error('Vui lòng chọn Vị trí và nhập Loại bình.');
    }
    const nextList = curr.extinguishers.map(fe =>
      Number(fe.id) === numId
        ? {
            ...fe,
            locationId,
            type,
            weight: String(input?.weight || '').trim(),
            quantity,
            unit: String(input?.unit || 'Bình').trim() || 'Bình',
            note: String(input?.note || '').trim()
          }
        : fe
    );
    await persistState({
      ...curr,
      extinguishers: nextList,
      lastUpdated: Date.now()
    });
  }, [persistState]);

  const deleteExtinguisher = useCallback(async (id) => {
    const curr = stateRef.current;
    const numId = Number(id);
    await persistState({
      ...curr,
      extinguishers: curr.extinguishers.filter(fe => Number(fe.id) !== numId),
      histories: curr.histories.filter(h => Number(h.extinguisherId) !== numId),
      lastUpdated: Date.now()
    });
  }, [persistState]);

  // --- NẠP BÌNH (ĐƠN LẺ & HÀNG LOẠT THEO KHU) ---
  const rechargeExtinguisher = useCallback(async (id, { rechargeDate, nextRechargeDate, note }) => {
    if (!rechargeDate) throw new Error('Vui lòng chọn ngày nạp thực tế.');
    const curr = stateRef.current;
    const numId = Number(id);
    const target = curr.extinguishers.find(fe => Number(fe.id) === numId);
    if (!target) throw new Error('Không tìm thấy bình chữa cháy.');

    const finalNextDate = nextRechargeDate || addMonthsISO(rechargeDate, 6);
    const finalNote = String(note || '').trim() || 'Nạp bình bảo dưỡng';
    const nextStatus = calculateExtinguisherStatus(finalNextDate);

    const nextExtinguishers = curr.extinguishers.map(fe =>
      Number(fe.id) === numId
        ? { ...fe, lastRechargeDate: rechargeDate, nextRechargeDate: finalNextDate, status: nextStatus }
        : fe
    );
    const newHistory = {
      id: getNextNumericId(curr.histories),
      extinguisherId: numId,
      rechargeDate,
      nextRechargeDate: finalNextDate,
      note: finalNote
    };
    await persistState({
      ...curr,
      extinguishers: nextExtinguishers,
      histories: [...curr.histories, newHistory],
      lastUpdated: Date.now()
    });
  }, [persistState]);

  const rechargeByZone = useCallback(async (zoneId, { rechargeDate, nextRechargeDate, note }) => {
    if (!rechargeDate) throw new Error('Vui lòng chọn ngày nạp thực tế.');
    const curr = stateRef.current;
    const numZoneId = Number(zoneId);
    const locIds = new Set(
      curr.locations.filter(l => Number(l.zoneId) === numZoneId).map(l => Number(l.id))
    );
    const targets = curr.extinguishers.filter(fe => locIds.has(Number(fe.locationId)));
    if (targets.length === 0) {
      throw new Error('Không tìm thấy bình chữa cháy nào trong Khu vực này.');
    }

    const finalNextDate = nextRechargeDate || addMonthsISO(rechargeDate, 6);
    const finalNote = String(note || '').trim() || 'Nạp hàng loạt theo khu vực';
    const nextStatus = calculateExtinguisherStatus(finalNextDate);
    const targetIds = new Set(targets.map(t => Number(t.id)));

    const nextExtinguishers = curr.extinguishers.map(fe =>
      targetIds.has(Number(fe.id))
        ? { ...fe, lastRechargeDate: rechargeDate, nextRechargeDate: finalNextDate, status: nextStatus }
        : fe
    );

    let nextHistoryId = getNextNumericId(curr.histories);
    const addedHistories = targets.map(t => ({
      id: nextHistoryId++,
      extinguisherId: Number(t.id),
      rechargeDate,
      nextRechargeDate: finalNextDate,
      note: finalNote
    }));

    await persistState({
      ...curr,
      extinguishers: nextExtinguishers,
      histories: [...curr.histories, ...addedHistories],
      lastUpdated: Date.now()
    });
    return targets.length;
  }, [persistState]);

  // --- DỮ LIỆU ĐÃ GHÉP KHU / VỊ TRÍ / TRẠNG THÁI ĐỘNG ---
  const enrichedExtinguishers = useMemo(() => {
    const zoneMap = new Map(zones.map(z => [Number(z.id), z]));
    const locMap = new Map(locations.map(l => [Number(l.id), l]));

    return (extinguishers || [])
      .map(fe => {
        const loc = locMap.get(Number(fe.locationId));
        const zone = loc ? zoneMap.get(Number(loc.zoneId)) : null;
        const dynamicStatus = calculateExtinguisherStatus(fe.nextRechargeDate);
        return {
          ...fe,
          locationName: loc?.name || 'Chưa rõ vị trí',
          zoneId: zone ? Number(zone.id) : (loc?.zoneId ? Number(loc.zoneId) : null),
          zoneName: zone?.name || 'Chưa rõ khu vực',
          status: dynamicStatus
        };
      })
      .sort((a, b) => {
        const da = a.nextRechargeDate || '9999-12-31';
        const db = b.nextRechargeDate || '9999-12-31';
        if (da !== db) return da.localeCompare(db);
        return Number(a.id) - Number(b.id);
      });
  }, [extinguishers, locations, zones]);

  const stats = useMemo(() => {
    let ok = 0;
    let warning = 0;
    let expired = 0;
    for (const fe of enrichedExtinguishers) {
      if (fe.status === 'EXPIRED') expired += 1;
      else if (fe.status === 'WARNING') warning += 1;
      else ok += 1;
    }
    return { ok, warning, expired };
  }, [enrichedExtinguishers]);

  const advancedStats = useMemo(() => {
    const groups = new Map();
    for (const fe of enrichedExtinguishers) {
      const key = `${fe.zoneName}__${fe.type}`;
      const existing = groups.get(key) || {
        zoneName: fe.zoneName,
        type: fe.type,
        totalQuantity: 0,
        maxLastRechargeDate: null,
        minNextRechargeDate: null
      };
      existing.totalQuantity += Number(fe.quantity) || 0;
      if (fe.lastRechargeDate) {
        if (!existing.maxLastRechargeDate || fe.lastRechargeDate > existing.maxLastRechargeDate) {
          existing.maxLastRechargeDate = fe.lastRechargeDate;
        }
      }
      if (fe.nextRechargeDate) {
        if (!existing.minNextRechargeDate || fe.nextRechargeDate < existing.minNextRechargeDate) {
          existing.minNextRechargeDate = fe.nextRechargeDate;
        }
      }
      groups.set(key, existing);
    }
    return Array.from(groups.values()).sort((a, b) => {
      const zCmp = String(a.zoneName).localeCompare(String(b.zoneName), 'vi');
      if (zCmp !== 0) return zCmp;
      return String(a.type).localeCompare(String(b.type), 'vi');
    });
  }, [enrichedExtinguishers]);

  const getHistoryByExtinguisher = useCallback((extinguisherId) => {
    const numId = Number(extinguisherId);
    return (histories || [])
      .filter(h => Number(h.extinguisherId) === numId)
      .sort((a, b) => {
        const cmp = String(b.rechargeDate || '').localeCompare(String(a.rechargeDate || ''));
        if (cmp !== 0) return cmp;
        return Number(b.id) - Number(a.id);
      });
  }, [histories]);

  const value = useMemo(() => ({
    zones,
    locations,
    extinguishers: enrichedExtinguishers,
    histories,
    stats,
    advancedStats,
    fireAlertCount: stats.warning + stats.expired,
    lastUpdated,
    isLoaded,
    isSyncing,
    createZone,
    updateZone,
    deleteZone,
    createLocation,
    updateLocation,
    deleteLocation,
    createExtinguisher,
    updateExtinguisher,
    deleteExtinguisher,
    rechargeExtinguisher,
    rechargeByZone,
    getHistoryByExtinguisher
  }), [
    zones,
    locations,
    enrichedExtinguishers,
    histories,
    stats,
    advancedStats,
    lastUpdated,
    isLoaded,
    isSyncing,
    createZone,
    updateZone,
    deleteZone,
    createLocation,
    updateLocation,
    deleteLocation,
    createExtinguisher,
    updateExtinguisher,
    deleteExtinguisher,
    rechargeExtinguisher,
    rechargeByZone,
    getHistoryByExtinguisher
  ]);

  return (
    <WarehouseFireContext.Provider value={value}>
      {children}
    </WarehouseFireContext.Provider>
  );
}

export function useWarehouseFire() {
  const ctx = useContext(WarehouseFireContext);
  if (!ctx) {
    throw new Error('useWarehouseFire must be used within a WarehouseFireProvider');
  }
  return ctx;
}
