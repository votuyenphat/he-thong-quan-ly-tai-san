// src/components/common/ToastContainer.jsx
import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Info, AlertTriangle, AlertCircle, X } from 'lucide-react';
import { subscribeToasts } from '../../utils/toastBus';

const TOAST_THEMES = {
  success: {
    icon: CheckCircle2,
    defaultTitle: 'Thao tác thành công',
    accent: '#25603b',
    iconBg: '#eaf4ec',
    iconColor: '#25603b'
  },
  info: {
    icon: Info,
    defaultTitle: 'Thông tin hệ thống',
    accent: '#28567a',
    iconBg: '#ebf2f7',
    iconColor: '#28567a'
  },
  warning: {
    icon: AlertTriangle,
    defaultTitle: 'Lưu ý',
    accent: '#9a5b13',
    iconBg: '#fcf3e4',
    iconColor: '#9a5b13'
  },
  error: {
    icon: AlertCircle,
    defaultTitle: 'Cảnh báo lỗi',
    accent: '#a62626',
    iconBg: '#fceceb',
    iconColor: '#a62626'
  }
};

export default function ToastContainer() {
  const [toasts, setToasts] = useState([]);

  const beginDismiss = useCallback((id) => {
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, closing: true } : t))
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 220);
  }, []);

  useEffect(() => {
    return subscribeToasts((newToast) => {
      setToasts((prev) => {
        const next = [...prev, { ...newToast, closing: false }];
        // Giữ tối đa 4 thông báo cùng lúc để giao diện luôn gọn gàng
        return next.length > 4 ? next.slice(next.length - 4) : next;
      });

      if (newToast.duration > 0) {
        setTimeout(() => {
          beginDismiss(newToast.id);
        }, newToast.duration);
      }
    });
  }, [beginDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-viewport no-print" role="region" aria-label="Thông báo hệ thống">
      {toasts.map((item) => {
        const theme = TOAST_THEMES[item.type] || TOAST_THEMES.success;
        const IconComponent = theme.icon;

        return (
          <div
            key={item.id}
            className={`toast-card ${item.closing ? 'closing' : ''}`}
            style={{ '--toast-accent': theme.accent, '--toast-duration': `${item.duration}ms` }}
          >
            <div
              className="toast-icon-badge"
              style={{ background: theme.iconBg, color: theme.iconColor }}
            >
              <IconComponent size={18} strokeWidth={2.3} />
            </div>

            <div className="toast-content">
              <div className="toast-title">{item.title || theme.defaultTitle}</div>
              <div className="toast-message">{item.message}</div>
            </div>

            <button
              type="button"
              className="toast-close-btn"
              onClick={() => beginDismiss(item.id)}
              aria-label="Đóng thông báo"
            >
              <X size={15} />
            </button>

            {item.duration > 0 && <div className="toast-progress-bar" />}
          </div>
        );
      })}
    </div>
  );
}
