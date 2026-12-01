// src/utils/toastBus.js
// Kênh sự kiện nhẹ cho Toast Notification dùng được ở cả Component và Context

const listeners = new Set();
let toastCounter = 0;

/**
 * Hiển thị thông báo nổi góc màn hình
 * @param {string} message Nội dung thông báo
 * @param {'success' | 'info' | 'warning' | 'error'} [type='success'] Loại thông báo
 * @param {object} [options] Tuỳ chọn { title, duration }
 */
export function showToast(message, type = 'success', options = {}) {
  if (!message) return null;
  const id = `toast-${Date.now()}-${++toastCounter}`;
  const payload = {
    id,
    message,
    type,
    title: options.title || '',
    duration: options.duration ?? 3400
  };
  listeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {
      // ignore listener error
    }
  });
  return id;
}

export function subscribeToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
