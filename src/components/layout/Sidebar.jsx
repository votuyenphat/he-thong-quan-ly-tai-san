// src/components/layout/Sidebar.jsx
import React, { useEffect, useLayoutEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAssets } from '../../context/AssetContext';
import { useWarehouse } from '../../context/WarehouseContext';
import { useWarehouseFire } from '../../context/WarehouseFireContext';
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
  Warehouse,
  Package,
  ArrowDownCircle,
  ArrowUpCircle,
  FileBarChart2,
  Flame,
  ChevronDown,
  ChevronRight,
  X
} from 'lucide-react';
import { isTrashEntryVisibleToUser } from '../../utils/trashHelper';

export default function Sidebar({ activeTab, setActiveTab, mobileOpen, onClose }) {
  const { permissions, currentUser } = useAuth();
  const { transfers = [], recalls = [], liquidations = [], trash = [] } = useAssets();
  const { alertCount = 0 } = useWarehouse();
  const { fireAlertCount = 0 } = useWarehouseFire();
  const [renderBackdrop, setRenderBackdrop] = useState(false);
  const [backdropClosing, setBackdropClosing] = useState(false);

  const navShellRef = useRef(null);
  const itemRefs = useRef({});
  const [glider, setGlider] = useState({ top: 0, height: 0, visible: false });
  const [openSections, setOpenSections] = useState({
    warehouse: false,
    assets: false,
    reports: false
  });

  const toggleSection = (key) => {
    setOpenSections(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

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
  }, [measureGlider, pendingCounts, permissions, openSections, alertCount, fireAlertCount]);

  const isWarehouseOnlyUser = !isSuperAdmin && currentUser?.departmentId === 'KHO';

  const menuSections = [
    {
      key: 'warehouse',
      title: 'QUẢN LÝ KHO',
      icon: Warehouse,
      summaryBadge: (alertCount + fireAlertCount) || null,
      items: [
        { id: 'wh-overview', label: 'Tổng quan & Cảnh báo kho', icon: Warehouse, visible: permissions.canAccessWarehouse, badge: alertCount || null },
        { id: 'wh-items', label: 'Danh mục & Tồn kho', icon: Package, visible: permissions.canAccessWarehouse },
        { id: 'wh-inbound', label: 'Phiếu Nhập kho', icon: ArrowDownCircle, visible: permissions.isSuperAdmin || permissions.canInboundWarehouse },
        { id: 'wh-outbound', label: 'Phiếu Xuất kho', icon: ArrowUpCircle, visible: permissions.isSuperAdmin || permissions.canOutboundWarehouse },
        { id: 'wh-fire', label: 'Phòng cháy chữa cháy (PCCC)', icon: Flame, visible: permissions.canAccessWarehouse, badge: fireAlertCount || null }
      ]
    },
    {
      key: 'assets',
      title: 'QUẢN LÝ TÀI SẢN',
      icon: Boxes,
      summaryBadge: (pendingCounts.transfer + pendingCounts.recall + pendingCounts.liquidation) || null,
      items: [
        { id: 'dashboard', label: 'Bảng điều khiển tổng quan', icon: LayoutDashboard, visible: !isWarehouseOnlyUser },
        { id: 'assets', label: 'Danh mục Tài sản', icon: Boxes, visible: !isWarehouseOnlyUser },
        { id: 'inbound', label: 'Nhập tài sản mới', icon: PlusCircle, visible: !isWarehouseOnlyUser && permissions.canCreateAsset },
        { id: 'c53-form', label: 'Biên bản kiểm kê (C53-HD)', icon: ClipboardCheck, visible: !isWarehouseOnlyUser },
        { id: 'inventory-slips', label: 'Tạo phiếu kiểm kê', icon: Tags, visible: !isWarehouseOnlyUser && (permissions.isSuperAdmin || permissions.canCreateInventorySlip) },
        { id: 'transfer', label: 'Điều chuyển tài sản', icon: ArrowLeftRight, visible: !isWarehouseOnlyUser, badge: pendingCounts.transfer || null },
        { id: 'recall', label: 'Thu hồi tài sản', icon: RotateCcw, visible: !isWarehouseOnlyUser && (permissions.isSuperAdmin || permissions.canProposeRecall), badge: pendingCounts.recall || null },
        { id: 'liquidation', label: 'Thanh lý tài sản', icon: Trash2, visible: !isWarehouseOnlyUser && (permissions.isSuperAdmin || permissions.canProposeLiquidation), badge: pendingCounts.liquidation || null },
        { id: 'departments', label: 'Cây Phòng/Ban', icon: FolderTree, visible: !isWarehouseOnlyUser },
        { id: 'locations', label: 'Vị trí (4 Cấp)', icon: MapPin, visible: !isWarehouseOnlyUser }
      ]
    },
    {
      key: 'reports',
      title: 'BÁO CÁO & HỆ THỐNG',
      icon: FileSpreadsheet,
      summaryBadge: pendingCounts.trash || null,
      items: [
        { id: 'reports', label: 'Báo cáo Tài sản (Excel / PDF)', icon: FileSpreadsheet, visible: !isWarehouseOnlyUser },
        { id: 'wh-reports', label: 'Báo cáo Nhập – Xuất – Tồn', icon: FileBarChart2, visible: permissions.isSuperAdmin || permissions.canReportWarehouse },
        { id: 'users', label: 'Tài khoản & Phân quyền', icon: Users, visible: permissions.isSuperAdmin },
        { id: 'audit', label: 'Nhật ký Hệ thống', icon: History, visible: permissions.isSuperAdmin },
        { id: 'trash', label: 'Thùng rác', icon: ArchiveRestore, visible: !isWarehouseOnlyUser && (permissions.isSuperAdmin || permissions.canDeleteAsset), badge: pendingCounts.trash || null }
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

          {menuSections.map((section) => {
            const visibleItems = section.items.filter(item => item.visible);
            if (visibleItems.length === 0) return null;

            const isExpanded = Boolean(openSections[section.key]);
            const hasActiveChild = visibleItems.some(item => item.id === activeTab);
            const SectionIcon = section.icon;

            return (
              <div key={section.key} style={{ marginBottom: '10px' }}>
                <button
                  type="button"
                  onClick={() => toggleSection(section.key)}
                  aria-expanded={isExpanded}
                  style={{
                    position: 'relative',
                    zIndex: 1,
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: '11px',
                    border: '1px solid',
                    borderColor: isExpanded || hasActiveChild ? 'rgba(127, 0, 25, 0.16)' : 'rgba(29, 27, 24, 0.08)',
                    background: isExpanded
                      ? 'rgba(255, 255, 255, 0.72)'
                      : hasActiveChild
                        ? 'rgba(127, 0, 25, 0.05)'
                        : 'rgba(255, 255, 255, 0.42)',
                    color: isExpanded || hasActiveChild ? 'var(--muji-crimson)' : 'var(--text-main)',
                    fontSize: '0.73rem',
                    fontWeight: 800,
                    letterSpacing: '0.07em',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    transition: 'all 180ms ease'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <SectionIcon
                      size={15}
                      color={isExpanded || hasActiveChild ? '#7f0019' : '#6c665d'}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {section.title}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    {!isExpanded && section.summaryBadge && (
                      <span style={{
                        background: '#d9534f',
                        color: '#ffffff',
                        fontSize: '10.5px',
                        fontWeight: 700,
                        padding: '1px 7px',
                        borderRadius: '999px',
                        lineHeight: 1.4
                      }}>
                        {section.summaryBadge}
                      </span>
                    )}
                    {isExpanded ? (
                      <ChevronDown size={15} color="#7f0019" />
                    ) : (
                      <ChevronRight size={15} color="#8c8579" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div style={{ marginTop: 6, paddingLeft: 4 }}>
                    {visibleItems.map(item => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;

                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            if (el) {
                              itemRefs.current[item.id] = el;
                            } else {
                              delete itemRefs.current[item.id];
                            }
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
                )}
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
