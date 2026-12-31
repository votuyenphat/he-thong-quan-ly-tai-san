// src/components/layout/Navbar.jsx
import React, { useState } from 'react';
import { useAuth, INACTIVITY_TIMEOUT_MINUTES } from '../../context/AuthContext';
import { formatDateTime } from '../../utils/formatters';
import {
  ChevronDown,
  LogOut,
  Building2,
  Clock,
  Menu,
  Database,
  Users,
  KeyRound
} from 'lucide-react';
import SyncStatusBadge from '../common/SyncStatusBadge';
import SyncModal from '../common/SyncModal';
import ChangePasswordModal from '../common/ChangePasswordModal';
import WarehouseAlertBell from '../common/WarehouseAlertBell';

export default function Navbar({ activeTab, setActiveTab, onOpenMobileMenu, onPrefillInboundItems }) {
  const { currentUser, permissions, logout } = useAuth();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [menuClosing, setMenuClosing] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);

  const closeUserMenuSmoothly = () => {
    if (!showUserMenu || menuClosing) return;
    setMenuClosing(true);
    setTimeout(() => {
      setShowUserMenu(false);
      setMenuClosing(false);
    }, 155);
  };

  const toggleUserMenu = () => {
    if (showUserMenu) {
      closeUserMenuSmoothly();
    } else {
      setMenuClosing(false);
      setShowUserMenu(true);
    }
  };

  return (
    <header
      className="navbar no-print"
      style={{
        background: 'rgba(250, 248, 244, 0.8)',
        backdropFilter: 'saturate(180%) blur(20px)',
        WebkitBackdropFilter: 'saturate(180%) blur(20px)',
        borderBottom: '1px solid var(--border-light)',
        padding: '0 24px',
        height: '64px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        position: 'sticky',
        top: 0,
        zIndex: 100,
        boxShadow: '0 1px 0 rgba(29, 27, 24, 0.02)'
      }}
    >
      {/* Title & Department context */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        {/* Mobile Hamburger Menu Button */}
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onOpenMobileMenu}
          title="Mở danh mục chức năng"
          aria-label="Mở menu điều hướng"
        >
          <Menu size={20} />
        </button>

        <img
          src="/logo.png"
          alt="Logo Trường"
          style={{
            width: '34px',
            height: '34px',
            borderRadius: '50%',
            objectFit: 'contain',
            background: '#ffffff',
            border: '1px solid var(--border-light)',
            boxShadow: 'var(--shadow-sm)',
            flexShrink: 0
          }}
        />
        <div style={{ minWidth: 0 }}>
          <h1
            className="navbar-title"
            style={{
              fontSize: '0.98rem',
              fontWeight: 700,
              color: 'var(--text-main)',
              letterSpacing: '-0.015em',
              margin: 0,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
          >
            HỆ THỐNG QUẢN LÝ TÀI SẢN
          </h1>
        </div>
      </div>

      {/* Action Center */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        {permissions?.canAccessWarehouse && String(activeTab || '').startsWith('wh-') && (
          <WarehouseAlertBell
            setActiveTab={setActiveTab}
            onPrefillInboundItems={onPrefillInboundItems}
          />
        )}

        <SyncStatusBadge onOpenModal={() => setShowSyncModal(true)} />

        {/* Role & Department Pill (Muji Restraint) */}
        <div className="navbar-role-badge" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {currentUser?.isSuperAdmin ? (
            <span
              style={{
                background: 'var(--muji-crimson-soft)',
                color: 'var(--muji-crimson)',
                fontWeight: 700,
                fontSize: '0.76rem',
                padding: '5px 12px',
                borderRadius: '999px',
                border: '1px solid rgba(127, 0, 25, 0.16)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--muji-crimson)' }} />
              <span>Super Admin</span>
            </span>
          ) : (
            <span
              style={{
                background: '#ffffff',
                color: 'var(--text-main)',
                fontWeight: 600,
                fontSize: '0.76rem',
                padding: '5px 12px',
                borderRadius: '999px',
                border: '1px solid var(--border-light)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <Building2 size={13} color="var(--muji-cedar)" />
              <span>{currentUser?.departmentName || 'Quản lý phòng'}</span>
            </span>
          )}
        </div>

        {/* User Card */}
        <div style={{ position: 'relative' }}>
          <div className="navbar-user-trigger" onClick={toggleUserMenu}>
            <img
              src={currentUser?.avatar}
              alt={currentUser?.name}
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                objectFit: 'cover',
                border: '1.5px solid var(--border-light)'
              }}
            />
            <div className="navbar-user-text" style={{ textAlign: 'left', lineHeight: 1.2 }}>
              <div style={{ fontSize: '0.83rem', fontWeight: 700, color: 'var(--text-main)' }}>
                {currentUser?.name}
              </div>
              <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                {currentUser?.email}
              </div>
            </div>
            <ChevronDown
              size={14}
              color="var(--text-muted)"
              className={`navbar-chevron ${showUserMenu && !menuClosing ? 'open' : ''}`}
            />
          </div>

          {showUserMenu && (
            <>
              <div
                onClick={closeUserMenuSmoothly}
                style={{ position: 'fixed', inset: 0, zIndex: 190 }}
              />
              <div className={`navbar-dropdown-menu ${menuClosing ? 'closing' : ''}`}>
                <div style={{ paddingBottom: '12px', borderBottom: '1px solid var(--border-light)', marginBottom: '10px' }}>
                  <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-main)' }}>
                    {currentUser?.name}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {currentUser?.email}
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      background: currentUser?.isSuperAdmin ? 'var(--muji-crimson-soft)' : 'var(--success-bg)',
                      color: currentUser?.isSuperAdmin ? 'var(--muji-crimson)' : 'var(--success)',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '2px 9px',
                      borderRadius: '999px',
                      marginTop: '6px'
                    }}
                  >
                    ● {currentUser?.isSuperAdmin ? 'Super Admin' : (currentUser?.status === 'active' ? 'Đang hoạt động' : 'Tạm khóa')}
                  </div>
                </div>

                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.65 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Clock size={13} />
                    <span>Đăng nhập: {formatDateTime(currentUser?.lastLogin)}</span>
                  </div>
                  <div>Tự động đăng xuất: <strong>Sau {INACTIVITY_TIMEOUT_MINUTES} phút không thao tác</strong></div>
                  <div>Đơn vị: <strong>{currentUser?.departmentName || currentUser?.department || 'Toàn trường'}</strong></div>
                  <div>Vai trò: <strong>{currentUser?.isSuperAdmin ? 'Super Admin (Toàn quyền)' : 'Quản lý phòng ban'}</strong></div>
                </div>

                {currentUser?.isSuperAdmin && (
                  <button
                    onClick={() => {
                      setActiveTab('users');
                      closeUserMenuSmoothly();
                    }}
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%', marginTop: '12px', justifyContent: 'center', gap: 6 }}
                    title="Cấp tài khoản và phân quyền cho các phòng ban"
                  >
                    <Users size={14} color="var(--muji-cedar)" />
                    Tài khoản & Phân quyền
                  </button>
                )}

                <button
                  onClick={() => {
                    setShowChangePasswordModal(true);
                    closeUserMenuSmoothly();
                  }}
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%', marginTop: currentUser?.isSuperAdmin ? '6px' : '12px', justifyContent: 'center', gap: 6 }}
                  title="Thay đổi mật khẩu đăng nhập"
                >
                  <KeyRound size={14} color="var(--text-muted)" />
                  Đổi mật khẩu
                </button>

                <button
                  onClick={() => {
                    setShowSyncModal(true);
                    closeUserMenuSmoothly();
                  }}
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%', marginTop: '6px', justifyContent: 'center', gap: 6 }}
                  title="Sao lưu file JSON hoặc cấu hình CSDL Cloud"
                >
                  <Database size={14} color="var(--info)" />
                  Sao lưu & Quản lý CSDL
                </button>

                <button
                  onClick={() => {
                    logout();
                    setShowUserMenu(false);
                    setMenuClosing(false);
                  }}
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%', marginTop: '8px', color: 'var(--danger)' }}
                >
                  <LogOut size={14} />
                  Đăng xuất tài khoản
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <SyncModal isOpen={showSyncModal} onClose={() => setShowSyncModal(false)} />
      <ChangePasswordModal isOpen={showChangePasswordModal} onClose={() => setShowChangePasswordModal(false)} />
    </header>
  );
}
