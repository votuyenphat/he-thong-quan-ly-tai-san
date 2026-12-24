// src/components/layout/Sidebar.jsx
import React, { useEffect, useLayoutEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAssets } from '../../context/AssetContext';
import {
  LayoutDashboard,
  Boxes,
  PlusCircle,
  ArrowLeftRight,
  RotateCcw,
  Trash2,
  ArchiveRestore,
  FolderTree,
  MapPin,
  FileSpreadsheet,
  History,
  Users,
  Tags,
  ClipboardCheck,
  X
} from 'lucide-react';
import { isTrashEntryVisibleToUser } from '../../utils/trashHelper';

export default function Sidebar({ activeTab, setActiveTab, mobileOpen, onClose }) {
  const { permissions, currentUser } = useAuth();
  const { transfers = [], recalls = [], liquidations = [], trash = [] } = useAssets();
  const [renderBackdrop, setRenderBackdrop] = useState(false);
  const [backdropClosing, setBackdropClosing] = useState(false);

  const navShellRef = useRef(null);
  const itemRefs = useRef({});
  const [glider, setGlider] = useState({ top: 0, height: 0, visible: false });

  const isSuperAdmin = Boolean(permissions?.isSuperAdmin);

  const pendingCounts = useMemo(() => {
    const visibleTrashCount = (trash || []).filter(entry =>
      isTrashEntryVisibleToUser(entry, currentUser, isSuperAdmin)
    ).length;

    if (!isSuperAdmin) {
      return { transfer: 0, recall: 0, liquidation: 0, trash: visibleTrashCount };
    }
    return {
      transfer: transfers.filter(t => t.status === 'Chờ duyệt').length,
      recall: recalls.filter(r => r.status === 'Chờ duyệt').length,
      liquidation: liquidations.filter(l => l.status === 'Đề nghị').length,
      trash: visibleTrashCount
    };
  }, [isSuperAdmin, currentUser, transfers, recalls, liquidations, trash]);

  useEffect(() => {
    if (mobileOpen) {
      setRenderBackdrop(true);
      setBackdropClosing(false);
      return;
    }
    if (renderBackdrop) {
      setBackdropClosing(true);
      const timer = setTimeout(() => {
        setRenderBackdrop(false);
        setBackdropClosing(false);
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [mobileOpen, renderBackdrop]);

  const measureGlider = useCallback(() => {
    const activeNode = itemRefs.current[activeTab];
    const shell = navShellRef.current;
    if (!activeNode || !shell) {
      setGlider(prev => ({ ...prev, visible: false }));
      return;
    }
    setGlider({
      top: activeNode.offsetTop,
      height: activeNode.offsetHeight,
      visible: true
    });
  }, [activeTab]);

  useLayoutEffect(() => {
    measureGlider();
    const shell = navShellRef.current;
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measureGlider();
      });
    }
    window.addEventListener('resize', measureGlider);
    let ro;
    if (shell && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measureGlider());
      ro.observe(shell);
    }
    return () => {
      cancelled = true;
      window.removeEventListener('resize', measureGlider);
      if (ro) ro.disconnect();
    };
  }, [measureGlider, pendingCounts, permissions]);

  const menuSections = [
    {
      title: 'TỔNG QUAN',
      items: [
        { id: 'dashboard', label: 'Dashboard Tổng quan', icon: LayoutDashboard, visible: true }
      ]
    },
    {
      title: 'QUẢN LÝ TÀI SẢN',
      items: [
        { id: 'assets', label: 'Danh mục Tài sản', icon: Boxes, visible: true },
        { id: 'inbound', label: 'Nhập tài sản mới', icon: PlusCircle, visible: permissions.canCreateAsset },
        { id: 'c53-form', label: 'Biên bản kiểm kê (C53-HD)', icon: ClipboardCheck, visible: true },
        { id: 'inventory-slips', label: 'Tạo phiếu kiểm kê', icon: Tags, visible: permissions.isSuperAdmin || permissions.canCreateInventorySlip },
        { id: 'transfer', label: 'Điều chuyển tài sản', icon: ArrowLeftRight, visible: true, badge: pendingCounts.transfer || null },
        { id: 'recall', label: 'Thu hồi tài sản', icon: RotateCcw, visible: permissions.isSuperAdmin || permissions.canProposeRecall, badge: pendingCounts.recall || null },
        { id: 'liquidation', label: 'Thanh lý tài sản', icon: Trash2, visible: permissions.isSuperAdmin || permissions.canProposeLiquidation, badge: pendingCounts.liquidation || null }
      ]
    },
    {
      title: 'CƠ CẤU & ĐỊA ĐIỂM',
      items: [
        { id: 'departments', label: 'Cây Phòng/Ban', icon: FolderTree, visible: true },
        { id: 'locations', label: 'Vị trí (4 Cấp)', icon: MapPin, visible: true }
      ]
    },
    {
      title: 'BÁO CÁO & HỆ THỐNG',
      items: [
        { id: 'reports', label: 'Báo cáo (Excel / PDF)', icon: FileSpreadsheet, visible: true },
        { id: 'users', label: 'Tài khoản & Phân quyền', icon: Users, visible: permissions.isSuperAdmin },
        { id: 'audit', label: 'Nhật ký Hệ thống', icon: History, visible: permissions.isSuperAdmin },
        { id: 'trash', label: 'Thùng rác', icon: ArchiveRestore, visible: permissions.isSuperAdmin || permissions.canDeleteAsset, badge: pendingCounts.trash || null }
      ]
    }
  ];

  return (
    <>
      {renderBackdrop && (
        <div
          className={`sidebar-backdrop ${backdropClosing ? 'closing' : ''}`}
          onClick={onClose}
        />
      )}
      <aside className={`sidebar no-print ${mobileOpen ? 'mobile-open' : ''}`}>
        {/* Muji Minimal Brand Header */}
        <div style={{
          padding: '16px 18px',
          borderBottom: '1px solid var(--border-light)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          minHeight: '64px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
            <img
              src="/logo.png"
              alt="Logo Trường"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                objectFit: 'contain',
                background: '#ffffff',
                padding: '2px',
                border: '1px solid var(--border-light)',
                boxShadow: 'var(--shadow-sm)',
                flexShrink: 0
              }}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{
                fontSize: '0.82rem',
                fontWeight: 800,
                letterSpacing: '-0.01em',
                color: 'var(--text-main)',
                lineHeight: 1.25
              }}>
                QUẢN LÝ TÀI SẢN
              </div>
              <div style={{
                fontSize: '0.67rem',
                fontWeight: 500,
                color: 'var(--text-muted)',
                letterSpacing: '0.02em',
                marginTop: 1
              }}>
                NSG Polytechnic
              </div>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label="Đóng menu"
          >
            <X size={19} />
          </button>
        </div>

        {/* Navigation List with Framer Shared-Layout Sliding Pill */}
        <nav ref={navShellRef} className="sidebar-nav-shell">
          <div
            className="sidebar-active-glider"
            style={{
              transform: `translate3d(0, ${glider.top}px, 0)`,
              height: `${glider.height}px`,
              opacity: glider.visible ? 1 : 0
            }}
            aria-hidden="true"
          />

          {menuSections.map((section, sIdx) => {
            const visibleItems = section.items.filter(item => item.visible);
            if (visibleItems.length === 0) return null;

            return (
              <div key={sIdx} style={{ marginBottom: '18px' }}>
                <div style={{
                  position: 'relative',
                  zIndex: 1,
                  fontSize: '0.65rem',
                  fontWeight: 700,
                  color: '#8c8579',
                  padding: '0 12px 6px',
                  letterSpacing: '0.09em'
                }}>
                  {section.title}
                </div>

                {visibleItems.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;

                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        if (el) itemRefs.current[item.id] = el;
                      }}
                      type="button"
                      className={`sidebar-nav-btn ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        setActiveTab(item.id);
                        if (onClose) onClose();
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Icon
                          size={16.5}
                          strokeWidth={isActive ? 2.2 : 1.8}
                          className="sidebar-nav-icon"
                          color={isActive ? '#7f0019' : '#6c665d'}
                        />
                        <span>{item.label}</span>
                      </div>

                      {item.badge && (
                        <span style={{
                          background: isActive ? 'var(--muji-crimson)' : '#d9534f',
                          color: '#ffffff',
                          fontSize: '10.5px',
                          fontWeight: 700,
                          padding: '1px 7px',
                          borderRadius: '999px',
                          lineHeight: 1.4
                        }}>
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Muji Tactile Role Footer Card */}
        <div style={{
          padding: '12px 14px',
          borderTop: '1px solid var(--border-light)',
          background: 'rgba(255, 255, 255, 0.48)',
          fontSize: '0.74rem',
          color: 'var(--text-muted)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: 'var(--muji-crimson)',
              flexShrink: 0
            }} />
            <span style={{ color: 'var(--text-main)', fontWeight: 700 }}>
              {currentUser?.role}
            </span>
          </div>
          <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)', marginTop: '3px', paddingLeft: 14 }}>
            {currentUser?.description}
          </div>
        </div>
      </aside>
    </>
  );
}
