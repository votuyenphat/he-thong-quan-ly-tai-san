// src/App.jsx
import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AssetProvider } from './context/AssetContext';
import { WarehouseProvider } from './context/WarehouseContext';
import { WarehouseFireProvider } from './context/WarehouseFireContext';
import { LayoutDashboard, Boxes, Tags, MapPin, Menu } from 'lucide-react';

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[AppErrorBoundary]', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f8fafc',
          padding: 24
        }}>
          <div style={{
            maxWidth: 540,
            width: '100%',
            background: '#ffffff',
            border: '1px solid #fecaca',
            borderRadius: 12,
            padding: 24,
            boxShadow: '0 10px 25px rgba(0,0,0,0.08)'
          }}>
            <h3 style={{ margin: '0 0 8px', color: '#b91c1c', fontSize: '1.1rem', fontWeight: 800 }}>
              Đã xảy ra lỗi hiển thị giao diện
            </h3>
            <p style={{ margin: '0 0 12px', color: '#475569', fontSize: '0.88rem' }}>
              Chi tiết lỗi: <code style={{ color: '#991b1b', background: '#fef2f2', padding: '2px 6px', borderRadius: 4 }}>
                {this.state.error?.message || String(this.state.error)}
              </code>
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              Tải lại trang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Layout
import Navbar from './components/layout/Navbar';
import Sidebar from './components/layout/Sidebar';

// Pages
import LoginScreen from './pages/LoginScreen';
import Dashboard from './pages/Dashboard';
import AssetList from './pages/AssetList';
import AssetInbound from './pages/AssetInbound';
import AssetTransfer from './pages/AssetTransfer';
import AssetRecall from './pages/AssetRecall';
import AssetLiquidation from './pages/AssetLiquidation';
import DepartmentTree from './pages/DepartmentTree';
import LocationTree from './pages/LocationTree';
import ReportsPage from './pages/ReportsPage';
import AuditLogsPage from './pages/AuditLogsPage';
import TrashPage from './pages/TrashPage';
import CategoryConfig from './pages/CategoryConfig';
import UserManagement from './pages/UserManagement';
import InventorySlipGenerator from './pages/InventorySlipGenerator';
import InventoryFormC53Page from './pages/InventoryFormC53Page';
import AssetPublicProfile from './pages/AssetPublicProfile';
import WarehouseOverview from './pages/warehouse/WarehouseOverview';
import WarehouseItemsPage from './pages/warehouse/WarehouseItemsPage';
import WarehouseInboundPage from './pages/warehouse/WarehouseInboundPage';
import WarehouseOutboundPage from './pages/warehouse/WarehouseOutboundPage';
import WarehouseReportsPage from './pages/warehouse/WarehouseReportsPage';
import WarehouseFirePage from './pages/warehouse/WarehouseFirePage';
import ForcePasswordChangeModal from './components/common/ForcePasswordChangeModal';
import ToastContainer from './components/common/ToastContainer';
import SyncStatusBanner from './components/common/SyncStatusBanner';

const VALID_TABS = new Set([
  'dashboard', 'assets', 'inbound', 'inventory-slips', 'c53-form',
  'categories', 'transfer', 'recall', 'liquidation', 'departments', 'locations',
  'reports', 'audit', 'trash', 'users',
  'wh-overview', 'wh-items', 'wh-inbound', 'wh-outbound', 'wh-reports', 'wh-fire'
]);

