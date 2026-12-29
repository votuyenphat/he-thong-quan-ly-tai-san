// src/context/AssetContext.jsx
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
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
  isEqualNormalized,
  canonicalStatus,
  canonicalCondition,
  canonicalAssetCategory,
  isFrequentlyTransferredCategory,
  ASSET_CATEGORIES,
  sanitizeAsset,
  sanitizeAssetList,
  deduplicateAndMergeLocationTree,
  resolveValidYear
} from '../utils/normalize';
import {
  buildEffectiveLocationTree,
  replaceLocationPathPrefix,
  normalizeLocationPath,
  parseLocationParts,
  inferTargetLocationChange,
  moveOrRenameNodeInTree,
  inferDepartmentLocationPath,
  isUnassignedLocationPath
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
  fetchChangedV4Slices,
  mergeChangedV4RowsIntoPayload,
  buildV4SlicesIncremental,
  assemblePayloadFromV4Rows,
  pushDataToSupabase,
  pushDirtySlicesToSupabase,
  subscribeToSupabaseRealtime,
  ensureDailySupabaseBackup,
  SyncConflictError
} from '../services/supabaseSync';
import { showToast } from '../utils/toastBus';
import {
  generateAssetCode,
  generateTransferCode,
  generateRecallCode,
  generateLiquidationCode
} from '../utils/formatters';
import {
  formatDateVN,
  getTodayISO,
  extractYearFromDate,
  matchesDepartment,
  makeTrackKey
} from '../utils/c53LedgerHelper';
import { formatShortLocation } from '../utils/inventorySlipHelper';
import {
  pruneExpiredTrash,
  mergeRestoredLocationNode
} from '../utils/trashHelper';
import {
  DEFAULT_SHARED_FILTERS,
  buildMovementFlagsByAssetId
} from '../utils/sharedFilterHelper';
import {
  buildMergedDepartmentFields,
  detectStaleDepartmentNames,
  syncDepartmentReferences
} from '../utils/departmentSyncHelper';
import {
  safeLocalStorageSet,
  safeLocalStorageSetJSON,
  loadCachedDatabaseFromIdb,
  saveCachedDatabaseToIdb,
  saveDirtySlicesToIdb,
  markIdbSyncClean,
  clearCachedDatabaseInIdb
} from '../utils/storageHelper';

const AssetContext = createContext();

const DATA_VERSION = 'v4-training-ready'; // Bump this to reset all stored data

