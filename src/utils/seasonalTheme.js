// src/utils/seasonalTheme.js

// Thời điểm kết thúc giao diện Giáng sinh: hết tháng 12/2026 (00:00:00 ngày 01/01/2027 giờ Việt Nam GMT+7)
export const CHRISTMAS_THEME_END_MS = new Date('2027-01-01T00:00:00+07:00').getTime();

/**
 * Kiểm tra xem giao diện Đăng nhập Giáng sinh còn trong thời hạn áp dụng hay không.
 * Hỗ trợ tham số URL `?loginTheme=xmas` hoặc `?loginTheme=classic` để kiểm thử nhanh.
 */
export function isChristmasLoginActive(nowMs = Date.now()) {
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const override = params.get('loginTheme');
      if (override === 'classic') return false;
      if (override === 'xmas') return true;
    } catch {
      // ignore URL parse errors
    }
  }
  return nowMs < CHRISTMAS_THEME_END_MS;
}
