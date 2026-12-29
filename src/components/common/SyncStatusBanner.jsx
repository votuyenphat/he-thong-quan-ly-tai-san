// src/components/common/SyncStatusBanner.jsx
import React, { useState } from 'react';
import { AlertTriangle, CloudOff, RefreshCw, Download, Upload } from 'lucide-react';
import { useAssets } from '../../context/AssetContext';

export default function SyncStatusBanner() {
  const {
    syncStatus,
    syncError,
    hasPendingUnsynced,
    retryPendingSync,
    resolveConflictUseServer,
    resolveConflictForcePush
  } = useAssets();
  const [busyAction, setBusyAction] = useState(null);

  const isConflict = syncStatus === 'conflict';
  const isOfflineUnsynced = hasPendingUnsynced && (syncStatus === 'offline' || syncStatus === 'error');

  if (!isConflict && !isOfflineUnsynced) {
    return null;
  }

  const runAction = async (name, fn) => {
    setBusyAction(name);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  if (isConflict) {
    return (
      <div
        className="no-print"
        role="alert"
        style={{
          margin: '8px 20px 0',
          padding: '12px 16px',
          borderRadius: 10,
          background: '#fffbeb',
          border: '1px solid #f59e0b',
          color: '#78350f',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          boxShadow: '0 2px 8px rgba(245, 158, 11, 0.14)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 320px' }}>
          <AlertTriangle size={20} color="#d97706" style={{ flexShrink: 0 }} />
          <div style={{ fontSize: '0.86rem', lineHeight: 1.45 }}>
            <strong>Phát hiện xung đột đồng bộ:</strong> Có thiết bị/tab khác vừa cập nhật dữ liệu mới hơn trên Cloud. Hệ thống đã chặn ghi đè để bảo vệ dữ liệu. Vui lòng chọn bản cần giữ:
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busyAction !== null}
            onClick={() => runAction('useServer', resolveConflictUseServer)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', padding: '6px 12px' }}
          >
            <Download size={14} />
            {busyAction === 'useServer' ? 'Đang tải...' : 'Tải bản mới từ Cloud'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busyAction !== null}
            onClick={() => runAction('forcePush', resolveConflictForcePush)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.82rem',
              padding: '6px 12px',
              background: '#ffffff',
              borderColor: '#d97706',
              color: '#92400e'
            }}
          >
            <Upload size={14} />
            {busyAction === 'forcePush' ? 'Đang ghi đè...' : 'Giữ bản máy này & Ghi đè Cloud'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="no-print"
      role="alert"
      style={{
        margin: '8px 20px 0',
        padding: '10px 16px',
        borderRadius: 10,
        background: '#fef2f2',
        border: '1px solid #ef4444',
        color: '#7f1d1d',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 300px' }}>
        <CloudOff size={18} color="#dc2626" style={{ flexShrink: 0 }} />
        <div style={{ fontSize: '0.85rem', lineHeight: 1.4 }}>
          <strong>Chưa đồng bộ được lên Cloud</strong> (đã lưu tạm an toàn trên máy, hệ thống đang tự thử lại mỗi 8 giây — vui lòng chưa đóng trang).
          {syncError ? <span style={{ opacity: 0.85 }}> Chi tiết: {syncError}</span> : null}
        </div>
      </div>
      <button
        type="button"
        className="btn btn-primary"
        disabled={busyAction !== null}
        onClick={() => runAction('retry', retryPendingSync)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          fontSize: '0.82rem',
          padding: '6px 12px',
          background: '#dc2626',
          borderColor: '#dc2626'
        }}
      >
        <RefreshCw size={14} />
        {busyAction === 'retry' ? 'Đang đồng bộ...' : 'Đồng bộ lại ngay'}
      </button>
    </div>
  );
}