export function AssetProvider({ children }) {
  const { currentUser, isSuperAdmin, syncDepartmentInUserAccounts } = useAuth();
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
      ['qlts_assets', 'qlts_departments', 'qlts_locations', 'qlts_transfers',
        'qlts_recalls', 'qlts_liquidations', 'qlts_inventory_sessions', 'qlts_audit_logs'].forEach(k => localStorage.removeItem(k));
      localStorage.setItem('qlts_data_version', DATA_VERSION);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load from legacy localStorage (chỉ dùng nếu chưa di chuyển sang IndexedDB) hoặc khởi tạo rỗng khi đã có IndexedDB
  const hasIdbReady = localStorage.getItem('qlts_idb_ready') === '1';

  const [assets, setAssets] = useState(() => {
    const s = localStorage.getItem('qlts_assets');
    if (s) return sanitizeAssetList(JSON.parse(s));
    return hasIdbReady ? [] : sanitizeAssetList(INITIAL_ASSETS);
  });

  const [departments, setDepartments] = useState(() => {
    const s = localStorage.getItem('qlts_departments');
    if (s) return JSON.parse(s);
    return hasIdbReady ? [] : INITIAL_DEPARTMENTS;
  });

  const [locations, setLocations] = useState(() => {
    const s = localStorage.getItem('qlts_locations');
    if (s) return deduplicateAndMergeLocationTree(JSON.parse(s));
    return hasIdbReady ? [] : deduplicateAndMergeLocationTree(INITIAL_LOCATIONS);
  });

  const [transfers, setTransfers] = useState(() => {
    const s = localStorage.getItem('qlts_transfers');
    if (s) return JSON.parse(s);
    return hasIdbReady ? [] : INITIAL_TRANSFERS;
  });

  const [recalls, setRecalls] = useState(() => {
    const s = localStorage.getItem('qlts_recalls');
    if (s) return JSON.parse(s);
    return hasIdbReady ? [] : INITIAL_RECALLS;
  });

  const [liquidations, setLiquidations] = useState(() => {
    const s = localStorage.getItem('qlts_liquidations');
    if (s) return JSON.parse(s);
    return hasIdbReady ? [] : INITIAL_LIQUIDATIONS;
  });

  const [inventorySessions, setInventorySessions] = useState(() => {
    const s = localStorage.getItem('qlts_inventory_sessions');
    if (s) return JSON.parse(s);
    return hasIdbReady ? [] : INITIAL_INVENTORY_SESSIONS;
  });

  const [auditLogs, setAuditLogs] = useState(() => {
    const s = localStorage.getItem('qlts_audit_logs');
    if (s) return JSON.parse(s);
    return hasIdbReady ? [] : INITIAL_AUDIT_LOGS;
  });

  // Sự kiện biến động sổ kiểm kê hằng năm (Mẫu C53-HD) & Cấu hình lưu trữ lịch sử theo năm
  const [c53Events, setC53Events] = useState(() => {
    try {
      const s = localStorage.getItem('qlts_c53_events');
      return s ? JSON.parse(s) : [];
    } catch {
      return [];
    }
  });

  const getDefaultReportYear = (ledgerYear = new Date().getFullYear()) => {
    const base = Math.max(Number(ledgerYear) || new Date().getFullYear(), new Date().getFullYear());
    return base + 1;
  };

  const normalizeC53Config = (rawCfg) => {
    const baseLedgerYear = Number(rawCfg?.activeLedgerYear) || new Date().getFullYear();
    const defaultReportYear = getDefaultReportYear(baseLedgerYear);
    return {
      activeLedgerYear: baseLedgerYear,
      activeReportYear: Number(rawCfg?.activeReportYear) || defaultReportYear,
      committeeByYear: rawCfg?.committeeByYear || {},
      deptMetaByYear: rawCfg?.deptMetaByYear || {},
      archivedSnapshots: Array.isArray(rawCfg?.archivedSnapshots) ? rawCfg.archivedSnapshots : []
    };
  };

  const [c53Config, setC53Config] = useState(() => {
    try {
      const s = localStorage.getItem('qlts_c53_config');
      return normalizeC53Config(s ? JSON.parse(s) : null);
    } catch {
      return normalizeC53Config(null);
    }
  });

  const [c53TargetDept, setC53TargetDept] = useState('');

  // Bộ lọc đồng bộ toàn hệ thống (giữ nguyên khi chuyển qua lại giữa Danh mục, C53, Tạo phiếu và các phần khác)
  const [sharedFilters, setSharedFilters] = useState(() => {
    try {
      const saved = sessionStorage.getItem('qlts_shared_filters');
      if (saved) {
        return { ...DEFAULT_SHARED_FILTERS, ...JSON.parse(saved) };
      }
    } catch {
      // ignore sessionStorage errors
    }
    return { ...DEFAULT_SHARED_FILTERS };
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('qlts_shared_filters', JSON.stringify(sharedFilters));
    } catch {
      // ignore sessionStorage errors
    }
  }, [sharedFilters]);

  const prevUserKeyRef = useRef(currentUser?.id || currentUser?.username || null);
  useEffect(() => {
    const nextUserKey = currentUser?.id || currentUser?.username || null;
    if (prevUserKeyRef.current && nextUserKey && prevUserKeyRef.current !== nextUserKey) {
      setSharedFilters({ ...DEFAULT_SHARED_FILTERS });
    }
    prevUserKeyRef.current = nextUserKey;
  }, [currentUser]);

  const updateSharedFilter = useCallback((patchOrFn) => {
    setSharedFilters(prev => {
      const patch = typeof patchOrFn === 'function' ? patchOrFn(prev) : patchOrFn;
      if (!patch || typeof patch !== 'object') return prev;
      return { ...prev, ...patch };
    });
  }, []);

  const resetSharedFilters = useCallback(() => {
    setSharedFilters(prev => ({
      ...DEFAULT_SHARED_FILTERS,
      inventoryYear: prev.inventoryYear,
      c53Year: prev.c53Year,
      c53GroupMode: prev.c53GroupMode,
      reportType: prev.reportType
    }));
  }, []);

  // Thùng rác (lưu tạm tài sản / phòng ban / vị trí đã xóa trong 30 ngày)
  const [trash, setTrash] = useState(() => {
    try {
      const s = localStorage.getItem('qlts_trash');
      return s ? pruneExpiredTrash(JSON.parse(s)) : [];
    } catch {
      return [];
    }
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

  // Tự động kiểm tra và chuẩn hóa (auto-heal) toàn bộ dữ liệu tài sản (chỉ chạy sau khi initSync xong)
  useEffect(() => {
    if (!isInitializedRef.current) return;
    let hasDirtyData = false;
    let eventLocByAssetId = null;

    const getEventLocMap = () => {
      if (eventLocByAssetId) return eventLocByAssetId;
      eventLocByAssetId = new Map();
      if (Array.isArray(c53Events)) {
        for (let i = c53Events.length - 1; i >= 0; i--) {
          const ev = c53Events[i];
          if (!ev?.assetId || eventLocByAssetId.has(ev.assetId)) continue;
          if (!isUnassignedLocationPath(ev.locationPath)) {
            eventLocByAssetId.set(ev.assetId, cleanText(ev.locationPath));
          }
        }
      }
      return eventLocByAssetId;
    };

    const healed = assets.map(a => {
      let clean = sanitizeAsset(a);
      if (isFrequentlyTransferredCategory(clean) && isUnassignedLocationPath(clean.locationPath)) {
        const recovered =
          getEventLocMap().get(clean.id) ||
          inferDepartmentLocationPath(clean.departmentName, assets, locations);
        if (recovered) {
          clean = { ...clean, locationPath: recovered };
        }
      }
      if (
        clean.exportYear !== a.exportYear ||
        clean.importYear !== a.importYear ||
        clean.status !== a.status ||
        clean.condition !== a.condition ||
        clean.departmentName !== a.departmentName ||
        clean.locationPath !== a.locationPath ||
        clean.type !== a.type ||
        clean.assetCategory !== a.assetCategory ||
        clean.name !== a.name
      ) {
        hasDirtyData = true;
        return clean;
      }
      return a;
    });

    if (hasDirtyData) {
      setAssets(healed);
    }
  }, [assets, c53Events, locations]);

  // Cấu hình nhẹ giữ ở localStorage (< 5KB); dữ liệu lớn lưu vào IndexedDB trong effect đồng bộ
  useEffect(() => { safeLocalStorageSetJSON('qlts_c53_config', c53Config); }, [c53Config]);
  useEffect(() => { safeLocalStorageSetJSON('qlts_asset_types', assetTypeOptions); }, [assetTypeOptions]);
  useEffect(() => { safeLocalStorageSetJSON('qlts_conditions', conditionOptions); }, [conditionOptions]);
  useEffect(() => { safeLocalStorageSetJSON('qlts_statuses', statusOptions); }, [statusOptions]);

  // ========================================================
  // HỆ THỐNG ĐỒNG BỘ DỮ LIỆU ĐA THIẾT BỊ (SUPABASE CLOUD & LOCAL SYNC)
  // ========================================================
  const [syncStatus, setSyncStatus] = useState('syncing'); // 'synced' | 'syncing' | 'offline' | 'error' | 'conflict'
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [syncError, setSyncError] = useState(null);
  const [hasPendingUnsynced, setHasPendingUnsynced] = useState(false);
  const [syncConflictInfo, setSyncConflictInfo] = useState(null);
  const [syncEngine, setSyncEngine] = useState(() => isSupabaseEnabled() ? 'supabase' : 'local');
  const [engineReloadKey, setEngineReloadKey] = useState(0);
  const [incomingSyncTick, setIncomingSyncTick] = useState(0);

  const isIncomingSyncRef = useRef(false);
  const isInitializedRef = useRef(false);
  const lastSyncTimeRef = useRef(Number(localStorage.getItem('qlts_last_updated') || 0));
  const serverKnownLastUpdatedRef = useRef(0);
  const v4SliceMetaRef = useRef({});
  const sliceBuilderCacheRef = useRef(null);
  const idbSliceFingerprintsRef = useRef({});
  const latestPrecomputedSlicesRef = useRef(null);
  const hasPendingLocalChangesRef = useRef(false);
  const latestPayloadRef = useRef(null);
  const configOptionsRef = useRef({ c53Config, assetTypeOptions, conditionOptions, statusOptions });
  useEffect(() => {
    configOptionsRef.current = { c53Config, assetTypeOptions, conditionOptions, statusOptions };
  }, [c53Config, assetTypeOptions, conditionOptions, statusOptions]);
  const isPushingRef = useRef(false);

  // Kích hoạt nạp lại engine đồng bộ khi người dùng đổi cấu hình
  const reconnectSyncEngine = useCallback(() => {
    const isSupa = isSupabaseEnabled();
    setSyncEngine(isSupa ? 'supabase' : 'local');
    isInitializedRef.current = false;
    setEngineReloadKey(k => k + 1);
  }, []);

  // Áp dụng dữ liệu từ máy chủ trung tâm / Supabase (hoặc cache IndexedDB) vào React state
  const applyServerData = useCallback((serverData, options = {}) => {
    if (!serverData) return;
    const { fromCache = false } = options;
    isIncomingSyncRef.current = true;
    if (!fromCache) {
      hasPendingLocalChangesRef.current = false;
      setHasPendingUnsynced(false);
      setSyncConflictInfo(null);
      safeLocalStorageSet('qlts_pending_push', '0');
    }

    const nextAssets = Array.isArray(serverData.assets) ? sanitizeAssetList(serverData.assets) : null;
    const nextDepartments = Array.isArray(serverData.departments) ? serverData.departments : null;
    const nextLocations = Array.isArray(serverData.locations) ? deduplicateAndMergeLocationTree(serverData.locations) : null;
    const nextTransfers = Array.isArray(serverData.transfers) ? serverData.transfers : null;
    const nextRecalls = Array.isArray(serverData.recalls) ? serverData.recalls : null;
    const nextLiquidations = Array.isArray(serverData.liquidations) ? serverData.liquidations : null;
    const nextInventorySessions = Array.isArray(serverData.inventorySessions) ? serverData.inventorySessions : null;
    const nextAuditLogs = Array.isArray(serverData.auditLogs) ? serverData.auditLogs : null;
    const nextC53Events = Array.isArray(serverData.c53Events) ? serverData.c53Events : null;
    const nextTrash = Array.isArray(serverData.trash) ? pruneExpiredTrash(serverData.trash) : null;

    if (nextAssets) setAssets(nextAssets);
    if (nextDepartments) setDepartments(nextDepartments);
    if (nextLocations) setLocations(nextLocations);
    if (nextTransfers) setTransfers(nextTransfers);
    if (nextRecalls) setRecalls(nextRecalls);
    if (nextLiquidations) setLiquidations(nextLiquidations);
    if (nextInventorySessions) setInventorySessions(nextInventorySessions);
    if (nextAuditLogs) setAuditLogs(nextAuditLogs);
    if (nextC53Events) setC53Events(nextC53Events);
    if (serverData.c53Config && typeof serverData.c53Config === 'object') {
      setC53Config(prev => normalizeC53Config({
        ...prev,
        ...serverData.c53Config
      }));
    }
    if (nextTrash) setTrash(nextTrash);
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
    if (serverData._v4SliceMeta && typeof serverData._v4SliceMeta === 'object') {
      v4SliceMetaRef.current = serverData._v4SliceMeta;
    }

    const prevLatest = latestPayloadRef.current || {};
    const cfgOpts = configOptionsRef.current;
    const assembledLatest = {
      assets: nextAssets || prevLatest.assets || [],
      departments: nextDepartments || prevLatest.departments || [],
      locations: nextLocations || prevLatest.locations || [],
      transfers: nextTransfers || prevLatest.transfers || [],
      recalls: nextRecalls || prevLatest.recalls || [],
      liquidations: nextLiquidations || prevLatest.liquidations || [],
      inventorySessions: nextInventorySessions || prevLatest.inventorySessions || [],
      auditLogs: nextAuditLogs || prevLatest.auditLogs || [],
      c53Events: nextC53Events || prevLatest.c53Events || [],
      c53Config: serverData.c53Config && typeof serverData.c53Config === 'object' ? normalizeC53Config(serverData.c53Config) : cfgOpts.c53Config,
      trash: nextTrash || prevLatest.trash || [],
      assetTypeOptions: Array.isArray(serverData.assetTypeOptions) && serverData.assetTypeOptions.length > 0 ? serverData.assetTypeOptions : cfgOpts.assetTypeOptions,
      conditionOptions: Array.isArray(serverData.conditionOptions) && serverData.conditionOptions.length > 0 ? serverData.conditionOptions : cfgOpts.conditionOptions,
      statusOptions: Array.isArray(serverData.statusOptions) && serverData.statusOptions.length > 0 ? serverData.statusOptions : cfgOpts.statusOptions,
      lastUpdated: t
    };
    latestPayloadRef.current = assembledLatest;

    const { slices: slicesForIdb, cache: nextBuilderCache } = buildV4SlicesIncremental(
      assembledLatest,
      v4SliceMetaRef.current,
      sliceBuilderCacheRef.current
    );
    sliceBuilderCacheRef.current = nextBuilderCache;
    latestPrecomputedSlicesRef.current = slicesForIdb;

    if (fromCache) {
      for (const [id, s] of Object.entries(slicesForIdb)) {
        idbSliceFingerprintsRef.current[id] = s.fingerprint;
      }
    } else {
      serverKnownLastUpdatedRef.current = Number(serverData.lastUpdated) || t;
      safeLocalStorageSet('qlts_last_updated', String(t));
      setLastSyncTime(t);
      setSyncStatus('synced');
      setSyncError(null);

      const dirtyForIdb = {};
      for (const [id, s] of Object.entries(slicesForIdb)) {
        if (idbSliceFingerprintsRef.current[id] !== s.fingerprint) {
          dirtyForIdb[id] = s.data;
          idbSliceFingerprintsRef.current[id] = s.fingerprint;
        }
      }

      saveDirtySlicesToIdb(dirtyForIdb, Object.keys(slicesForIdb), {
        lastUpdated: t,
        hasPendingPush: false,
        _v4SliceMeta: v4SliceMetaRef.current
      }).then((ok) => {
        if (ok) safeLocalStorageSet('qlts_idb_ready', '1');
      });
    }

    // Đảm bảo commit này chạy qua Effect #2 với isIncomingSyncRef.current === true (không dùng setTimeout dễ bị race)
    setIncomingSyncTick(n => n + 1);
  }, []);

  // 1. Khởi tạo ban đầu: Nạp cache IndexedDB, kết nối Supabase Cloud hoặc Server LAN và đồng bộ 2 chiều an toàn
  useEffect(() => {
    let mounted = true;

    async function initSync() {
      setSyncStatus('syncing');
      let cachedSnap = null;
      try {
        const rawCached = await loadCachedDatabaseFromIdb();
        if (!mounted) return;

        if (rawCached && rawCached.format === 'v4_slices' && Array.isArray(rawCached.sliceRows)) {
          const assembled = assemblePayloadFromV4Rows(rawCached.sliceRows);
          cachedSnap = {
            ...assembled,
            lastUpdated: rawCached.lastUpdated || assembled.lastUpdated,
            hasPendingPush: Boolean(rawCached.hasPendingPush),
            _v4SliceMeta: rawCached._v4SliceMeta || assembled._v4SliceMeta
          };
        } else {
          cachedSnap = rawCached;
        }

        // Hiển thị nhanh dữ liệu từ IndexedDB (nếu có) trước khi nhận phản hồi từ Server
        if (
          cachedSnap &&
          ((Array.isArray(cachedSnap.assets) && cachedSnap.assets.length > 0) ||
            (Array.isArray(cachedSnap.departments) && cachedSnap.departments.length > 0))
        ) {
          applyServerData(cachedSnap, { fromCache: true });
          safeLocalStorageSet('qlts_idb_ready', '1');
        }

        let serverData = null;
        let usedIncrementalZeroFetch = false;

        if (syncEngine === 'supabase') {
          const cachedMeta = cachedSnap?._v4SliceMeta;
          const canCheckIncremental =
            cachedMeta &&
            typeof cachedMeta === 'object' &&
            Object.keys(cachedMeta).length > 0 &&
            !cachedSnap?.hasPendingPush &&
            Array.isArray(cachedSnap?.assets);

          if (canCheckIncremental) {
            try {
              const inc = await fetchChangedV4Slices(cachedMeta);
              if (!mounted) return;
              if (inc && Array.isArray(inc.versionRows) && inc.versionRows.length > 0) {
                if (!inc.changed) {
                  usedIncrementalZeroFetch = true;
                  v4SliceMetaRef.current = cachedMeta;
                  serverKnownLastUpdatedRef.current = Number(cachedSnap.lastUpdated) || 0;
                  setLastSyncTime(Number(cachedSnap.lastUpdated) || Date.now());
                  setSyncStatus('synced');
                  setSyncError(null);
                  ensureDailySupabaseBackup(cachedSnap);
                } else {
                  serverData = mergeChangedV4RowsIntoPayload(cachedSnap, cachedMeta, inc.changedRows);
                }
              }
            } catch {
              // Fallback tải đầy đủ nếu kiểm tra tăng dần gặp lỗi
            }
          }

          if (!usedIncrementalZeroFetch && !serverData) {
            serverData = await fetchDataFromSupabase();
          }
        } else {
          serverData = await fetchServerData();
        }

        if (!mounted) return;

        if (usedIncrementalZeroFetch) {
          return;
        }

        const serverHasData = serverData && (
          (serverData.assets && serverData.assets.length > 0) ||
          (serverData.departments && serverData.departments.length > 0) ||
          (serverData.lastUpdated && serverData.lastUpdated > 0)
        );

        const cachedAssetsCount = Array.isArray(cachedSnap?.assets) ? cachedSnap.assets.length : 0;
        const cachedDeptsCount = Array.isArray(cachedSnap?.departments) ? cachedSnap.departments.length : 0;
        const hasValidPendingSnapshot =
          cachedSnap?.hasPendingPush === true &&
          (cachedAssetsCount > 0 || cachedDeptsCount > 0);
        const localLastTs = Number(cachedSnap?.lastUpdated || 0);
        const serverLastTs = Number(serverData?.lastUpdated || 0);

        if (hasValidPendingSnapshot && localLastTs > serverLastTs) {
          // Chỉ đẩy bản cục bộ lên khi IndexedDB đã lưu trọn vẹn thay đổi chưa đồng bộ mới hơn Server
          const pushTs = Date.now();
          lastSyncTimeRef.current = pushTs;
          const preservedAuditLogs =
            Array.isArray(cachedSnap.auditLogs) && cachedSnap.auditLogs.length > 0
              ? cachedSnap.auditLogs
              : (Array.isArray(serverData?.auditLogs) ? serverData.auditLogs : auditLogs);

          const payload = {
            assets: cachedSnap.assets || assets,
            departments: cachedSnap.departments || departments,
            locations: cachedSnap.locations || locations,
            transfers: cachedSnap.transfers || transfers,
            recalls: cachedSnap.recalls || recalls,
            liquidations: cachedSnap.liquidations || liquidations,
            inventorySessions: cachedSnap.inventorySessions || inventorySessions,
            auditLogs: preservedAuditLogs,
            c53Events: cachedSnap.c53Events || c53Events,
            c53Config,
            trash: cachedSnap.trash || trash,
            assetTypeOptions,
            conditionOptions,
            statusOptions,
            lastUpdated: pushTs
          };

          if (syncEngine === 'supabase') {
            const res = await pushDirtySlicesToSupabase(payload, v4SliceMetaRef.current, {
              force: Object.keys(v4SliceMetaRef.current).length === 0
            });
            if (res?.updatedSliceMeta) v4SliceMetaRef.current = res.updatedSliceMeta;
            serverKnownLastUpdatedRef.current = Number(res?.lastUpdated) || pushTs;
          } else {
            await pushServerData(payload);
          }
          if (!mounted) return;
          applyServerData({ ...payload, _v4SliceMeta: v4SliceMetaRef.current });
        } else if (serverHasData) {
          // Máy chủ/Cloud đã có dữ liệu -> nạp dữ liệu mới nhất vào thiết bị này
          serverKnownLastUpdatedRef.current = Number(serverData?.lastUpdated) || 0;
          if (syncEngine === 'supabase') {
            ensureDailySupabaseBackup(serverData);
          }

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
              const res = await pushDirtySlicesToSupabase(healedPayload, v4SliceMetaRef.current);
              if (res?.updatedSliceMeta) v4SliceMetaRef.current = res.updatedSliceMeta;
              serverKnownLastUpdatedRef.current = Number(res?.lastUpdated) || pushTs;
            } else {
              await pushServerData(healedPayload);
            }
            safeLocalStorageSet('qlts_last_updated', String(pushTs));
            setLastSyncTime(pushTs);
          }
        } else if (cachedAssetsCount > 0 || cachedDeptsCount > 0) {
          // Máy chủ trống nhưng thiết bị đã có dữ liệu hợp lệ -> đẩy lên làm dữ liệu gốc
          const pushTs = Date.now();
          lastSyncTimeRef.current = pushTs;
          const payload = {
            assets: cachedSnap.assets || assets,
            departments: cachedSnap.departments || departments,
            locations: cachedSnap.locations || locations,
            transfers: cachedSnap.transfers || transfers,
            recalls: cachedSnap.recalls || recalls,
            liquidations: cachedSnap.liquidations || liquidations,
            inventorySessions: cachedSnap.inventorySessions || inventorySessions,
            auditLogs: cachedSnap.auditLogs || auditLogs,
            c53Events: cachedSnap.c53Events || c53Events,
            c53Config,
            trash: cachedSnap.trash || trash,
            assetTypeOptions,
            conditionOptions,
            statusOptions,
            lastUpdated: pushTs
          };

          if (syncEngine === 'supabase') {
            const res = await pushDataToSupabase(payload, { force: true });
            serverKnownLastUpdatedRef.current = Number(res?.lastUpdated) || pushTs;
          } else {
            await pushServerData(payload);
          }
          if (!mounted) return;
          applyServerData(payload);
        } else {
          const nowTs = Date.now();
          lastSyncTimeRef.current = nowTs;
          setSyncStatus('synced');
          setLastSyncTime(nowTs);
        }
      } catch (err) {
        console.warn(`[Sync][${syncEngine}] Lỗi kết nối khởi tạo:`, err.message);
        if (mounted) {
          if (err instanceof SyncConflictError || err?.code === 'SYNC_CONFLICT') {
            hasPendingLocalChangesRef.current = true;
            setHasPendingUnsynced(true);
            setSyncConflictInfo({ serverLastUpdated: err.serverLastUpdated || 0 });
            setSyncStatus('conflict');
            setSyncError(err.message);
          } else {
            setSyncStatus('offline');
            setSyncError(err.message);
          }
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

  // Hàm đẩy dữ liệu an toàn theo từng mảnh thay đổi kèm Optimistic Locking
  const executePush = useCallback(async (basePayload, { force = false } = {}) => {
    if (!basePayload || isPushingRef.current) return { skipped: true };
    isPushingRef.current = true;
    let shouldFollowUp = false;
    try {
      setSyncStatus('syncing');
      const pushTs = Date.now();
      lastSyncTimeRef.current = pushTs;
      safeLocalStorageSet('qlts_last_updated', String(pushTs));
      const pushPayload = { ...basePayload, lastUpdated: pushTs };
      const precomputedSlices = !force ? latestPrecomputedSlicesRef.current : null;

      const res = syncEngine === 'supabase'
        ? await pushDirtySlicesToSupabase(pushPayload, v4SliceMetaRef.current, {
            force,
            precomputedSlices
          })
        : await pushServerData(pushPayload);

      if (res && res.status === 'ok') {
        if (res.updatedSliceMeta) {
          v4SliceMetaRef.current = res.updatedSliceMeta;
        }
        const finalTs = Number(res.lastUpdated) || pushTs;
        serverKnownLastUpdatedRef.current = finalTs;

        // Chỉ xóa cờ pending nếu không có thay đổi mới hơn phát sinh trong lúc đang gửi
        if (lastSyncTimeRef.current <= pushTs) {
          lastSyncTimeRef.current = finalTs;
          hasPendingLocalChangesRef.current = false;
          setHasPendingUnsynced(false);
          setSyncConflictInfo(null);
          safeLocalStorageSet('qlts_pending_push', '0');
          safeLocalStorageSet('qlts_last_updated', String(finalTs));
          markIdbSyncClean(finalTs, v4SliceMetaRef.current, Object.keys(v4SliceMetaRef.current));
        } else {
          shouldFollowUp = true;
        }
        setLastSyncTime(finalTs);
        setSyncStatus('synced');
        setSyncError(null);
        return { success: true };
      }
      return { success: false };
    } catch (err) {
      if (err?.partialSliceMeta) {
        v4SliceMetaRef.current = err.partialSliceMeta;
      }
      if (err instanceof SyncConflictError || err?.code === 'SYNC_CONFLICT') {
        setSyncConflictInfo({ serverLastUpdated: err.serverLastUpdated || 0 });
        setSyncStatus('conflict');
        setSyncError(err.message);
      } else {
        setSyncStatus('offline');
        setSyncError(err.message);
      }
      return { success: false, error: err.message };
    } finally {
      isPushingRef.current = false;
      if (shouldFollowUp && latestPayloadRef.current) {
        setTimeout(() => {
          if (hasPendingLocalChangesRef.current && !isPushingRef.current) {
            executePush(latestPayloadRef.current);
          }
        }, 80);
      }
    }
  }, [syncEngine]);

  // 2. Lưu CHỈ mảnh thay đổi vào IndexedDB (~100 KB) & đẩy lên Cloud nhanh (Debounce 100ms)
  useEffect(() => {
    if (!isInitializedRef.current) return;
    if (isIncomingSyncRef.current) return;

    const changeTs = Date.now();
    hasPendingLocalChangesRef.current = true;
    setHasPendingUnsynced(true);
    lastSyncTimeRef.current = changeTs;
    safeLocalStorageSet('qlts_pending_push', '1');
    safeLocalStorageSet('qlts_last_updated', String(changeTs));

    const payload = {
      assets,
      departments,
      locations,
      transfers,
      recalls,
      liquidations,
      inventorySessions,
      auditLogs,
      c53Events,
      c53Config,
      trash,
      assetTypeOptions,
      conditionOptions,
      statusOptions,
      lastUpdated: changeTs
    };
    latestPayloadRef.current = payload;

    const { slices, cache: nextBuilderCache } = buildV4SlicesIncremental(
      payload,
      v4SliceMetaRef.current,
      sliceBuilderCacheRef.current
    );
    sliceBuilderCacheRef.current = nextBuilderCache;
    latestPrecomputedSlicesRef.current = slices;

    const dirtyForIdb = {};
    for (const [id, s] of Object.entries(slices)) {
      if (idbSliceFingerprintsRef.current[id] !== s.fingerprint) {
        dirtyForIdb[id] = s.data;
        idbSliceFingerprintsRef.current[id] = s.fingerprint;
      }
    }

    if (syncEngine === 'supabase') {
      saveDirtySlicesToIdb(dirtyForIdb, Object.keys(slices), {
        lastUpdated: changeTs,
        hasPendingPush: true,
        _v4SliceMeta: v4SliceMetaRef.current
      }).then((ok) => {
        if (ok) safeLocalStorageSet('qlts_idb_ready', '1');
      });
    } else {
      saveCachedDatabaseToIdb({
        assets,
        departments,
        locations,
        transfers,
        recalls,
        liquidations,
        inventorySessions,
        auditLogs,
        c53Events,
        trash,
        lastUpdated: changeTs,
        hasPendingPush: true
      }).then((ok) => {
        if (ok) safeLocalStorageSet('qlts_idb_ready', '1');
      });
    }

    const timer = setTimeout(() => {
      executePush(latestPayloadRef.current);
    }, 40);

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
    c53Events,
    c53Config,
    trash,
    assetTypeOptions,
    conditionOptions,
    statusOptions,
    syncEngine,
    incomingSyncTick,
    executePush
  ]);

  // Giải phóng cờ isIncomingSyncRef sau khi Effect #2 đã chạy xong trong cùng commit
  useEffect(() => {
    if (isIncomingSyncRef.current) {
      isIncomingSyncRef.current = false;
    }
  }, [
    assets,
    departments,
    locations,
    transfers,
    recalls,
    liquidations,
    inventorySessions,
    auditLogs,
    c53Events,
    c53Config,
    trash,
    assetTypeOptions,
    conditionOptions,
    statusOptions,
    syncEngine,
    incomingSyncTick
  ]);

  // 3. Cơ chế đồng bộ nhận dữ liệu từ các thiết bị khác:
  // - Nếu là Supabase: Kích hoạt WebSocket Realtime (Độ trễ < 200ms)
  // - Nếu là Server LAN/Local: Dùng Polling kiểm tra phiên bản định kỳ mỗi 2.5s
  useEffect(() => {
    let active = true;

    if (syncEngine === 'supabase') {
      const unsubscribe = subscribeToSupabaseRealtime(
        async (eventInfo) => {
          if (!active || !isInitializedRef.current || hasPendingLocalChangesRef.current || !eventInfo) return;

          if (eventInfo.kind === 'v4_slice') {
            const knownTs = Number(v4SliceMetaRef.current?.[eventInfo.id]?.lastUpdated || 0);
            if (eventInfo.lastUpdated <= knownTs) return;

            const basePayload = latestPayloadRef.current;
            if (basePayload && eventInfo.row?.data !== undefined) {
              const merged = mergeChangedV4RowsIntoPayload(
                basePayload,
                v4SliceMetaRef.current,
                [eventInfo.row]
              );
              applyServerData(merged);
              return;
            }

            try {
              const inc = await fetchChangedV4Slices(v4SliceMetaRef.current);
              if (!active || hasPendingLocalChangesRef.current) return;
              if (inc.changed && inc.changedRows.length > 0 && latestPayloadRef.current) {
                const merged = mergeChangedV4RowsIntoPayload(
                  latestPayloadRef.current,
                  v4SliceMetaRef.current,
                  inc.changedRows
                );
                applyServerData(merged);
              }
            } catch {
              // ignore transient realtime fetch failure
            }
            return;
          }

          if (eventInfo.kind === 'legacy_main' && eventInfo.data?.lastUpdated > (lastSyncTimeRef.current || 0)) {
            if (Object.keys(v4SliceMetaRef.current || {}).length === 0) {
              applyServerData(eventInfo.data);
            }
          }
        },
        (channelStatus) => {
          if (!active) return;
          if (channelStatus === 'SUBSCRIBED') {
            if (!hasPendingLocalChangesRef.current) {
              setSyncStatus('synced');
              setSyncError(null);
            }
          } else if (channelStatus === 'CHANNEL_ERROR' || channelStatus === 'TIMED_OUT') {
            if (hasPendingLocalChangesRef.current) {
              setSyncStatus('offline');
            }
          }
        }
      );

      // Đồng bộ lại khi quay lại tab / mở khóa màn hình điện thoại (chỉ tải mảnh thay đổi)
      const handleVisibilityChange = async () => {
        if (document.visibilityState === 'visible' && isInitializedRef.current && !hasPendingLocalChangesRef.current) {
          try {
            if (Object.keys(v4SliceMetaRef.current || {}).length > 0 && latestPayloadRef.current) {
              const inc = await fetchChangedV4Slices(v4SliceMetaRef.current);
              if (active && !hasPendingLocalChangesRef.current && inc.changed && inc.changedRows.length > 0) {
                const merged = mergeChangedV4RowsIntoPayload(
                  latestPayloadRef.current,
                  v4SliceMetaRef.current,
                  inc.changedRows
                );
                applyServerData(merged);
              }
            } else {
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

  // Tự động thử đồng bộ lại mỗi 8 giây nếu có thay đổi chưa lên Cloud (mất mạng / timeout)
  const retryPendingSync = useCallback(async () => {
    if (!hasPendingLocalChangesRef.current || isPushingRef.current) return { skipped: true };
    const payload = latestPayloadRef.current || {
      assets,
      departments,
      locations,
      transfers,
      recalls,
      liquidations,
      inventorySessions,
      auditLogs,
      c53Events,
      c53Config,
      trash,
      assetTypeOptions,
      conditionOptions,
      statusOptions,
      lastUpdated: Date.now()
    };
    return executePush(payload);
  }, [
    assets,
    departments,
    locations,
    transfers,
    recalls,
    liquidations,
    inventorySessions,
    auditLogs,
    c53Events,
    c53Config,
    trash,
    assetTypeOptions,
    conditionOptions,
    statusOptions,
    executePush
  ]);

  useEffect(() => {
    if (!hasPendingUnsynced || syncStatus === 'conflict' || syncStatus === 'syncing') return;

    const intervalId = setInterval(() => {
      if (hasPendingLocalChangesRef.current && !isPushingRef.current) {
        retryPendingSync();
      }
    }, 8000);

    const handleOnline = () => {
      if (hasPendingLocalChangesRef.current && !isPushingRef.current) {
        retryPendingSync();
      }
    };

    window.addEventListener('online', handleOnline);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener('online', handleOnline);
    };
  }, [hasPendingUnsynced, syncStatus, retryPendingSync]);

  // Cảnh báo nếu người dùng đóng/tải lại trang khi còn thay đổi chưa đồng bộ lên Cloud
  useEffect(() => {
    if (!hasPendingUnsynced && syncStatus !== 'syncing' && syncStatus !== 'conflict') return;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasPendingUnsynced, syncStatus]);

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
      c53Events,
      c53Config,
      trash,
      assetTypeOptions,
      conditionOptions,
      statusOptions,
      lastUpdated: pushTs
    };
    return executePush(payload, { force: true });
  };

  const resolveConflictUseServer = async () => {
    return syncNow();
  };

  const resolveConflictForcePush = async () => {
    return forcePushToServer();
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
      c53Events,
      c53Config,
      trash,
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

  // Helper tạo bản chụp thông tin tài sản cho sổ lịch sử kiểm kê C53-HD
  const buildC53AssetSnapshot = (a) => {
    const validUseYear = resolveValidYear(a?.c53UseYear);
    return {
      code: cleanText(a?.code),
      name: cleanText(a?.name),
      unit: cleanText(a?.unit) || 'Cái',
      assetCategory: canonicalAssetCategory(a?.assetCategory),
      currentUser: cleanText(a?.currentUser),
      responsiblePerson: cleanText(a?.responsiblePerson),
      c53UseYear: validUseYear ? String(validUseYear) : '',
      importYear: a?.importYear || a?.purchaseYear || null,
      cost: Number(a?.cost) || 0,
      remainingPercent: a?.remainingPercent ?? '',
      notes: cleanText(a?.notes)
    };
  };

  // Helper xác định Năm Biên bản C53-HD mà thao tác cập nhật sẽ ghi nhận vào
  // VD: Cập nhật trong năm 2026 -> ghi nhận vào Biên bản năm 2027 (giữ nguyên dữ liệu Biên bản năm 2026)
  const resolveC53EventYear = (dateStr, fallbackYear = null) => {
    const dateYear = extractYearFromDate(dateStr, fallbackYear || new Date().getFullYear());
    const reportYear = Number(c53Config?.activeReportYear) || getDefaultReportYear(c53Config?.activeLedgerYear);
    return Math.max(dateYear, reportYear);
  };

  // =========== CẤU HÌNH & LƯU TRỮ LỊCH SỬ BIÊN BẢN KIỂM KÊ C53-HD ===========
  const updateC53CommitteeForYear = (year, committeeData) => {
    const yKey = String(Number(year) || new Date().getFullYear());
    setC53Config(prev => ({
      ...prev,
      committeeByYear: {
        ...(prev.committeeByYear || {}),
        [yKey]: {
          ...((prev.committeeByYear || {})[yKey] || {}),
          ...committeeData
        }
      }
    }));
    showToast(`Đã lưu cấu hình Ban kiểm kê & Thời điểm năm ${yKey}`, 'success', { title: 'Lưu cấu hình C53-HD' });
    addAuditLog('Cập nhật Ban kiểm kê C53-HD', `Năm ${yKey}`, 'Chỉnh sửa thông tin Ban kiểm kê / Thời điểm kiểm kê');
  };

  const updateC53DeptMeta = (year, deptKey, patch) => {
    const yKey = String(Number(year) || new Date().getFullYear());
    const dKey = cleanText(deptKey).toLowerCase() || 'default';
    const fullKey = `${yKey}|||${dKey}`;
    const mergeKeyMap = (base = {}, patchMap = null) => {
      if (!patchMap) return { ...base };
      const next = { ...base };
      Object.entries(patchMap).forEach(([k, v]) => {
        if (v === undefined || v === null) {
          delete next[k];
        } else {
          next[k] = v;
        }
      });
      return next;
    };
    setC53Config(prev => {
      const existing = (prev.deptMetaByYear || {})[fullKey] || {};
      return {
        ...prev,
        deptMetaByYear: {
          ...(prev.deptMetaByYear || {}),
          [fullKey]: {
            ...existing,
            ...patch,
            customNotesByRowKey: mergeKeyMap(existing.customNotesByRowKey, patch.customNotesByRowKey),
            customRemainingPctByRowKey: mergeKeyMap(existing.customRemainingPctByRowKey, patch.customRemainingPctByRowKey),
            customUseYearByRowKey: mergeKeyMap(existing.customUseYearByRowKey, patch.customUseYearByRowKey)
          }
        }
      };
    });
  };

  const archiveAndRolloverC53Year = ({
    year,
    dataYear = null,
    advanceToNextYear = false,
    deptId = '',
    deptName = 'Toàn trường',
    summary = {},
    snapshotData = null
  }) => {
    const yNum = Number(year) || Number(c53Config?.activeReportYear) || getDefaultReportYear();
    const dNum = Number(dataYear) || yNum;
    const snapEntry = {
      id: `snap-${Date.now()}`,
      year: yNum,
      dataYear: dNum,
      deptId: cleanText(deptId),
      deptName,
      savedAt: new Date().toISOString(),
      savedBy: currentUser ? currentUser.name : 'Hệ thống',
      summary,
      ...(snapshotData ? { snapshotData } : {})
    };

    setC53Config(prev => ({
      ...prev,
      activeLedgerYear: advanceToNextYear
        ? Math.max(Number(prev.activeLedgerYear) || yNum, yNum)
        : (prev.activeLedgerYear || new Date().getFullYear()),
      activeReportYear: advanceToNextYear
        ? Math.max(Number(prev.activeReportYear) || yNum, yNum + 1)
        : (prev.activeReportYear || yNum),
      archivedSnapshots: [snapEntry, ...(prev.archivedSnapshots || [])]
    }));

    // Nếu chốt sổ chuyển sang năm kế tiếp -> đánh dấu các tài sản điều chuyển từ năm <= yNum đã hoàn tất chuyển vị trí
    if (advanceToNextYear) {
      setAssets(prev => prev.map(a => {
        if (a?.transferOrigin && !a.transferOrigin.settled) {
          const tfYear = Number(a.transferOrigin.transferYear) || extractYearFromDate(a.transferOrigin.transferDate, yNum);
          if (tfYear <= yNum) {
            return sanitizeAsset({
              ...a,
              transferOrigin: {
                ...a.transferOrigin,
                settled: true
              }
            });
          }
        }
        return a;
      }));
      showToast(
        `Đã lưu lịch sử Form năm ${yNum} & kết chuyển số liệu sang năm ${yNum + 1} (Theo kiểm kê -> Theo sổ kế toán)`,
        'success',
        { title: `Chốt sổ sang năm ${yNum + 1}` }
      );
      addAuditLog(
        'Chốt sổ kiểm kê năm',
        `Năm ${yNum} -> ${yNum + 1}`,
        `Lưu lịch sử C53-HD năm ${yNum} & chuyển giao sang năm ${yNum + 1}`
      );
    } else {
      showToast(`Đã lưu bản ghi lịch sử Biên bản C53-HD năm ${yNum} (${deptName})`, 'success', { title: `Đã lưu cho năm ${yNum}` });
      addAuditLog('Lưu lịch sử Form C53-HD', `${deptName} - Năm ${yNum}`, 'Lưu bản ghi lịch sử kiểm kê');
    }
  };

  const reopenC53Year = (yearToReopen) => {
    if (!isSuperAdmin) return;
    const yNum = Number(yearToReopen) || new Date().getFullYear();
    setC53Config(prev => ({
      ...prev,
      activeReportYear: yNum,
      activeLedgerYear: Math.min(Number(prev.activeLedgerYear) || yNum, yNum)
    }));
    setAssets(prev => prev.map(a => {
      if (a?.transferOrigin && a.transferOrigin.settled) {
        const tfYear = Number(a.transferOrigin.transferYear) || extractYearFromDate(a.transferOrigin.transferDate, yNum);
        if (tfYear >= yNum) {
          return sanitizeAsset({
            ...a,
            transferOrigin: {
              ...a.transferOrigin,
              settled: false
            }
          });
        }
      }
      return a;
    }));
    showToast(`Đã mở lại kỳ sổ kiểm kê năm ${yNum}`, 'info', { title: 'Mở lại kỳ kiểm kê' });
    addAuditLog('Mở lại kỳ kiểm kê', `Năm ${yNum}`, 'Super Admin mở lại kỳ kiểm kê');
  };

  const deleteC53ArchivedSnapshot = (snapshotId) => {
    if (!snapshotId) return;
    const target = (c53Config?.archivedSnapshots || []).find(sn => sn.id === snapshotId);
    setC53Config(prev => ({
      ...prev,
      archivedSnapshots: (prev.archivedSnapshots || []).filter(sn => sn.id !== snapshotId)
    }));
    showToast(
      target
        ? `Đã xóa bản ghi lịch sử Năm ${target.year} (${target.deptName})`
        : 'Đã xóa bản ghi lịch sử lưu',
      'info',
      { title: 'Đã xóa lịch sử lưu' }
    );
    addAuditLog(
      'Xóa lịch sử Form C53-HD',
      target ? `${target.deptName} - Năm ${target.year}` : snapshotId,
      'Xóa bản ghi lịch sử lưu Biên bản kiểm kê C53-HD'
    );
  };

  const clearC53ArchivedSnapshots = () => {
    const count = (c53Config?.archivedSnapshots || []).length;
    if (count === 0) return;
    setC53Config(prev => ({
      ...prev,
      archivedSnapshots: []
    }));
    showToast(`Đã xóa toàn bộ ${count} bản ghi lịch sử lưu`, 'info', { title: 'Đã xóa lịch sử lưu' });
    addAuditLog('Xóa toàn bộ lịch sử Form C53-HD', `${count} bản ghi`, 'Xóa toàn bộ bản ghi lịch sử lưu Biên bản kiểm kê C53-HD');
  };

  // Helper dùng chung để tạo bản ghi tài sản mới + sự kiện ADD trên Form C53-HD
  const buildNewAssetAndAddEvent = (newAssetData, idx = 0, existingPool = assets) => {
    const nowTs = Date.now();
    const randSuffix = Math.random().toString(36).slice(2, 5);
    const newId = `as-${nowTs}-${idx}-${randSuffix}`;
    const dateStr = cleanText(newAssetData.updateDate) || getTodayISO();
    const dateVN = formatDateVN(dateStr);
    const evYear = resolveC53EventYear(dateStr);
    const qty = Math.max(1, Number(newAssetData.quantity) || 1);
    const placementId = newAssetData.placementId || newId;
    const resolvedCode = cleanText(newAssetData.code) || generateAssetCode('TS', existingPool);

    const rawAsset = {
      id: newId,
      placementId,
      lastUpdatedDate: dateStr,
      ...newAssetData,
      code: resolvedCode,
      qrValue: cleanText(newAssetData.qrValue) || resolvedCode,
      quantity: qty,
      history: [
        {
          id: `h-${nowTs}-${idx}`,
          date: dateStr,
          action: 'Nhập tài sản mới',
          actor: currentUser ? currentUser.name : 'Thủ kho',
          detail: `Nhập mới ${qty} ${newAssetData.unit || 'Cái'} vào [${newAssetData.departmentName || 'Đơn vị'} - ${newAssetData.locationPath || '---'}] (Ngày cập nhật: ${dateVN})`
        }
      ],
      documents: newAssetData.documents || []
    };
    const asset = sanitizeAsset(rawAsset);

    const addEvent = {
      id: `ev-add-${nowTs}-${idx}-${randSuffix}`,
      date: dateStr,
      year: evYear,
      type: 'ADD',
      assetId: asset.id,
      placementId,
      assetSnapshot: buildC53AssetSnapshot(asset),
      departmentId: asset.departmentId,
      departmentName: asset.departmentName,
      locationPath: asset.locationPath,
      deltaQty: qty,
      prevQty: 0,
      newQty: qty,
      reasonType: 'Nhập mới',
      noteText: '',
      actor: currentUser ? currentUser.name : 'Thủ kho',
      createdAt: nowTs + idx
    };

    return { asset, addEvent, dateVN, qty };
  };

  // Add Asset (Tự động cập nhật vào Form C53-HD với Theo sổ kế toán = 0, Chênh lệch = +SL)
  const addAsset = (newAssetData) => {
    const { asset, addEvent, dateVN, qty } = buildNewAssetAndAddEvent(newAssetData, 0, assets);

    setAssets(prev => [asset, ...prev]);
    setC53Events(prev => [...prev, addEvent]);

    flashAssetHighlight([asset.id]);
    showToast(`Đã thêm "${asset.name}" (${asset.code}) & cập nhật Form C53-HD`, 'success', { title: 'Nhập tài sản thành công' });
    addAuditLog('Nhập tài sản mới', `${asset.name} (${asset.code})`, `Ngày cập nhật: ${dateVN}, SL: ${qty} ${asset.unit}, Phòng ban: ${asset.departmentName}`);
    return asset;
  };

  // Add multiple assets at once (từ Biến động tài sản -> Bổ sung tài sản mới)
  const addAssetsBatch = (newAssetsList = []) => {
    if (!Array.isArray(newAssetsList) || newAssetsList.length === 0) return [];
    if (newAssetsList.length === 1) {
      return [addAsset(newAssetsList[0])];
    }

    const codePool = [...assets];
    const createdAssets = [];
    const createdEvents = [];
    let totalQty = 0;

    newAssetsList.forEach((item, idx) => {
      const { asset, addEvent, qty } = buildNewAssetAndAddEvent(item, idx, codePool);
      codePool.push(asset);
      createdAssets.push(asset);
      createdEvents.push(addEvent);
      totalQty += qty;
    });

    setAssets(prev => [...createdAssets.slice().reverse(), ...prev]);
    setC53Events(prev => [...prev, ...createdEvents]);

    flashAssetHighlight(createdAssets.map(a => a.id));
    showToast(
      `Đã bổ sung ${createdAssets.length} tài sản mới (Tổng ${totalQty} hiện vật) & cập nhật Form C53-HD`,
      'success',
      { title: 'Bổ sung nhiều tài sản thành công' }
    );
    addAuditLog(
      'Bổ sung nhiều tài sản mới',
      `${createdAssets.length} mã tài sản`,
      `Mã: ${createdAssets.map(a => a.code).join(', ')} • Tổng SL: ${totalQty}`
    );
    return createdAssets;
  };

  // Đồng bộ cây vị trí địa lý 4 cấp từ danh mục tài sản (chỉ dành cho Super Admin)
  const syncLocationsFromAssets = (customAssets = null) => {
    if (!isSuperAdmin) return locations;
    const list = customAssets || assets;
    const finalTree = buildEffectiveLocationTree(locations, list);
    setLocations(finalTree);
    addAuditLog('Đồng bộ vị trí', 'Cây địa lý', `Đồng bộ cây vị trí địa lý từ danh mục ${list.length} tài sản`);
    return finalTree;
  };

  // Batch import assets from Excel (Tự động nhận diện & tạo Cây Phòng/Ban, Cây Vị Trí & cập nhật Form C53-HD)
  const importAssetsBatch = (importedList, updateDateOpt = '') => {
    const dateStr = cleanText(updateDateOpt) || getTodayISO();
    const dateVN = formatDateVN(dateStr);
    const evYear = resolveC53EventYear(dateStr);
    const cleanedList = sanitizeAssetList(importedList);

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

    const newAssets = cleanedList.map((item, idx) => {
      const generatedId = `as-${Date.now()}-${idx}`;
      const rowDateStr = cleanText(item.updateDate) || dateStr;
      const rowDateVN = formatDateVN(rowDateStr);
      if (!isSuperAdmin) {
        return sanitizeAsset({
          ...item,
          id: generatedId,
          placementId: generatedId,
          updateDate: rowDateStr,
          lastUpdatedDate: rowDateStr,
          departmentId: userAssignedDept?.id || currentUser?.departmentId || 'pb-default',
          departmentName: userAssignedDept?.name || currentUser?.departmentName || 'Chưa phân bổ',
          history: [
            {
              id: `h-${Date.now()}-${idx}`,
              date: rowDateStr,
              action: 'Nhập từ file Excel',
              actor: currentUser ? currentUser.name : 'Thủ kho',
              detail: `Nhập hàng loạt từ tập tin bảng tính Excel (Ngày cập nhật: ${rowDateVN})`
            }
          ],
          documents: []
        });
      }

      const dName = cleanText(item.departmentName);
      const matched = dName ? existingDeptMap.get(dName.toLowerCase()) : null;
      return sanitizeAsset({
        ...item,
        id: generatedId,
        placementId: generatedId,
        updateDate: rowDateStr,
        lastUpdatedDate: rowDateStr,
        departmentId: matched ? matched.id : (item.departmentId || 'pb-default'),
        departmentName: matched ? matched.name : (item.departmentName || 'Chưa phân bổ'),
        history: [
          {
            id: `h-${Date.now()}-${idx}`,
            date: rowDateStr,
            action: 'Nhập từ file Excel',
            actor: currentUser ? currentUser.name : 'Thủ kho',
            detail: `Nhập hàng loạt từ tập tin bảng tính Excel (Ngày cập nhật: ${rowDateVN})`
          }
        ],
        documents: []
      });
    });

    const addEvents = newAssets.map((na, idx) => {
      const q = Math.max(1, Number(na.quantity) || 1);
      const rowDateStr = cleanText(na.updateDate || na.lastUpdatedDate) || dateStr;
      const rowEvYear = resolveC53EventYear(rowDateStr);
      return {
        id: `ev-imp-${Date.now()}-${idx}`,
        date: rowDateStr,
        year: rowEvYear,
        type: 'ADD',
        assetId: na.id,
        placementId: na.placementId || na.id,
        assetSnapshot: buildC53AssetSnapshot(na),
        departmentId: na.departmentId,
        departmentName: na.departmentName,
        locationPath: na.locationPath,
        deltaQty: q,
        prevQty: 0,
        newQty: q,
        reasonType: 'Nhập Excel',
        noteText: '',
        actor: currentUser ? currentUser.name : 'Thủ kho',
        createdAt: Date.now() + idx
      };
    });

    setAssets(prev => [...newAssets, ...prev]);
    setC53Events(prev => [...prev, ...addEvents]);
    flashAssetHighlight(newAssets.map(a => a.id));
    showToast(`Đã nhập thành công ${newAssets.length} tài sản từ tệp Excel & cập nhật Form C53-HD`, 'success', { title: 'Nhập Excel hoàn tất' });

    if (isSuperAdmin) {
      syncLocationsFromAssets([...newAssets, ...assets]);
    }

    addAuditLog('Nhập Excel', `Nhập ${newAssets.length} tài sản`, `Ngày cập nhật: ${dateVN} • Người thực hiện: ${currentUser?.name}`);
  };

  // =========== CÁC HÀM THỰC THI BIẾN ĐỘNG TÀI SẢN ĐỒNG BỘ 100% VỚI FORM C53-HD & MÃ QR ===========
  const executeApprovedTransferBatch = (rawItems, meta, baseAssetsOpt = null) => {
    const {
      refSlipId,
      code,
      toDepartmentId,
      toDepartmentName,
      toLocation,
      receiver,
      reason,
      updateDate,
      actorName,
      skipC53Note = false
    } = meta;

    const effDate = cleanText(updateDate) || getTodayISO();
    const dateVN = formatDateVN(effDate);
    const evDateYear = extractYearFromDate(effDate);
    const evYear = resolveC53EventYear(effDate);
    const actor = actorName || (currentUser ? currentUser.name : 'Hệ thống');

    const targetDeptObj = departments.find(
      d => d.id === toDepartmentId || cleanText(d.name).toLowerCase() === cleanText(toDepartmentName).toLowerCase()
    );
    const resolvedToDeptId = targetDeptObj?.id || toDepartmentId || '';
    const resolvedToDeptName = targetDeptObj?.name || cleanText(toDepartmentName) || '';
    const resolvedToLoc = cleanText(toLocation);

    let workingAssets = [...(baseAssetsOpt || assets)];
    const generatedEvents = [];
    const touchedIds = [];

    (rawItems || []).forEach((item, idx) => {
      const targetIdx = workingAssets.findIndex(
        a => a.id === (item.assetId || item.id) || (item.assetCode && a.code === item.assetCode)
      );
      if (targetIdx < 0) return;

      const src = workingAssets[targetIdx];
      const oldQty = Math.max(1, Number(src.quantity) || 1);
      const moveQty = Math.max(1, Math.min(Number(item.quantity) || oldQty, oldQty));
      const remainQty = oldQty - moveQty;
      const unit = cleanText(src.unit) || 'Cái';
      const srcPlacementId = src.placementId || src.id;

      const fromDeptName = cleanText(src.departmentName || item.fromDepartmentName || 'Đơn vị cũ');
      const fromLoc = cleanText(src.locationPath || item.fromLocation || '');
      const shortToLoc = formatShortLocation(resolvedToLoc);
      const shortFromLoc = formatShortLocation(fromLoc);
      const toDisplay = [resolvedToDeptName, shortToLoc && shortToLoc !== '---' ? shortToLoc : resolvedToLoc].filter(Boolean).join(' - ');
      const fromDisplay = [fromDeptName, shortFromLoc && shortFromLoc !== '---' ? shortFromLoc : fromLoc].filter(Boolean).join(' - ');
      const reasonSuffix = cleanText(reason) ? `: ${cleanText(reason)}` : '';

      const outNote = `Điều chuyển ${moveQty} ${unit} đến ${toDisplay} (${dateVN})${reasonSuffix}`;
      const inNote = `Nhận điều chuyển ${moveQty} ${unit} từ ${fromDisplay} (${dateVN})${reasonSuffix}`;
      const c53OutNote = skipC53Note ? '' : outNote;
      const c53InNote = skipC53Note ? '' : inNote;

      const transferOriginObj = {
        fromAssetId: src.id,
        fromAssetCode: src.code,
        fromDepartmentId: src.departmentId || '',
        fromDepartmentName: fromDeptName,
        fromLocation: fromLoc,
        transferDate: effDate,
        transferYear: evDateYear,
        settledYear: evDateYear + 1,
        settled: false,
        quantity: moveQty,
        unit,
        note: cleanText(reason)
      };

      const baseTs = Date.now() + idx * 4;

      if (remainQty <= 0) {
        // Điều chuyển toàn bộ số lượng: không còn ở Danh mục phòng cũ, tạo placementId mới ở phòng đến
        const newDestPlacementId = `pl-${baseTs}-${Math.random().toString(36).slice(2, 6)}`;
        const movedAsset = sanitizeAsset({
          ...src,
          placementId: newDestPlacementId,
          quantity: moveQty,
          departmentId: resolvedToDeptId || src.departmentId,
          departmentName: resolvedToDeptName || src.departmentName,
          locationPath: resolvedToLoc || src.locationPath,
          currentUser: cleanText(receiver) || targetDeptObj?.manager || src.currentUser,
          responsiblePerson: targetDeptObj?.manager || src.responsiblePerson,
          status: 'Đang sử dụng',
          lastUpdatedDate: effDate,
          transferOrigin: transferOriginObj,
          history: [
            {
              id: `h-${baseTs}-tf`,
              date: effDate,
              action: 'Điều chuyển vị trí',
              actor,
              detail: `${code ? `[Phiếu ${code}] ` : ''}${outNote}`
            },
            ...(src.history || [])
          ]
        });

        workingAssets[targetIdx] = movedAsset;
        touchedIds.push(movedAsset.id);

        generatedEvents.push(
          {
            id: `ev-${baseTs}-out`,
            refSlipId: refSlipId || '',
            date: effDate,
            year: evYear,
            type: 'TRANSFER_OUT',
            assetId: src.id,
            placementId: srcPlacementId,
            assetSnapshot: buildC53AssetSnapshot(src),
            prevAssetSnapshot: meta.prevAssetSnapshot || buildC53AssetSnapshot(src),
            departmentId: src.departmentId,
            departmentName: src.departmentName,
            locationPath: src.locationPath,
            toDepartmentId: movedAsset.departmentId,
            toDepartmentName: movedAsset.departmentName,
            toLocation: movedAsset.locationPath,
            deltaQty: -moveQty,
            prevQty: oldQty,
            newQty: 0,
            reasonType: 'Điều chuyển',
            noteText: c53OutNote,
            actor,
            createdAt: baseTs
          },
          {
            id: `ev-${baseTs}-in`,
            refSlipId: refSlipId || '',
            date: effDate,
            year: evYear,
            type: 'TRANSFER_IN',
            assetId: movedAsset.id,
            placementId: newDestPlacementId,
            assetSnapshot: buildC53AssetSnapshot({ ...movedAsset, notes: '' }),
            departmentId: movedAsset.departmentId,
            departmentName: movedAsset.departmentName,
            locationPath: movedAsset.locationPath,
            fromDepartmentId: src.departmentId,
            fromDepartmentName: src.departmentName,
            fromLocation: src.locationPath,
            deltaQty: moveQty,
            prevQty: 0,
            newQty: moveQty,
            reasonType: 'Nhận điều chuyển',
            noteText: c53InNote,
            actor,
            createdAt: baseTs + 1
          }
        );
      } else {
        // Điều chuyển một phần số lượng: giữ phần còn lại tại chỗ, tách phần chuyển sang vị trí mới
        const updatedSrc = sanitizeAsset({
          ...src,
          placementId: srcPlacementId,
          quantity: remainQty,
          lastUpdatedDate: effDate,
          history: [
            {
              id: `h-${baseTs}-src`,
              date: effDate,
              action: `Điều chuyển một phần (${moveQty}/${oldQty} ${unit})`,
              actor,
              detail: `${code ? `[Phiếu ${code}] ` : ''}${outNote}. Số lượng còn lại tại chỗ: ${remainQty} ${unit}.`
            },
            ...(src.history || [])
          ]
        });
        workingAssets[targetIdx] = updatedSrc;

        const splitCode = generateAssetCode('TS', workingAssets);
        const destId = `as-${baseTs}-dc-${Math.random().toString(36).slice(2, 5)}`;
        const newDestPlacementId = `pl-${baseTs}-dc-${Math.random().toString(36).slice(2, 5)}`;

        const splitDestAsset = sanitizeAsset({
          ...src,
          id: destId,
          placementId: newDestPlacementId,
          code: splitCode,
          qrValue: splitCode,
          quantity: moveQty,
          departmentId: resolvedToDeptId || src.departmentId,
          departmentName: resolvedToDeptName || src.departmentName,
          locationPath: resolvedToLoc || src.locationPath,
          currentUser: cleanText(receiver) || targetDeptObj?.manager || src.currentUser,
          responsiblePerson: targetDeptObj?.manager || src.responsiblePerson,
          status: 'Đang sử dụng',
          notes: '',
          lastUpdatedDate: effDate,
          transferOrigin: transferOriginObj,
          history: [
            {
              id: `h-${baseTs}-dst`,
              date: effDate,
              action: 'Nhận điều chuyển tài sản',
              actor,
              detail: `${code ? `[Phiếu ${code}] ` : ''}${inNote} (Tách từ mã gốc ${src.code})`
            },
            ...(src.history || [])
          ]
        });

        workingAssets = [splitDestAsset, ...workingAssets];
        touchedIds.push(updatedSrc.id, splitDestAsset.id);

        generatedEvents.push(
          {
            id: `ev-${baseTs}-out`,
            refSlipId: refSlipId || '',
            date: effDate,
            year: evYear,
            type: 'TRANSFER_OUT',
            assetId: src.id,
            placementId: srcPlacementId,
            assetSnapshot: buildC53AssetSnapshot(src),
            prevAssetSnapshot: meta.prevAssetSnapshot || buildC53AssetSnapshot(src),
            departmentId: src.departmentId,
            departmentName: src.departmentName,
            locationPath: src.locationPath,
            toDepartmentId: splitDestAsset.departmentId,
            toDepartmentName: splitDestAsset.departmentName,
            toLocation: splitDestAsset.locationPath,
            deltaQty: -moveQty,
            prevQty: oldQty,
            newQty: remainQty,
            reasonType: 'Điều chuyển',
            noteText: c53OutNote,
            actor,
            createdAt: baseTs
          },
          {
            id: `ev-${baseTs}-in`,
            refSlipId: refSlipId || '',
            date: effDate,
            year: evYear,
            type: 'TRANSFER_IN',
            assetId: splitDestAsset.id,
            placementId: newDestPlacementId,
            assetSnapshot: buildC53AssetSnapshot(splitDestAsset),
            departmentId: splitDestAsset.departmentId,
            departmentName: splitDestAsset.departmentName,
            locationPath: splitDestAsset.locationPath,
            fromDepartmentId: src.departmentId,
            fromDepartmentName: src.departmentName,
            fromLocation: src.locationPath,
            deltaQty: moveQty,
            prevQty: 0,
            newQty: moveQty,
            reasonType: 'Nhận điều chuyển',
            noteText: c53InNote,
            actor,
            createdAt: baseTs + 1
          }
        );
      }
    });

    setAssets(workingAssets);
    if (generatedEvents.length > 0) {
      setC53Events(prev => [...prev, ...generatedEvents]);
    }
    if (touchedIds.length > 0) flashAssetHighlight(touchedIds);
    return touchedIds;
  };

  /**
   * Đổi đơn vị / Phòng-Ban quản lý cho danh sách tài sản mà KHÔNG làm thay đổi vị trí vật lý (locationPath).
   * - c53Mode === 'normalize': Chuẩn hóa / sửa nhầm đơn vị quản lý (đồng bộ sự kiện C53 về đơn vị mới, không tạo phiếu điều chuyển, không gắn nhãn QR).
   * - c53Mode === 'handover': Bàn giao quản lý giữa 2 đơn vị từ năm hiện hành (giữ lịch sử C53 năm trước của đơn vị cũ, ghi TRANSFER_OUT / TRANSFER_IN với noteText trống).
   */
  const reassignAssetsDepartment = ({
    assetIds = [],
    toDepartmentId = '',
    toDepartmentName = '',
    c53Mode = 'normalize',
    updateResponsible = true,
    updateCurrentUser = false,
    customCurrentUser = '',
    updateDate = '',
    note = '',
    scopeLabel = ''
  } = {}) => {
    if (!isSuperAdmin) {
      showToast('Chỉ tài khoản Super Admin mới có quyền đổi đơn vị quản lý hàng loạt.', 'warning', { title: 'Không đủ quyền' });
      return null;
    }

    const targetDeptObj = departments.find(
      d => d.id === toDepartmentId || cleanText(d.name).toLowerCase() === cleanText(toDepartmentName).toLowerCase()
    );
    const resolvedDeptId = targetDeptObj?.id || cleanText(toDepartmentId);
    const resolvedDeptName = targetDeptObj?.name || cleanText(toDepartmentName);
    if (!resolvedDeptId && !resolvedDeptName) return null;

    const idSet = new Set(assetIds || []);
    const targetMatchObj = { id: resolvedDeptId, name: resolvedDeptName };
    const affectedAssets = assets.filter(
      a => a && idSet.has(a.id) && !matchesDepartment(a.departmentId, a.departmentName, targetMatchObj)
    );

    if (affectedAssets.length === 0) {
      showToast(`Các tài sản được chọn hiện đều thuộc "${resolvedDeptName}"`, 'info', { title: 'Không có thay đổi' });
      return { updatedCount: 0 };
    }

    const effDate = cleanText(updateDate) || getTodayISO();
    const evYear = resolveC53EventYear(effDate);
    const actor = currentUser ? currentUser.name : 'Super Admin';
    const targetManager = cleanText(targetDeptObj?.manager);
    const cleanNote = cleanText(note);
    const baseTs = Date.now();
    const isHandover = c53Mode === 'handover';

    const affectedMap = new Map();
    const affectedByTrackKey = new Map();
    const handoverEvents = [];
    const touchedIds = [];

    affectedAssets.forEach((a, idx) => {
      const oldDeptId = a.departmentId || '';
      const oldDeptName = cleanText(a.departmentName) || 'Chưa gán đơn vị';
      const oldPlacementId = a.placementId || a.id;
      const oldTrackKey = makeTrackKey(a);
      const qty = Math.max(1, Number(a.quantity) || 1);
      const nextResp = updateResponsible && targetManager ? targetManager : a.responsiblePerson;
      const nextUser = updateCurrentUser
        ? (cleanText(customCurrentUser) || targetManager || a.currentUser)
        : a.currentUser;
      const newPlacementId = isHandover
        ? `pl-${baseTs + idx * 2}-ho-${Math.random().toString(36).slice(2, 5)}`
        : oldPlacementId;

      const updatedAsset = sanitizeAsset({
        ...a,
        placementId: newPlacementId,
        departmentId: resolvedDeptId || a.departmentId,
        departmentName: resolvedDeptName || a.departmentName,
        responsiblePerson: nextResp,
        currentUser: nextUser,
        ...(isHandover ? { lastUpdatedDate: effDate } : {}),
        history: [
          {
            id: `h-${baseTs + idx * 2}-dept`,
            date: effDate,
            action: isHandover ? 'Bàn giao đơn vị quản lý' : 'Đổi đơn vị quản lý',
            actor,
            detail: `${isHandover ? 'Bàn giao' : 'Chuẩn hóa'} đơn vị quản lý từ [${oldDeptName}] sang [${resolvedDeptName}] (giữ nguyên vị trí: ${cleanText(a.locationPath) || '---'})${cleanNote ? ` • ${cleanNote}` : ''}`
          },
          ...(a.history || [])
        ]
      });

      const info = {
        oldAsset: a,
        oldDeptObj: { id: oldDeptId, name: oldDeptName },
        oldTrackKey,
        updatedAsset
      };
      affectedMap.set(a.id, info);
      if (oldTrackKey && oldTrackKey !== 'unknown') {
        affectedByTrackKey.set(oldTrackKey, info);
      }
      touchedIds.push(a.id);

      if (isHandover) {
        handoverEvents.push(
          {
            id: `ev-${baseTs + idx * 2}-ho-out`,
            date: effDate,
            year: evYear,
            type: 'TRANSFER_OUT',
            assetId: a.id,
            placementId: oldPlacementId,
            assetSnapshot: buildC53AssetSnapshot(a),
            prevAssetSnapshot: buildC53AssetSnapshot(a),
            departmentId: oldDeptId,
            departmentName: oldDeptName,
            locationPath: a.locationPath,
            toDepartmentId: resolvedDeptId,
            toDepartmentName: resolvedDeptName,
            toLocation: a.locationPath,
            deltaQty: -qty,
            prevQty: qty,
            newQty: 0,
            reasonType: 'Bàn giao quản lý',
            noteText: '',
            actor,
            createdAt: baseTs + idx * 2
          },
          {
            id: `ev-${baseTs + idx * 2}-ho-in`,
            date: effDate,
            year: evYear,
            type: 'TRANSFER_IN',
            assetId: updatedAsset.id,
            placementId: newPlacementId,
            assetSnapshot: buildC53AssetSnapshot({ ...updatedAsset, notes: '' }),
            departmentId: resolvedDeptId,
            departmentName: resolvedDeptName,
            locationPath: updatedAsset.locationPath,
            fromDepartmentId: oldDeptId,
            fromDepartmentName: oldDeptName,
            fromLocation: a.locationPath,
            deltaQty: qty,
            prevQty: 0,
            newQty: qty,
            reasonType: 'Nhận bàn giao quản lý',
            noteText: '',
            actor,
            createdAt: baseTs + idx * 2 + 1
          }
        );
      }
    });

    setAssets(prev => prev.map(a => {
      const info = affectedMap.get(a.id);
      return info ? info.updatedAsset : a;
    }));

    if (isHandover) {
      if (handoverEvents.length > 0) {
        setC53Events(prev => [...prev, ...handoverEvents]);
      }
    } else {
      setC53Events(prev => {
        let changed = false;
        const next = prev.map(ev => {
          if (!ev) return ev;
          const evTrack = makeTrackKey(ev);
          const info =
            (evTrack && affectedByTrackKey.get(evTrack)) ||
            (ev.assetId ? affectedMap.get(ev.assetId) : null);
          if (!info) return ev;

          const { oldDeptObj, oldTrackKey } = info;
          const isSameTrack = Boolean(oldTrackKey && evTrack === oldTrackKey);
          const isOldDeptEvent = matchesDepartment(ev.departmentId, ev.departmentName, oldDeptObj);

          if (ev.type !== 'TRANSFER_OUT' && (isSameTrack || isOldDeptEvent)) {
            changed = true;
            return {
              ...ev,
              departmentId: resolvedDeptId || ev.departmentId,
              departmentName: resolvedDeptName || ev.departmentName
            };
          }
          if (ev.type === 'TRANSFER_OUT' && matchesDepartment(ev.toDepartmentId, ev.toDepartmentName, oldDeptObj)) {
            changed = true;
            return {
              ...ev,
              toDepartmentId: resolvedDeptId || ev.toDepartmentId,
              toDepartmentName: resolvedDeptName || ev.toDepartmentName
            };
          }
          return ev;
        });
        return changed ? next : prev;
      });
    }

    if (touchedIds.length > 0) flashAssetHighlight(touchedIds);

    const uniqueSourceDepts = Array.from(
      new Set(affectedAssets.map(a => cleanText(a.departmentName) || 'Chưa gán').filter(Boolean))
    );
    showToast(
      `Đã đổi đơn vị quản lý cho ${affectedAssets.length} tài sản sang "${resolvedDeptName}" (giữ nguyên vị trí)`,
      'success',
      { title: 'Đổi đơn vị quản lý thành công' }
    );
    addAuditLog(
      isHandover ? 'Bàn giao đơn vị quản lý' : 'Đổi đơn vị quản lý',
      resolvedDeptName,
      `Cập nhật ${affectedAssets.length} TS${scopeLabel ? ` tại [${scopeLabel}]` : ''} từ [${uniqueSourceDepts.join(', ')}] -> [${resolvedDeptName}] • Chế độ C53: ${isHandover ? `Bàn giao năm ${evYear}` : 'Chuẩn hóa đồng bộ'}${cleanNote ? ` • Ghi chú: ${cleanNote}` : ''}`
    );

    return { updatedCount: affectedAssets.length, touchedIds };
  };

  const executeApprovedRecallBatch = (rawItems, meta, baseAssetsOpt = null) => {
    const { refSlipId, code, reason, condition, updateDate, actorName, prevAssetSnapshot } = meta;
    const effDate = cleanText(updateDate) || getTodayISO();
    const dateVN = formatDateVN(effDate);
    const evYear = resolveC53EventYear(effDate);
    const actor = actorName || (currentUser ? currentUser.name : 'Hệ thống');

    let workingAssets = [...(baseAssetsOpt || assets)];
    const generatedEvents = [];
    const touchedIds = [];

    (rawItems || []).forEach((item, idx) => {
      const targetIdx = workingAssets.findIndex(
        a => a.id === (item.assetId || item.id) || (item.assetCode && a.code === item.assetCode)
      );
      if (targetIdx < 0) return;

      const src = workingAssets[targetIdx];
      const oldQty = Math.max(1, Number(src.quantity) || 1);
      const recQty = Math.max(1, Math.min(Number(item.quantity) || oldQty, oldQty));
      const remainQty = oldQty - recQty;
      const unit = cleanText(src.unit) || 'Cái';
      const srcPlacementId = src.placementId || src.id;
      const reasonSuffix = cleanText(reason) ? `: ${cleanText(reason)}` : '';
      const recNote = `Thu hồi ${recQty} ${unit} về kho (${dateVN})${reasonSuffix}`;
      const baseTs = Date.now() + idx * 4;

      if (remainQty <= 0) {
        const recalledPlacementId = `pl-kho-${baseTs}`;
        const recalledAsset = sanitizeAsset({
          ...src,
          placementId: recalledPlacementId,
          quantity: recQty,
          status: 'Đã thu hồi',
          departmentId: 'KHO_TONG',
          departmentName: 'Kho Tổng Quản Lý',
          locationPath: 'Kho Tổng Quản Lý',
          currentUser: 'Kho Quản lý',
          condition: item.condition || condition || src.condition,
          lastUpdatedDate: effDate,
          history: [
            {
              id: `h-${baseTs}-rc`,
              date: effDate,
              action: 'Thu hồi về kho',
              actor,
              detail: `${code ? `[Phiếu ${code}] ` : ''}${recNote} (Từ ${src.departmentName} - ${src.locationPath})`
            },
            ...(src.history || [])
          ]
        });
        workingAssets[targetIdx] = recalledAsset;
        touchedIds.push(recalledAsset.id);

        const khoInNote = `Thu hồi ${recQty} ${unit} từ ${src.departmentName || 'Đơn vị'} (${dateVN})${reasonSuffix}`;
        generatedEvents.push({
          id: `ev-${baseTs}-kho-in`,
          refSlipId: refSlipId || '',
          date: effDate,
          year: evYear,
          type: 'TRANSFER_IN',
          assetId: recalledAsset.id,
          placementId: recalledPlacementId,
          assetSnapshot: buildC53AssetSnapshot(recalledAsset),
          departmentId: 'KHO_TONG',
          departmentName: 'Kho Tổng Quản Lý',
          locationPath: 'Kho Tổng Quản Lý',
          fromDepartmentId: src.departmentId,
          fromDepartmentName: src.departmentName,
          fromLocation: src.locationPath,
          deltaQty: recQty,
          prevQty: 0,
          newQty: recQty,
          reasonType: 'Thu hồi về kho',
          noteText: khoInNote,
          actor,
          createdAt: baseTs + 1
        });
      } else {
        const updatedSrc = sanitizeAsset({
          ...src,
          placementId: srcPlacementId,
          quantity: remainQty,
          lastUpdatedDate: effDate,
          history: [
            {
              id: `h-${baseTs}-rcsrc`,
              date: effDate,
              action: `Thu hồi một phần (${recQty}/${oldQty} ${unit})`,
              actor,
              detail: `${code ? `[Phiếu ${code}] ` : ''}${recNote}. Còn lại tại phòng: ${remainQty} ${unit}.`
            },
            ...(src.history || [])
          ]
        });
        workingAssets[targetIdx] = updatedSrc;
        touchedIds.push(updatedSrc.id);
      }

      generatedEvents.push({
        id: `ev-${baseTs}-rc`,
        refSlipId: refSlipId || '',
        date: effDate,
        year: evYear,
        type: 'RECALL',
        assetId: src.id,
        placementId: srcPlacementId,
        assetSnapshot: buildC53AssetSnapshot(src),
        prevAssetSnapshot: prevAssetSnapshot || buildC53AssetSnapshot(src),
        departmentId: src.departmentId,
        departmentName: src.departmentName,
        locationPath: src.locationPath,
        deltaQty: -recQty,
        prevQty: oldQty,
        newQty: remainQty,
        reasonType: 'Thu hồi',
        noteText: recNote,
        actor,
        createdAt: baseTs
      });
    });

    setAssets(workingAssets);
    if (generatedEvents.length > 0) {
      setC53Events(prev => [...prev, ...generatedEvents]);
    }
    if (touchedIds.length > 0) flashAssetHighlight(touchedIds);
    return touchedIds;
  };

  const executeApprovedLiquidationBatch = (rawItems, meta, baseAssetsOpt = null) => {
    const { refSlipId, code, reason, method, liquidationPrice, updateDate, actorName, prevAssetSnapshot } = meta;
    const effDate = cleanText(updateDate) || getTodayISO();
    const dateVN = formatDateVN(effDate);
    const evYear = resolveC53EventYear(effDate);
    const actor = actorName || (currentUser ? currentUser.name : 'Hệ thống');

    let workingAssets = [...(baseAssetsOpt || assets)];
    const generatedEvents = [];
    const touchedIds = [];

    (rawItems || []).forEach((item, idx) => {
      const targetIdx = workingAssets.findIndex(
        a => a.id === (item.assetId || item.id) || (item.assetCode && a.code === item.assetCode)
      );
      if (targetIdx < 0) return;

      const src = workingAssets[targetIdx];
      const oldQty = Math.max(1, Number(src.quantity) || 1);
      const liqQty = Math.max(1, Math.min(Number(item.quantity) || oldQty, oldQty));
      const remainQty = oldQty - liqQty;
      const unit = cleanText(src.unit) || 'Cái';
      const srcPlacementId = src.placementId || src.id;
      const reasonSuffix = cleanText(reason) ? `: ${cleanText(reason)}` : '';
      const liqNote = `Thanh lý ${liqQty} ${unit} (${dateVN})${reasonSuffix}`;
      const baseTs = Date.now() + idx * 4;

      if (remainQty <= 0) {
        const liqAsset = sanitizeAsset({
          ...src,
          placementId: srcPlacementId,
          quantity: liqQty,
          status: 'Đã thanh lý',
          condition: 'Không sử dụng được',
          liquidatedAt: effDate,
          lastUpdatedDate: effDate,
          history: [
            {
              id: `h-${baseTs}-lq`,
              date: effDate,
              action: 'Hoàn tất thanh lý',
              actor,
              detail: `${code ? `[Phiếu ${code}] ` : ''}${liqNote}${method ? ` • Hình thức: ${method}` : ''}${liquidationPrice ? ` • Thu hồi: ${liquidationPrice} đ` : ''}`
            },
            ...(src.history || [])
          ]
        });
        workingAssets[targetIdx] = liqAsset;
        touchedIds.push(liqAsset.id);
      } else {
        const updatedSrc = sanitizeAsset({
          ...src,
          placementId: srcPlacementId,
          quantity: remainQty,
          status: src.status === 'Chờ thanh lý' ? 'Đang sử dụng' : src.status,
          lastUpdatedDate: effDate,
          history: [
            {
              id: `h-${baseTs}-lqsrc`,
              date: effDate,
              action: `Thanh lý một phần (${liqQty}/${oldQty} ${unit})`,
              actor,
              detail: `${code ? `[Phiếu ${code}] ` : ''}${liqNote}. Còn lại đang sử dụng: ${remainQty} ${unit}.`
            },
            ...(src.history || [])
          ]
        });
        workingAssets[targetIdx] = updatedSrc;
        touchedIds.push(updatedSrc.id);
      }

      generatedEvents.push({
        id: `ev-${baseTs}-lq`,
        refSlipId: refSlipId || '',
        date: effDate,
        year: evYear,
        type: 'LIQUIDATE',
        assetId: src.id,
        placementId: srcPlacementId,
        assetSnapshot: buildC53AssetSnapshot(src),
        prevAssetSnapshot: prevAssetSnapshot || buildC53AssetSnapshot(src),
        departmentId: src.departmentId,
        departmentName: src.departmentName,
        locationPath: src.locationPath,
        deltaQty: -liqQty,
        prevQty: oldQty,
        newQty: remainQty,
        reasonType: 'Thanh lý',
        noteText: liqNote,
        actor,
        createdAt: baseTs
      });
    });

    setAssets(workingAssets);
    if (generatedEvents.length > 0) {
      setC53Events(prev => [...prev, ...generatedEvents]);
    }
    if (touchedIds.length > 0) flashAssetHighlight(touchedIds);
    return touchedIds;
  };

  /**
   * Hàm tổng hợp thực hiện MỌI biến động số lượng / điều chuyển / thanh lý / thu hồi / tăng / giảm / xóa
   * trực tiếp từ màn hình "Danh mục tài sản" và đồng bộ sang Form C53-HD + Lịch sử + Mã QR
   */
  const applyAssetMovement = (params = {}) => {
    const {
      assetId,
      reasonType, // 'Điều chuyển' | 'Thanh lý' | 'Thu hồi' | 'Tăng bổ sung' | 'Hủy / Giảm' | 'Xóa nhầm'
      subReason = '',
      changeQty = 1,
      updateDate,
      toDepartmentId = '',
      toDepartmentName = '',
      toLocation = '',
      receiver = '',
      liquidationMethod = 'Thanh lý theo quy định',
      liquidationPrice = 0,
      note = '',
      updatedFields = null
    } = params;

    const existing = assets.find(a => a.id === assetId);
    if (!existing) return null;

    const effDate = cleanText(updateDate) || getTodayISO();
    const dateVN = formatDateVN(effDate);
    const evYear = resolveC53EventYear(effDate);
    const actor = currentUser ? currentUser.name : 'Người dùng';

    // Xóa tạm do nhập sai / xóa nhầm -> chuyển vào Thùng rác (giữ 30 ngày kèm biến động C53-HD để khôi phục)
    if (reasonType === 'Xóa nhầm') {
      const relatedEvents = c53Events.filter(ev => ev.assetId === assetId);
      const nowTs = Date.now();
      const trashEntry = {
        id: `trash-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'asset',
        title: `${existing.name} (${existing.code})`,
        reason: cleanText(note) || 'Xóa tài sản (Nhập sai / xóa nhầm)',
        deletedAt: new Date(nowTs).toISOString(),
        deletedAtTs: nowTs,
        deletedBy: currentUser ? currentUser.name : 'Người dùng',
        deletedByEmail: currentUser?.email || '',
        assets: [existing],
        c53Events: relatedEvents,
        department: null,
        location: null
      };
      setAssets(prev => prev.filter(a => a.id !== assetId));
      setC53Events(prev => prev.filter(ev => ev.assetId !== assetId));
      setTrash(prev => pruneExpiredTrash([trashEntry, ...prev]));
      showToast(`Đã chuyển "${existing.name}" (${existing.code}) vào Thùng rác (khôi phục được trong 30 ngày)`, 'info', { title: 'Đã chuyển vào Thùng rác' });
      addAuditLog('Xóa tài sản (Vào Thùng rác)', `${existing.name} (${existing.code})`, `Chuyển vào Thùng rác 30 ngày • Người thực hiện: ${actor}`);
      return { reasonType, trashEntry };
    }

    const oldQty = Math.max(1, Number(existing.quantity) || 1);
    const reqQty = Math.max(1, Math.round(Number(changeQty) || 1));
    const unit = cleanText(updatedFields?.unit || existing.unit) || 'Cái';
    const srcPlacementId = existing.placementId || existing.id;

    // Nếu người dùng đồng thời sửa thông tin mô tả trong AssetFormModal thì áp dụng trước vào bản ghi gốc
    const baseAssets = updatedFields
      ? assets.map(a => {
        if (a.id !== assetId) return a;
        return sanitizeAsset({
          ...existing,
          ...updatedFields,
          placementId: srcPlacementId,
          quantity: oldQty,
          departmentId: existing.departmentId,
          departmentName: existing.departmentName,
          locationPath: existing.locationPath
        });
      })
      : assets;

    const currentSrc = baseAssets.find(a => a.id === assetId) || existing;

    if (reasonType === 'Điều chuyển') {
      const moveQty = Math.min(reqQty, oldQty);
      const tfId = `tf-${Date.now()}`;
      const tfCode = generateTransferCode(transfers);
      const targetDeptObj = departments.find(
        d => d.id === toDepartmentId || cleanText(d.name).toLowerCase() === cleanText(toDepartmentName).toLowerCase()
      );
      const resolvedToDeptId = targetDeptObj?.id || toDepartmentId || currentSrc.departmentId;
      const resolvedToDeptName = targetDeptObj?.name || cleanText(toDepartmentName) || currentSrc.departmentName;
      const resolvedToLoc = cleanText(toLocation) || currentSrc.locationPath;

      const newTransfer = {
        id: tfId,
        code: tfCode,
        assetId: currentSrc.id,
        assetCode: currentSrc.code,
        assetName: currentSrc.name,
        quantity: moveQty,
        unit,
        items: [{
          assetId: currentSrc.id,
          assetCode: currentSrc.code,
          assetName: currentSrc.name,
          quantity: moveQty,
          maxQuantity: oldQty,
          unit,
          departmentId: currentSrc.departmentId,
          departmentName: currentSrc.departmentName,
          fromLocation: currentSrc.locationPath,
          fromUser: currentSrc.currentUser
        }],
        fromDepartmentId: currentSrc.departmentId,
        fromDepartmentName: currentSrc.departmentName,
        fromLocation: currentSrc.locationPath,
        toDepartmentId: resolvedToDeptId,
        toDepartmentName: resolvedToDeptName,
        toLocation: resolvedToLoc,
        sender: currentSrc.currentUser || actor,
        receiver: cleanText(receiver) || targetDeptObj?.manager || 'Đơn vị nhận',
        reason: cleanText(note) || 'Điều chuyển tài sản',
        status: 'Đã duyệt',
        approvedBy: actor,
        approvedDate: effDate,
        date: effDate,
        updateDate: effDate
      };

      setTransfers(prev => [newTransfer, ...prev]);
      executeApprovedTransferBatch(newTransfer.items, {
        refSlipId: tfId,
        code: tfCode,
        toDepartmentId: resolvedToDeptId,
        toDepartmentName: resolvedToDeptName,
        toLocation: resolvedToLoc,
        receiver: newTransfer.receiver,
        reason: cleanText(note),
        updateDate: effDate,
        actorName: actor,
        prevAssetSnapshot: buildC53AssetSnapshot(existing)
      }, baseAssets);

      showToast(
        `Đã điều chuyển ${moveQty} ${unit} đến ${resolvedToDeptName} & cập nhật Form C53-HD`,
        'success',
        { title: 'Điều chuyển thành công' }
      );
      addAuditLog('Điều chuyển tài sản', `${currentSrc.name} (${tfCode})`, `SL: ${moveQty}/${oldQty} ${unit} -> ${resolvedToDeptName} (${resolvedToLoc}) • Ngày: ${dateVN}`);
      return { reasonType, slip: newTransfer };
    }

    if (reasonType === 'Thanh lý') {
      const liqQty = Math.min(reqQty, oldQty);
      const lqId = `lq-${Date.now()}`;
      const lqCode = generateLiquidationCode(liquidations);
      const unitCost = Number(currentSrc.cost) || 0;
      const newLq = {
        id: lqId,
        code: lqCode,
        reportNumber: lqCode,
        assetId: currentSrc.id,
        assetCode: currentSrc.code,
        assetName: currentSrc.name,
        quantity: liqQty,
        unit,
        departmentId: currentSrc.departmentId,
        departmentName: currentSrc.departmentName,
        originalCost: unitCost * liqQty,
        remainingValue: 0,
        liquidationPrice: Number(liquidationPrice) || 0,
        reason: cleanText(note) || 'Hỏng / Hết nhu cầu sử dụng',
        method: liquidationMethod || 'Thanh lý theo quy định',
        status: 'Đã hoàn tất',
        fromStatus: currentSrc.status && currentSrc.status !== 'Chờ thanh lý' ? currentSrc.status : 'Đang sử dụng',
        fromCondition: currentSrc.condition || 'Khá',
        date: effDate,
        updateDate: effDate,
        requester: actor,
        approver: actor,
        approvedDate: effDate,
        items: [{
          assetId: currentSrc.id,
          assetCode: currentSrc.code,
          assetName: currentSrc.name,
          quantity: liqQty,
          maxQuantity: oldQty,
          unit,
          cost: unitCost,
          departmentId: currentSrc.departmentId,
          departmentName: currentSrc.departmentName,
          fromLocation: currentSrc.locationPath,
          fromStatus: currentSrc.status && currentSrc.status !== 'Chờ thanh lý' ? currentSrc.status : 'Đang sử dụng',
          fromCondition: currentSrc.condition || 'Khá'
        }]
      };

      setLiquidations(prev => [newLq, ...prev]);
      executeApprovedLiquidationBatch(newLq.items, {
        refSlipId: lqId,
        code: lqCode,
        reason: cleanText(note) || 'Thanh lý',
        method: newLq.method,
        liquidationPrice: newLq.liquidationPrice,
        updateDate: effDate,
        actorName: actor,
        prevAssetSnapshot: buildC53AssetSnapshot(existing)
      }, baseAssets);

      showToast(`Đã thanh lý ${liqQty} ${unit} & cập nhật cột Theo kiểm kê trên Form C53-HD`, 'success', { title: 'Thanh lý thành công' });
      addAuditLog('Thanh lý tài sản', `${currentSrc.name} (${lqCode})`, `SL: ${liqQty}/${oldQty} ${unit} • Ngày: ${dateVN} • Lý do: ${newLq.reason}`);
      return { reasonType, slip: newLq };
    }

    if (reasonType === 'Thu hồi') {
      const recQty = Math.min(reqQty, oldQty);
      const rcId = `rc-${Date.now()}`;
      const rcCode = generateRecallCode(recalls);
      const newRecall = {
        id: rcId,
        code: rcCode,
        assetId: currentSrc.id,
        assetCode: currentSrc.code,
        assetName: currentSrc.name,
        quantity: recQty,
        unit,
        departmentId: currentSrc.departmentId,
        departmentName: currentSrc.departmentName,
        fromDepartmentId: currentSrc.departmentId,
        fromDepartmentName: currentSrc.departmentName,
        fromLocation: currentSrc.locationPath,
        fromUser: currentSrc.currentUser,
        fromStatus: currentSrc.status,
        fromCondition: currentSrc.condition,
        sender: currentSrc.currentUser || actor,
        receiver: 'Kho Tổng Quản Lý',
        reason: cleanText(note) || 'Thu hồi về kho',
        condition: currentSrc.condition || 'Tốt',
        status: 'Đã thu hồi',
        approvedBy: actor,
        approvedDate: effDate,
        date: effDate,
        updateDate: effDate,
        items: [{
          assetId: currentSrc.id,
          assetCode: currentSrc.code,
          assetName: currentSrc.name,
          quantity: recQty,
          maxQuantity: oldQty,
          unit,
          fromDepartmentId: currentSrc.departmentId,
          fromDepartmentName: currentSrc.departmentName,
          fromLocation: currentSrc.locationPath,
          fromUser: currentSrc.currentUser,
          fromStatus: currentSrc.status,
          fromCondition: currentSrc.condition
        }]
      };

      setRecalls(prev => [newRecall, ...prev]);
      executeApprovedRecallBatch(newRecall.items, {
        refSlipId: rcId,
        code: rcCode,
        reason: cleanText(note) || 'Thu hồi về kho',
        condition: currentSrc.condition,
        updateDate: effDate,
        actorName: actor,
        prevAssetSnapshot: buildC53AssetSnapshot(existing)
      }, baseAssets);

      showToast(`Đã thu hồi ${recQty} ${unit} về kho & cập nhật Form C53-HD`, 'success', { title: 'Thu hồi thành công' });
      addAuditLog('Thu hồi tài sản', `${existing.name} (${rcCode})`, `SL: ${recQty}/${oldQty} ${unit} • Ngày: ${dateVN}`);
      return { reasonType, slip: newRecall };
    }

    if (reasonType === 'Tăng bổ sung') {
      const addQty = Math.max(1, reqQty);
      const nextQty = oldQty + addQty;
      const cleanSubReason = cleanText(subReason);
      const isDuplicateAdjust = cleanSubReason === 'Trùng/lặp lại';
      const incNote = isDuplicateAdjust
        ? `Tăng +${addQty} ${unit} (${dateVN}) - Trùng/lặp lại${cleanText(note) ? `: ${cleanText(note)}` : ''}`
        : `Tăng +${addQty} ${unit} (${dateVN})${cleanText(note) ? `: ${cleanText(note)}` : ''}`;

      setAssets(prev => prev.map(a => {
        if (a.id === assetId) {
          return sanitizeAsset({
            ...a,
            ...(updatedFields || {}),
            placementId: srcPlacementId,
            quantity: nextQty,
            lastUpdatedDate: effDate,
            history: [
              {
                id: `h-${Date.now()}-inc`,
                date: effDate,
                action: isDuplicateAdjust
                  ? `Tăng số lượng (+${addQty} ${unit}) - Trùng/lặp lại`
                  : `Tăng số lượng (+${addQty} ${unit})`,
                actor,
                detail: incNote
              },
              ...(a.history || [])
            ]
          });
        }
        return a;
      }));

      setC53Events(prev => [
        ...prev,
        {
          id: `ev-${Date.now()}-inc`,
          date: effDate,
          year: evYear,
          type: 'QTY_INCREASE',
          assetId: existing.id,
          placementId: srcPlacementId,
          assetSnapshot: buildC53AssetSnapshot(existing),
          prevAssetSnapshot: buildC53AssetSnapshot(existing),
          departmentId: existing.departmentId,
          departmentName: existing.departmentName,
          locationPath: existing.locationPath,
          deltaQty: addQty,
          prevQty: oldQty,
          newQty: nextQty,
          reasonType: 'Tăng bổ sung',
          subReason: cleanSubReason,
          syncBookQty: isDuplicateAdjust,
          suppressC53Note: isDuplicateAdjust,
          noteText: isDuplicateAdjust ? '' : incNote,
          actor,
          createdAt: Date.now()
        }
      ]);

      flashAssetHighlight([assetId]);
      showToast(
        isDuplicateAdjust
          ? `Đã tăng số lượng lên ${nextQty} ${unit} (Trùng/lặp lại — Sổ KT = Kiểm kê, không ghi chú C53)`
          : `Đã tăng số lượng lên ${nextQty} ${unit} (Chênh lệch +${addQty} trên Form C53-HD)`,
        'success',
        { title: 'Cập nhật số lượng' }
      );
      addAuditLog('Tăng số lượng tài sản', `${existing.name} (${existing.code})`, incNote);
      return { reasonType, subReason: cleanSubReason };
    }

    if (reasonType === 'Hủy / Giảm') {
      const redQty = Math.min(reqQty, oldQty);
      const remainQty = oldQty - redQty;
      const cleanSubReason = cleanText(subReason);
      const isDuplicateReduce = cleanSubReason === 'Trùng/lặp lại';

      if (isDuplicateReduce && remainQty <= 0) {
        setAssets(prev => prev.filter(a => a.id !== assetId));
        setC53Events(prev => prev.filter(ev => ev.assetId !== assetId && (!srcPlacementId || ev.placementId !== srcPlacementId)));
        showToast(
          `Đã xóa "${existing.name}" (${existing.code}) khỏi danh sách (Lý do: Trùng/lặp lại)`,
          'success',
          { title: 'Đã xóa tài sản trùng' }
        );
        addAuditLog(
          'Xóa tài sản (Trùng/lặp lại)',
          `${existing.name} (${existing.code})`,
          `Xóa toàn bộ ${oldQty} ${unit} khỏi danh sách (${dateVN})${cleanText(note) ? ` • ${cleanText(note)}` : ''}`
        );
        return { reasonType, subReason: cleanSubReason, deleted: true };
      }

      const redNote = isDuplicateReduce
        ? `Giảm ${redQty} ${unit} (${dateVN}) - Trùng/lặp lại${cleanText(note) ? `: ${cleanText(note)}` : ''}`
        : cleanSubReason === 'Hư'
          ? `Giảm ${redQty} ${unit} (${dateVN}): Hư${cleanText(note) ? ` - ${cleanText(note)}` : ''}`
          : `Giảm ${redQty} ${unit} (${dateVN})${cleanText(note) ? `: ${cleanText(note)}` : ''}`;

      if (remainQty <= 0) {
        setAssets(prev => prev.map(a => {
          if (a.id === assetId) {
            return sanitizeAsset({
              ...a,
              placementId: srcPlacementId,
              status: 'Đã giảm',
              hiddenFromCatalog: true,
              lastUpdatedDate: effDate,
              history: [
                {
                  id: `h-${Date.now()}-red`,
                  date: effDate,
                  action: cleanSubReason === 'Hư' ? 'Ghi giảm tài sản (Hư)' : 'Ghi giảm tài sản',
                  actor,
                  detail: redNote
                },
                ...(a.history || [])
              ]
            });
          }
          return a;
        }));
      } else {
        setAssets(prev => prev.map(a => {
          if (a.id === assetId) {
            return sanitizeAsset({
              ...a,
              ...(updatedFields || {}),
              placementId: srcPlacementId,
              quantity: remainQty,
              lastUpdatedDate: effDate,
              history: [
                {
                  id: `h-${Date.now()}-red`,
                  date: effDate,
                  action: isDuplicateReduce
                    ? `Giảm số lượng (${redQty}/${oldQty} ${unit}) - Trùng/lặp lại`
                    : `Giảm số lượng (${redQty}/${oldQty} ${unit})`,
                  actor,
                  detail: `${redNote}. Còn lại: ${remainQty} ${unit}.`
                },
                ...(a.history || [])
              ]
            });
          }
          return a;
        }));
      }

      setC53Events(prev => [
        ...prev,
        {
          id: `ev-${Date.now()}-red`,
          date: effDate,
          year: evYear,
          type: 'DELETE_REDUCE',
          assetId: existing.id,
          placementId: srcPlacementId,
          assetSnapshot: buildC53AssetSnapshot(existing),
          prevAssetSnapshot: buildC53AssetSnapshot(existing),
          departmentId: existing.departmentId,
          departmentName: existing.departmentName,
          locationPath: existing.locationPath,
          deltaQty: -redQty,
          prevQty: oldQty,
          newQty: remainQty,
          reasonType: 'Hủy / Giảm',
          subReason: cleanSubReason,
          syncBookQty: isDuplicateReduce,
          suppressC53Note: isDuplicateReduce,
          noteText: isDuplicateReduce ? '' : redNote,
          actor,
          createdAt: Date.now()
        }
      ]);

      flashAssetHighlight([assetId]);
      showToast(
        isDuplicateReduce
          ? `Đã giảm ${redQty} ${unit} do Trùng/lặp lại (Sổ KT = Kiểm kê = ${remainQty} ${unit})`
          : `Đã ghi giảm ${redQty} ${unit} & lưu lý do vào cột Ghi chú trên Form C53-HD`,
        'success',
        { title: 'Đã ghi giảm tài sản' }
      );
      addAuditLog('Ghi giảm tài sản', `${existing.name} (${existing.code})`, redNote);
      return { reasonType, subReason: cleanSubReason };
    }

    return null;
  };

  // Update Asset (Tự động kiểm tra nếu đổi vị trí / phòng ban hoặc có ngày cập nhật)
  const updateAsset = (id, updatedFields = {}) => {
    const existing = assets.find(a => a.id === id);
    if (!existing) return;

    const effDate = cleanText(updatedFields.updateDate) || getTodayISO();
    const dateVN = formatDateVN(effDate);
    const actor = currentUser ? currentUser.name : 'Người dùng';

    const deptChanged =
      updatedFields.departmentId !== undefined &&
      cleanText(updatedFields.departmentId).toLowerCase() !== cleanText(existing.departmentId).toLowerCase();
    const nextCategory = canonicalAssetCategory(
      updatedFields.assetCategory !== undefined ? updatedFields.assetCategory : existing.assetCategory
    );
    const isNextFreqTransfer = nextCategory === 'Tài sản hay điều chuyển';
    const locChanged =
      !isNextFreqTransfer &&
      updatedFields.locationPath !== undefined &&
      cleanText(updatedFields.locationPath).toLowerCase() !== cleanText(existing.locationPath).toLowerCase();

    // Nếu người dùng đổi Phòng/Ban hoặc Vị trí trực tiếp trong khung sửa tài sản -> tự động đồng bộ như Điều chuyển
    if (deptChanged || locChanged) {
      const resolvedDestDeptName = updatedFields.departmentName ?? existing.departmentName;
      const rawDestLoc = updatedFields.locationPath ?? existing.locationPath;
      const resolvedDestLoc =
        isNextFreqTransfer && isUnassignedLocationPath(rawDestLoc)
          ? inferDepartmentLocationPath(resolvedDestDeptName, assets, locations)
          : rawDestLoc;
      return applyAssetMovement({
        assetId: id,
        reasonType: 'Điều chuyển',
        changeQty: Math.max(1, Number(existing.quantity) || 1),
        updateDate: effDate,
        toDepartmentId: updatedFields.departmentId ?? existing.departmentId,
        toDepartmentName: resolvedDestDeptName,
        toLocation: resolvedDestLoc,
        receiver: updatedFields.currentUser ?? existing.currentUser,
        note: cleanText(updatedFields.changeReasonNote) || 'Chuyển vị trí từ Danh mục tài sản',
        updatedFields: {
          ...updatedFields,
          locationPath: resolvedDestLoc
        }
      });
    }

    const { changeReasonNote: rawChangeReasonNote, updateDate: _unusedUpdateDate, ...assetPatchFields } = updatedFields;
    const explicitReason = cleanText(rawChangeReasonNote);
    const oldNotesClean = cleanText(existing.notes);
    const newNotesClean = assetPatchFields.notes !== undefined ? cleanText(assetPatchFields.notes) : oldNotesClean;
    const notesChanged = newNotesClean !== oldNotesClean && newNotesClean !== '';
    const evYear = resolveC53EventYear(effDate);

    const detailMsg = explicitReason
      ? `Cập nhật ngày ${dateVN}: ${explicitReason}`
      : `Chỉnh sửa thông số tài sản (Ngày cập nhật: ${dateVN})`;

    const nextAssetSnapshot = sanitizeAsset({
      ...existing,
      ...assetPatchFields,
      placementId: existing.placementId || existing.id,
      lastUpdatedDate: effDate
    });

    setAssets(prev => prev.map(a => {
      if (a.id === id) {
        const historyEntry = {
          id: `h-${Date.now()}`,
          date: effDate,
          action: 'Cập nhật thông tin',
          actor,
          detail: detailMsg
        };
        return sanitizeAsset({
          ...a,
          ...assetPatchFields,
          placementId: a.placementId || a.id,
          lastUpdatedDate: effDate,
          history: [historyEntry, ...(a.history || [])]
        });
      }
      return a;
    }));

    const editNoteForC53 = explicitReason
      ? `${explicitReason} (${dateVN})`
      : (notesChanged ? `${newNotesClean} (${dateVN})` : '');

    const hasC53FieldChanged =
      cleanText(nextAssetSnapshot.name) !== cleanText(existing.name) ||
      cleanText(nextAssetSnapshot.unit) !== cleanText(existing.unit) ||
      Number(nextAssetSnapshot.cost || 0) !== Number(existing.cost || 0) ||
      cleanText(nextAssetSnapshot.c53UseYear) !== cleanText(existing.c53UseYear) ||
      cleanText(nextAssetSnapshot.remainingPercent) !== cleanText(existing.remainingPercent) ||
      notesChanged;

    if (editNoteForC53 || hasC53FieldChanged) {
      setC53Events(prev => [
        ...prev,
        {
          id: `ev-${Date.now()}-edit`,
          date: effDate,
          year: evYear,
          type: 'EDIT',
          assetId: existing.id,
          placementId: existing.placementId || existing.id,
          assetSnapshot: buildC53AssetSnapshot(nextAssetSnapshot),
          prevAssetSnapshot: buildC53AssetSnapshot(existing),
          departmentId: existing.departmentId,
          departmentName: existing.departmentName,
          locationPath: existing.locationPath,
          deltaQty: 0,
          prevQty: Math.max(1, Number(existing.quantity) || 1),
          newQty: Math.max(1, Number(nextAssetSnapshot.quantity) || 1),
          reasonType: 'Chỉnh sửa',
          noteText: editNoteForC53,
          actor,
          createdAt: Date.now()
        }
      ]);
    }

    flashAssetHighlight([id]);
    showToast('Đã lưu thông tin cập nhật tài sản', 'success', { title: 'Cập nhật thành công' });
    addAuditLog('Cập nhật tài sản', `${existing.name} (${existing.code})`, `${detailMsg} • Người thực hiện: ${actor}`);
  };

  // Delete Asset (Hỗ trợ cả xóa nhầm hoặc xóa theo lý do Thanh lý / Thu hồi / Điều chuyển / Hủy)
  const deleteAsset = (id, options = null) => {
    if (options && options.reasonType) {
      return applyAssetMovement({
        assetId: id,
        ...options
      });
    }
    return applyAssetMovement({
      assetId: id,
      reasonType: 'Xóa nhầm'
    });
  };

  // Delete Batch of Assets (Chuyển hàng loạt tài sản vào Thùng rác)
  const deleteAssetsBatch = (assetIds, logReason = '') => {
    if (!assetIds || assetIds.length === 0) return;
    const idSet = new Set(assetIds);
    const deletedAssets = assets.filter(a => idSet.has(a.id));
    if (deletedAssets.length === 0) return;
    const relatedEvents = c53Events.filter(ev => idSet.has(ev.assetId));
    const nowTs = Date.now();
    const trashEntry = {
      id: `trash-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      type: deletedAssets.length === 1 ? 'asset' : 'asset_batch',
      title: deletedAssets.length === 1
        ? `${deletedAssets[0].name} (${deletedAssets[0].code})`
        : `Xóa hàng loạt ${deletedAssets.length} tài sản`,
      reason: logReason || `Chuyển ${deletedAssets.length} tài sản vào Thùng rác`,
      deletedAt: new Date(nowTs).toISOString(),
      deletedAtTs: nowTs,
      deletedBy: currentUser ? currentUser.name : 'Người dùng',
      deletedByEmail: currentUser?.email || '',
      assets: deletedAssets,
      c53Events: relatedEvents,
      department: null,
      location: null
    };
    setAssets(prev => prev.filter(a => !idSet.has(a.id)));
    setC53Events(prev => prev.filter(ev => !idSet.has(ev.assetId)));
    setTrash(prev => pruneExpiredTrash([trashEntry, ...prev]));
    showToast(`Đã chuyển ${deletedAssets.length} tài sản vào Thùng rác (khôi phục được trong 30 ngày)`, 'info', { title: 'Đã chuyển vào Thùng rác' });
    addAuditLog('Xóa hàng loạt tài sản', `${deletedAssets.length} tài sản`, logReason || `Chuyển vào Thùng rác • Người thực hiện: ${currentUser?.name || 'Người dùng'}`);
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
  const createTransfer = (transferData) => {
    const newId = `tf-${Date.now()}`;
    const effDate = cleanText(transferData.updateDate || transferData.date) || getTodayISO();

    if (isSuperAdmin) {
      const newTransfer = {
        id: newId,
        ...transferData,
        status: 'Đã duyệt',
        approvedBy: currentUser ? currentUser.name : 'Super Admin',
        approvedDate: effDate,
        date: effDate,
        updateDate: effDate
      };

      setTransfers(prev => [newTransfer, ...prev]);
      const items = newTransfer.items && newTransfer.items.length > 0
        ? newTransfer.items
        : [{ assetId: newTransfer.assetId, assetCode: newTransfer.assetCode, quantity: newTransfer.quantity }];

      executeApprovedTransferBatch(items, {
        refSlipId: newId,
        code: newTransfer.code,
        toDepartmentId: newTransfer.toDepartmentId,
        toDepartmentName: newTransfer.toDepartmentName,
        toLocation: newTransfer.toLocation,
        receiver: newTransfer.receiver,
        reason: newTransfer.reason,
        updateDate: effDate,
        actorName: currentUser ? currentUser.name : 'Super Admin',
        skipC53Note: true
      });

      showToast(`Đã điều chuyển ngay theo phiếu ${newTransfer.code} & đồng bộ Form C53-HD`, 'success', { title: 'Điều chuyển thành công' });
      addAuditLog('Điều chuyển tài sản', newTransfer.code, `Super Admin lập & duyệt ngay phiếu điều chuyển: ${newTransfer.assetName}`);
      return newTransfer;
    }

    const newTransfer = {
      id: newId,
      ...transferData,
      status: 'Chờ duyệt',
      createdBy: currentUser ? currentUser.name : 'Quản lý phòng',
      date: effDate,
      updateDate: effDate
    };

    setTransfers(prev => [newTransfer, ...prev]);
    showToast(`Đã gửi phiếu điều chuyển ${newTransfer.code} chờ Super Admin phê duyệt`, 'warning', { title: 'Chờ phê duyệt điều chuyển' });
    addAuditLog('Đề xuất điều chuyển', newTransfer.code, `Tạo phiếu điều chuyển chờ duyệt: ${newTransfer.assetName}`);
    return newTransfer;
  };

  // Approve Transfer -> Automatically updates asset location, QR origin & C53-HD ledger
  const approveTransfer = (transferId) => {
    if (!isSuperAdmin) return;
    const targetTransfer = transfers.find(t => t.id === transferId);
    if (!targetTransfer || targetTransfer.status === 'Đã duyệt') return;

    const effDate = cleanText(targetTransfer.updateDate || targetTransfer.date) || getTodayISO();

    setTransfers(prev => prev.map(t => {
      if (t.id === transferId) {
        return {
          ...t,
          status: 'Đã duyệt',
          approvedBy: currentUser ? currentUser.name : 'Ban Giám Hiệu',
          approvedDate: effDate
        };
      }
      return t;
    }));

    const items = targetTransfer.items && targetTransfer.items.length > 0
      ? targetTransfer.items
      : [{ assetId: targetTransfer.assetId, assetCode: targetTransfer.assetCode, quantity: targetTransfer.quantity }];

    executeApprovedTransferBatch(items, {
      refSlipId: transferId,
      code: targetTransfer.code,
      toDepartmentId: targetTransfer.toDepartmentId,
      toDepartmentName: targetTransfer.toDepartmentName,
      toLocation: targetTransfer.toLocation,
      receiver: targetTransfer.receiver,
      reason: targetTransfer.reason,
      updateDate: effDate,
      actorName: currentUser ? currentUser.name : 'Ban Giám hiệu',
      skipC53Note: true
    });

    showToast(`Đã phê duyệt phiếu ${targetTransfer.code} & đồng bộ Form C53-HD`, 'success', { title: 'Phê duyệt điều chuyển' });
    addAuditLog('Phê duyệt điều chuyển', targetTransfer.code, `Tự động cập nhật vị trí mới & Form C53-HD cho: ${targetTransfer.assetName}`);
  };

  // Delete Transfer -> If approved, reverts asset & C53 events
  const deleteTransfer = (transferId) => {
    const targetTransfer = transfers.find(t => t.id === transferId);
    if (!targetTransfer) return;

    if (targetTransfer.status === 'Đã duyệt') {
      const nowStr = getTodayISO();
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
            detail: `Xóa phiếu ${targetTransfer.code}. Hoàn trả vị trí từ [${targetTransfer.toLocation}] về vị trí ban đầu: [${fromLoc}].`
          };
          const cleaned = { ...a };
          delete cleaned.transferOrigin;
          return sanitizeAsset({
            ...cleaned,
            placementId: a.id,
            departmentId: fromDeptId,
            departmentName: fromDeptName,
            locationPath: fromLoc,
            currentUser: fromUser,
            history: [historyEntry, ...(a.history || [])]
          });
        }
        return a;
      }));

      setC53Events(prev => prev.filter(ev => ev.refSlipId !== transferId));
    }

    setTransfers(prev => prev.filter(t => t.id !== transferId));
    addAuditLog(
      'Xóa phiếu điều chuyển',
      targetTransfer.code,
      `Xóa phiếu ${targetTransfer.code}${targetTransfer.status === 'Đã duyệt' ? ' (hoàn trả tài sản về vị trí cũ)' : ''}`
    );
  };

  // Create Recall (Thu hồi)
  const createRecall = (recallData) => {
    const effDate = cleanText(recallData.updateDate || recallData.date) || getTodayISO();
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
        approvedDate: effDate,
        date: effDate,
        updateDate: effDate
      };

      setRecalls(prev => [newRecall, ...prev]);
      const execItems = items || [{ assetId: recallData.assetId, assetCode: recallData.assetCode, quantity: recallData.quantity }];
      executeApprovedRecallBatch(execItems, {
        refSlipId: newId,
        code: newRecall.code,
        reason: recallData.reason,
        condition: recallData.condition,
        updateDate: effDate,
        actorName: currentUser ? currentUser.name : 'Super Admin'
      });

      showToast(`Đã thu hồi ngay tài sản về kho theo phiếu ${newRecall.code} & cập nhật Form C53-HD`, 'success', { title: 'Thu hồi về kho' });
      addAuditLog('Thu hồi tài sản', newRecall.code, `Super Admin thu hồi tài sản ${newRecall.assetName} về Kho Tổng`);
      return newRecall;
    }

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
      date: effDate,
      updateDate: effDate
    };

    setRecalls(prev => [newRecall, ...prev]);
    showToast(`Đã gửi phiếu thu hồi ${newRecall.code} chờ Super Admin phê duyệt`, 'warning', { title: 'Chờ phê duyệt thu hồi' });
    addAuditLog('Đề xuất thu hồi tài sản', newRecall.code, `Tạo phiếu thu hồi chờ duyệt: ${newRecall.assetName}`);
    return newRecall;
  };

  // Approve Recall
  const approveRecall = (recallId) => {
    if (!isSuperAdmin) return;
    const targetRecall = recalls.find(r => r.id === recallId);
    if (!targetRecall || targetRecall.status !== 'Chờ duyệt') return;

    const effDate = cleanText(targetRecall.updateDate || targetRecall.date) || getTodayISO();
    const items = targetRecall.items && targetRecall.items.length > 0 ? targetRecall.items : null;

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
          approvedDate: effDate
        };
      }
      return r;
    }));

    const execItems = updatedItems || [{ assetId: targetRecall.assetId, assetCode: targetRecall.assetCode, quantity: targetRecall.quantity }];
    executeApprovedRecallBatch(execItems, {
      refSlipId: recallId,
      code: targetRecall.code,
      reason: targetRecall.reason,
      condition: targetRecall.condition,
      updateDate: effDate,
      actorName: currentUser ? currentUser.name : 'Super Admin'
    });

    showToast(`Đã phê duyệt phiếu thu hồi ${targetRecall.code} & đồng bộ Form C53-HD`, 'success', { title: 'Phê duyệt thu hồi' });
    addAuditLog('Phê duyệt thu hồi', targetRecall.code, `Phê duyệt thu hồi tài sản ${targetRecall.assetName} về Kho Tổng`);
  };

  // Delete Recall
  const deleteRecall = (recallId) => {
    const targetRecall = recalls.find(r => r.id === recallId);
    if (!targetRecall) return;

    const wasApproved = targetRecall.status !== 'Chờ duyệt';
    const items = targetRecall.items && targetRecall.items.length > 0 ? targetRecall.items : null;

    if (wasApproved) {
      const nowStr = getTodayISO();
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
          const addBackQty = Number(matched?.quantity || targetRecall.quantity) || 0;

          const historyEntry = {
            id: `h-${Date.now()}-${a.id}`,
            date: nowStr,
            action: 'Hủy phiếu thu hồi (Hoàn trả vị trí cũ)',
            actor: currentUser ? currentUser.name : 'Quản trị viên',
            detail: `Xóa phiếu thu hồi ${targetRecall.code}. Hoàn trả tài sản về vị trí ban đầu: [${fromLoc}].`
          };
          const wasFullWarehouse = cleanText(a.departmentId).toUpperCase() === 'KHO_TONG';
          return sanitizeAsset({
            ...a,
            placementId: a.id,
            quantity: wasFullWarehouse ? (Number(a.quantity) || 1) : (Number(a.quantity) || 0) + addBackQty,
            locationPath: fromLoc,
            departmentId: fromDeptId,
            departmentName: fromDeptName,
            currentUser: fromUser,
            status: fromStatus,
            condition: fromCondition,
            history: [historyEntry, ...(a.history || [])]
          });
        }
        return a;
      }));

      setC53Events(prev => prev.filter(ev => ev.refSlipId !== recallId));
    }

    setRecalls(prev => prev.filter(r => r.id !== recallId));
    addAuditLog(
      'Xóa biên bản thu hồi',
      targetRecall.code,
      wasApproved
        ? `Xóa biên bản ${targetRecall.code}, hoàn trả tài sản về vị trí cũ`
        : `Xóa phiếu đề xuất thu hồi chờ duyệt ${targetRecall.code}`
    );
  };

  // Liquidation Process
  const proposeLiquidation = (lqData) => {
    const newId = `lq-${Date.now()}`;
    const effDate = cleanText(lqData.updateDate || lqData.date) || getTodayISO();
    const resolvedOriginalCost = Number(lqData.originalCost ?? lqData.cost) || 0;
    const resolvedRemainingValue = lqData.remainingValue !== undefined
      ? Number(lqData.remainingValue) || 0
      : Math.max(0, Math.floor(resolvedOriginalCost * 0.05));
    const resolvedPrice = Number(lqData.liquidationPrice ?? lqData.proposedPrice) || 0;
    const resolvedReportNumber = lqData.reportNumber || lqData.code;

    const rawItems = lqData.items && lqData.items.length > 0 ? lqData.items : null;
    const items = rawItems
      ? rawItems.map(it => {
        const matchedAsset = assets.find(a => a.id === (it.assetId || it.id) || a.code === (it.assetCode || it.code));
        return {
          ...it,
          fromStatus: it.fromStatus || (matchedAsset?.status && matchedAsset.status !== 'Chờ thanh lý' ? matchedAsset.status : 'Đang sử dụng'),
          fromCondition: it.fromCondition || matchedAsset?.condition || 'Khá'
        };
      })
      : null;
    const primaryAsset = assets.find(a => a.id === lqData.assetId || a.code === lqData.assetCode);
    const defaultFromStatus = lqData.fromStatus || (primaryAsset?.status && primaryAsset.status !== 'Chờ thanh lý' ? primaryAsset.status : 'Đang sử dụng');
    const defaultFromCondition = lqData.fromCondition || primaryAsset?.condition || 'Khá';

    const targetIds = new Set(items ? items.map(i => i.assetId || i.id) : [lqData.assetId].filter(Boolean));
    const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code) : [lqData.assetCode].filter(Boolean));

    if (isSuperAdmin) {
      const newLq = {
        id: newId,
        ...lqData,
        ...(items ? { items } : {}),
        fromStatus: defaultFromStatus,
        fromCondition: defaultFromCondition,
        originalCost: resolvedOriginalCost,
        remainingValue: resolvedRemainingValue,
        liquidationPrice: resolvedPrice,
        reportNumber: resolvedReportNumber,
        status: 'Đã hoàn tất',
        date: effDate,
        updateDate: effDate,
        requester: currentUser ? currentUser.name : 'Super Admin',
        approver: currentUser ? currentUser.name : 'Super Admin',
        approvedDate: effDate
      };

      setLiquidations(prev => [newLq, ...prev]);
      const execItems = items || [{ assetId: lqData.assetId, assetCode: lqData.assetCode, quantity: lqData.quantity }];
      executeApprovedLiquidationBatch(execItems, {
        refSlipId: newId,
        code: newLq.code,
        reason: newLq.reason,
        method: newLq.method,
        liquidationPrice: resolvedPrice,
        updateDate: effDate,
        actorName: currentUser ? currentUser.name : 'Super Admin'
      });

      showToast(`Đã thanh lý ngay tài sản theo phiếu ${newLq.code} & đồng bộ Form C53-HD`, 'success', { title: 'Thanh lý thành công' });
      addAuditLog('Thanh lý tài sản', newLq.code, `Super Admin lập & hoàn tất ngay phiếu thanh lý: ${newLq.assetName}`);
      return newLq;
    }

    const newLq = {
      id: newId,
      ...lqData,
      ...(items ? { items } : {}),
      fromStatus: defaultFromStatus,
      fromCondition: defaultFromCondition,
      originalCost: resolvedOriginalCost,
      remainingValue: resolvedRemainingValue,
      liquidationPrice: resolvedPrice,
      reportNumber: resolvedReportNumber,
      status: 'Đề nghị',
      date: effDate,
      updateDate: effDate,
      requester: currentUser ? currentUser.name : 'Cán bộ quản lý',
      approver: 'Chờ phê duyệt'
    };

    setLiquidations(prev => [newLq, ...prev]);

    setAssets(prev => prev.map(a => {
      if (targetIds.has(a.id) || targetCodes.has(a.code)) {
        return {
          ...a,
          status: 'Chờ thanh lý',
          history: [
            {
              id: `h-${Date.now()}-${a.id}`,
              date: effDate,
              action: 'Lập đề nghị thanh lý',
              actor: currentUser ? currentUser.name : 'Cán bộ',
              detail: `Đề nghị theo phiếu ${lqData.code} (Ngày: ${formatDateVN(effDate)}). Lý do: ${lqData.reason}`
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

  // 2. Approve Liquidation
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

  // 3. Complete Liquidation -> status "Đã thanh lý" & sync C53-HD
  const completeLiquidation = (lqId, finalDetails = {}) => {
    if (!isSuperAdmin) return;
    const targetLq = liquidations.find(l => l.id === lqId);
    if (!targetLq) return;

    const effDate = cleanText(finalDetails.updateDate || targetLq.updateDate || targetLq.date) || getTodayISO();

    setLiquidations(prev => prev.map(l => {
      if (l.id === lqId) {
        return {
          ...l,
          ...finalDetails,
          status: 'Đã hoàn tất',
          date: effDate
        };
      }
      return l;
    }));

    const items = targetLq.items && targetLq.items.length > 0
      ? targetLq.items
      : [{ assetId: targetLq.assetId, assetCode: targetLq.assetCode, quantity: targetLq.quantity }];

    executeApprovedLiquidationBatch(items, {
      refSlipId: lqId,
      code: targetLq.code,
      reason: targetLq.reason,
      method: finalDetails.method || targetLq.method,
      liquidationPrice: finalDetails.liquidationPrice ?? targetLq.liquidationPrice,
      updateDate: effDate,
      actorName: currentUser ? currentUser.name : 'Hội đồng thanh lý'
    });

    showToast(`Đã hoàn tất thanh lý theo phiếu ${targetLq.code} & đồng bộ Form C53-HD`, 'success', { title: 'Hoàn tất thanh lý' });
    addAuditLog('Hoàn tất thanh lý', targetLq.code, `Tài sản ${targetLq.assetName} chính thức chuyển sang trạng thái Đã thanh lý`);
  };

  // 4. Delete Liquidation -> Reverts asset status/quantity & removes C53-HD events if completed
  const deleteLiquidation = (lqId) => {
    const targetLq = liquidations.find(l => l.id === lqId);
    if (!targetLq) return;

    const wasCompleted = targetLq.status === 'Đã hoàn tất';
    const items = targetLq.items && targetLq.items.length > 0 ? targetLq.items : null;
    const targetIds = new Set(items ? items.map(i => i.assetId || i.id).filter(Boolean) : [targetLq.assetId].filter(Boolean));
    const targetCodes = new Set(items ? items.map(i => i.assetCode || i.code).filter(Boolean) : [targetLq.assetCode].filter(Boolean));
    const nowStr = getTodayISO();
    const actor = currentUser ? currentUser.name : 'Quản trị viên';
    const touchedIds = assets
      .filter(a => targetIds.has(a.id) || targetCodes.has(a.code))
      .map(a => a.id);

    if (wasCompleted) {
      const relatedEvents = c53Events.filter(ev => ev.refSlipId === lqId);

      setAssets(prev => prev.map(a => {
        if (targetIds.has(a.id) || targetCodes.has(a.code)) {
          const matched = items?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
          const matchedEvent = relatedEvents.find(ev => ev.assetId === a.id);
          const liqQty = Number(matched?.quantity || (matchedEvent ? Math.abs(Number(matchedEvent.deltaQty) || 0) : 0) || targetLq.quantity) || 1;
          const fromStatus = matched?.fromStatus || targetLq.fromStatus || 'Đang sử dụng';
          const fallbackCond =
            matched?.fromCondition ||
            targetLq.fromCondition ||
            (matched?.condition && matched.condition !== 'Hỏng / Hết nhu cầu' ? matched.condition : null) ||
            (targetLq.condition && targetLq.condition !== 'Hỏng / Hết nhu cầu' ? targetLq.condition : null) ||
            'Khá';

          const isCurrentlyLiquidated = canonicalStatus(a.status) === 'Đã thanh lý';
          const slipWasPartial = Boolean(matchedEvent && Number(matchedEvent.newQty) > 0);
          const cleaned = { ...a };

          let nextQuantity = Number(a.quantity) || 1;
          let nextStatus = a.status;
          let nextCondition = a.condition;

          if (isCurrentlyLiquidated) {
            delete cleaned.liquidatedAt;
            nextStatus = fromStatus;
            nextCondition = fallbackCond;
            nextQuantity = slipWasPartial ? liqQty : Math.max(1, Number(a.quantity) || liqQty);
          } else {
            nextQuantity = (Number(a.quantity) || 0) + liqQty;
            if (canonicalStatus(a.status) === 'Chờ thanh lý') {
              nextStatus = fromStatus;
            }
          }

          const historyEntry = {
            id: `h-${Date.now()}-${a.id}`,
            date: nowStr,
            action: 'Hủy phiếu thanh lý (Khôi phục tài sản)',
            actor,
            detail: `Xóa hồ sơ thanh lý ${targetLq.code}. Khôi phục tài sản về trạng thái [${nextStatus}] với số lượng ${nextQuantity} ${a.unit || 'cái'}.`
          };

          return sanitizeAsset({
            ...cleaned,
            quantity: nextQuantity,
            status: nextStatus,
            condition: nextCondition,
            lastUpdatedDate: nowStr,
            history: [historyEntry, ...(a.history || [])]
          });
        }
        return a;
      }));

      setC53Events(prev => prev.filter(ev => ev.refSlipId !== lqId));
    } else {
      // Hồ sơ đang ở trạng thái 'Đề nghị' hoặc 'Đã duyệt' -> khôi phục tài sản 'Chờ thanh lý' về trạng thái cũ
      const otherPendingIds = new Set();
      const otherPendingCodes = new Set();
      liquidations.forEach(l => {
        if (l.id === lqId) return;
        if (l.status === 'Đề nghị' || l.status === 'Đã duyệt') {
          if (l.items && l.items.length > 0) {
            l.items.forEach(i => {
              if (i.assetId || i.id) otherPendingIds.add(i.assetId || i.id);
              if (i.assetCode || i.code) otherPendingCodes.add(i.assetCode || i.code);
            });
          } else {
            if (l.assetId) otherPendingIds.add(l.assetId);
            if (l.assetCode) otherPendingCodes.add(l.assetCode);
          }
        }
      });

      setAssets(prev => prev.map(a => {
        if ((targetIds.has(a.id) || targetCodes.has(a.code)) && canonicalStatus(a.status) === 'Chờ thanh lý') {
          if (otherPendingIds.has(a.id) || otherPendingCodes.has(a.code)) return a;
          const matched = items?.find(i => (i.assetId || i.id) === a.id || (i.assetCode || i.code) === a.code);
          const fromStatus = matched?.fromStatus || targetLq.fromStatus || 'Đang sử dụng';

          const historyEntry = {
            id: `h-${Date.now()}-${a.id}`,
            date: nowStr,
            action: 'Hủy đề nghị thanh lý',
            actor,
            detail: `Xóa hồ sơ thanh lý ${targetLq.code}. Khôi phục trạng thái tài sản về [${fromStatus}].`
          };

          return sanitizeAsset({
            ...a,
            status: fromStatus,
            history: [historyEntry, ...(a.history || [])]
          });
        }
        return a;
      }));
    }

    setLiquidations(prev => prev.filter(l => l.id !== lqId));
    if (touchedIds.length > 0) flashAssetHighlight(touchedIds);
    showToast(
      wasCompleted
        ? `Đã xóa hồ sơ thanh lý ${targetLq.code}, khôi phục tài sản & cập nhật Form C53-HD`
        : `Đã xóa hồ sơ đề nghị thanh lý ${targetLq.code}`,
      'info',
      { title: 'Đã xóa hồ sơ thanh lý' }
    );
    addAuditLog(
      'Xóa hồ sơ thanh lý',
      targetLq.code,
      wasCompleted
        ? `Xóa hồ sơ thanh lý ${targetLq.code} (khôi phục tài sản & hủy biến động Form C53-HD)`
        : `Xóa hồ sơ thanh lý ${targetLq.code} (trạng thái: ${targetLq.status})`
    );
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

  // Smart Alerts Calculation (Duyệt 1 vòng duy nhất O(N) trong useMemo thay vì 6 vòng filter)
  const alerts = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const wrongLocation = [];
    const missing = [];
    const pendingLiquidation = [];
    const expiringSoon = [];
    const obsoleteTraining = [];
    const damagedNeedsRepair = [];

    for (let i = 0; i < assets.length; i++) {
      const a = assets[i];
      if (!a) continue;
      const st = canonicalStatus(a.status);
      const cond = canonicalCondition(a.condition);

      if (st === 'Đang sử dụng' && cond === 'Khá' && a.id === 'as-012') {
        wrongLocation.push(a);
      }
      if (st === 'Mất') {
        missing.push(a);
      }
      if (st === 'Chờ thanh lý') {
        pendingLiquidation.push(a);
      }

      if (st !== 'Đã thanh lý') {
        const lifespan = Number(a.lifespanYears);
        const hasLifespan = lifespan > 0;
        let purchaseYear = NaN;
        if (hasLifespan) {
          const rawYear = a.purchaseYear || a.importYear || (a.purchaseDate ? new Date(a.purchaseDate).getFullYear() : null);
          if (rawYear) purchaseYear = Number(rawYear);
        }

        if (hasLifespan && !isNaN(purchaseYear) && purchaseYear + lifespan <= currentYear + 1) {
          expiringSoon.push(a);
        }

        const suit = a.trainingSuitability || '';
        const isExpiredHeavyDamage =
          hasLifespan && !isNaN(purchaseYear) && purchaseYear + lifespan < currentYear && cond === 'Hỏng nặng';
        if (
          suit === 'Lạc hậu / Không phù hợp đào tạo' ||
          a.isObsoleteForTraining === true ||
          cond === 'Không sử dụng được' ||
          isExpiredHeavyDamage
        ) {
          obsoleteTraining.push(a);
        }

        if (st !== 'Chờ thanh lý') {
          if (
            cond === 'Hỏng nặng' ||
            cond === 'Hỏng nhẹ' ||
            a.maintenanceStatus === 'Hỏng chờ sửa chữa' ||
            a.maintenanceStatus === 'Cần bảo trì'
          ) {
            damagedNeedsRepair.push(a);
          }
        }
      }
    }

    return {
      wrongLocation,
      missing,
      pendingLiquidation,
      expiringSoon,
      obsoleteTraining,
      damagedNeedsRepair
    };
  }, [assets]);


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
      c53Events: [],
      c53Config: {
        activeLedgerYear: new Date().getFullYear(),
        activeReportYear: getDefaultReportYear(),
        committeeByYear: {},
        deptMetaByYear: {},
        archivedSnapshots: []
      },
      trash: [],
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
    setC53Events([]);
    setC53Config({
      activeLedgerYear: new Date().getFullYear(),
      activeReportYear: getDefaultReportYear(),
      committeeByYear: {},
      deptMetaByYear: {},
      archivedSnapshots: []
    });
    setTrash([]);

    localStorage.removeItem('qlts_assets');
    localStorage.removeItem('qlts_departments');
    localStorage.removeItem('qlts_locations');
    localStorage.removeItem('qlts_transfers');
    localStorage.removeItem('qlts_recalls');
    localStorage.removeItem('qlts_liquidations');
    localStorage.removeItem('qlts_inventory_sessions');
    localStorage.removeItem('qlts_audit_logs');
    localStorage.removeItem('qlts_c53_events');
    localStorage.removeItem('qlts_c53_config');
    localStorage.removeItem('qlts_trash');
    localStorage.removeItem('qlts_idb_ready');
    clearCachedDatabaseInIdb();

    try {
      if (syncEngine === 'supabase') {
        const res = await pushDataToSupabase(emptyPayload, {
          knownSliceMeta: v4SliceMetaRef.current,
          force: true
        });
        if (res?.updatedSliceMeta) v4SliceMetaRef.current = res.updatedSliceMeta;
        sliceBuilderCacheRef.current = null;
        idbSliceFingerprintsRef.current = {};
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
    const rawNewName = cleanText(updatedData?.name);
    if (!rawNewName) return null;
    const newCode = updatedData?.code !== undefined ? cleanText(updatedData.code) : undefined;

    // 1. Lấy cây hiệu lực đầy đủ (kể cả cơ sở/phòng tự sinh từ danh mục tài sản)
    const fullTree = buildEffectiveLocationTree(locations, assets);
    const oldParts = parseLocationParts(oldFullPath);
    const inferredDepth = oldParts.length > 0 ? oldParts.length - 1 : 0;

    // Nếu người gọi không chỉ định rõ targetParentPath -> tự động suy luận Khu/Tầng đích từ tên mới (VD: D0.4 -> KHU D > TẦNG TRỆT)
    const inferred = inferTargetLocationChange(rawNewName, oldFullPath, inferredDepth, fullTree);
    const finalName = inferred.resolvedName || rawNewName;
    const targetParentPath = updatedData?.targetParentPath !== undefined
      ? updatedData.targetParentPath
      : inferred.targetParentPath;

    const moveResult = moveOrRenameNodeInTree(fullTree, id, oldFullPath, {
      newName: finalName,
      newCode,
      targetParentPath
    });
    if (!moveResult) return null;

    const {
      nextTree: finalTree,
      oldFullPath: matchedOldFullPath,
      newFullPath: computedNewFullPath,
      moved
    } = moveResult;

    setLocations(finalTree);

    // 2. Đồng bộ đường dẫn vị trí (locationPath) cho toàn bộ tài sản, điều chuyển, thu hồi & sổ C53-HD (1 lượt duy nhất)
    let updatedAssetCount = 0;
    if (cleanText(matchedOldFullPath) !== cleanText(computedNewFullPath)) {
      const nextAssets = (assets || []).map(asset => {
        if (!asset?.locationPath) return asset;
        const nextPath = replaceLocationPathPrefix(
          asset.locationPath,
          matchedOldFullPath,
          computedNewFullPath
        );
        if (nextPath !== asset.locationPath) {
          updatedAssetCount++;
          return sanitizeAsset({ ...asset, locationPath: nextPath });
        }
        return asset;
      });

      if (updatedAssetCount > 0) {
        setAssets(nextAssets);
      }

      setTransfers(prevTransfers =>
        prevTransfers.map(tf => {
          const nextFrom = tf?.fromLocation
            ? replaceLocationPathPrefix(tf.fromLocation, matchedOldFullPath, computedNewFullPath)
            : tf?.fromLocation;
          const nextTo = tf?.toLocation
            ? replaceLocationPathPrefix(tf.toLocation, matchedOldFullPath, computedNewFullPath)
            : tf?.toLocation;
          let itemsChanged = false;
          const nextItems = Array.isArray(tf?.items)
            ? tf.items.map(it => {
              if (!it?.fromLocation) return it;
              const nextItFrom = replaceLocationPathPrefix(it.fromLocation, matchedOldFullPath, computedNewFullPath);
              if (nextItFrom !== it.fromLocation) {
                itemsChanged = true;
                return { ...it, fromLocation: nextItFrom };
              }
              return it;
            })
            : tf?.items;

          return nextFrom !== tf?.fromLocation || nextTo !== tf?.toLocation || itemsChanged
            ? { ...tf, fromLocation: nextFrom, toLocation: nextTo, ...(Array.isArray(tf?.items) ? { items: nextItems } : {}) }
            : tf;
        })
      );

      setRecalls(prevRecalls =>
        prevRecalls.map(rc => {
          const nextFrom = rc?.fromLocation
            ? replaceLocationPathPrefix(rc.fromLocation, matchedOldFullPath, computedNewFullPath)
            : rc?.fromLocation;
          let itemsChanged = false;
          const nextItems = Array.isArray(rc?.items)
            ? rc.items.map(it => {
              if (!it?.fromLocation) return it;
              const nextItFrom = replaceLocationPathPrefix(it.fromLocation, matchedOldFullPath, computedNewFullPath);
              if (nextItFrom !== it.fromLocation) {
                itemsChanged = true;
                return { ...it, fromLocation: nextItFrom };
              }
              return it;
            })
            : rc?.items;

          return nextFrom !== rc?.fromLocation || itemsChanged
            ? { ...rc, fromLocation: nextFrom, ...(Array.isArray(rc?.items) ? { items: nextItems } : {}) }
            : rc;
        })
      );

      setC53Events(prevEvents =>
        prevEvents.map(ev => {
          const nextLoc = ev?.locationPath
            ? replaceLocationPathPrefix(ev.locationPath, matchedOldFullPath, computedNewFullPath)
            : ev?.locationPath;
          const nextFrom = ev?.fromLocation
            ? replaceLocationPathPrefix(ev.fromLocation, matchedOldFullPath, computedNewFullPath)
            : ev?.fromLocation;
          const nextTo = ev?.toLocation
            ? replaceLocationPathPrefix(ev.toLocation, matchedOldFullPath, computedNewFullPath)
            : ev?.toLocation;
          return nextLoc !== ev?.locationPath || nextFrom !== ev?.fromLocation || nextTo !== ev?.toLocation
            ? { ...ev, locationPath: nextLoc, fromLocation: nextFrom, toLocation: nextTo }
            : ev;
        })
      );
    }

    addAuditLog(
      moved ? 'Chuyển & đổi tên vị trí' : 'Cập nhật vị trí',
      `${matchedOldFullPath} -> ${computedNewFullPath}`,
      moved
        ? `Chuyển vị trí trên cây địa lý và đồng bộ ${updatedAssetCount} tài sản trực thuộc`
        : `Đổi tên vị trí địa lý và cập nhật ${updatedAssetCount} tài sản trực thuộc`
    );

    return {
      oldFullPath: matchedOldFullPath,
      newFullPath: computedNewFullPath,
      newName: finalName,
      moved,
      updatedAssetCount
    };
  };

  const deleteLocation = (id, targetFullPath = '', options = {}) => {
    if (!isSuperAdmin) return;
    const fullTree = buildEffectiveLocationTree(locations, assets);
    let deletedFullPath = cleanText(targetFullPath);
    let fallbackParentPath = '';
    let deletedNodeSnapshot = null;
    const shouldDeleteAssets = Boolean(options?.deleteAssets);
    const normTarget = normalizeLocationPath(deletedFullPath);

    const removeFromTree = (nodes, ancestorPath = '') => {
      return (nodes || [])
        .filter(node => {
          const curFullPath = ancestorPath ? `${ancestorPath} > ${node.name}` : node.name;
          const isTarget = normTarget
            ? normalizeLocationPath(curFullPath) === normTarget
            : node.id === id;
          if (isTarget) {
            deletedFullPath = curFullPath;
            fallbackParentPath = ancestorPath;
            deletedNodeSnapshot = structuredClone(node);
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

    const nowTs = Date.now();
    let matchedAssets = [];
    let relatedEvents = [];
    let affectedAssetLocations = [];

    if (deletedFullPath) {
      const normDeleted = normalizeLocationPath(deletedFullPath);
      if (normDeleted) {
        matchedAssets = assets.filter(asset => {
          if (!asset?.locationPath) return false;
          const normAsset = normalizeLocationPath(asset.locationPath);
          return normAsset === normDeleted || normAsset.startsWith(`${normDeleted} > `);
        });

        if (shouldDeleteAssets && matchedAssets.length > 0) {
          const idSet = new Set(matchedAssets.map(a => a.id));
          relatedEvents = c53Events.filter(ev => idSet.has(ev.assetId));
          setAssets(prevAssets => prevAssets.filter(a => !idSet.has(a.id)));
          setC53Events(prevEvents => prevEvents.filter(ev => !idSet.has(ev.assetId)));
        } else if (matchedAssets.length > 0) {
          affectedAssetLocations = matchedAssets.map(a => ({
            assetId: a.id,
            oldLocationPath: a.locationPath
          }));
          setAssets(prevAssets =>
            prevAssets.map(asset => {
              if (asset?.locationPath) {
                const normAsset = normalizeLocationPath(asset.locationPath);
                if (normAsset === normDeleted || normAsset.startsWith(`${normDeleted} > `)) {
                  return sanitizeAsset({ ...asset, locationPath: fallbackParentPath });
                }
              }
              return asset;
            })
          );
        }
      }
    }

    const trashEntry = {
      id: `trash-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'location',
      title: deletedFullPath || id,
      reason: shouldDeleteAssets && matchedAssets.length > 0
        ? `Xóa vị trí kèm ${matchedAssets.length} tài sản trực thuộc`
        : `Xóa vị trí trên cây địa lý${affectedAssetLocations.length > 0 ? ` (ghi nhớ vị trí cũ của ${affectedAssetLocations.length} tài sản)` : ''}`,
      deletedAt: new Date(nowTs).toISOString(),
      deletedAtTs: nowTs,
      deletedBy: currentUser ? currentUser.name : 'Người dùng',
      deletedByEmail: currentUser?.email || '',
      assets: shouldDeleteAssets ? matchedAssets : [],
      c53Events: shouldDeleteAssets ? relatedEvents : [],
      department: null,
      location: {
        deletedFullPath: deletedFullPath || '',
        fallbackParentPath: fallbackParentPath || '',
        node: deletedNodeSnapshot,
        affectedAssetLocations
      }
    };
    setTrash(prev => pruneExpiredTrash([trashEntry, ...prev]));

    if (shouldDeleteAssets && matchedAssets.length > 0) {
      showToast(
        `Đã chuyển vị trí "${deletedFullPath}" và ${matchedAssets.length} tài sản trực thuộc vào Thùng rác`,
        'info',
        { title: 'Đã chuyển vào Thùng rác' }
      );
      addAuditLog(
        'Xóa vị trí',
        deletedFullPath || id,
        `Chuyển vị trí & ${matchedAssets.length} tài sản trực thuộc vào Thùng rác`
      );
      return;
    }

    showToast(`Đã chuyển vị trí "${deletedFullPath || id}" vào Thùng rác`, 'info', { title: 'Đã chuyển vào Thùng rác' });
    addAuditLog('Xóa vị trí', deletedFullPath || id, `Chuyển vị trí khỏi cây địa lý vào Thùng rác`);
  };

  // =========== DEPARTMENT MANAGEMENT (CHỈ SUPER ADMIN ĐƯỢC CHỈNH SỬA) ===========
  const addDepartment = (deptData) => {
    if (!isSuperAdmin) return null;
    const cleanName = cleanText(deptData?.name);
    const cleanCode = cleanText(deptData?.code);
    if (!cleanName || !cleanCode) return null;

    const existingSameName = departments.find(d => isEqualNormalized(d.name, cleanName));
    if (existingSameName) {
      showToast(
        `Phòng/ban "${existingSameName.name}" (Mã: ${existingSameName.code || '---'}) đã tồn tại. Vui lòng chỉnh sửa trực tiếp thẻ đó thay vì tạo trùng.`,
        'warning',
        { title: 'Trùng tên phòng/ban' }
      );
      return null;
    }

    const newDept = {
      id: `dept-${Date.now()}`,
      ...deptData,
      code: cleanCode,
      name: cleanName
    };
    setDepartments(prev => [...prev, newDept]);
    showToast(`Đã tạo đơn vị "${newDept.name}" (${newDept.code})`, 'success', { title: 'Thêm phòng/ban' });
    addAuditLog('Thêm phòng ban', newDept.name, `Tạo phòng ban mới: ${newDept.code}`);
    return newDept;
  };

  const applySyncedDepartmentResult = (syncResult, targetDept) => {
    setDepartments(syncResult.nextDepartments);
    if (syncResult.assetsChanged) setAssets(syncResult.nextAssets);
    if (syncResult.locationsChanged) setLocations(syncResult.nextLocations);
    if (syncResult.eventsChanged) setC53Events(syncResult.nextC53Events);
    if (syncResult.transfersChanged) setTransfers(syncResult.nextTransfers);
    if (syncResult.recallsChanged) setRecalls(syncResult.nextRecalls);
    if (syncResult.liquidationsChanged) setLiquidations(syncResult.nextLiquidations);
    if (syncResult.c53ConfigChanged) setC53Config(syncResult.nextC53Config);
    if (syncResult.nextSharedDept) {
      updateSharedFilter({ dept: syncResult.nextSharedDept });
    }
    if (typeof syncDepartmentInUserAccounts === 'function') {
      syncDepartmentInUserAccounts(syncResult.absorbedIds, targetDept.id, targetDept.name);
    }
  };

  const updateDepartment = (id, updatedData) => {
    if (!isSuperAdmin) return null;
    const editingDept = departments.find(d => d.id === id);
    if (!editingDept) return null;

    const {
      extraOldNames: callerExtraOldNames = [],
      replaceOldNameEverywhere = true,
      ...deptFields
    } = updatedData || {};

    const cleanName = cleanText(deptFields.name ?? editingDept.name);
    const cleanCode = cleanText(deptFields.code ?? editingDept.code);
    if (!cleanName || !cleanCode) return null;

    // Tìm các thẻ phòng/ban khác có cùng tên sau khi sửa -> tự động gộp thành 1 bản ghi duy nhất
    const duplicateTargets = departments.filter(
      d => d.id !== id && isEqualNormalized(d.name, cleanName)
    );

    const absorbedDepts = [editingDept, ...duplicateTargets];
    const autoDetectedOldNames = detectStaleDepartmentNames(absorbedDepts, departments, assets);
    const combinedExtraOldNames = Array.from(
      new Set([
        ...(Array.isArray(callerExtraOldNames) ? callerExtraOldNames : []),
        ...autoDetectedOldNames
      ].map(cleanText).filter(Boolean))
    );

    const mergedTargetDept = buildMergedDepartmentFields(
      editingDept,
      duplicateTargets,
      {
        ...deptFields,
        id: editingDept.id,
        code: cleanCode,
        name: cleanName
      }
    );

    const syncResult = syncDepartmentReferences({
      departments,
      targetDept: mergedTargetDept,
      absorbedDepts,
      extraOldNames: combinedExtraOldNames,
      replaceOldNameEverywhere,
      assets,
      locations,
      c53Events,
      transfers,
      recalls,
      liquidations,
      c53Config,
      sharedFilters
    });

    applySyncedDepartmentResult(syncResult, mergedTargetDept);

    if (duplicateTargets.length > 0) {
      const mergedCodes = [editingDept.code, ...duplicateTargets.map(d => d.code)].filter(Boolean).join(', ');
      showToast(
        `Đã gộp ${duplicateTargets.length + 1} thẻ thành 1 phòng/ban "${mergedTargetDept.name}" và đồng bộ ${syncResult.updatedAssetCount} tài sản`,
        'success',
        { title: 'Gộp & đồng bộ phòng/ban' }
      );
      addAuditLog(
        'Gộp phòng ban trùng tên',
        mergedTargetDept.name,
        `Gộp ${duplicateTargets.length + 1} thẻ (${mergedCodes}) thành 1 đơn vị "${mergedTargetDept.name}" (${mergedTargetDept.code}) • Đồng bộ ${syncResult.updatedAssetCount} tài sản`
      );
    } else {
      const renamed = !isEqualNormalized(editingDept.name, mergedTargetDept.name);
      showToast(
        renamed || syncResult.updatedAssetCount > 0 || syncResult.locationsChanged
          ? `Đã cập nhật "${mergedTargetDept.name}" & đồng bộ ${syncResult.updatedAssetCount} tài sản`
          : `Đã cập nhật thông tin "${mergedTargetDept.name}"`,
        'success',
        { title: 'Cập nhật phòng/ban' }
      );
      addAuditLog(
        'Cập nhật phòng ban',
        mergedTargetDept.name,
        renamed
          ? `Đổi tên "${editingDept.name}" -> "${mergedTargetDept.name}" • Đồng bộ ${syncResult.updatedAssetCount} tài sản`
          : `Chỉnh sửa thông tin phòng ban (${mergedTargetDept.code})`
      );
    }

    return {
      targetDept: mergedTargetDept,
      mergedCount: duplicateTargets.length + 1,
      updatedAssetCount: syncResult.updatedAssetCount
    };
  };

  const mergeDuplicateDepartments = (keepDeptId, absorbedIds = [], overrides = {}) => {
    if (!isSuperAdmin) return null;
    const primaryDept = departments.find(d => d.id === keepDeptId);
    if (!primaryDept) return null;

    const {
      extraOldNames: callerExtraOldNames = [],
      replaceOldNameEverywhere = true,
      ...deptOverrides
    } = overrides || {};

    const absorbedIdSet = new Set((absorbedIds || []).filter(Boolean));
    const targetName = cleanText(deptOverrides.name ?? primaryDept.name);
    const otherDepts = departments.filter(
      d => d.id !== keepDeptId && (
        absorbedIdSet.has(d.id) ||
        isEqualNormalized(d.name, primaryDept.name) ||
        isEqualNormalized(d.name, targetName)
      )
    );

    const absorbedDepts = [primaryDept, ...otherDepts];
    const autoDetectedOldNames = detectStaleDepartmentNames(absorbedDepts, departments, assets);
    const combinedExtraOldNames = Array.from(
      new Set([
        ...(Array.isArray(callerExtraOldNames) ? callerExtraOldNames : []),
        ...autoDetectedOldNames
      ].map(cleanText).filter(Boolean))
    );

    const mergedTargetDept = buildMergedDepartmentFields(
      primaryDept,
      otherDepts,
      {
        ...deptOverrides,
        id: primaryDept.id,
        name: targetName,
        code: cleanText(deptOverrides.code ?? primaryDept.code)
      }
    );

    const syncResult = syncDepartmentReferences({
      departments,
      targetDept: mergedTargetDept,
      absorbedDepts,
      extraOldNames: combinedExtraOldNames,
      replaceOldNameEverywhere,
      assets,
      locations,
      c53Events,
      transfers,
      recalls,
      liquidations,
      c53Config,
      sharedFilters
    });

    applySyncedDepartmentResult(syncResult, mergedTargetDept);

    showToast(
      `Đã gộp ${otherDepts.length + 1} thẻ thành "${mergedTargetDept.name}" & đồng bộ ${syncResult.updatedAssetCount} tài sản`,
      'success',
      { title: 'Gộp phòng/ban thành công' }
    );
    addAuditLog(
      'Gộp phòng ban trùng tên',
      mergedTargetDept.name,
      `Hợp nhất ${otherDepts.length + 1} thẻ về "${mergedTargetDept.name}" (${mergedTargetDept.code}) • Đồng bộ ${syncResult.updatedAssetCount} tài sản`
    );

    return {
      targetDept: mergedTargetDept,
      mergedCount: otherDepts.length + 1,
      updatedAssetCount: syncResult.updatedAssetCount
    };
  };

  const deleteDepartment = (id, options = {}) => {
    if (!isSuperAdmin) return;
    const dept = departments.find(d => d.id === id);
    if (!dept) return;
    const shouldDeleteAssets = Boolean(options?.deleteAssets);
    setDepartments(prev => prev.filter(d => d.id !== id));

    const matchedAssets = shouldDeleteAssets
      ? assets.filter(a => matchesDepartment(a.departmentId, a.departmentName, dept))
      : [];
    const idSet = new Set(matchedAssets.map(a => a.id));
    const relatedEvents = matchedAssets.length > 0
      ? c53Events.filter(ev => idSet.has(ev.assetId))
      : [];

    if (matchedAssets.length > 0) {
      setAssets(prev => prev.filter(a => !idSet.has(a.id)));
      setC53Events(prev => prev.filter(ev => !idSet.has(ev.assetId)));
    }

    const nowTs = Date.now();
    const trashEntry = {
      id: `trash-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'department',
      title: `${dept.name}${dept.code ? ` (${dept.code})` : ''}`,
      reason: matchedAssets.length > 0
        ? `Xóa phòng/ban kèm ${matchedAssets.length} tài sản trực thuộc`
        : 'Xóa phòng/ban (giữ lại tài sản trong danh mục)',
      deletedAt: new Date(nowTs).toISOString(),
      deletedAtTs: nowTs,
      deletedBy: currentUser ? currentUser.name : 'Người dùng',
      deletedByEmail: currentUser?.email || '',
      assets: matchedAssets,
      c53Events: relatedEvents,
      department: dept,
      location: null
    };
    setTrash(prev => pruneExpiredTrash([trashEntry, ...prev]));

    if (matchedAssets.length > 0) {
      showToast(
        `Đã chuyển phòng/ban "${dept.name}" và ${matchedAssets.length} tài sản trực thuộc vào Thùng rác`,
        'info',
        { title: 'Đã chuyển vào Thùng rác' }
      );
      addAuditLog(
        'Xóa phòng ban',
        dept.name || id,
        `Chuyển phòng ban & ${matchedAssets.length} tài sản trực thuộc vào Thùng rác`
      );
      return;
    }

    showToast(`Đã chuyển phòng/ban "${dept.name}" vào Thùng rác`, 'info', { title: 'Đã chuyển vào Thùng rác' });
    addAuditLog('Xóa phòng ban', dept.name || id, `Chuyển phòng ban vào Thùng rác`);
  };

  // =========== TRASH MANAGEMENT (KHÔI PHỤC / XÓA VĨNH VIỄN) ===========
  const restoreTrashEntry = (entryId) => {
    const entry = trash.find(t => t.id === entryId);
    if (!entry) return;

    const existingAssetIds = new Set(assets.map(a => a.id));
    const assetsToRestore = (entry.assets || [])
      .filter(a => a && !existingAssetIds.has(a.id))
      .map(sanitizeAsset);

    const existingEventIds = new Set(c53Events.map(ev => ev.id));
    const eventsToRestore = (entry.c53Events || []).filter(ev => ev && !existingEventIds.has(ev.id));

    if (entry.department) {
      setDepartments(prev => (
        prev.some(d => d.id === entry.department.id)
          ? prev
          : [...prev, entry.department]
      ));
    }

    if (entry.location) {
      setLocations(prev => mergeRestoredLocationNode(prev, entry.location.deletedFullPath, entry.location.node));
    }

    const locRestoreMap = new Map();
    if (Array.isArray(entry.location?.affectedAssetLocations)) {
      entry.location.affectedAssetLocations.forEach(item => {
        if (item?.assetId && item?.oldLocationPath) {
          locRestoreMap.set(item.assetId, item.oldLocationPath);
        }
      });
    }

    if (assetsToRestore.length > 0 || locRestoreMap.size > 0) {
      setAssets(prev => {
        const updatedExisting = locRestoreMap.size > 0
          ? prev.map(a => locRestoreMap.has(a.id) ? sanitizeAsset({ ...a, locationPath: locRestoreMap.get(a.id) }) : a)
          : prev;
        return [...assetsToRestore, ...updatedExisting];
      });
    }

    if (eventsToRestore.length > 0) {
      setC53Events(prev => [...prev, ...eventsToRestore]);
    }

    setTrash(prev => prev.filter(t => t.id !== entryId));

    const highlightIds = [
      ...assetsToRestore.map(a => a.id),
      ...Array.from(locRestoreMap.keys())
    ];
    if (highlightIds.length > 0) flashAssetHighlight(highlightIds);

    showToast(`Đã khôi phục "${entry.title}" về lại hệ thống`, 'success', { title: 'Khôi phục thành công' });
    addAuditLog('Khôi phục từ Thùng rác', entry.title, `Khôi phục mục "${entry.title}" (${assetsToRestore.length} tài sản)`);
  };

  const restoreTrashAsset = (entryId, assetId) => {
    const entry = trash.find(t => t.id === entryId);
    if (!entry) return;
    const targetAsset = (entry.assets || []).find(a => a.id === assetId);
    if (!targetAsset) return;

    if (!assets.some(a => a.id === assetId)) {
      setAssets(prev => [sanitizeAsset(targetAsset), ...prev]);
    }

    const existingEventIds = new Set(c53Events.map(ev => ev.id));
    const eventsToRestore = (entry.c53Events || []).filter(
      ev => ev && ev.assetId === assetId && !existingEventIds.has(ev.id)
    );
    if (eventsToRestore.length > 0) {
      setC53Events(prev => [...prev, ...eventsToRestore]);
    }

    const remainingAssets = (entry.assets || []).filter(a => a.id !== assetId);
    const remainingEvents = (entry.c53Events || []).filter(ev => ev.assetId !== assetId);
    const hasOtherPayload = Boolean(entry.department || entry.location);

    if (remainingAssets.length === 0 && !hasOtherPayload) {
      setTrash(prev => prev.filter(t => t.id !== entryId));
    } else {
      setTrash(prev => prev.map(t => (
        t.id === entryId
          ? { ...t, assets: remainingAssets, c53Events: remainingEvents }
          : t
      )));
    }

    flashAssetHighlight([assetId]);
    showToast(`Đã khôi phục tài sản "${targetAsset.name}" (${targetAsset.code})`, 'success', { title: 'Khôi phục tài sản' });
    addAuditLog('Khôi phục tài sản từ Thùng rác', `${targetAsset.name} (${targetAsset.code})`, `Khôi phục từ mục: ${entry.title}`);
  };

  const permanentlyDeleteTrashEntry = (entryId) => {
    if (!isSuperAdmin) return;
    const entry = trash.find(t => t.id === entryId);
    if (!entry) return;
    setTrash(prev => prev.filter(t => t.id !== entryId));
    showToast(`Đã xóa vĩnh viễn "${entry.title}" khỏi Thùng rác`, 'info', { title: 'Đã xóa vĩnh viễn' });
    addAuditLog('Xóa vĩnh viễn khỏi Thùng rác', entry.title, `Xóa vĩnh viễn mục (${entry.assets?.length || 0} tài sản)`);
  };

  const emptyTrash = () => {
    if (!isSuperAdmin || trash.length === 0) return;
    const count = trash.length;
    setTrash([]);
    showToast(`Đã dọn sạch ${count} mục khỏi Thùng rác`, 'info', { title: 'Đã dọn sạch Thùng rác' });
    addAuditLog('Dọn sạch Thùng rác', `${count} mục`, 'Super Admin xóa vĩnh viễn toàn bộ Thùng rác');
  };

  const activeLedgerYear = Number(c53Config?.activeLedgerYear) || new Date().getFullYear();

  const movementFlagsByAssetId = useMemo(() => {
    return buildMovementFlagsByAssetId({
      assets,
      c53Events,
      transfers,
      recalls,
      liquidations,
      activeLedgerYear
    });
  }, [assets, c53Events, transfers, recalls, liquidations, activeLedgerYear]);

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
      c53Events,
      c53Config,
      c53TargetDept,
      setC53TargetDept,
      sharedFilters,
      setSharedFilters,
      updateSharedFilter,
      resetSharedFilters,
      movementFlagsByAssetId,
      updateC53CommitteeForYear,
      updateC53DeptMeta,
      archiveAndRolloverC53Year,
      reopenC53Year,
      deleteC53ArchivedSnapshot,
      clearC53ArchivedSnapshots,
      applyAssetMovement,
      reassignAssetsDepartment,
      trash,
      restoreTrashEntry,
      restoreTrashAsset,
      permanentlyDeleteTrashEntry,
      emptyTrash,
      alerts,
      // Custom option lists & actions
      assetTypeOptions, setAssetTypeOptions,
      assetCategoryOptions: ASSET_CATEGORIES,
      conditionOptions, setConditionOptions,
      statusOptions, setStatusOptions,
      addAssetType, deleteAssetType, updateAssetType,
      addCondition, deleteCondition, updateCondition,
      addStatus, deleteStatus, updateStatus,
      resetOptionsToDefault,
      addAsset,
      addAssetsBatch,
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
      deleteLiquidation,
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
      mergeDuplicateDepartments,
      deleteDepartment,
      // Multi-device sync
      syncEngine,
      reconnectSyncEngine,
      syncStatus,
      lastSyncTime,
      syncError,
      hasPendingUnsynced,
      syncConflictInfo,
      syncNow,
      retryPendingSync,
      forcePushToServer,
      resolveConflictUseServer,
      resolveConflictForcePush,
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
