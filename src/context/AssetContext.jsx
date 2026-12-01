// src/context/AssetContext.jsx
import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  INITIAL_ASSETS,
  INITIAL_DEPARTMENTS,
  INITIAL_LOCATIONS,
  INITIAL_TRANSFERS,
  INITIAL_RECALLS,
  INITIAL_LIQUIDATIONS,
  INITIAL_INVENTORY_SESSIONS,
  INITIAL_AUDIT_LOGS
} from '../data/mockData';
import { useAuth } from './AuthContext';
import {
  cleanText,
  removeVietnameseDiacritics,
  canonicalStatus,
  canonicalCondition,
  sanitizeAsset,
  sanitizeAssetList,
  deduplicateAndMergeLocationTree
} from '../utils/normalize';
import {
  buildEffectiveLocationTree,
  replaceLocationPathPrefix,
  isAssetAtLocation
} from '../utils/locationTreeHelper';
import {
  fetchServerVersion,
  fetchServerData,
  pushServerData,
  exportBackupToFile,
  readBackupFromFile
} from '../services/syncService';
import {
  isSupabaseEnabled,
  fetchDataFromSupabase,
  pushDataToSupabase,
  subscribeToSupabaseRealtime
} from '../services/supabaseSync';
import { showToast } from '../utils/toastBus';

const AssetContext = createContext();

const DATA_VERSION = 'v4-training-ready'; // Bump this to reset all stored data

