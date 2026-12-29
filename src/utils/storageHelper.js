// src/utils/storageHelper.js
// Lưu trữ an toàn: cấu hình nhẹ dùng localStorage, dữ liệu lớn (>= hàng MB) dùng IndexedDB để không vượt hạn mức 5MB.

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

/**
 * Di chuyển dữ liệu lớn cũ từ localStorage sang IndexedDB và dọn sạch các key lớn khỏi localStorage
 * để giải phóng toàn bộ hạn mức 5MB của localStorage (không bao giờ xóa auditLogs/trash).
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
      for (const lsKey of LARGE_DATA_KEYS) {
        try {
          localStorage.removeItem(lsKey);
        } catch {
          // ignore
        }
      }
      existingIdb = mergedSnapshot;
    }
  }

  return existingIdb;
}

export async function loadCachedDatabaseFromIdb() {
  const migrated = await migrateLegacyLocalStorageToIdb();
  if (migrated && typeof migrated === 'object') return migrated;
  const snap = await idbGet(IDB_SNAPSHOT_KEY);
  return snap && typeof snap === 'object' ? snap : null;
}

export async function saveCachedDatabaseToIdb(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const ok = await idbSet(IDB_SNAPSHOT_KEY, snapshot);
  if (ok && typeof localStorage !== 'undefined') {
    // Dọn dẹp bất kỳ key lớn nào còn sót lại trong localStorage để tránh đầy 5MB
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
  return ok;
}

export async function clearCachedDatabaseInIdb() {
  return idbRemove(IDB_SNAPSHOT_KEY);
}

export function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    // Nếu còn key lớn cũ sót trong localStorage gây đầy 5MB -> chỉ dọn key lớn đã chuyển sang IndexedDB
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
