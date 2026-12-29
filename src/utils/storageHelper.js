// src/utils/storageHelper.js
// Lưu trữ an toàn: cấu hình nhẹ dùng localStorage, dữ liệu lớn dùng IndexedDB theo từng mảnh rời (tránh ghi lại 4-5 MB mỗi lần sửa).

const IDB_DB_NAME = 'htqlts_offline_db';
const IDB_STORE_NAME = 'kv';
const IDB_VERSION = 1;

export const LARGE_DATA_KEYS = [
  'qlts_assets',
  'qlts_departments',
  'qlts_locations',
  'qlts_transfers',
  'qlts_recalls',
  'qlts_liquidations',
  'qlts_inventory_sessions',
  'qlts_audit_logs',
  'qlts_c53_events',
  'qlts_trash'
];

export const IDB_SNAPSHOT_KEY = 'qlts_db_snapshot';
export const IDB_SYNC_META_KEY = 'qlts_db_sync_meta';
export const IDB_V4_INDEX_KEY = 'qlts_idb_v4_index';
export const IDB_V4_SLICE_PREFIX = 'v4_slice_';

let dbPromise = null;

function openOfflineDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn('[Storage] Không thể mở IndexedDB:', req.error);
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch (err) {
      console.warn('[Storage] IndexedDB không khả dụng:', err?.message || err);
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGet(key) {
  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet(key, value) {
  const db = await openOfflineDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbRemove(key) {
  const db = await openOfflineDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function cleanupLegacyLargeLocalStorageKeys() {
  if (typeof localStorage === 'undefined') return;
  for (const lsKey of LARGE_DATA_KEYS) {
    try {
      if (localStorage.getItem(lsKey) !== null) {
        localStorage.removeItem(lsKey);
      }
    } catch {
      // ignore
    }
  }
}

/**
 * Di chuyển dữ liệu lớn cũ từ localStorage sang IndexedDB và dọn sạch các key lớn khỏi localStorage.
 */
export async function migrateLegacyLocalStorageToIdb() {
  if (typeof localStorage === 'undefined') return null;

  const fieldMap = {
    qlts_assets: 'assets',
    qlts_departments: 'departments',
    qlts_locations: 'locations',
    qlts_transfers: 'transfers',
    qlts_recalls: 'recalls',
    qlts_liquidations: 'liquidations',
    qlts_inventory_sessions: 'inventorySessions',
    qlts_audit_logs: 'auditLogs',
    qlts_c53_events: 'c53Events',
    qlts_trash: 'trash'
  };

  let existingIdb = await idbGet(IDB_SNAPSHOT_KEY);
  const legacyData = {};
  let hasLegacy = false;

  for (const [lsKey, field] of Object.entries(fieldMap)) {
    try {
      const raw = localStorage.getItem(lsKey);
      if (raw !== null) {
        hasLegacy = true;
        try {
          legacyData[field] = JSON.parse(raw);
        } catch {
          // ignore malformed legacy entry
        }
      }
    } catch {
      // ignore
    }
  }

  if (hasLegacy) {
    const mergedSnapshot = {
      ...(existingIdb && typeof existingIdb === 'object' ? existingIdb : {}),
      ...legacyData,
      lastUpdated:
        (existingIdb && existingIdb.lastUpdated) ||
        Number(localStorage.getItem('qlts_last_updated') || 0)
    };
    const saved = await idbSet(IDB_SNAPSHOT_KEY, mergedSnapshot);
    if (saved) {
      cleanupLegacyLargeLocalStorageKeys();
      existingIdb = mergedSnapshot;
    }
  }

  return existingIdb;
}

/**
 * Lưu CHỈ những mảnh dữ liệu thay đổi vào IndexedDB trong 1 transaction duy nhất (~100 KB thay vì 4.6 MB).
 */
export async function saveDirtySlicesToIdb(dirtySlicesMap, allSliceIds, syncMeta = {}) {
  const db = await openOfflineDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      const ts = Number(syncMeta.lastUpdated) || Date.now();

      for (const [sliceId, data] of Object.entries(dirtySlicesMap || {})) {
        store.put({ id: sliceId, data, last_updated: ts }, `${IDB_V4_SLICE_PREFIX}${sliceId}`);
      }

      store.put(
        {
          sliceIds: Array.isArray(allSliceIds) ? allSliceIds : [],
          lastUpdated: ts,
          hasPendingPush: Boolean(syncMeta.hasPendingPush),
          _v4SliceMeta: syncMeta._v4SliceMeta || null
        },
        IDB_V4_INDEX_KEY
      );

      // Dọn snapshot nguyên cục cũ (V1/V2/V3) nếu từng tồn tại
      store.delete('qlts_idb_v3_index');
      store.delete(IDB_SNAPSHOT_KEY);
      store.delete(IDB_SYNC_META_KEY);

      tx.oncomplete = () => {
        cleanupLegacyLargeLocalStorageKeys();
        resolve(true);
      };
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Nạp dữ liệu cache từ IndexedDB (ưu tiên định dạng từng mảnh V3; fallback sang snapshot cũ nếu chưa nâng cấp).
 */
export async function loadCachedDatabaseFromIdb() {
  const db = await openOfflineDb();
  if (db) {
    const v4Index = await idbGet(IDB_V4_INDEX_KEY);
    if (v4Index && Array.isArray(v4Index.sliceIds) && v4Index.sliceIds.length > 0) {
      const sliceRows = await new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE_NAME, 'readonly');
          const store = tx.objectStore(IDB_STORE_NAME);
          const collected = [];
          let pending = v4Index.sliceIds.length;
          if (pending === 0) {
            resolve([]);
            return;
          }
          for (const sliceId of v4Index.sliceIds) {
            const req = store.get(`${IDB_V4_SLICE_PREFIX}${sliceId}`);
            req.onsuccess = () => {
              if (req.result) collected.push(req.result);
              pending--;
              if (pending === 0) resolve(collected);
            };
            req.onerror = () => {
              pending--;
              if (pending === 0) resolve(collected);
            };
          }
        } catch {
          resolve([]);
        }
      });

      if (sliceRows.length > 0) {
        return {
          format: 'v4_slices',
          sliceRows,
          lastUpdated: v4Index.lastUpdated || 0,
          hasPendingPush: Boolean(v4Index.hasPendingPush),
          _v4SliceMeta: v4Index._v4SliceMeta || null
        };
      }
    }
  }

  const migrated = await migrateLegacyLocalStorageToIdb();
  const snap = migrated && typeof migrated === 'object' ? migrated : await idbGet(IDB_SNAPSHOT_KEY);
  if (!snap || typeof snap !== 'object') return null;

  const meta = await idbGet(IDB_SYNC_META_KEY);
  if (meta && typeof meta === 'object' && Number(meta.lastUpdated || 0) >= Number(snap.lastUpdated || 0)) {
    return {
      ...snap,
      lastUpdated: meta.lastUpdated ?? snap.lastUpdated,
      hasPendingPush: meta.hasPendingPush ?? snap.hasPendingPush,
      _v3SliceMeta: meta._v3SliceMeta ?? snap._v3SliceMeta ?? null
    };
  }
  return snap;
}

/**
 * Fallback lưu toàn bộ snapshot (chỉ dùng cho chế độ LAN hoặc môi trường không dùng V3).
 */
export async function saveCachedDatabaseToIdb(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const ok = await idbSet(IDB_SNAPSHOT_KEY, snapshot);
  if (ok) {
    await idbSet(IDB_SYNC_META_KEY, {
      lastUpdated: snapshot.lastUpdated || 0,
      hasPendingPush: Boolean(snapshot.hasPendingPush),
      _v3SliceMeta: snapshot._v3SliceMeta || null
    });
    cleanupLegacyLargeLocalStorageKeys();
  }
  return ok;
}

/**
 * Cập nhật nhanh chỉ mục đã đồng bộ xong vào IndexedDB (< 1 KB),
 * hoàn toàn không ghi lại các mảnh dữ liệu tài sản.
 */
export async function markIdbSyncClean(lastUpdated, v4SliceMeta = null, allSliceIds = null) {
  const existingIdx = await idbGet(IDB_V4_INDEX_KEY);
  if (existingIdx && typeof existingIdx === 'object') {
    return idbSet(IDB_V4_INDEX_KEY, {
      sliceIds: Array.isArray(allSliceIds) ? allSliceIds : (existingIdx.sliceIds || []),
      lastUpdated: Number(lastUpdated) || Date.now(),
      hasPendingPush: false,
      _v4SliceMeta: v4SliceMeta ?? existingIdx._v4SliceMeta ?? null
    });
  }
  return idbSet(IDB_SYNC_META_KEY, {
    lastUpdated: Number(lastUpdated) || Date.now(),
    hasPendingPush: false,
    _v4SliceMeta: v4SliceMeta
  });
}

export async function clearCachedDatabaseInIdb() {
  const db = await openOfflineDb();
  if (db) {
    const v4Index = await idbGet(IDB_V4_INDEX_KEY);
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        if (v4Index && Array.isArray(v4Index.sliceIds)) {
          for (const sliceId of v4Index.sliceIds) {
            store.delete(`${IDB_V4_SLICE_PREFIX}${sliceId}`);
          }
        }
        store.delete(IDB_V4_INDEX_KEY);
        store.delete('qlts_idb_v3_index');
        store.delete(IDB_SNAPSHOT_KEY);
        store.delete(IDB_SYNC_META_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
  return true;
}

export function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    for (const largeKey of LARGE_DATA_KEYS) {
      if (largeKey === key) continue;
      try {
        if (localStorage.getItem(largeKey) !== null) {
          localStorage.removeItem(largeKey);
        }
      } catch {
        // ignore
      }
    }
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      console.warn(`[Storage] Không thể lưu "${key}" vào localStorage:`, err?.message || err);
      return false;
    }
  }
}

export function safeLocalStorageSetJSON(key, data) {
  try {
    return safeLocalStorageSet(key, JSON.stringify(data));
  } catch (err) {
    console.warn(`[Storage] Lỗi tuần tự hóa JSON cho "${key}":`, err?.message || err);
    return false;
  }
}