export function AssetProvider({ children }) {
  const { currentUser, isSuperAdmin } = useAuth();
  const [highlightedAssetIds, setHighlightedAssetIds] = useState([]);
  const highlightTimerRef = useRef(null);

  const flashAssetHighlight = useCallback((ids = []) => {
    const validIds = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
    if (validIds.length === 0) return;
    setHighlightedAssetIds(validIds);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedAssetIds([]);
    }, 2400);
  }, []);

  // One-time migration: clear old mock data when version changes
  React.useEffect(() => {
    const storedVersion = localStorage.getItem('qlts_data_version');
    if (storedVersion !== DATA_VERSION) {
      // Clear old data keys
      ['qlts_assets','qlts_departments','qlts_locations','qlts_transfers',
       'qlts_recalls','qlts_liquidations','qlts_inventory_sessions','qlts_audit_logs'].forEach(k => localStorage.removeItem(k));
      localStorage.setItem('qlts_data_version', DATA_VERSION);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load from localStorage or defaults
  const [assets, setAssets] = useState(() => {
    const s = localStorage.getItem('qlts_assets');
    const raw = s ? JSON.parse(s) : INITIAL_ASSETS;
    return sanitizeAssetList(raw);
  });


  const [departments, setDepartments] = useState(() => {
    const s = localStorage.getItem('qlts_departments');
    return s ? JSON.parse(s) : INITIAL_DEPARTMENTS;
  });

  const [locations, setLocations] = useState(() => {
    const s = localStorage.getItem('qlts_locations');
    const parsed = s ? JSON.parse(s) : INITIAL_LOCATIONS;
    return deduplicateAndMergeLocationTree(parsed);
  });

  const [transfers, setTransfers] = useState(() => {
    const s = localStorage.getItem('qlts_transfers');
    return s ? JSON.parse(s) : INITIAL_TRANSFERS;
  });

  const [recalls, setRecalls] = useState(() => {
    const s = localStorage.getItem('qlts_recalls');
    return s ? JSON.parse(s) : INITIAL_RECALLS;
  });

  const [liquidations, setLiquidations] = useState(() => {
    const s = localStorage.getItem('qlts_liquidations');
    return s ? JSON.parse(s) : INITIAL_LIQUIDATIONS;
  });

  const [inventorySessions, setInventorySessions] = useState(() => {
    const s = localStorage.getItem('qlts_inventory_sessions');
    return s ? JSON.parse(s) : INITIAL_INVENTORY_SESSIONS;
  });

  const [auditLogs, setAuditLogs] = useState(() => {
    const s = localStorage.getItem('qlts_audit_logs');
    return s ? JSON.parse(s) : INITIAL_AUDIT_LOGS;
  });

  // --- Custom select options (Loại tài sản, Tình trạng, Trạng thái) ---
  const DEFAULT_ASSET_TYPES = [
    'Thiết bị CNTT', 'Thiết bị Thí nghiệm', 'Thiết bị Xưởng',
    'Thiết bị Giảng dạy', 'Thiết bị Văn phòng', 'Bàn ghế & Nội thất',
    'Phương tiện vận tải', 'Khác'
  ];
  const DEFAULT_CONDITIONS = ['Tốt', 'Khá', 'Hỏng nhẹ', 'Hỏng nặng', 'Không sử dụng được'];
  const DEFAULT_STATUSES = [
    'Đang sử dụng', 'Trong kho',
    'Điều chuyển', 'Chờ thanh lý', 'Đã thanh lý', 'Đã thu hồi', 'Mất'
  ];

  const [assetTypeOptions, setAssetTypeOptions] = useState(() => {
    const s = localStorage.getItem('qlts_asset_types');
    const raw = s ? JSON.parse(s) : DEFAULT_ASSET_TYPES;
    return Array.from(new Set((raw || []).map(cleanText).filter(Boolean)));
  });
  const [conditionOptions, setConditionOptions] = useState(() => {
    const s = localStorage.getItem('qlts_conditions');
    const raw = s ? JSON.parse(s) : DEFAULT_CONDITIONS;
    return Array.from(new Set((raw || []).map(canonicalCondition).filter(Boolean)));
  });
  const [statusOptions, setStatusOptions] = useState(() => {
    const s = localStorage.getItem('qlts_statuses');
    const raw = s ? JSON.parse(s) : DEFAULT_STATUSES;
    return Array.from(new Set((raw || []).map(canonicalStatus).filter(Boolean)));
  });

  // Tự động kiểm tra và chuẩn hóa (auto-heal) toàn bộ dữ liệu tài sản (bao gồm điền Năm xuất kho = Năm nhập kho nếu trống)
  useEffect(() => {
    let hasDirtyData = false;
    const healed = assets.map(a => {
      const clean = sanitizeAsset(a);
      if (
        clean.exportYear !== a.exportYear ||
        clean.importYear !== a.importYear ||
        clean.status !== a.status ||
        clean.condition !== a.condition ||
        clean.departmentName !== a.departmentName ||
        clean.type !== a.type ||
        clean.name !== a.name
      ) {
        hasDirtyData = true;
        return clean;
      }
      return a;
    });

    if (hasDirtyData) {
      setAssets(healed);
      localStorage.setItem('qlts_assets', JSON.stringify(healed));
    }
  }, [assets]);

  useEffect(() => {
    // Auto-heal duplicate locations in localStorage
    if (Array.isArray(locations) && locations.length > 0) {
      const deduplicated = deduplicateAndMergeLocationTree(locations);
      if (JSON.stringify(deduplicated) !== JSON.stringify(locations)) {
        setLocations(deduplicated);
        localStorage.setItem('qlts_locations', JSON.stringify(deduplicated));
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync back to localStorage
  useEffect(() => { localStorage.setItem('qlts_assets', JSON.stringify(assets)); }, [assets]);
  useEffect(() => { localStorage.setItem('qlts_departments', JSON.stringify(departments)); }, [departments]);
  useEffect(() => { localStorage.setItem('qlts_locations', JSON.stringify(deduplicateAndMergeLocationTree(locations))); }, [locations]);
  useEffect(() => { localStorage.setItem('qlts_transfers', JSON.stringify(transfers)); }, [transfers]);
  useEffect(() => { localStorage.setItem('qlts_recalls', JSON.stringify(recalls)); }, [recalls]);
  useEffect(() => { localStorage.setItem('qlts_liquidations', JSON.stringify(liquidations)); }, [liquidations]);
  useEffect(() => { localStorage.setItem('qlts_inventory_sessions', JSON.stringify(inventorySessions)); }, [inventorySessions]);
  useEffect(() => { localStorage.setItem('qlts_audit_logs', JSON.stringify(auditLogs)); }, [auditLogs]);
  useEffect(() => { localStorage.setItem('qlts_asset_types', JSON.stringify(assetTypeOptions)); }, [assetTypeOptions]);
  useEffect(() => { localStorage.setItem('qlts_conditions', JSON.stringify(conditionOptions)); }, [conditionOptions]);
  useEffect(() => { localStorage.setItem('qlts_statuses', JSON.stringify(statusOptions)); }, [statusOptions]);

  // ========================================================
  // HỆ THỐNG ĐỒNG BỘ DỮ LIỆU ĐA THIẾT BỊ (SUPABASE CLOUD & LOCAL SYNC)
  // ========================================================
  const [syncStatus, setSyncStatus] = useState('syncing'); // 'synced' | 'syncing' | 'offline' | 'error'
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [syncError, setSyncError] = useState(null);
  const [syncEngine, setSyncEngine] = useState(() => isSupabaseEnabled() ? 'supabase' : 'local');
  const [engineReloadKey, setEngineReloadKey] = useState(0);

  const isIncomingSyncRef = useRef(false);
  const isInitializedRef = useRef(false);
  const lastSyncTimeRef = useRef(Number(localStorage.getItem('qlts_last_updated') || 0));
  const hasPendingLocalChangesRef = useRef(localStorage.getItem('qlts_pending_push') === '1');

  // Kích hoạt nạp lại engine đồng bộ khi người dùng đổi cấu hình
  const reconnectSyncEngine = useCallback(() => {
    const isSupa = isSupabaseEnabled();
    setSyncEngine(isSupa ? 'supabase' : 'local');
    isInitializedRef.current = false;
    setEngineReloadKey(k => k + 1);
  }, []);

  // Áp dụng dữ liệu từ máy chủ trung tâm / Supabase vào React state
  const applyServerData = useCallback((serverData) => {
    if (!serverData) return;
    isIncomingSyncRef.current = true;
    hasPendingLocalChangesRef.current = false;
    localStorage.setItem('qlts_pending_push', '0');

    if (Array.isArray(serverData.assets)) {
      setAssets(sanitizeAssetList(serverData.assets));
    }
    if (Array.isArray(serverData.departments)) {
      setDepartments(serverData.departments);
    }
    if (Array.isArray(serverData.locations)) {
      setLocations(deduplicateAndMergeLocationTree(serverData.locations));
    }
    if (Array.isArray(serverData.transfers)) {
      setTransfers(serverData.transfers);
    }
    if (Array.isArray(serverData.recalls)) {
      setRecalls(serverData.recalls);
    }
    if (Array.isArray(serverData.liquidations)) {
      setLiquidations(serverData.liquidations);
    }
    if (Array.isArray(serverData.inventorySessions)) {
      setInventorySessions(serverData.inventorySessions);
    }
    if (Array.isArray(serverData.auditLogs)) {
      setAuditLogs(serverData.auditLogs);
    }
    if (Array.isArray(serverData.assetTypeOptions) && serverData.assetTypeOptions.length > 0) {
      setAssetTypeOptions(Array.from(new Set(serverData.assetTypeOptions.map(cleanText).filter(Boolean))));
    }
    if (Array.isArray(serverData.conditionOptions) && serverData.conditionOptions.length > 0) {
      setConditionOptions(Array.from(new Set(serverData.conditionOptions.map(canonicalCondition).filter(Boolean))));
    }
    if (Array.isArray(serverData.statusOptions) && serverData.statusOptions.length > 0) {
      setStatusOptions(Array.from(new Set(serverData.statusOptions.map(canonicalStatus).filter(Boolean))));
    }
    const t = serverData.lastUpdated || Date.now();
    lastSyncTimeRef.current = t;
    localStorage.setItem('qlts_last_updated', String(t));
    setLastSyncTime(t);
    setSyncStatus('synced');
    setSyncError(null);

    // Giải phóng cờ isIncomingSyncRef ngay sau chu kỳ render hiện tại để không bao giờ chặn thao tác lưu kế tiếp của người dùng
    setTimeout(() => {
      isIncomingSyncRef.current = false;
    }, 0);
  }, []);

  // 1. Khởi tạo ban đầu: Kết nối Supabase Cloud hoặc Server LAN và đồng bộ 2 chiều
  useEffect(() => {
    let mounted = true;

    async function initSync() {
      setSyncStatus('syncing');
      try {
        let serverData = null;

        if (syncEngine === 'supabase') {
          serverData = await fetchDataFromSupabase();
        } else {
          serverData = await fetchServerData();
        }

        if (!mounted) return;

        const serverHasData = serverData && (
          (serverData.assets && serverData.assets.length > 0) ||
          (serverData.departments && serverData.departments.length > 0) ||
          (serverData.lastUpdated && serverData.lastUpdated > 0)
        );

        // Kiểm tra xem trình duyệt hiện tại đã có dữ liệu hoặc thay đổi cục bộ chưa kịp đẩy lên máy chủ không
        const localSavedAssets = localStorage.getItem('qlts_assets');
        const localAssetsCount = localSavedAssets ? JSON.parse(localSavedAssets).length : 0;
        const localSavedDepts = localStorage.getItem('qlts_departments');
        const localDeptsCount = localSavedDepts ? JSON.parse(localSavedDepts).length : 0;
        const localPendingPush = localStorage.getItem('qlts_pending_push') === '1';
        const localLastTs = Number(localStorage.getItem('qlts_last_updated') || 0);
        const serverLastTs = Number(serverData?.lastUpdated || 0);

        if (localPendingPush && localLastTs > serverLastTs && (localAssetsCount > 0 || localDeptsCount > 0)) {
          // Trình duyệt có thay đổi mới hơn vừa lưu trước khi tải lại trang -> Đẩy bản mới nhất lên Cloud/Server
          const pushTs = Date.now();
          lastSyncTimeRef.current = pushTs;
          const payload = {
            assets,
            departments,
            locations,
            transfers,
            recalls,
            liquidations,
            inventorySessions,
            auditLogs,
            assetTypeOptions,
            conditionOptions,
            statusOptions,
            lastUpdated: pushTs
          };

          if (syncEngine === 'supabase') {
            await pushDataToSupabase(payload);
          } else {
            await pushServerData(payload);
          }
          hasPendingLocalChangesRef.current = false;
          localStorage.setItem('qlts_pending_push', '0');
          localStorage.setItem('qlts_last_updated', String(pushTs));
          setLastSyncTime(pushTs);
          setSyncStatus('synced');
        } else if (serverHasData) {
          // Máy chủ/Cloud đã có dữ liệu -> nạp dữ liệu vào thiết bị này
          const rawServerAssets = Array.isArray(serverData.assets) ? serverData.assets : [];
          const healedServerAssets = sanitizeAssetList(rawServerAssets);
          const needsServerBackfill = rawServerAssets.some(
            (a, idx) => healedServerAssets[idx]?.exportYear !== a?.exportYear
          );

          applyServerData({
            ...serverData,
            assets: healedServerAssets
          });

          // Nếu CSDL trên Cloud/Server còn tài sản để trống Năm xuất kho -> cập nhật đồng bộ ngay lên Cloud/Server
          if (needsServerBackfill) {
            const pushTs = Date.now();
            lastSyncTimeRef.current = pushTs;
            const healedPayload = {
              ...serverData,
              assets: healedServerAssets,
              locations: Array.isArray(serverData.locations)
                ? deduplicateAndMergeLocationTree(serverData.locations)
                : locations,
              lastUpdated: pushTs
            };
            if (syncEngine === 'supabase') {
              await pushDataToSupabase(healedPayload);
            } else {
              await pushServerData(healedPayload);
            }
            localStorage.setItem('qlts_last_updated', String(pushTs));
            setLastSyncTime(pushTs);
          }
        } else if (localAssetsCount > 0 || localDeptsCount > 0) {
          // Máy chủ trống nhưng máy này đã có dữ liệu sẵn -> tự động đẩy lên làm dữ liệu gốc
          const pushTs = Date.now();
          lastSyncTimeRef.current = pushTs;
          const payload = {
            assets,
            departments,
            locations,
            transfers,
            recalls,
            liquidations,
            inventorySessions,
            auditLogs,
            assetTypeOptions,
            conditionOptions,
            statusOptions,
            lastUpdated: pushTs
          };

          if (syncEngine === 'supabase') {
            await pushDataToSupabase(payload);
          } else {
            await pushServerData(payload);
          }
          hasPendingLocalChangesRef.current = false;
          localStorage.setItem('qlts_pending_push', '0');
          localStorage.setItem('qlts_last_updated', String(pushTs));
          setLastSyncTime(pushTs);
          setSyncStatus('synced');
        } else {
          const nowTs = Date.now();
          lastSyncTimeRef.current = nowTs;
          setSyncStatus('synced');
          setLastSyncTime(nowTs);
        }
      } catch (err) {
        console.warn(`[Sync][${syncEngine}] Lỗi kết nối khởi tạo:`, err.message);
        if (mounted) {
          setSyncStatus('offline');
          setSyncError(err.message);
        }
      } finally {
        if (mounted) {
          isInitializedRef.current = true;
        }
      }
    }

    initSync();

    return () => {
      mounted = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyServerData, syncEngine, engineReloadKey]);

  // 2. Tự động đẩy thay đổi lên máy chủ / Supabase khi người dùng thao tác (Debounce 300ms)
  useEffect(() => {
    if (!isInitializedRef.current) return;
    if (isIncomingSyncRef.current) {
      isIncomingSyncRef.current = false;
      return;
    }

    const changeTs = Date.now();
    hasPendingLocalChangesRef.current = true;
    lastSyncTimeRef.current = changeTs;
    localStorage.setItem('qlts_pending_push', '1');
    localStorage.setItem('qlts_last_updated', String(changeTs));

    const timer = setTimeout(async () => {
      try {
        setSyncStatus('syncing');
        const pushTs = Date.now();
        lastSyncTimeRef.current = pushTs;
        localStorage.setItem('qlts_last_updated', String(pushTs));

        const payload = {
          assets,
          departments,
          locations,
          transfers,
          recalls,
          liquidations,
          inventorySessions,
          auditLogs,
          assetTypeOptions,
          conditionOptions,
          statusOptions,
          lastUpdated: pushTs
        };

        if (syncEngine === 'supabase') {
          const res = await pushDataToSupabase(payload);
          if (res && res.status === 'ok') {
            const finalTs = res.lastUpdated || pushTs;
            lastSyncTimeRef.current = finalTs;
            hasPendingLocalChangesRef.current = false;
            localStorage.setItem('qlts_pending_push', '0');
            localStorage.setItem('qlts_last_updated', String(finalTs));
            setLastSyncTime(finalTs);
            setSyncStatus('synced');
            setSyncError(null);
          }
        } else {
          const res = await pushServerData(payload);
          if (res && res.status === 'ok') {
            const finalTs = res.lastUpdated || pushTs;
            lastSyncTimeRef.current = finalTs;
            hasPendingLocalChangesRef.current = false;
            localStorage.setItem('qlts_pending_push', '0');
            localStorage.setItem('qlts_last_updated', String(finalTs));
            setLastSyncTime(finalTs);
            setSyncStatus('synced');
            setSyncError(null);
          }
        }
      } catch (err) {
        setSyncStatus('offline');
        setSyncError(err.message);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [
    assets,
    departments,
    locations,
    transfers,
    recalls,
    liquidations,
    inventorySessions,
    auditLogs,
    assetTypeOptions,
    conditionOptions,
    statusOptions,
    syncEngine
  ]);

  // 3. Cơ chế đồng bộ nhận dữ liệu từ các thiết bị khác:
  // - Nếu là Supabase: Kích hoạt WebSocket Realtime (Độ trễ < 200ms)
  // - Nếu là Server LAN/Local: Dùng Polling kiểm tra phiên bản định kỳ mỗi 2.5s
  useEffect(() => {
    let active = true;

    if (syncEngine === 'supabase') {
      const unsubscribe = subscribeToSupabaseRealtime(
        (remoteData) => {
          if (!active || !isInitializedRef.current || hasPendingLocalChangesRef.current) return;
          if (remoteData && remoteData.lastUpdated && remoteData.lastUpdated > (lastSyncTimeRef.current || 0)) {
            applyServerData(remoteData);
          }
        },
        (channelStatus) => {
          if (!active) return;
          if (channelStatus === 'SUBSCRIBED') {
            setSyncStatus('synced');
            setSyncError(null);
          } else if (channelStatus === 'CHANNEL_ERROR' || channelStatus === 'TIMED_OUT') {
            setSyncStatus('offline');
          }
        }
      );

      // Đồng bộ lại khi quay lại tab / mở khóa màn hình điện thoại
      const handleVisibilityChange = async () => {
        if (document.visibilityState === 'visible' && isInitializedRef.current && !hasPendingLocalChangesRef.current) {
          try {
            const fresh = await fetchDataFromSupabase();
            if (
              active &&
              !hasPendingLocalChangesRef.current &&
              fresh &&
              fresh.lastUpdated &&
              fresh.lastUpdated > (lastSyncTimeRef.current || 0)
            ) {
              applyServerData(fresh);
            }
          } catch (e) {
            // silent catch on focus
          }
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('focus', handleVisibilityChange);

      return () => {
        active = false;
        unsubscribe();
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('focus', handleVisibilityChange);
      };
    }

    // Chế độ Server LAN: Polling mỗi 2.5s
    async function checkServerUpdates() {
      if (!isInitializedRef.current || hasPendingLocalChangesRef.current) return;
      try {
        const ver = await fetchServerVersion();
        if (!active || hasPendingLocalChangesRef.current) return;

        if (ver && ver.lastUpdated && ver.lastUpdated > (lastSyncTimeRef.current || 0)) {
          setSyncStatus('syncing');
          const fullData = await fetchServerData();
          if (active && !hasPendingLocalChangesRef.current && fullData) {
            applyServerData(fullData);
          }
        } else if (syncStatus === 'offline') {
          setSyncStatus('synced');
          setSyncError(null);
        }
      } catch (err) {
        if (active && syncStatus !== 'offline') {
          setSyncStatus('offline');
        }
      }
    }

    const intervalId = setInterval(checkServerUpdates, 2500);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkServerUpdates();
      }
    };
    const handleFocus = () => {
      checkServerUpdates();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);

    return () => {
      active = false;
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [syncEngine, applyServerData, syncStatus]);

  // Cưỡng bức làm mới dữ liệu từ máy chủ / Supabase
  const syncNow = async () => {
    setSyncStatus('syncing');
    try {
      let data = null;
      if (syncEngine === 'supabase') {
        data = await fetchDataFromSupabase();
      } else {
        data = await fetchServerData();
      }
      if (data) {
        applyServerData(data);
      }
      return { success: true };
    } catch (err) {
      setSyncStatus('offline');
      setSyncError(err.message);
      return { success: false, error: err.message };
    }
  };

  // Cưỡng chế đẩy toàn bộ dữ liệu máy này lên máy chủ / Supabase
  const forcePushToServer = async () => {
    setSyncStatus('syncing');
    try {
      const pushTs = Date.now();
      lastSyncTimeRef.current = pushTs;
      const payload = {
        assets,
        departments,
        locations,
        transfers,
        recalls,
        liquidations,
        inventorySessions,
        auditLogs,
        assetTypeOptions,
        conditionOptions,
        statusOptions,
        lastUpdated: pushTs
      };

      if (syncEngine === 'supabase') {
        const res = await pushDataToSupabase(payload);
        const finalTs = res.lastUpdated || pushTs;
        lastSyncTimeRef.current = finalTs;
        setLastSyncTime(finalTs);
      } else {
        const res = await pushServerData(payload);
        const finalTs = res.lastUpdated || pushTs;
        lastSyncTimeRef.current = finalTs;
        setLastSyncTime(finalTs);
      }

      hasPendingLocalChangesRef.current = false;
      localStorage.setItem('qlts_pending_push', '0');
      localStorage.setItem('qlts_last_updated', String(lastSyncTimeRef.current));
      setSyncStatus('synced');
      setSyncError(null);
      return { success: true };
    } catch (err) {
      setSyncStatus('offline');
      setSyncError(err.message);
      return { success: false, error: err.message };
    }
  };

  // Xuất file backup JSON
  const exportBackup = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      assets,
      departments,
      locations,
      transfers,
      recalls,
      liquidations,
      inventorySessions,
      auditLogs,
      assetTypeOptions,
      conditionOptions,
      statusOptions,
      lastUpdated: Date.now()
    };
    exportBackupToFile(payload);
  };

  // Nhập file backup JSON
  const importBackup = async (file) => {
    try {
      const data = await readBackupFromFile(file);
      applyServerData(data);
      await forcePushToServer();
      addAuditLog('Khôi phục dữ liệu', file.name, 'Nhập dữ liệu thành công từ tệp sao lưu JSON');
      return { success: true, count: (data.assets || []).length };
    } catch (err) {
      return { success: false, error: err.message };
    }
  };



  // Helper functions to manage dynamic options
  const addAssetType = (name) => {
    const trimmed = name.trim();
    if (!trimmed || assetTypeOptions.includes(trimmed)) return;
    setAssetTypeOptions(prev => [...prev, trimmed]);
    addAuditLog('Cập nhật danh mục', trimmed, 'Thêm loại tài sản mới');
  };

  const deleteAssetType = (name) => {
    setAssetTypeOptions(prev => prev.filter(t => t !== name));
    addAuditLog('Cập nhật danh mục', name, 'Xóa loại tài sản');
  };

  const updateAssetType = (oldName, newName) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    setAssetTypeOptions(prev => prev.map(t => t === oldName ? trimmed : t));
    // Cập nhật cả các tài sản đang mang giá trị này
    setAssets(prev => prev.map(a => a.type === oldName ? { ...a, type: trimmed } : a));
    addAuditLog('Cập nhật danh mục', `${oldName} -> ${trimmed}`, 'Đổi tên loại tài sản');
  };

  const addCondition = (name) => {
    const trimmed = name.trim();
    if (!trimmed || conditionOptions.includes(trimmed)) return;
    setConditionOptions(prev => [...prev, trimmed]);
    addAuditLog('Cập nhật danh mục', trimmed, 'Thêm tình trạng mới');
  };

  const deleteCondition = (name) => {
    setConditionOptions(prev => prev.filter(c => c !== name));
    addAuditLog('Cập nhật danh mục', name, 'Xóa tình trạng');
  };

  const updateCondition = (oldName, newName) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    setConditionOptions(prev => prev.map(c => c === oldName ? trimmed : c));
    setAssets(prev => prev.map(a => a.condition === oldName ? { ...a, condition: trimmed } : a));
    addAuditLog('Cập nhật danh mục', `${oldName} -> ${trimmed}`, 'Đổi tên tình trạng');
  };

  const addStatus = (name) => {
    const trimmed = name.trim();
    if (!trimmed || statusOptions.includes(trimmed)) return;
    setStatusOptions(prev => [...prev, trimmed]);
    addAuditLog('Cập nhật danh mục', trimmed, 'Thêm trạng thái mới');
  };

  const deleteStatus = (name) => {
    setStatusOptions(prev => prev.filter(s => s !== name));
    addAuditLog('Cập nhật danh mục', name, 'Xóa trạng thái');
  };

  const updateStatus = (oldName, newName) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    setStatusOptions(prev => prev.map(s => s === oldName ? trimmed : s));
    setAssets(prev => prev.map(a => a.status === oldName ? { ...a, status: trimmed } : a));
    addAuditLog('Cập nhật danh mục', `${oldName} -> ${trimmed}`, 'Đổi tên trạng thái');
  };

  const resetOptionsToDefault = () => {
    setAssetTypeOptions(DEFAULT_ASSET_TYPES);
    setConditionOptions(DEFAULT_CONDITIONS);
    setStatusOptions(DEFAULT_STATUSES);
    addAuditLog('Cập nhật danh mục', 'Khôi phục', 'Khôi phục danh mục phân loại về mặc định');
  };

  // Log action helper (Immutable)
  const addAuditLog = (action, target, detail) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const timeStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    
    const newLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: timeStr,
      user: currentUser ? currentUser.name : 'Hệ thống',
      userEmail: currentUser ? currentUser.email : 'system@truong.edu.vn',
      role: currentUser ? currentUser.role : 'Hệ thống',
      action,
      target,
      detail,
      ip: '192.168.1.' + Math.floor(Math.random() * 200 + 10)
    };

    setAuditLogs(prev => [newLog, ...prev]);
  };

  // Add Asset
  const addAsset = (newAssetData) => {
    const newId = `as-${Date.now()}`;
    const dateStr = new Date().toISOString().slice(0, 10);
    const rawAsset = {
      id: newId,
      ...newAssetData,
      history: [
        {
          id: `h-${Date.now()}`,
          date: dateStr,
          action: 'Nhập tài sản mới',
          actor: currentUser ? currentUser.name : 'Thủ kho',
          detail: 'Nhập mới vào danh mục quản lý hệ thống'
        }
      ],
      documents: newAssetData.documents || []
    };
    const asset = sanitizeAsset(rawAsset);

    setAssets(prev => [asset, ...prev]);
    flashAssetHighlight([asset.id]);
    showToast(`Đã thêm "${asset.name}" (${asset.code})`, 'success', { title: 'Nhập tài sản thành công' });
    addAuditLog('Nhập tài sản mới', `${asset.name} (${asset.code})`, `Nguyên giá: ${asset.cost} đ, Phòng ban: ${asset.departmentName}`);
    return asset;
  };

  // Đồng bộ cây vị trí địa lý 4 cấp từ danh mục tài sản (chỉ dành cho Super Admin)
  const syncLocationsFromAssets = (customAssets = null) => {
    if (!isSuperAdmin) return locations;
    const list = customAssets || assets;
    const LEVEL_TYPES = [
      { type: 'CAMPUS', label: 'Cơ sở' },
      { type: 'AREA', label: 'Khu/Tòa' },
      { type: 'FLOOR', label: 'Tầng' },
      { type: 'ROOM', label: 'Phòng' }
    ];

    const rootNodes = deduplicateAndMergeLocationTree(locations || []);

    list.forEach(asset => {
      if (!asset.locationPath || !asset.locationPath.trim()) return;

      const rawPath = cleanText(asset.locationPath);
      let parts = rawPath.split(/\s*>\s*/).map(p => cleanText(p)).filter(Boolean);
      if (parts.length === 0) {
        parts = rawPath.split(/\s*;\s*/).map(p => cleanText(p)).filter(Boolean);
      }
      if (parts.length === 0) return;

      let currentLevelNodes = rootNodes;
      let currentPath = '';

      parts.forEach((partName, idx) => {
        const cleanPart = cleanText(partName);
        if (!cleanPart) return;
        currentPath = currentPath ? `${currentPath} > ${cleanPart}` : cleanPart;
        const key = cleanPart.toLowerCase();
        let node = currentLevelNodes.find(n => cleanText(n.name).toLowerCase() === key);

        if (!node) {
          const depth = Math.min(idx, 3);
          node = {
            id: `loc-${removeVietnameseDiacritics(currentPath).toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
            name: cleanPart,
            code: cleanPart.slice(0, 10).toUpperCase(),
            type: LEVEL_TYPES[depth]?.type || 'ROOM',
            children: []
          };
          currentLevelNodes.push(node);
        } else {
          if (!Array.isArray(node.children)) node.children = [];
        }

        currentLevelNodes = node.children;
      });
    });

    const finalTree = deduplicateAndMergeLocationTree(rootNodes);
    setLocations(finalTree);
    addAuditLog('Đồng bộ vị trí', 'Cây địa lý', `Đồng bộ cây vị trí địa lý từ danh mục ${list.length} tài sản`);
    return finalTree;
  };

  // Batch import assets from Excel (Tự động nhận diện & tạo Cây Phòng/Ban và Cây Vị Trí)
  const importAssetsBatch = (importedList) => {
    const dateStr = new Date().toISOString().slice(0, 10);
    const cleanedList = sanitizeAssetList(importedList);

    // 1. Tự động nhận diện và tạo phòng ban mới vào Cây Phòng/Ban từ file Excel (Chỉ Super Admin được phép thêm vào cây phòng ban)
    const existingDeptMap = new Map();
    departments.forEach(d => {
      if (d.name) existingDeptMap.set(cleanText(d.name).toLowerCase(), d);
      if (d.id) existingDeptMap.set(cleanText(d.id).toLowerCase(), d);
    });

    const newlyCreatedDepts = [];
    if (isSuperAdmin) {
      cleanedList.forEach((item, idx) => {
        const dName = cleanText(item.departmentName);
        if (!dName) return;
        const lower = dName.toLowerCase();
        if (!existingDeptMap.has(lower)) {
          // Tự sinh mã phòng ban viết tắt (ví dụ: "Khoa Công nghệ Thông tin" -> "CNTT")
          const words = dName.split(/\s+/).filter(w => !['và', '&', 'của', 'ở', 'tại', 'thuộc'].includes(w.toLowerCase()));
          let code = words.map(w => w[0]).join('').toUpperCase();
          if (code.length < 2) code = `PB-${existingDeptMap.size + 1}`;

          const newDept = {
            id: `dept-${Date.now()}-${idx}`,
            code,
            name: dName,
            manager: cleanText(item.responsiblePerson) || 'Trưởng đơn vị',
            phone: '',
            email: '',
            description: 'Tự động tạo từ tệp Excel nhập tài sản',
            createdAt: new Date().toISOString()
          };
          existingDeptMap.set(lower, newDept);
          newlyCreatedDepts.push(newDept);
        }
      });

      if (newlyCreatedDepts.length > 0) {
        setDepartments(prev => [...prev, ...newlyCreatedDepts]);
        addAuditLog('Tự động tạo phòng ban', `Tạo ${newlyCreatedDepts.length} phòng ban`, `Trích xuất từ tệp Excel: ${newlyCreatedDepts.map(d => d.name).join(', ')}`);
      }
    }

    const userAssignedDept = !isSuperAdmin
      ? (existingDeptMap.get(cleanText(currentUser?.departmentId || '').toLowerCase()) ||
         existingDeptMap.get(cleanText(currentUser?.departmentName || '').toLowerCase()))
      : null;

    // 2. Gán departmentId chính xác cho từng tài sản mới
    const newAssets = cleanedList.map((item, idx) => {
      if (!isSuperAdmin) {
        return {
          ...item,
          id: `as-${Date.now()}-${idx}`,
          departmentId: userAssignedDept?.id || currentUser?.departmentId || 'pb-default',
          departmentName: userAssignedDept?.name || currentUser?.departmentName || 'Chưa phân bổ',
          history: [
            {
              id: `h-${Date.now()}-${idx}`,
              date: dateStr,
              action: 'Nhập từ file Excel',
              actor: currentUser ? currentUser.name : 'Thủ kho',
              detail: 'Nhập hàng loạt từ tập tin bảng tính Excel'
            }
          ],
          documents: []
        };
      }

      const dName = cleanText(item.departmentName);
      const matched = dName ? existingDeptMap.get(dName.toLowerCase()) : null;
      return {
        ...item,
        id: `as-${Date.now()}-${idx}`,
        departmentId: matched ? matched.id : (item.departmentId || 'pb-default'),
        departmentName: matched ? matched.name : (item.departmentName || 'Chưa phân bổ'),
        history: [
          {
            id: `h-${Date.now()}-${idx}`,
            date: dateStr,
            action: 'Nhập từ file Excel',
            actor: currentUser ? currentUser.name : 'Thủ kho',
            detail: 'Nhập hàng loạt từ tập tin bảng tính Excel'
          }
        ],
        documents: []
      };
    });

    setAssets(prev => [...newAssets, ...prev]);
    flashAssetHighlight(newAssets.map(a => a.id));
    showToast(`Đã nhập thành công ${newAssets.length} tài sản từ tệp Excel`, 'success', { title: 'Nhập Excel hoàn tất' });

    // 3. Tự động đồng bộ các cấp vị trí từ cột "Vị trí cụ thể" vào Cây Vị Trí (4 cấp) (Chỉ Super Admin)
    if (isSuperAdmin) {
      syncLocationsFromAssets([...newAssets, ...assets]);
    }

    addAuditLog('Nhập Excel', `Nhập ${newAssets.length} tài sản`, `Người thực hiện: ${currentUser?.name}`);
  };

  // Update Asset
  const updateAsset = (id, updatedFields) => {
    setAssets(prev => prev.map(a => {
      if (a.id === id) {
        const historyEntry = {
          id: `h-${Date.now()}`,
          date: new Date().toISOString().slice(0, 10),
          action: 'Cập nhật thông tin',
          actor: currentUser ? currentUser.name : 'Người dùng',
          detail: 'Chỉnh sửa thông số tài sản'
        };
        const updated = sanitizeAsset({
          ...a,
          ...updatedFields,
          history: [historyEntry, ...(a.history || [])]
        });
        return updated;
      }
      return a;
    }));
    flashAssetHighlight([id]);
    showToast('Đã lưu thông tin cập nhật tài sản', 'success', { title: 'Cập nhật thành công' });
    addAuditLog('Cập nhật tài sản', `ID: ${id}`, `Người thực hiện: ${currentUser?.name}`);
  };


  // Delete Asset
  const deleteAsset = (id) => {
    const asset = assets.find(a => a.id === id);
    if (!asset) return;
    setAssets(prev => prev.filter(a => a.id !== id));
    showToast(`Đã xóa "${asset.name}" (${asset.code}) khỏi danh mục`, 'info', { title: 'Đã xóa tài sản' });
    addAuditLog('Xóa tài sản', `${asset.name} (${asset.code})`, `Người thực hiện: ${currentUser?.name}`);
  };

  // Delete Batch of Assets (Xóa hàng loạt tài sản)
  const deleteAssetsBatch = (assetIds, logReason = '') => {
    if (!assetIds || assetIds.length === 0) return;
    const idSet = new Set(assetIds);
    setAssets(prev => prev.filter(a => !idSet.has(a.id)));
    showToast(`Đã xóa ${assetIds.length} tài sản được chọn`, 'info', { title: 'Xóa hàng loạt' });
    addAuditLog('Xóa hàng loạt tài sản', `${assetIds.length} tài sản`, logReason || `Người thực hiện: ${currentUser?.name || 'Người dùng'}`);
  };

  // Add Document to Asset
  const addAssetDocument = (assetId, doc) => {
    setAssets(prev => prev.map(a => {
      if (a.id === assetId) {
        const newDoc = {
          id: `doc-${Date.now()}`,
          name: doc.name,
          type: doc.type || 'Tài liệu',
          size: doc.size || '1.0 MB',
          date: new Date().toISOString().slice(0, 10)
        };
        return {
          ...a,
          documents: [...(a.documents || []), newDoc],
          history: [
            {
              id: `h-${Date.now()}`,
              date: new Date().toISOString().slice(0, 10),
              action: 'Đính kèm hồ sơ tài liệu',
              actor: currentUser ? currentUser.name : 'Người dùng',
              detail: `Thêm tệp: ${doc.name}`
            },
            ...(a.history || [])
          ]
        };
      }
      return a;
    }));
    addAuditLog('Đính kèm tài liệu', `Tài sản ${assetId}`, `Tệp: ${doc.name}`);
  };

  // Transfer Asset (Create Transfer slip)
  // - Super Admin: Bỏ qua chờ duyệt, tự động duyệt & cập nhật vị trí tài sản ngay lập tức
  // - Tài khoản khác: Trạng thái "Chờ duyệt", chờ Super Admin phê duyệt
  const createTransfer = (transferData) => {
    const newId = `tf-${Date.now()}`;
    const nowStr = new Date().toISOString().slice(0, 10);

    if (isSuperAdmin) {
      const newTransfer = {
        id: newId,
        ...transferData,
        status: 'Đã duyệt',
        approvedBy: currentUser ? currentUser.name : 'Super Admin',
        approvedDate: nowStr,
        date: nowStr
      };

      setTransfers(prev => [newTransfer, ...prev]);

      const items = newTransfer.items && newTransfer.items.length > 0 ? newTransfer.items : null;
      const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [newTransfer.assetId].filter(Boolean));
      const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [newTransfer.assetCode].filter(Boolean));

      setAssets(prev => prev.map(a => {
        if (targetIds.has(a.id) || targetCodes.has(a.code)) {
          const itemInfo = items?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
          const fromLoc = itemInfo?.fromLocation || newTransfer.fromLocation || a.locationPath;
          const historyEntry = {
            id: `h-${Date.now()}-${a.id}`,
            date: nowStr,
            action: 'Điều chuyển vị trí',
            actor: currentUser ? currentUser.name : 'Super Admin',
            detail: `Điều chuyển trực tiếp theo phiếu ${newTransfer.code}. Từ: [${fromLoc}] sang Đến: [${newTransfer.toLocation}]. Người nhận: ${newTransfer.receiver}`
          };
          return {
            ...a,
            departmentId: newTransfer.toDepartmentId,
            departmentName: newTransfer.toDepartmentName,
            locationPath: newTransfer.toLocation,
            currentUser: newTransfer.receiver,
            status: 'Đang sử dụng',
            history: [historyEntry, ...(a.history || [])]
          };
        }
        return a;
      }));

      flashAssetHighlight(Array.from(targetIds));
      showToast(`Đã điều chuyển ngay theo phiếu ${newTransfer.code} & cập nhật vị trí mới`, 'success', { title: 'Điều chuyển thành công' });
      addAuditLog('Điều chuyển tài sản', newTransfer.code, `Super Admin lập & duyệt ngay phiếu điều chuyển: ${newTransfer.assetName}`);
      return newTransfer;
    }

    const newTransfer = {
      id: newId,
      ...transferData,
      status: 'Chờ duyệt',
      createdBy: currentUser ? currentUser.name : 'Quản lý phòng',
      date: nowStr
    };

    setTransfers(prev => [newTransfer, ...prev]);
    showToast(`Đã gửi phiếu điều chuyển ${newTransfer.code} chờ Super Admin phê duyệt`, 'warning', { title: 'Chờ phê duyệt điều chuyển' });
    addAuditLog('Đề xuất điều chuyển', newTransfer.code, `Tạo phiếu điều chuyển chờ duyệt: ${newTransfer.assetName}`);
    return newTransfer;
  };

  // Approve Transfer -> Automatically updates asset location & records history
  const approveTransfer = (transferId) => {
    if (!isSuperAdmin) return;
    const targetTransfer = transfers.find(t => t.id === transferId);
    if (!targetTransfer || targetTransfer.status === 'Đã duyệt') return;

    const nowStr = new Date().toISOString().slice(0, 10);

    // 1. Update transfer slip status
    setTransfers(prev => prev.map(t => {
      if (t.id === transferId) {
        return {
          ...t,
          status: 'Đã duyệt',
          approvedBy: currentUser ? currentUser.name : 'Ban Giám Hiệu',
          approvedDate: nowStr
        };
      }
      return t;
    }));

    // 2. Automatically update asset's location, department, and history (supports multiple items)
    const items = targetTransfer.items && targetTransfer.items.length > 0 ? targetTransfer.items : null;
    const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [targetTransfer.assetId].filter(Boolean));
    const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [targetTransfer.assetCode].filter(Boolean));

    setAssets(prev => prev.map(a => {
      if (targetIds.has(a.id) || targetCodes.has(a.code)) {
        const itemInfo = items?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
        const fromLoc = itemInfo?.fromLocation || targetTransfer.fromLocation || a.locationPath;
        const historyEntry = {
          id: `h-${Date.now()}-${a.id}`,
          date: nowStr,
          action: 'Điều chuyển vị trí',
          actor: currentUser ? currentUser.name : 'Ban Giám hiệu',
          detail: `Điều chuyển theo phiếu ${targetTransfer.code}. Từ: [${fromLoc}] sang Đến: [${targetTransfer.toLocation}]. Người nhận: ${targetTransfer.receiver}`
        };
        return {
          ...a,
          departmentId: targetTransfer.toDepartmentId,
          departmentName: targetTransfer.toDepartmentName,
          locationPath: targetTransfer.toLocation,
          currentUser: targetTransfer.receiver,
          status: 'Đang sử dụng',
          history: [historyEntry, ...(a.history || [])]
        };
      }
      return a;
    }));

    flashAssetHighlight(Array.from(targetIds));
    showToast(`Đã phê duyệt phiếu ${targetTransfer.code} & cập nhật vị trí`, 'success', { title: 'Phê duyệt điều chuyển' });
    addAuditLog('Phê duyệt điều chuyển', targetTransfer.code, `Tự động cập nhật vị trí mới cho: ${targetTransfer.assetName}`);
  };

  // Delete Transfer -> If approved, automatically reverts asset to its original location
  const deleteTransfer = (transferId) => {
    const targetTransfer = transfers.find(t => t.id === transferId);
    if (!targetTransfer) return;

    // If the transfer was approved, revert asset back to original location, department and user
    if (targetTransfer.status === 'Đã duyệt') {
      const nowStr = new Date().toISOString().slice(0, 10);
      const items = targetTransfer.items && targetTransfer.items.length > 0 ? targetTransfer.items : null;
      const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [targetTransfer.assetId].filter(Boolean));
      const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [targetTransfer.assetCode].filter(Boolean));

      setAssets(prev => prev.map(a => {
        if (targetIds.has(a.id) || targetCodes.has(a.code)) {
          const matched = items?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
          const fromLoc = matched?.fromLocation || targetTransfer.fromLocation || a.locationPath;
          const fromDeptId = matched?.fromDepartmentId || matched?.departmentId || targetTransfer.fromDepartmentId || a.departmentId;
          const fromDeptName = matched?.fromDepartmentName || matched?.departmentName || targetTransfer.fromDepartmentName || a.departmentName;
          const fromUser = matched?.fromUser || matched?.sender || targetTransfer.sender || a.currentUser;

          const historyEntry = {
            id: `h-${Date.now()}-${a.id}`,
            date: nowStr,
            action: 'Hủy phiếu điều chuyển',
            actor: currentUser ? currentUser.name : 'Quản trị viên',
            detail: `Xóa phiếu ${targetTransfer.code}. Hoàn trả vị trí từ [${targetTransfer.toLocation}] về vị trí ban đầu: [${fromLoc}]. Người quản lý: ${fromUser}`
          };
          return {
            ...a,
            departmentId: fromDeptId,
            departmentName: fromDeptName,
            locationPath: fromLoc,
            currentUser: fromUser,
            history: [historyEntry, ...(a.history || [])]
          };
        }
        return a;
      }));
    }

    setTransfers(prev => prev.filter(t => t.id !== transferId));
    addAuditLog(
      'Xóa phiếu điều chuyển',
      targetTransfer.code,
      `Xóa phiếu ${targetTransfer.code}${targetTransfer.status === 'Đã duyệt' ? ` (hoàn trả tài sản về vị trí cũ)` : ''}`
    );
  };

  // Create Recall (Thu hồi):
  // - Super Admin: Bỏ qua chờ duyệt, chuyển thẳng trạng thái "Đã thu hồi" và đưa tài sản về "Trong kho"
  // - Tài khoản khác: Trạng thái "Chờ duyệt", chưa chuyển tài sản về kho cho đến khi Super Admin duyệt
  const createRecall = (recallData) => {
    const nowStr = new Date().toISOString().slice(0, 10);
    const rawItems = recallData.items && recallData.items.length > 0 ? recallData.items : null;
    const items = rawItems
      ? rawItems.map(it => {
          const matchedAsset = assets.find(a => a.id === (it.assetId || it.id) || a.code === (it.assetCode || it.code));
          return {
            ...it,
            fromLocation: it.fromLocation || matchedAsset?.locationPath || 'Chưa phân vị trí',
            fromDepartmentId: it.fromDepartmentId || it.departmentId || matchedAsset?.departmentId || '',
            fromDepartmentName: it.fromDepartmentName || it.departmentName || matchedAsset?.departmentName || '',
            fromUser: it.fromUser || matchedAsset?.currentUser || matchedAsset?.responsiblePerson || '',
            fromStatus: it.fromStatus || matchedAsset?.status || 'Đang sử dụng',
            fromCondition: it.fromCondition || matchedAsset?.condition || 'Tốt'
          };
        })
      : null;
    const targetAsset = items ? null : assets.find(a => a.id === recallData.assetId || a.code === recallData.assetCode);
    const newId = `rc-${Date.now()}`;

    if (isSuperAdmin) {
      const newRecall = {
        id: newId,
        ...recallData,
        ...(items ? { items } : {}),
        fromLocation: recallData.fromLocation || targetAsset?.locationPath || 'Chưa phân vị trí',
        fromDepartmentId: recallData.departmentId || targetAsset?.departmentId || '',
        fromDepartmentName: recallData.departmentName || targetAsset?.departmentName || '',
        fromUser: recallData.sender || targetAsset?.currentUser || targetAsset?.responsiblePerson || '',
        fromStatus: targetAsset?.status || 'Đang sử dụng',
        fromCondition: targetAsset?.condition || 'Tốt',
        status: 'Đã thu hồi',
        approvedBy: currentUser ? currentUser.name : 'Super Admin',
        approvedDate: nowStr,
        date: nowStr
      };

      setRecalls(prev => [newRecall, ...prev]);

      // Update asset to Trong kho immediately (supports multiple items)
      const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [recallData.assetId].filter(Boolean));
      const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [recallData.assetCode].filter(Boolean));

      setAssets(prev => prev.map(a => {
        if (targetIds.has(a.id) || targetCodes.has(a.code)) {
          const itemInfo = items?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
          const historyEntry = {
            id: `h-${Date.now()}-${a.id}`,
            date: nowStr,
            action: 'Thu hồi về kho',
            actor: currentUser ? currentUser.name : 'Super Admin',
            detail: `Thu hồi trực tiếp theo phiếu ${recallData.code}. Người giao: ${recallData.sender || a.currentUser}. Lý do: ${recallData.reason || 'Nhập kho'}`
          };
          return {
            ...a,
            status: 'Trong kho',
            locationPath: 'Cơ sở 1 > Khu A > Tầng 1 > Kho Tổng CS1',
            currentUser: 'Kho Quản lý',
            condition: itemInfo?.condition || recallData.condition || a.condition,
            history: [historyEntry, ...(a.history || [])]
          };
        }
        return a;
      }));

      flashAssetHighlight(Array.from(targetIds));
      showToast(`Đã thu hồi ngay tài sản về kho theo phiếu ${newRecall.code}`, 'success', { title: 'Thu hồi về kho' });
      addAuditLog('Thu hồi tài sản', newRecall.code, `Super Admin thu hồi tài sản ${newRecall.assetName} về Kho Tổng`);
      return newRecall;
    }

    // Tài khoản khác lập phiếu -> Chờ duyệt (chưa cập nhật tài sản về kho)
    const newRecall = {
      id: newId,
      ...recallData,
      ...(items ? { items } : {}),
      fromLocation: recallData.fromLocation || targetAsset?.locationPath || 'Chưa phân vị trí',
      fromDepartmentId: recallData.departmentId || targetAsset?.departmentId || '',
      fromDepartmentName: recallData.departmentName || targetAsset?.departmentName || '',
      fromUser: recallData.sender || targetAsset?.currentUser || targetAsset?.responsiblePerson || '',
      fromStatus: targetAsset?.status || 'Đang sử dụng',
      fromCondition: targetAsset?.condition || 'Tốt',
      status: 'Chờ duyệt',
      createdBy: currentUser ? currentUser.name : 'Quản lý phòng',
      date: nowStr
    };

    setRecalls(prev => [newRecall, ...prev]);
    showToast(`Đã gửi phiếu thu hồi ${newRecall.code} chờ Super Admin phê duyệt`, 'warning', { title: 'Chờ phê duyệt thu hồi' });
    addAuditLog('Đề xuất thu hồi tài sản', newRecall.code, `Tạo phiếu thu hồi chờ duyệt: ${newRecall.assetName}`);
    return newRecall;
  };

  // Approve Recall (Dành cho Super Admin duyệt phiếu thu hồi từ các tài khoản khác)
  const approveRecall = (recallId) => {
    if (!isSuperAdmin) return;
    const targetRecall = recalls.find(r => r.id === recallId);
    if (!targetRecall || targetRecall.status !== 'Chờ duyệt') return;

    const nowStr = new Date().toISOString().slice(0, 10);
    const items = targetRecall.items && targetRecall.items.length > 0 ? targetRecall.items : null;
    const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [targetRecall.assetId].filter(Boolean));
    const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [targetRecall.assetCode].filter(Boolean));

    // Snapshot latest original asset info before moving to warehouse
    const updatedItems = items
      ? items.map(it => {
          const curAsset = assets.find(a => a.id === (it.assetId || it.id) || a.code === (it.assetCode || it.code));
          return {
            ...it,
            fromLocation: curAsset?.locationPath || it.fromLocation || 'Chưa phân vị trí',
            fromDepartmentId: curAsset?.departmentId || it.fromDepartmentId || it.departmentId || '',
            fromDepartmentName: curAsset?.departmentName || it.fromDepartmentName || it.departmentName || '',
            fromUser: curAsset?.currentUser || it.fromUser || '',
            fromStatus: curAsset?.status || it.fromStatus || 'Đang sử dụng',
            fromCondition: curAsset?.condition || it.fromCondition || 'Tốt'
          };
        })
      : null;

    setRecalls(prev => prev.map(r => {
      if (r.id === recallId) {
        return {
          ...r,
          ...(updatedItems ? { items: updatedItems } : {}),
          status: 'Đã thu hồi',
          receiver: currentUser ? currentUser.name : r.receiver,
          approvedBy: currentUser ? currentUser.name : 'Super Admin',
          approvedDate: nowStr
        };
      }
      return r;
    }));

    setAssets(prev => prev.map(a => {
      if (targetIds.has(a.id) || targetCodes.has(a.code)) {
        const itemInfo = updatedItems?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
        const historyEntry = {
          id: `h-${Date.now()}-${a.id}`,
          date: nowStr,
          action: 'Thu hồi về kho',
          actor: currentUser ? currentUser.name : 'Super Admin',
          detail: `Phê duyệt thu hồi theo phiếu ${targetRecall.code}. Người giao: ${targetRecall.sender || a.currentUser}. Lý do: ${targetRecall.reason || 'Nhập kho'}`
        };
        return {
          ...a,
          status: 'Trong kho',
          locationPath: 'Cơ sở 1 > Khu A > Tầng 1 > Kho Tổng CS1',
          currentUser: 'Kho Quản lý',
          condition: itemInfo?.condition || targetRecall.condition || a.condition,
          history: [historyEntry, ...(a.history || [])]
        };
      }
      return a;
    }));

    flashAssetHighlight(Array.from(targetIds));
    showToast(`Đã phê duyệt phiếu thu hồi ${targetRecall.code} & chuyển tài sản về kho`, 'success', { title: 'Phê duyệt thu hồi' });
    addAuditLog('Phê duyệt thu hồi', targetRecall.code, `Phê duyệt thu hồi tài sản ${targetRecall.assetName} về Kho Tổng`);
  };

  // Delete Recall -> If already approved ("Đã thu hồi"), automatically reverts asset back to original location, department, user and status
  const deleteRecall = (recallId) => {
    const targetRecall = recalls.find(r => r.id === recallId);
    if (!targetRecall) return;

    const wasApproved = targetRecall.status !== 'Chờ duyệt';
    const items = targetRecall.items && targetRecall.items.length > 0 ? targetRecall.items : null;

    if (wasApproved) {
      const nowStr = new Date().toISOString().slice(0, 10);
      const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [targetRecall.assetId].filter(Boolean));
      const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [targetRecall.assetCode].filter(Boolean));

      setAssets(prev => prev.map(a => {
        if (targetIds.has(a.id) || targetCodes.has(a.code)) {
          const matched = items?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
          const fromLoc = matched?.fromLocation || targetRecall.fromLocation || a.locationPath;
          const fromDeptId = matched?.fromDepartmentId || matched?.departmentId || targetRecall.fromDepartmentId || a.departmentId;
          const fromDeptName = matched?.fromDepartmentName || matched?.departmentName || targetRecall.fromDepartmentName || a.departmentName;
          const fromUser = matched?.fromUser || matched?.sender || targetRecall.fromUser || targetRecall.sender || a.currentUser;
          const fromStatus = matched?.fromStatus || targetRecall.fromStatus || 'Đang sử dụng';
          const fromCondition = matched?.fromCondition || targetRecall.fromCondition || a.condition;

          const historyEntry = {
            id: `h-${Date.now()}-${a.id}`,
            date: nowStr,
            action: 'Hủy phiếu thu hồi (Hoàn trả vị trí cũ)',
            actor: currentUser ? currentUser.name : 'Quản trị viên',
            detail: `Xóa phiếu thu hồi ${targetRecall.code}. Hoàn trả tài sản về vị trí ban đầu: [${fromLoc}]. Đơn vị: [${fromDeptName}]. Người sử dụng: [${fromUser}]`
          };
          return {
            ...a,
            locationPath: fromLoc,
            departmentId: fromDeptId,
            departmentName: fromDeptName,
            currentUser: fromUser,
            status: fromStatus,
            condition: fromCondition,
            history: [historyEntry, ...(a.history || [])]
          };
        }
        return a;
      }));
    }

    setRecalls(prev => prev.filter(r => r.id !== recallId));
    addAuditLog(
      'Xóa biên bản thu hồi',
      targetRecall.code,
      wasApproved
        ? `Xóa biên bản ${targetRecall.code}, hoàn trả ${items ? `${items.length} tài sản` : targetRecall.assetName} về vị trí cũ`
        : `Xóa phiếu đề xuất thu hồi chờ duyệt ${targetRecall.code}`
    );
  };

  // Liquidation Process
  // 1. Propose / Create Liquidation:
  // - Super Admin: Bỏ qua chờ duyệt, hoàn tất thanh lý ngay ("Đã hoàn tất" / tài sản chuyển thẳng "Đã thanh lý")
  // - Tài khoản khác: Trạng thái "Đề nghị" (Chờ duyệt), tài sản chuyển sang "Chờ thanh lý"
  const proposeLiquidation = (lqData) => {
    const newId = `lq-${Date.now()}`;
    const nowStr = new Date().toISOString().slice(0, 10);
    const resolvedOriginalCost = Number(lqData.originalCost ?? lqData.cost) || 0;
    const resolvedRemainingValue = lqData.remainingValue !== undefined
      ? Number(lqData.remainingValue) || 0
      : Math.max(0, Math.floor(resolvedOriginalCost * 0.05));
    const resolvedPrice = Number(lqData.liquidationPrice ?? lqData.proposedPrice) || 0;
    const resolvedReportNumber = lqData.reportNumber || lqData.code;

    const items = lqData.items && lqData.items.length > 0 ? lqData.items : null;
    const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [lqData.assetId].filter(Boolean));
    const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [lqData.assetCode].filter(Boolean));

    if (isSuperAdmin) {
      const newLq = {
        id: newId,
        ...lqData,
        originalCost: resolvedOriginalCost,
        remainingValue: resolvedRemainingValue,
        liquidationPrice: resolvedPrice,
        reportNumber: resolvedReportNumber,
        status: 'Đã hoàn tất',
        date: nowStr,
        requester: currentUser ? currentUser.name : 'Super Admin',
        approver: currentUser ? currentUser.name : 'Super Admin',
        approvedDate: nowStr
      };

      setLiquidations(prev => [newLq, ...prev]);

      setAssets(prev => prev.map(a => {
        if (targetIds.has(a.id) || targetCodes.has(a.code)) {
          return {
            ...a,
            status: 'Đã thanh lý',
            condition: 'Không sử dụng được',
            history: [
              {
                id: `h-${Date.now()}-${a.id}`,
                date: nowStr,
                action: 'Hoàn tất thanh lý',
                actor: currentUser ? currentUser.name : 'Super Admin',
                detail: `Thanh lý trực tiếp theo phiếu ${newLq.code}. Phương thức: ${newLq.method || 'Theo quy định'}. Lý do: ${newLq.reason || 'Thanh lý'}. Thu hồi: ${resolvedPrice} đ`
              },
              ...(a.history || [])
            ]
          };
        }
        return a;
      }));

      flashAssetHighlight(Array.from(targetIds));
      showToast(`Đã thanh lý ngay tài sản theo phiếu ${newLq.code}`, 'success', { title: 'Thanh lý thành công' });
      addAuditLog('Thanh lý tài sản', newLq.code, `Super Admin lập & hoàn tất ngay phiếu thanh lý: ${newLq.assetName}`);
      return newLq;
    }

    const newLq = {
      id: newId,
      ...lqData,
      originalCost: resolvedOriginalCost,
      remainingValue: resolvedRemainingValue,
      liquidationPrice: resolvedPrice,
      reportNumber: resolvedReportNumber,
      status: 'Đề nghị',
      date: nowStr,
      requester: currentUser ? currentUser.name : 'Cán bộ quản lý',
      approver: 'Chờ phê duyệt'
    };

    setLiquidations(prev => [newLq, ...prev]);

    // Mark asset status as Chờ thanh lý (supports multiple items)
    setAssets(prev => prev.map(a => {
      if (targetIds.has(a.id) || targetCodes.has(a.code)) {
        return {
          ...a,
          status: 'Chờ thanh lý',
          history: [
            {
              id: `h-${Date.now()}-${a.id}`,
              date: nowStr,
              action: 'Lập đề nghị thanh lý',
              actor: currentUser ? currentUser.name : 'Cán bộ',
              detail: `Đề nghị theo phiếu ${lqData.code}. Lý do: ${lqData.reason}`
            },
            ...(a.history || [])
          ]
        };
      }
      return a;
    }));

    flashAssetHighlight(Array.from(targetIds));
    showToast(`Đã gửi đề nghị thanh lý ${newLq.code} chờ Super Admin phê duyệt`, 'warning', { title: 'Chờ phê duyệt thanh lý' });
    addAuditLog('Đề nghị thanh lý', newLq.code, `Lập đề nghị thanh lý chờ duyệt: ${newLq.assetName}`);
    return newLq;
  };

  // 2. Approve Liquidation (Dành cho Super Admin duyệt tờ trình từ tài khoản khác)
  const approveLiquidation = (lqId) => {
    if (!isSuperAdmin) return;
    const targetLq = liquidations.find(l => l.id === lqId);
    if (!targetLq) return;

    setLiquidations(prev => prev.map(l => {
      if (l.id === lqId) {
        return {
          ...l,
          status: 'Đã duyệt',
          approver: currentUser ? currentUser.name : 'Ban Giám Hiệu'
        };
      }
      return l;
    }));

    showToast(`Đã phê duyệt đề nghị thanh lý ${targetLq.code}`, 'success', { title: 'Phê duyệt thanh lý' });
    addAuditLog('Phê duyệt thanh lý', targetLq.code, `Phê duyệt cho phép tiến hành thanh lý: ${targetLq.assetName}`);
  };

  // 3. Complete Liquidation -> status "Đã thanh lý"
  const completeLiquidation = (lqId, finalDetails = {}) => {
    if (!isSuperAdmin) return;
    const targetLq = liquidations.find(l => l.id === lqId);
    if (!targetLq) return;

    const nowStr = new Date().toISOString().slice(0, 10);

    setLiquidations(prev => prev.map(l => {
      if (l.id === lqId) {
        return {
          ...l,
          ...finalDetails,
          status: 'Đã hoàn tất',
          date: nowStr
        };
      }
      return l;
    }));

    // Update assets to Đã thanh lý (supports multiple items)
    const items = targetLq.items && targetLq.items.length > 0 ? targetLq.items : null;
    const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [targetLq.assetId].filter(Boolean));
    const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [targetLq.assetCode].filter(Boolean));

    setAssets(prev => prev.map(a => {
      if (targetIds.has(a.id) || targetCodes.has(a.code)) {
        return {
          ...a,
          status: 'Đã thanh lý',
          condition: 'Không sử dụng được',
          history: [
            {
              id: `h-${Date.now()}-${a.id}`,
              date: nowStr,
              action: 'Hoàn tất thanh lý',
              actor: currentUser ? currentUser.name : 'Hội đồng thanh lý',
              detail: `Thanh lý theo phương thức: ${finalDetails.method || targetLq.method}. Thu hồi: ${finalDetails.liquidationPrice || targetLq.liquidationPrice} đ`
            },
            ...(a.history || [])
          ]
        };
      }
      return a;
    }));

    flashAssetHighlight(Array.from(targetIds));
    showToast(`Đã hoàn tất thanh lý theo phiếu ${targetLq.code}`, 'success', { title: 'Hoàn tất thanh lý' });
    addAuditLog('Hoàn tất thanh lý', targetLq.code, `Tài sản ${targetLq.assetName} chính thức chuyển sang trạng thái Đã thanh lý`);
  };

  // Inventory Session Management
  const createInventorySession = (sessionData) => {
    const newId = `inv-${Date.now()}`;
    const newSession = {
      id: newId,
      ...sessionData,
      status: 'Đang diễn ra',
      totalCount: assets.length,
      checkedCount: 0,
      matchedCount: 0,
      damagedCount: 0,
      wrongLocationCount: 0,
      missingCount: 0,
      extraCount: 0,
      records: {}
    };

    setInventorySessions(prev => [newSession, ...prev]);
    addAuditLog('Mở đợt kiểm kê', newSession.name, `Năm kiểm kê: ${newSession.year}, Phạm vi: ${newSession.scope}`);
    return newSession;
  };

  // Record item in inventory session (quét QR / chọn trạng thái thực tế)
  const recordInventoryItem = (sessionId, assetId, recordData) => {
    // recordData: { condition, statusResult, note, actualLocation, actualUser }
    // statusResult options: 'Có thực tế' | 'Hỏng' | 'Sai vị trí' | 'Không tìm thấy' | 'Thừa ngoài sổ'
    setInventorySessions(prev => prev.map(s => {
      if (s.id === sessionId) {
        const prevRecord = s.records[assetId];
        const newRecords = {
          ...s.records,
          [assetId]: {
            ...recordData,
            checkedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            checkedBy: currentUser ? currentUser.name : 'Ban Kiểm kê'
          }
        };

        // Recalculate summary stats
        const values = Object.values(newRecords);
        const checkedCount = values.length;
        const matchedCount = values.filter(v => v.statusResult === 'Có thực tế').length;
        const damagedCount = values.filter(v => v.statusResult === 'Hỏng').length;
        const wrongLocationCount = values.filter(v => v.statusResult === 'Sai vị trí').length;
        const missingCount = values.filter(v => v.statusResult === 'Không tìm thấy').length;
        const extraCount = values.filter(v => v.statusResult === 'Thừa ngoài sổ').length;

        return {
          ...s,
          records: newRecords,
          checkedCount,
          matchedCount,
          damagedCount,
          wrongLocationCount,
          missingCount,
          extraCount
        };
      }
      return s;
    }));

    // Update asset history and condition if damaged
    const asset = assets.find(a => a.id === assetId);
    if (asset) {
      setAssets(prev => prev.map(a => {
        if (a.id === assetId) {
          const newCondition = recordData.condition || a.condition;
          const newStatus = recordData.statusResult === 'Không tìm thấy' ? 'Mất' : a.status;
          return {
            ...a,
            condition: newCondition,
            status: newStatus,
            history: [
              {
                id: `h-${Date.now()}`,
                date: new Date().toISOString().slice(0, 10),
                action: `Kiểm kê: ${recordData.statusResult}`,
                actor: currentUser ? currentUser.name : 'Tổ kiểm kê',
                detail: `Kết quả: ${recordData.statusResult}, Tình trạng: ${recordData.condition}. Ghi chú: ${recordData.note || 'Không'}`
              },
              ...(a.history || [])
            ]
          };
        }
        return a;
      }));
    }

    addAuditLog('Kiểm kê tài sản', asset ? asset.name : assetId, `Ghi nhận kết quả: ${recordData.statusResult}`);
  };

  // Smart Alerts Calculation
  const alerts = {
    wrongLocation: assets.filter(a => canonicalStatus(a.status) === 'Đang sử dụng' && canonicalCondition(a.condition) === 'Khá' && a.id === 'as-012'), // flagged or evaluated
    missing: assets.filter(a => canonicalStatus(a.status) === 'Mất'),
    pendingLiquidation: assets.filter(a => canonicalStatus(a.status) === 'Chờ thanh lý'),
    expiringSoon: assets.filter(a => {
      // Nếu không điền thời gian sử dụng (hoặc null, rỗng, <=0) => xem như Vô hạn, KHÔNG CẢNH BÁO
      if (!a.lifespanYears || Number(a.lifespanYears) <= 0) return false;
      const rawYear = a.purchaseYear || a.importYear || (a.purchaseDate ? new Date(a.purchaseDate).getFullYear() : null);
      if (!rawYear) return false;
      const purchaseYear = Number(rawYear);
      if (isNaN(purchaseYear)) return false;
      const expireYear = purchaseYear + Number(a.lifespanYears);
      const currentYear = new Date().getFullYear();
      return expireYear <= currentYear + 1 && canonicalStatus(a.status) !== 'Đã thanh lý';
    }),
    obsoleteTraining: assets.filter(a => {
      if (canonicalStatus(a.status) === 'Đã thanh lý') return false;
      const suit = a.trainingSuitability || '';
      if (suit === 'Lạc hậu / Không phù hợp đào tạo' || a.isObsoleteForTraining === true) return true;
      if (canonicalCondition(a.condition) === 'Không sử dụng được') return true;
      // Nếu đã hết hạn sử dụng và tình trạng là Hỏng nặng
      if (a.lifespanYears && Number(a.lifespanYears) > 0) {
        const rawYear = a.purchaseYear || a.importYear || (a.purchaseDate ? new Date(a.purchaseDate).getFullYear() : null);
        if (rawYear) {
          const currentYear = new Date().getFullYear();
          if (Number(rawYear) + Number(a.lifespanYears) < currentYear && canonicalCondition(a.condition) === 'Hỏng nặng') {
            return true;
          }
        }
      }
      return false;
    }),
    damagedNeedsRepair: assets.filter(a => {
      if (canonicalStatus(a.status) === 'Đã thanh lý' || canonicalStatus(a.status) === 'Chờ thanh lý') return false;
      const cond = canonicalCondition(a.condition);
      if (cond === 'Hỏng nặng' || cond === 'Hỏng nhẹ') return true;
      if (a.maintenanceStatus === 'Hỏng chờ sửa chữa' || a.maintenanceStatus === 'Cần bảo trì') return true;
      return false;
    })
  };


  // Xóa toàn bộ dữ liệu để nhập mới từ đầu
  const clearAllData = async () => {
    const emptyPayload = {
      assets: [],
      departments: [],
      locations: [],
      transfers: [],
      recalls: [],
      liquidations: [],
      inventorySessions: [],
      auditLogs: [],
      assetTypeOptions,
      conditionOptions,
      statusOptions,
      lastUpdated: Date.now()
    };

    setAssets([]);
    setDepartments([]);
    setLocations([]);
    setTransfers([]);
    setRecalls([]);
    setLiquidations([]);
    setInventorySessions([]);
    setAuditLogs([]);

    localStorage.removeItem('qlts_assets');
    localStorage.removeItem('qlts_departments');
    localStorage.removeItem('qlts_locations');
    localStorage.removeItem('qlts_transfers');
    localStorage.removeItem('qlts_recalls');
    localStorage.removeItem('qlts_liquidations');
    localStorage.removeItem('qlts_inventory_sessions');
    localStorage.removeItem('qlts_audit_logs');

    try {
      if (syncEngine === 'supabase') {
        await pushDataToSupabase(emptyPayload);
      } else {
        await pushServerData(emptyPayload);
      }
      setLastSyncTime(emptyPayload.lastUpdated);
      setSyncStatus('synced');
    } catch (err) {
      console.warn('Lỗi đồng bộ khi xóa dữ liệu:', err);
    }

    return { success: true };
  };

  // Reset helper
  const resetToDemoData = () => {
    clearAllData();
  };

  // =========== LOCATION MANAGEMENT (CHỈ SUPER ADMIN ĐƯỢC CHỈNH SỬA) ===========
  const addLocation = (parentId, newNodeData, parentFullPath = '') => {
    if (!isSuperAdmin) return null;
    const cleanName = cleanText(newNodeData?.name);
    if (!cleanName) return null;

    const newNode = {
      id: `loc-${Date.now()}`,
      children: [],
      ...newNodeData,
      name: cleanName,
      code: cleanText(newNodeData?.code)
    };

    // Luôn khởi tạo từ cây hiệu lực đầy đủ (bao gồm cả các cơ sở/phòng trích xuất từ tài sản)
    const fullTree = buildEffectiveLocationTree(locations, assets);
    const normParentPath = cleanText(parentFullPath).toLowerCase();

    const insertIntoTree = (nodes, ancestorPath = '') => {
      if (parentId === null && !normParentPath) {
        return [...nodes, newNode];
      }
      return (nodes || []).map(node => {
        const curFullPath = ancestorPath ? `${ancestorPath} > ${node.name}` : node.name;
        const isParent = normParentPath
          ? cleanText(curFullPath).toLowerCase() === normParentPath
          : node.id === parentId;

        if (isParent) {
          return { ...node, children: [...(node.children || []), newNode] };
        }
        if (Array.isArray(node.children) && node.children.length > 0) {
          return { ...node, children: insertIntoTree(node.children, curFullPath) };
        }
        return node;
      });
    };

    const nextTree = deduplicateAndMergeLocationTree(insertIntoTree(fullTree, ''));
    setLocations(nextTree);
    showToast(`Đã thêm vị trí "${newNode.name}" vào sơ đồ địa lý`, 'success', { title: 'Thêm vị trí mới' });
    addAuditLog('Thêm vị trí', newNode.name, `Thêm vị trí mới vào cây địa lý`);
    return newNode;
  };

  const updateLocation = (id, updatedData, oldFullPath = '') => {
    if (!isSuperAdmin) return null;
    const newName = cleanText(updatedData?.name);
    if (!newName) return null;
    const newCode = updatedData?.code !== undefined ? cleanText(updatedData.code) : undefined;

    // 1. Lấy cây hiệu lực đầy đủ (kể cả cơ sở tự sinh từ danh mục tài sản chưa từng lưu riêng trong locations)
    const fullTree = buildEffectiveLocationTree(locations, assets);
    let matchedOldFullPath = cleanText(oldFullPath);
    let computedNewFullPath = '';

    const renameInTree = (nodes, ancestorPath = '') => {
      return (nodes || []).map(node => {
        const curFullPath = ancestorPath ? `${ancestorPath} > ${node.name}` : node.name;
        const isTarget = matchedOldFullPath
          ? cleanText(curFullPath).toLowerCase() === matchedOldFullPath.toLowerCase()
          : node.id === id;

        if (isTarget) {
          matchedOldFullPath = curFullPath;
          computedNewFullPath = ancestorPath ? `${ancestorPath} > ${newName}` : newName;
          return {
            ...node,
            name: newName,
            code: newCode !== undefined ? newCode : node.code
          };
        }

        if (Array.isArray(node.children) && node.children.length > 0) {
          return {
            ...node,
            children: renameInTree(node.children, curFullPath)
          };
        }

        return node;
      });
    };

    const updatedRawTree = renameInTree(fullTree, '');
    if (!computedNewFullPath) return null;

    const finalTree = deduplicateAndMergeLocationTree(updatedRawTree);
    setLocations(finalTree);

    // 2. Đồng bộ đổi tên đường dẫn vị trí (locationPath) cho toàn bộ tài sản & phiếu điều chuyển thuộc nhánh này
    let updatedAssetCount = 0;
    if (cleanText(matchedOldFullPath) !== cleanText(computedNewFullPath)) {
      updatedAssetCount = (assets || []).filter(
        a =>
          a?.locationPath &&
          replaceLocationPathPrefix(a.locationPath, matchedOldFullPath, computedNewFullPath) !==
            a.locationPath
      ).length;

      if (updatedAssetCount > 0) {
        setAssets(prevAssets =>
          prevAssets.map(asset => {
            if (!asset?.locationPath) return asset;
            const nextPath = replaceLocationPathPrefix(
              asset.locationPath,
              matchedOldFullPath,
              computedNewFullPath
            );
            return nextPath !== asset.locationPath ? { ...asset, locationPath: nextPath } : asset;
          })
        );
      }

      setTransfers(prevTransfers =>
        prevTransfers.map(tf => {
          const nextFrom = tf?.fromLocation
            ? replaceLocationPathPrefix(tf.fromLocation, matchedOldFullPath, computedNewFullPath)
            : tf?.fromLocation;
          const nextTo = tf?.toLocation
            ? replaceLocationPathPrefix(tf.toLocation, matchedOldFullPath, computedNewFullPath)
            : tf?.toLocation;
          return nextFrom !== tf?.fromLocation || nextTo !== tf?.toLocation
            ? { ...tf, fromLocation: nextFrom, toLocation: nextTo }
            : tf;
        })
      );
    }

    addAuditLog(
      'Cập nhật vị trí',
      `${matchedOldFullPath} -> ${computedNewFullPath}`,
      `Đổi tên vị trí địa lý và cập nhật ${updatedAssetCount} tài sản trực thuộc`
    );

    return {
      oldFullPath: matchedOldFullPath,
      newFullPath: computedNewFullPath,
      newName,
      updatedAssetCount
    };
  };

  const deleteLocation = (id, targetFullPath = '') => {
    if (!isSuperAdmin) return;
    const fullTree = buildEffectiveLocationTree(locations, assets);
    let deletedFullPath = cleanText(targetFullPath);
    let fallbackParentPath = '';

    const removeFromTree = (nodes, ancestorPath = '') => {
      return (nodes || [])
        .filter(node => {
          const curFullPath = ancestorPath ? `${ancestorPath} > ${node.name}` : node.name;
          const isTarget = deletedFullPath
            ? cleanText(curFullPath).toLowerCase() === deletedFullPath.toLowerCase()
            : node.id === id;
          if (isTarget) {
            deletedFullPath = curFullPath;
            fallbackParentPath = ancestorPath;
            return false;
          }
          return true;
        })
        .map(node => {
          const curFullPath = ancestorPath ? `${ancestorPath} > ${node.name}` : node.name;
          if (Array.isArray(node.children) && node.children.length > 0) {
            return { ...node, children: removeFromTree(node.children, curFullPath) };
          }
          return node;
        });
    };

    const remainingTree = deduplicateAndMergeLocationTree(removeFromTree(fullTree, ''));
    setLocations(remainingTree);

    // Đồng bộ gỡ vị trí đã xóa khỏi tài sản (đưa về cấp cha hoặc chưa phân vị trí để không bị tự sinh lại)
    if (deletedFullPath) {
      const delName = deletedFullPath.split(/\s*>\s*/).pop() || '';
      setAssets(prevAssets =>
        prevAssets.map(asset => {
          if (asset?.locationPath && isAssetAtLocation(asset.locationPath, deletedFullPath, delName)) {
            return { ...asset, locationPath: fallbackParentPath };
          }
          return asset;
        })
      );
    }

    addAuditLog('Xóa vị trí', deletedFullPath || id, `Xóa vị trí khỏi cây địa lý`);
  };

  // =========== DEPARTMENT MANAGEMENT (CHỈ SUPER ADMIN ĐƯỢC CHỈNH SỬA) ===========
  const addDepartment = (deptData) => {
    if (!isSuperAdmin) return null;
    const newDept = {
      id: `dept-${Date.now()}`,
      ...deptData
    };
    setDepartments(prev => [...prev, newDept]);
    showToast(`Đã tạo đơn vị "${newDept.name}" (${newDept.code})`, 'success', { title: 'Thêm phòng/ban' });
    addAuditLog('Thêm phòng ban', newDept.name, `Tạo phòng ban mới: ${newDept.code}`);
    return newDept;
  };

  const updateDepartment = (id, updatedData) => {
    if (!isSuperAdmin) return;
    setDepartments(prev => prev.map(d => d.id === id ? { ...d, ...updatedData } : d));
    showToast(`Đã cập nhật thông tin "${updatedData.name || id}"`, 'success', { title: 'Cập nhật phòng/ban' });
    addAuditLog('Cập nhật phòng ban', updatedData.name || id, `Chỉnh sửa thông tin phòng ban`);
  };

  const deleteDepartment = (id) => {
    if (!isSuperAdmin) return;
    const dept = departments.find(d => d.id === id);
    setDepartments(prev => prev.filter(d => d.id !== id));
    showToast(`Đã xóa phòng/ban "${dept?.name || id}"`, 'info', { title: 'Đã xóa phòng/ban' });
    addAuditLog('Xóa phòng ban', dept?.name || id, `Xóa phòng ban khỏi hệ thống`);
  };

  return (
    <AssetContext.Provider value={{
      assets,
      highlightedAssetIds,
      departments,
      locations,
      setLocations,
      syncLocationsFromAssets,
      transfers,
      recalls,
      liquidations,
      inventorySessions,
      auditLogs,
      alerts,
      // Custom option lists & actions
      assetTypeOptions, setAssetTypeOptions,
      conditionOptions, setConditionOptions,
      statusOptions, setStatusOptions,
      addAssetType, deleteAssetType, updateAssetType,
      addCondition, deleteCondition, updateCondition,
      addStatus, deleteStatus, updateStatus,
      resetOptionsToDefault,
      addAsset,
      importAssetsBatch,
      updateAsset,
      deleteAsset,
      deleteAssetsBatch,
      addAssetDocument,
      createTransfer,
      approveTransfer,
      deleteTransfer,
      createRecall,
      approveRecall,
      deleteRecall,
      proposeLiquidation,
      approveLiquidation,
      completeLiquidation,
      createInventorySession,
      recordInventoryItem,
      addAuditLog,
      resetToDemoData,
      clearAllData,
      addLocation,
      updateLocation,
      deleteLocation,
      addDepartment,
      updateDepartment,
      deleteDepartment,
      // Multi-device sync
      syncEngine,
      reconnectSyncEngine,
      syncStatus,
      lastSyncTime,
      syncError,
      syncNow,
      forcePushToServer,
      exportBackup,
      importBackup
    }}>
      {children}
    </AssetContext.Provider>
  );
}

export function useAssets() {
  return useContext(AssetContext);
}
