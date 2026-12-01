// src/components/common/ToastContainer.jsx
import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Info, AlertTriangle, AlertCircle, X } from 'lucide-react';
import { subscribeToasts } from '../../utils/toastBus';

const TOAST_THEMES = {
  success: {
    icon: CheckCircle2,
    defaultTitle: 'Thao tác thành công',
    accent: '#10b981',
    iconBg: '#dcfce7',
    iconColor: '#15803d'
  },
  info: {
    icon: Info,
    defaultTitle: 'Thông tin hệ thống',
    accent: '#2563eb',
    iconBg: '#dbeafe',
    iconColor: '#1d4ed8'
  },
  warning: {
    icon: AlertTriangle,
    defaultTitle: 'Lưu ý',
    accent: '#f59e0b',
    iconBg: '#fef3c7',
    iconColor: '#b45309'
  },
  error: {
    icon: AlertCircle,
    defaultTitle: 'Cảnh báo lỗi',
    accent: '#ef4444',
    iconBg: '#fee2e2',
    iconColor: '#b91c1c'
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
