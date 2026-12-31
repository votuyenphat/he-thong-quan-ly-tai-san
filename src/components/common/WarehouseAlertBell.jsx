// src/components/common/WarehouseAlertBell.jsx
import React, { useState, useMemo } from 'react';
import { Bell, FolderOpen, AlertTriangle, ArrowDownCircle, ArrowRight, X, CheckCircle2 } from 'lucide-react';
import { useWarehouse } from '../../context/WarehouseContext';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_LOW_STOCK_THRESHOLD } from '../../utils/warehouseHelper';

export default function WarehouseAlertBell({ setActiveTab, onPrefillInboundItems }) {
  const { alertItems = [], alertCount = 0 } = useWarehouse();
  const { permissions } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [filterTab, setFilterTab] = useState('ALL'); // 'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK'

  const { lowStockItems, outOfStockItems } = useMemo(() => {
    const low = [];
    const out = [];
    for (const item of alertItems) {
      if (item.alertStatus === 'OUT_OF_STOCK') out.push(item);
      else low.push(item);
    }
    return { lowStockItems: low, outOfStockItems: out };
  }, [alertItems]);

  const visibleItems = useMemo(() => {
    if (filterTab === 'OUT_OF_STOCK') return outOfStockItems;
    if (filterTab === 'LOW_STOCK') return lowStockItems;
    return alertItems;
  }, [alertItems, lowStockItems, outOfStockItems, filterTab]);

  const closeSmoothly = () => {
    if (!isOpen || closing) return;
    setClosing(true);
    setTimeout(() => {
      setIsOpen(false);
      setClosing(false);
    }, 155);
  };

  const toggleMenu = () => {
    if (isOpen) {
      closeSmoothly();
    } else {
      setClosing(false);
      setIsOpen(true);
    }
  };

  const handleOpenOverview = () => {
    closeSmoothly();
    setActiveTab('wh-overview');
  };

  const handleOpenItems = () => {
    closeSmoothly();
    setActiveTab('wh-items');
  };

  const handleQuickRestock = () => {
    if (onPrefillInboundItems && alertItems.length > 0) {
      onPrefillInboundItems(alertItems.map(it => it.id));
    }
    closeSmoothly();
    setActiveTab('wh-inbound');
  };

  const bellStateClass = outOfStockItems.length > 0
    ? 'has-out'
    : lowStockItems.length > 0
      ? 'has-low'
      : '';

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className={`wh-alert-bell-btn ${bellStateClass}`}
        onClick={toggleMenu}
        aria-label="Thư mục cảnh báo vật tư kho"
        aria-expanded={isOpen}
        title={
          alertCount > 0
            ? `Có ${alertCount} vật tư sắp hết (< ${DEFAULT_LOW_STOCK_THRESHOLD}) hoặc hết hàng`
            : 'Cảnh báo kho vật tư: Đang an toàn'
        }
      >
        <Bell
          size={18}
          strokeWidth={2.1}
          className={`wh-bell-icon ${alertCount > 0 && !isOpen ? 'ringing' : ''}`}
        />
        {alertCount > 0 && (
          <span className="wh-bell-badge">
            {alertCount > 99 ? '99+' : alertCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div
            onClick={closeSmoothly}
            style={{ position: 'fixed', inset: 0, zIndex: 190 }}
          />
          <div className={`navbar-dropdown-menu wh-alert-dropdown ${closing ? 'closing' : ''}`}>
            {/* Header */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 10,
              paddingBottom: 10,
              borderBottom: '1px solid var(--border-light)'
            }}>
              <div>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontSize: '0.9rem',
                  fontWeight: 800,
                  color: 'var(--text-main)'
                }}>
                  <FolderOpen size={16} color={alertCount > 0 ? 'var(--muji-crimson)' : 'var(--success)'} />
                  <span>Thư mục Cảnh báo Kho</span>
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Vật tư tồn dưới {DEFAULT_LOW_STOCK_THRESHOLD} hoặc ≤ định mức tối thiểu
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 28, height: 28 }}
                onClick={closeSmoothly}
                aria-label="Đóng thông báo"
              >
                <X size={14} />
              </button>
            </div>

            {/* Filter Tabs */}
            {alertCount > 0 && (
              <div style={{ display: 'flex', gap: 6, marginTop: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setFilterTab('ALL')}
                  style={{
                    border: '1px solid var(--border-light)',
                    borderRadius: '999px',
                    padding: '3px 10px',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    background: filterTab === 'ALL' ? 'var(--muji-crimson)' : 'var(--bg-elevated)',
                    color: filterTab === 'ALL' ? '#ffffff' : 'var(--text-main)'
                  }}
                >
                  Tất cả ({alertCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterTab('LOW_STOCK')}
                  style={{
                    border: '1px solid var(--border-light)',
                    borderRadius: '999px',
                    padding: '3px 10px',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    background: filterTab === 'LOW_STOCK' ? 'var(--warning)' : 'var(--warning-bg)',
                    color: filterTab === 'LOW_STOCK' ? '#ffffff' : 'var(--warning)'
                  }}
                >
                  Sắp hết &lt; {DEFAULT_LOW_STOCK_THRESHOLD} ({lowStockItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterTab('OUT_OF_STOCK')}
                  style={{
                    border: '1px solid var(--border-light)',
                    borderRadius: '999px',
                    padding: '3px 10px',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    background: filterTab === 'OUT_OF_STOCK' ? 'var(--danger)' : 'var(--danger-bg)',
                    color: filterTab === 'OUT_OF_STOCK' ? '#ffffff' : 'var(--danger)'
                  }}
                >
                  Hết hàng ({outOfStockItems.length})
                </button>
              </div>
            )}

            {/* List */}
            {visibleItems.length === 0 ? (
              <div style={{
                padding: '24px 12px',
                textAlign: 'center',
                color: 'var(--success)',
                fontSize: '0.84rem',
                fontWeight: 600,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6
              }}>
                <CheckCircle2 size={24} />
                <span>
                  {alertCount === 0
                    ? `Tất cả vật tư đang ở mức an toàn (≥ ${DEFAULT_LOW_STOCK_THRESHOLD}).`
                    : 'Không có vật tư nào trong mục lọc này.'}
                </span>
              </div>
            ) : (
              <div style={{
                maxHeight: 290,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                paddingRight: 2
              }}>
                {visibleItems.map(item => {
                  const isOut = item.alertStatus === 'OUT_OF_STOCK';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={handleOpenItems}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        border: '1px solid var(--border-light)',
                        borderRadius: 10,
                        padding: '8px 10px',
                        background: isOut ? '#fff7f7' : '#fffcf5',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        fontFamily: 'inherit',
                        transition: 'background-color 140ms ease'
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          color: 'var(--text-main)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}>
                          {item.name}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 1 }}>
                          {item.code} • {item.category}
                        </div>
                      </div>

                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <span className={`badge ${isOut ? 'badge-danger' : 'badge-warning'}`}>
                          <AlertTriangle size={11} />
                          {isOut ? 'Hết hàng' : 'Sắp hết'}
                        </span>
                        <div style={{
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          color: isOut ? 'var(--danger)' : 'var(--warning)',
                          marginTop: 3
                        }}>
                          Còn {Number(item.currentStock) || 0} {item.unit}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Footer Actions */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginTop: 12,
              paddingTop: 10,
              borderTop: '1px solid var(--border-light)'
            }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleOpenOverview}
                style={{ flex: 1, justifyContent: 'center' }}
              >
                Trang Cảnh báo
                <ArrowRight size={13} />
              </button>
              {alertCount > 0 && (permissions?.isSuperAdmin || permissions?.canInboundWarehouse) && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleQuickRestock}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  <ArrowDownCircle size={13} />
                  Nhập bù hàng
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
