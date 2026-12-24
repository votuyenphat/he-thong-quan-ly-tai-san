// src/pages/LoginScreen.jsx
import React, { useState, useEffect } from 'react';
import { useAuth, INACTIVITY_TIMEOUT_MINUTES } from '../context/AuthContext';
import { testSupabaseConnection } from '../services/supabaseClient';
import {
  ShieldCheck,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  Clock
} from 'lucide-react';
import { showToast } from '../utils/toastBus';
import schoolLogo from '../assets/logo.png';
import StripeDiagonalBackdrop from '../components/common/StripeDiagonalBackdrop';

export default function LoginScreen() {
  const { loginWithPassword, isSyncingUsers, logoutReason, clearLogoutReason } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorShakeKey, setErrorShakeKey] = useState(0);
  const [connectionState, setConnectionState] = useState('checking'); // 'checking' | 'cloud' | 'local'

  useEffect(() => {
    let isMounted = true;

    const verifyConnection = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (isMounted) setConnectionState('local');
        return;
      }

      if (isMounted) setConnectionState('checking');
      try {
        const res = await testSupabaseConnection();
        if (!isMounted) return;
        if (res?.success || res?.needsMigration) {
          setConnectionState('cloud');
        } else {
          setConnectionState('local');
        }
      } catch {
        if (isMounted) setConnectionState('local');
      }
    };

    verifyConnection();

    const handleOnline = () => verifyConnection();
    const handleOffline = () => {
      if (isMounted) setConnectionState('local');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      isMounted = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handlePasswordLogin = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    clearLogoutReason();
    setLoading(true);

    try {
      await loginWithPassword(email, password);
      showToast('Đăng nhập hệ thống thành công!', 'success', {
        title: 'Chào mừng trở lại',
        duration: 2800
      });
    } catch (err) {
      setErrorMsg(err.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại email hoặc mật khẩu.');
      setErrorShakeKey((prev) => prev + 1);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = () => {
    showToast('Vui lòng liên hệ Quản trị viên (Super Admin) để được cấp lại mật khẩu tài khoản nội bộ.', 'info', {
      title: 'Khôi phục mật khẩu',
      duration: 4200
    });
  };

  const effectiveStatus = isSyncingUsers && connectionState === 'checking' ? 'checking' : connectionState;

  const statusConfig = {
    cloud: {
      cls: 'cloud',
      label: 'Đồng bộ Đám mây sẵn sàng'
    },
    local: {
      cls: 'local',
      label: 'Chế độ Nội bộ (Ngoại tuyến)'
    },
    checking: {
      cls: 'checking',
      label: 'Đang kiểm tra kết nối...'
    }
  }[effectiveStatus];

  return (
    <div className="stripe-photo-shell">
      {/* Nền chéo Stripe 4K + đường line mảnh & hạt sáng chuyển động mượt mà */}
      <StripeDiagonalBackdrop />

      <main className="stripe-photo-grid">
        {/* Cột trái: Thông điệp trên nền xanh-tím */}
        <section className="stripe-photo-hero">
          <h1 className="stripe-photo-headline">
            Quản lý hiệu quả.
            <br />
            Kiểm kê chính xác.
          </h1>
          <p className="stripe-photo-subtitle">
            Giải pháp số hóa tài sản toàn diện cho nhà trường.
          </p>
        </section>

        {/* Cột phải: Thẻ đăng nhập trắng nổi phong cách Stripe (đã bỏ 'hoặc đăng nhập bằng') */}
        <section className="stripe-photo-card">
          <div style={{ textAlign: 'center' }}>
            <div className="login-brand-logo-wrap" style={{ width: 84, height: 84, marginBottom: 14 }}>
              <img
                src={schoolLogo}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = '/logo.png';
                }}
                alt="Logo Trường Cao Đẳng Bách Khoa Nam Sài Gòn"
                className="login-brand-logo"
              />
            </div>

            <h2 className="stripe-photo-card-title">
              HỆ THỐNG QUẢN LÝ VÀ KIỂM KÊ TÀI SẢN
            </h2>
            <p className="stripe-photo-card-subtitle">
              Trường Cao Đẳng Bách Khoa Nam Sài Gòn
            </p>
          </div>

          {!errorMsg && logoutReason === 'inactivity' && (
            <div
              style={{
                background: 'var(--warning-bg)',
                border: '1px solid rgba(154, 91, 19, 0.25)',
                color: 'var(--warning)',
                padding: '10px 14px',
                borderRadius: '10px',
                fontSize: '0.8rem',
                marginBottom: '16px',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8
              }}
            >
              <Clock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                Phiên làm việc đã tự động đăng xuất sau <strong>{INACTIVITY_TIMEOUT_MINUTES} phút</strong> không thao tác. Vui lòng đăng nhập lại.
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              key={errorShakeKey}
              className="error-shake"
              style={{
                background: 'var(--danger-bg)',
                border: '1px solid rgba(166, 38, 38, 0.24)',
                color: 'var(--danger)',
                padding: '10px 14px',
                borderRadius: '10px',
                fontSize: '0.8rem',
                marginBottom: '16px',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>{errorMsg}</div>
            </div>
          )}

          <form onSubmit={handlePasswordLogin} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            <div className="login-field-group">
              <label htmlFor="login-email" className="login-field-label">
                Địa chỉ Email
              </label>
              <div className="login-input-wrap">
                <Mail size={16} className="login-input-icon" />
                <input
                  id="login-email"
                  type="email"
                  className="login-input stripe-photo-input"
                  placeholder="Email công tác (ví dụ: cntt@truong.edu.vn)..."
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus={typeof window !== 'undefined' && window.innerWidth > 768}
                  autoComplete="username"
                />
              </div>
            </div>

            <div className="login-field-group">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                <label htmlFor="login-password" className="login-field-label" style={{ marginBottom: 0 }}>
                  Mật khẩu
                </label>
                <button
                  type="button"
                  className="stripe-forgot-btn"
                  onClick={handleForgotPassword}
                >
                  Quên mật khẩu?
                </button>
              </div>
              <div className="login-input-wrap">
                <Lock size={16} className="login-input-icon" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  className="login-input stripe-photo-input"
                  style={{ paddingRight: 42 }}
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="login-eye-btn"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button type="submit" className="stripe-photo-submit-btn" disabled={loading}>
              <span>{loading ? 'Đang xác thực...' : 'Đăng Nhập'}</span>
              {!loading && <ArrowRight size={17} className="login-submit-arrow" />}
            </button>
          </form>

          <div className="stripe-photo-card-footer">
            <div className="login-security-note">
              <ShieldCheck size={14} color="#64748b" strokeWidth={2.1} />
              <span>Hệ thống bảo mật xác thực phân quyền nội bộ</span>
            </div>

            <div className={`login-status-pill ${statusConfig.cls}`}>
              <span className={`login-status-dot ${statusConfig.cls}`} />
              <span>{statusConfig.label}</span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