function MainApplication() {
  const { isLoggedIn, currentUser, permissions } = useAuth();
  const [prefillInboundIds, setPrefillInboundIds] = useState([]);
  const [activeTab, setActiveTabState] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    return tabParam && VALID_TABS.has(tabParam) ? tabParam : 'dashboard';
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const setActiveTab = (nextTab) => {
    if (nextTab === activeTab) {
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
    setActiveTabState(nextTab);
    try {
      const url = new URL(window.location.href);
      if (nextTab === 'dashboard') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', nextTab);
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore URL update errors
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [activeTab]);

  useEffect(() => {
    if (isLoggedIn && !permissions?.isSuperAdmin && currentUser?.departmentId === 'KHO') {
      if (!String(activeTab || '').startsWith('wh-')) {
        setActiveTabState('wh-overview');
      }
    }
  }, [isLoggedIn, permissions, currentUser, activeTab]);

  if (!isLoggedIn || !currentUser) {
    return <LoginScreen />;
  }

  const renderActivePage = () => {
    switch (activeTab) {
      case 'dashboard':
        return <Dashboard setActiveTab={setActiveTab} />;
      case 'assets':
        return <AssetList setActiveTab={setActiveTab} />;
      case 'inbound':
        return <AssetInbound setActiveTab={setActiveTab} />;
      case 'c53-form':
        return <InventoryFormC53Page setActiveTab={setActiveTab} />;
      case 'inventory-slips':
        return <InventorySlipGenerator />;
      case 'categories':
        return <CategoryConfig />;
      case 'transfer':
        return <AssetTransfer />;
      case 'recall':
        return <AssetRecall />;
      case 'liquidation':
        return <AssetLiquidation />;
      case 'departments':
        return <DepartmentTree setActiveTab={setActiveTab} />;
      case 'locations':
        return <LocationTree />;
      case 'reports':
        return <ReportsPage />;
      case 'audit':
        return <AuditLogsPage />;
      case 'trash':
        return <TrashPage setActiveTab={setActiveTab} />;
      case 'users':
        return <UserManagement />;
      case 'wh-overview':
        return permissions?.canAccessWarehouse ? (
          <WarehouseOverview
            setActiveTab={setActiveTab}
            onPrefillInboundItems={setPrefillInboundIds}
          />
        ) : <Dashboard setActiveTab={setActiveTab} />;
      case 'wh-items':
        return permissions?.canAccessWarehouse ? <WarehouseItemsPage /> : <Dashboard setActiveTab={setActiveTab} />;
      case 'wh-inbound':
        return (permissions?.isSuperAdmin || permissions?.canInboundWarehouse) ? (
          <WarehouseInboundPage
            prefillItemIds={prefillInboundIds}
            onClearPrefill={() => setPrefillInboundIds([])}
          />
        ) : <Dashboard setActiveTab={setActiveTab} />;
      case 'wh-outbound':
        return (permissions?.isSuperAdmin || permissions?.canOutboundWarehouse) ? (
          <WarehouseOutboundPage />
        ) : <Dashboard setActiveTab={setActiveTab} />;
      case 'wh-reports':
        return (permissions?.isSuperAdmin || permissions?.canReportWarehouse) ? (
          <WarehouseReportsPage />
        ) : <Dashboard setActiveTab={setActiveTab} />;
      case 'wh-fire':
        return permissions?.canAccessWarehouse ? (
          <WarehouseFirePage />
        ) : <Dashboard setActiveTab={setActiveTab} />;
      default:
        return <Dashboard setActiveTab={setActiveTab} />;
    }
  };

  return (
    <div className="app-container">
      <Sidebar 
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
      />
      <div className="main-content">
        <Navbar 
          activeTab={activeTab} 
          setActiveTab={setActiveTab}
          onOpenMobileMenu={() => setMobileOpen(true)}
          onPrefillInboundItems={setPrefillInboundIds}
        />
        <SyncStatusBanner />
        <div key={activeTab} className="page-transition-stage">
          {renderActivePage()}
        </div>
        <ForcePasswordChangeModal />
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav no-print">
        <button
          type="button"
          className={`mobile-nav-item ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('dashboard');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <LayoutDashboard size={19} />
          <span>Tổng quan</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeTab === 'assets' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('assets');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <Boxes size={19} />
          <span>Tài sản</span>
        </button>

        {(permissions?.isSuperAdmin || permissions?.canCreateInventorySlip) && (
          <button
            type="button"
            className={`mobile-nav-item ${activeTab === 'inventory-slips' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('inventory-slips');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <Tags size={19} />
            <span>Phiếu KK</span>
          </button>
        )}

        <button
          type="button"
          className={`mobile-nav-item ${activeTab === 'locations' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('locations');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <MapPin size={19} />
          <span>Vị trí</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${
            !['dashboard', 'assets', 'inventory-slips', 'locations'].includes(activeTab) ? 'active' : ''
          }`}
          onClick={() => setMobileOpen(true)}
        >
          <Menu size={19} />
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
}

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const qrCardQuery = params.get('card') || params.get('asset');

  // Khi quét Mã QR: chỉ hiển thị độc lập 1 hình ảnh thông tin tài sản duy nhất, hoàn toàn không mở vào Phần mềm
  if (qrCardQuery) {
    return <AssetPublicProfile assetQuery={qrCardQuery} />;
  }

  return (
    <AppErrorBoundary>
      <AuthProvider>
        <AssetProvider>
          <WarehouseProvider>
            <WarehouseFireProvider>
              <MainApplication />
              <ToastContainer />
            </WarehouseFireProvider>
          </WarehouseProvider>
        </AssetProvider>
      </AuthProvider>
    </AppErrorBoundary>
  );
}
