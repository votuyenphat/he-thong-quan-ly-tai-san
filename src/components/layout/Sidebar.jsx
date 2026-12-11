// src/components/layout/Sidebar.jsx
import React, { useEffect, useState, useMemo } from 'react';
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
        {/* Brand area */}
        <div style={{
          padding: '18px 20px',
          borderBottom: '1px solid #1e293b',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img 
              src="/logo.png" 
              alt="Logo Trường" 
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                objectFit: 'contain',
                background: '#ffffff',
                padding: '1px',
                boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
                flexShrink: 0
              }} 
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.88rem', fontWeight: '800', letterSpacing: '0.01em', color: '#ffffff', lineHeight: 1.25 }}>
                HỆ THỐNG QUẢN LÝ TÀI SẢN
              </div>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label="Đóng menu"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation List */}
        <nav style={{ flex: 1, padding: '16px 12px', overflowY: 'auto' }}>
          {menuSections.map((section, sIdx) => {
            const visibleItems = section.items.filter(item => item.visible);
            if (visibleItems.length === 0) return null;

            return (
              <div key={sIdx} style={{ marginBottom: '20px' }}>
                <div style={{
                  fontSize: '0.68rem',
                  fontWeight: '700',
                  color: '#64748b',
                  padding: '0 12px 6px',
                  letterSpacing: '0.06em'
                }}>
                  {section.title}
                </div>

                {visibleItems.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`sidebar-nav-btn ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        setActiveTab(item.id);
                        if (onClose) onClose();
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Icon
                          size={17}
                          className="sidebar-nav-icon"
                          color={isActive ? '#ffffff' : '#94a3b8'}
                        />
                        <span>{item.label}</span>
                      </div>

                      {item.badge && (
                        <span style={{
                          background: '#ef4444',
                          color: '#ffffff',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          padding: '1px 6px',
                          borderRadius: '10px'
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

      {/* Role Footer Notice */}
      <div style={{
        padding: '16px 20px',
        borderTop: '1px solid #1e293b',
        background: '#0b1120',
        fontSize: '0.75rem',
        color: '#94a3b8'
      }}>
        <div style={{ color: '#ffffff', fontWeight: '600' }}>
          {currentUser?.role}
        </div>
        <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '2px' }}>
          {currentUser?.description}
        </div>
      </div>
    </aside>
    </>
  );
}
