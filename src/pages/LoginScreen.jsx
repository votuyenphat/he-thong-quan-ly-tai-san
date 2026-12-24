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
import loginFormXmasBg from '../assets/login-form-xmas-bg.jpg';
import { isChristmasLoginActive } from '../utils/seasonalTheme';
import {
  LoginSnowfallCanvas,
  SantaHatDecoration,
  EmailFestiveAccents,
  PasswordFestiveAccents,
  SubmitButtonSnowCap
} from '../components/common/LoginChristmasDecor';

export default function LoginScreen() {
  const { loginWithPassword, isSyncingUsers, logoutReason, clearLogoutReason } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorShakeKey, setErrorShakeKey] = useState(0);
  const [connectionState, setConnectionState] = useState('checking'); // 'checking' | 'cloud' | 'local'
  const [isXmas, setIsXmas] = useState(() => isChristmasLoginActive());

  useEffect(() => {
    const syncSeasonalTheme = () => {
      setIsXmas(isChristmasLoginActive());
    };
    const timer = window.setInterval(syncSeasonalTheme, 30 * 1000);
    document.addEventListener('visibilitychange', syncSeasonalTheme);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncSeasonalTheme);
    };
  }, []);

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
    <div className={`stripe-landing-shell ${isXmas ? 'login-xmas-mode' : ''}`}>
      {isXmas && <LoginSnowfallCanvas />}

      {/* Stripe Angled Mesh Backdrop */}
      <div className="stripe-mesh-canvas" aria-hidden="true">
        <div className="stripe-mesh-grid" />
        <div className="stripe-mesh-orb orb-1" />
        <div className="stripe-mesh-orb orb-2" />
      </div>

      {/* Minimal Top Status Bar */}
      <header className="stripe-topbar" style={{ justifyContent: 'flex-end' }}>
        <div className={`login-status-pill ${statusConfig.cls}`}>
          <span className={`login-status-dot ${statusConfig.cls}`} />
          <span>{statusConfig.label}</span>
        </div>
      </header>

      {/* Stripe Centered Stage: Only System Title + Elevated Auth Card */}
      <main className="stripe-centered-stage">
        <h1 className="stripe-centered-title stagger-item" style={{ '--stagger': 0 }}>
          <span className="stripe-hero-gradient-text">
            HỆ THỐNG KIỂM KÊ VÀ QUẢN LÝ TÀI SẢN
          </span>
        </h1>

        <section
          className="stripe-auth-card"
          style={
            isXmas
              ? {
                  backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.93) 0%, rgba(244,248,252,0.9) 100%), url(${loginFormXmasBg}), url('/login-form-xmas-bg.jpg')`
                }
              : undefined
          }
        >
          <div style={{ textAlign: 'center', marginBottom: 18 }}>
            <div className="login-brand-logo-wrap" style={{ width: 68, height: 68, marginBottom: 0 }}>
              {isXmas && <SantaHatDecoration />}
              <img
                src={schoolLogo}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = '/logo.png';
                }}
                alt="Logo"
                className="login-brand-logo"
              />
            </div>
          </div>

          {!errorMsg && logoutReason === 'inactivity' && (
            <div
              style={{
                background: 'var(--warning-bg)',
                border: '1px solid rgba(154, 91, 19, 0.25)',
                color: 'var(--warning)',
                padding: '10px 14px',
                borderRadius: '12px',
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
                borderRadius: '12px',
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
                Email
              </label>
              <div className="login-input-wrap">
                {isXmas && <EmailFestiveAccents />}
                <Mail size={16} className="login-input-icon" />
                <input
                  id="login-email"
                  type="email"
                  className="login-input"
                  placeholder="cntt@truong.edu.vn"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus={typeof window !== 'undefined' && window.innerWidth > 768}
                  autoComplete="username"
                />
              </div>
            </div>

            <div className="login-field-group">
              <label htmlFor="login-password" className="login-field-label">
                Mật khẩu
              </label>
              <div className="login-input-wrap">
                {isXmas && <PasswordFestiveAccents />}
                <Lock size={16} className="login-input-icon" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  className="login-input"
                  style={{ paddingRight: 42 }}
                  placeholder="••••••••"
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

            <button type="submit" className="login-submit-btn" disabled={loading}>
              {isXmas && <SubmitButtonSnowCap />}
              <span>{loading ? 'Đang xác thực...' : 'Đăng Nhập'}</span>
              {!loading && <ArrowRight size={17} className="login-submit-arrow" />}
            </button>
          </form>

          <div className="login-footer" style={{ marginTop: 18, paddingTop: 12 }}>
            <div className="login-security-note">
              <ShieldCheck size={14} color="#25603b" strokeWidth={2.2} />
              <span>Bảo mật nội bộ</span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
