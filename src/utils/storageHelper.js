// src/utils/storageHelper.js
// Lưu trữ localStorage an toàn: tránh lỗi QuotaExceededError làm trắng trang khi dữ liệu > 5MB

const EVICTABLE_CACHE_KEYS = [
  'qlts_trash',
  'qlts_audit_logs',
  'qlts_inventory_sessions'
];

export function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    // Nếu vượt hạn mức ~5MB của trình duyệt -> dọn bớt cache phụ (vẫn giữ nguyên trên Supabase/State) rồi thử lưu lại
    for (const evictKey of EVICTABLE_CACHE_KEYS) {
      if (evictKey === key) continue;
      try {
        if (localStorage.getItem(evictKey) !== null) {
          localStorage.removeItem(evictKey);
        }
      } catch {
        // ignore
      }
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        // continue evicting next non-critical cache key
      }
    }

    console.warn(`[Storage] Không thể lưu "${key}" vào localStorage (vượt hạn mức bộ nhớ đệm):`, err?.message || err);
    return false;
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
