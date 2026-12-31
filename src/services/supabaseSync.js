// src/services/supabaseSync.js
import { getSupabaseClient, getSupabaseConfig } from './supabaseClient.js';
import {
  compactAssetForStorage,
  hydrateCompactAsset,
  compactC53EventForStorage,
  hydrateC53Event
} from '../utils/normalize.js';

export const V4_SHARD_COUNT = 64;
export const V4_C53_SHARD_COUNT = 8;
export const V4_MANIFEST_ID = 'v4_manifest';
export const V4_META_ID = 'v4_meta';
export const V4_ORDER_ID = 'v4_asset_order';
export const V4_AUDIT_ID = 'v4_audit_logs';
export const V4_ASSET_PREFIX = 'v4_assets_';
export const V4_C53_PREFIX = 'v4_c53_events_';

const V3_MANIFEST_ID = 'v3_manifest';
const V3_META_ID = 'v3_meta';
const V3_AUDIT_ID = 'v3_audit_logs';
const V3_ASSET_PREFIX = 'v3_assets_';
const V3_C53_PREFIX = 'v3_c53_events_';
const V3_SHARD_COUNT = 32;

const V2_MANIFEST_ID = 'v2_manifest';
const V2_META_ID = 'v2_meta';
const V2_AUDIT_ID = 'v2_audit_logs';
const V2_ASSET_PREFIX = 'v2_assets_';
const V2_C53_PREFIX = 'v2_c53_events_';
const V2_SHARD_COUNT = 8;

export class SyncConflictError extends Error {
  constructor(serverLastUpdated, message = 'Dữ liệu trên Cloud vừa được cập nhật từ thiết bị khác.', partialSliceMeta = null) {
    super(message);
    this.name = 'SyncConflictError';
    this.code = 'SYNC_CONFLICT';
    this.serverLastUpdated = Number(serverLastUpdated) || 0;
    this.partialSliceMeta = partialSliceMeta;
  }
}

export function isSupabaseEnabled() {
  return getSupabaseConfig().isConfigured;
}

function fnv1aHash(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function getAssetShardIndex(assetId) {
  return fnv1aHash(String(assetId || '')) % V4_SHARD_COUNT;
}

export function getC53ShardIndex(eventId) {
  return fnv1aHash(String(eventId || '')) % V4_C53_SHARD_COUNT;
}

export function computeSliceFingerprint(data) {
  const raw = JSON.stringify(data);
  return `${fnv1aHash(raw).toString(36)}_${raw.length}`;
}

function resolveEventYear(ev) {
  const y = Number(ev?.year);
  if (Number.isInteger(y) && y >= 1900 && y <= 2100) return String(y);
  const m = String(ev?.date || '').match(/^(\d{4})/);
  if (m) return m[1];
  return String(new Date().getFullYear());
}

function arraysShallowEqual(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Chia payload thành các mảnh V4 siêu nhẹ (~50 KB/mảnh tài sản) có memoization theo reference:
 * Khi chỉ sửa 1 tài sản, chỉ compact + hash đúng 1 mảnh (~58 item) trong < 3 ms thay vì 4,45 MB (~162 ms).
 */
export function buildV4SlicesIncremental(payload, knownSliceMeta = {}, prevCache = null) {
  const assets = Array.isArray(payload?.assets) ? payload.assets : [];
  const c53Events = Array.isArray(payload?.c53Events) ? payload.c53Events : [];
  const auditLogs = Array.isArray(payload?.auditLogs) ? payload.auditLogs : [];

  const slices = {};
  const nextAssetBuckets = new Map();
  let nextOrderIds = prevCache?.assetOrderIds || null;
  let nextOrderSlice = prevCache?.assetOrderSlice || null;

  if (prevCache && prevCache.assetsRef === assets && prevCache.assetBuckets?.size === V4_SHARD_COUNT && nextOrderSlice) {
    for (const [idx, entry] of prevCache.assetBuckets.entries()) {
      nextAssetBuckets.set(idx, entry);
      slices[`${V4_ASSET_PREFIX}${idx}`] = entry.slice;
    }
    slices[V4_ORDER_ID] = nextOrderSlice;
  } else {
    const rawBuckets = Array.from({ length: V4_SHARD_COUNT }, () => []);
    const orderIds = [];
    for (const a of assets) {
      if (!a) continue;
      orderIds.push(a.id);
      rawBuckets[getAssetShardIndex(a.id)].push(a);
    }

    for (let i = 0; i < V4_SHARD_COUNT; i++) {
      const rawItems = rawBuckets[i];
      const prevEntry = prevCache?.assetBuckets?.get(i);
      if (prevEntry && arraysShallowEqual(prevEntry.rawItems, rawItems)) {
        nextAssetBuckets.set(i, prevEntry);
        slices[`${V4_ASSET_PREFIX}${i}`] = prevEntry.slice;
      } else {
        const data = { items: rawItems.map(compactAssetForStorage) };
        const slice = { data, fingerprint: computeSliceFingerprint(data) };
        nextAssetBuckets.set(i, { rawItems, slice });
        slices[`${V4_ASSET_PREFIX}${i}`] = slice;
      }
    }

    if (prevCache && prevCache.assetOrderSlice && arraysShallowEqual(prevCache.assetOrderIds, orderIds)) {
      nextOrderIds = prevCache.assetOrderIds;
      nextOrderSlice = prevCache.assetOrderSlice;
    } else {
      nextOrderIds = orderIds;
      const orderData = { assetOrder: orderIds };
      nextOrderSlice = { data: orderData, fingerprint: computeSliceFingerprint(orderData) };
    }
    slices[V4_ORDER_ID] = nextOrderSlice;
  }

  const nextC53Buckets = new Map();
  if (prevCache && prevCache.c53EventsRef === c53Events && prevCache.c53Buckets?.size > 0) {
    for (const [sliceId, entry] of prevCache.c53Buckets.entries()) {
      nextC53Buckets.set(sliceId, entry);
      slices[sliceId] = entry.slice;
    }
  } else {
    const rawC53Map = new Map();
    const ensureYearBuckets = (yr) => {
      for (let b = 0; b < V4_C53_SHARD_COUNT; b++) {
        const sid = `${V4_C53_PREFIX}${yr}_${b}`;
        if (!rawC53Map.has(sid)) rawC53Map.set(sid, []);
      }
    };

    for (const k of Object.keys(knownSliceMeta || {})) {
      if (k.startsWith(V4_C53_PREFIX) && !rawC53Map.has(k)) {
        rawC53Map.set(k, []);
      }
    }
    for (const ev of c53Events) {
      if (!ev) continue;
      const yr = resolveEventYear(ev);
      ensureYearBuckets(yr);
      const sid = `${V4_C53_PREFIX}${yr}_${getC53ShardIndex(ev.id)}`;
      rawC53Map.get(sid).push(ev);
    }
    if (rawC53Map.size === 0) {
      ensureYearBuckets(String(new Date().getFullYear()));
    }

    for (const [sid, rawItems] of rawC53Map.entries()) {
      const prevEntry = prevCache?.c53Buckets?.get(sid);
      if (prevEntry && arraysShallowEqual(prevEntry.rawItems, rawItems)) {
        nextC53Buckets.set(sid, prevEntry);
        slices[sid] = prevEntry.slice;
      } else {
        const data = { items: rawItems.map(compactC53EventForStorage) };
        const slice = { data, fingerprint: computeSliceFingerprint(data) };
        nextC53Buckets.set(sid, { rawItems, slice });
        slices[sid] = slice;
      }
    }
  }

  const metaRefs = {
    departments: Array.isArray(payload?.departments) ? payload.departments : [],
    locations: Array.isArray(payload?.locations) ? payload.locations : [],
    transfers: Array.isArray(payload?.transfers) ? payload.transfers : [],
    recalls: Array.isArray(payload?.recalls) ? payload.recalls : [],
    liquidations: Array.isArray(payload?.liquidations) ? payload.liquidations : [],
    inventorySessions: Array.isArray(payload?.inventorySessions) ? payload.inventorySessions : [],
    c53Config: payload?.c53Config && typeof payload.c53Config === 'object' ? payload.c53Config : {},
    trash: Array.isArray(payload?.trash) ? payload.trash : [],
    assetTypeOptions: Array.isArray(payload?.assetTypeOptions) ? payload.assetTypeOptions : [],
    conditionOptions: Array.isArray(payload?.conditionOptions) ? payload.conditionOptions : [],
    statusOptions: Array.isArray(payload?.statusOptions) ? payload.statusOptions : []
  };

  let nextMetaSlice = prevCache?.metaSlice || null;
  const prevMeta = prevCache?.metaRefs;
  const metaSame = prevMeta &&
    prevMeta.departments === metaRefs.departments &&
    prevMeta.locations === metaRefs.locations &&
    prevMeta.transfers === metaRefs.transfers &&
    prevMeta.recalls === metaRefs.recalls &&
    prevMeta.liquidations === metaRefs.liquidations &&
    prevMeta.inventorySessions === metaRefs.inventorySessions &&
    prevMeta.c53Config === metaRefs.c53Config &&
    prevMeta.trash === metaRefs.trash &&
    prevMeta.assetTypeOptions === metaRefs.assetTypeOptions &&
    prevMeta.conditionOptions === metaRefs.conditionOptions &&
    prevMeta.statusOptions === metaRefs.statusOptions;

  if (!metaSame || !nextMetaSlice) {
    nextMetaSlice = { data: metaRefs, fingerprint: computeSliceFingerprint(metaRefs) };
  }
  slices[V4_META_ID] = nextMetaSlice;

  let nextAuditSlice = prevCache?.auditSlice || null;
  if (!prevCache || prevCache.auditLogsRef !== auditLogs || !nextAuditSlice) {
    const auditData = { auditLogs };
    nextAuditSlice = { data: auditData, fingerprint: computeSliceFingerprint(auditData) };
  }
  slices[V4_AUDIT_ID] = nextAuditSlice;

  const cache = {
    assetsRef: assets,
    c53EventsRef: c53Events,
    auditLogsRef: auditLogs,
    assetBuckets: nextAssetBuckets,
    assetOrderIds: nextOrderIds,
    assetOrderSlice: nextOrderSlice,
    c53Buckets: nextC53Buckets,
    metaRefs,
    metaSlice: nextMetaSlice,
    auditSlice: nextAuditSlice
  };

  return { slices, cache };
}

export function buildV4SlicesFromPayload(payload, knownSliceMeta = {}) {
  return buildV4SlicesIncremental(payload, knownSliceMeta, null).slices;
}

/**
 * Ghép các dòng V4 (từ Supabase hoặc IndexedDB) thành object dữ liệu đầy đủ cho phần mềm
 */
export function assemblePayloadFromV4Rows(rows = []) {
  const rowMap = new Map();
  const sliceMeta = {};
  let maxLastUpdated = 0;

  for (const r of rows) {
    if (!r || !r.id) continue;
    rowMap.set(r.id, r);
    const ts = Number(r.last_updated) || 0;
    if (ts > maxLastUpdated) maxLastUpdated = ts;
    if (r.id !== V4_MANIFEST_ID && r.data !== undefined) {
      sliceMeta[r.id] = {
        lastUpdated: ts,
        fingerprint: computeSliceFingerprint(r.data)
      };
    }
  }

  const metaRow = rowMap.get(V4_META_ID)?.data || {};
  const orderRow = rowMap.get(V4_ORDER_ID)?.data || {};
  const auditRow = rowMap.get(V4_AUDIT_ID)?.data || {};
  const orderList = Array.isArray(orderRow.assetOrder)
    ? orderRow.assetOrder
    : (Array.isArray(metaRow.assetOrder) ? metaRow.assetOrder : null);

  const assetById = new Map();
  const unorderedAssets = [];
  for (let i = 0; i < V4_SHARD_COUNT; i++) {
    const items = rowMap.get(`${V4_ASSET_PREFIX}${i}`)?.data?.items;
    if (!Array.isArray(items)) continue;
    for (const raw of items) {
      const hydrated = hydrateCompactAsset(raw);
      if (hydrated?.id) assetById.set(hydrated.id, hydrated);
      unorderedAssets.push(hydrated);
    }
  }

  let orderedAssets = unorderedAssets;
  if (Array.isArray(orderList) && orderList.length > 0) {
    const seen = new Set();
    const tail = [];
    for (const id of orderList) {
      const item = assetById.get(id);
      if (item && !seen.has(id)) {
        seen.add(id);
        tail.push(item);
      }
    }
    const newItems = [];
    for (const a of unorderedAssets) {
      if (a?.id && !seen.has(a.id)) {
        seen.add(a.id);
        newItems.push(a);
      }
    }
    orderedAssets = [...newItems, ...tail];
  }

  const c53Events = [];
  for (const [id, row] of rowMap.entries()) {
    if (!id.startsWith(V4_C53_PREFIX)) continue;
    const items = row?.data?.items;
    if (Array.isArray(items)) {
      for (const rawEv of items) {
        c53Events.push(hydrateC53Event(rawEv));
      }
    }
  }
  c53Events.sort((a, b) => (Number(a?.createdAt) || 0) - (Number(b?.createdAt) || 0));

  return {
    assets: orderedAssets,
    departments: Array.isArray(metaRow.departments) ? metaRow.departments : [],
    locations: Array.isArray(metaRow.locations) ? metaRow.locations : [],
    transfers: Array.isArray(metaRow.transfers) ? metaRow.transfers : [],
    recalls: Array.isArray(metaRow.recalls) ? metaRow.recalls : [],
    liquidations: Array.isArray(metaRow.liquidations) ? metaRow.liquidations : [],
    inventorySessions: Array.isArray(metaRow.inventorySessions) ? metaRow.inventorySessions : [],
    c53Config: metaRow.c53Config && typeof metaRow.c53Config === 'object' ? metaRow.c53Config : {},
    trash: Array.isArray(metaRow.trash) ? metaRow.trash : [],
    assetTypeOptions: Array.isArray(metaRow.assetTypeOptions) ? metaRow.assetTypeOptions : [],
    conditionOptions: Array.isArray(metaRow.conditionOptions) ? metaRow.conditionOptions : [],
    statusOptions: Array.isArray(metaRow.statusOptions) ? metaRow.statusOptions : [],
    auditLogs: Array.isArray(auditRow.auditLogs) ? auditRow.auditLogs : [],
    c53Events,
    lastUpdated: maxLastUpdated || Date.now(),
    _v4SliceMeta: sliceMeta
  };
}

function assemblePayloadFromLegacyShards(rows = [], shardCount, assetPrefix, c53Prefix, metaId, auditId) {
  const rowMap = new Map();
  let maxLastUpdated = 0;
  for (const r of rows) {
    if (!r || !r.id) continue;
    rowMap.set(r.id, r);
    const ts = Number(r.last_updated) || 0;
    if (ts > maxLastUpdated) maxLastUpdated = ts;
  }

  const metaRow = rowMap.get(metaId)?.data || {};
  const auditRow = rowMap.get(auditId)?.data || {};
  const assetById = new Map();
  const unorderedAssets = [];
  for (let i = 0; i < shardCount; i++) {
    const items = rowMap.get(`${assetPrefix}${i}`)?.data?.items;
    if (!Array.isArray(items)) continue;
    for (const raw of items) {
      const hydrated = hydrateCompactAsset(raw);
      if (hydrated?.id) assetById.set(hydrated.id, hydrated);
      unorderedAssets.push(hydrated);
    }
  }

  let orderedAssets = unorderedAssets;
  if (Array.isArray(metaRow.assetOrder) && metaRow.assetOrder.length > 0) {
    const seen = new Set();
    const tail = [];
    for (const id of metaRow.assetOrder) {
      const item = assetById.get(id);
      if (item && !seen.has(id)) {
        seen.add(id);
        tail.push(item);
      }
    }
    const newItems = unorderedAssets.filter(a => a?.id && !seen.has(a.id));
    orderedAssets = [...newItems, ...tail];
  }

  const c53Events = [];
  for (const [id, row] of rowMap.entries()) {
    if (!id.startsWith(c53Prefix)) continue;
    if (Array.isArray(row?.data?.items)) {
      for (const rawEv of row.data.items) {
        c53Events.push(hydrateC53Event(rawEv));
      }
    }
  }
  c53Events.sort((a, b) => (Number(a?.createdAt) || 0) - (Number(b?.createdAt) || 0));

  return {
    assets: orderedAssets,
    departments: Array.isArray(metaRow.departments) ? metaRow.departments : [],
    locations: Array.isArray(metaRow.locations) ? metaRow.locations : [],
    transfers: Array.isArray(metaRow.transfers) ? metaRow.transfers : [],
    recalls: Array.isArray(metaRow.recalls) ? metaRow.recalls : [],
    liquidations: Array.isArray(metaRow.liquidations) ? metaRow.liquidations : [],
    inventorySessions: Array.isArray(metaRow.inventorySessions) ? metaRow.inventorySessions : [],
    c53Config: metaRow.c53Config && typeof metaRow.c53Config === 'object' ? metaRow.c53Config : {},
    trash: Array.isArray(metaRow.trash) ? metaRow.trash : [],
    assetTypeOptions: Array.isArray(metaRow.assetTypeOptions) ? metaRow.assetTypeOptions : [],
    conditionOptions: Array.isArray(metaRow.conditionOptions) ? metaRow.conditionOptions : [],
    statusOptions: Array.isArray(metaRow.statusOptions) ? metaRow.statusOptions : [],
    auditLogs: Array.isArray(auditRow.auditLogs) ? auditRow.auditLogs : [],
    c53Events,
    lastUpdated: maxLastUpdated || Date.now()
  };
}

/**
 * Đẩy 1 mảnh đơn lẻ lên Supabase với Optimistic Locking theo last_updated của riêng mảnh đó
 */
async function pushSingleSlice(client, sliceId, data, expectedSliceTs, pushTs, force) {
  const dbRecord = {
    data,
    last_updated: pushTs,
    updated_at: new Date(pushTs).toISOString()
  };

  if (!force && expectedSliceTs && Number(expectedSliceTs) > 0) {
    const { data: updatedRows, error: updateErr } = await client
      .from('app_database')
      .update(dbRecord)
      .eq('id', sliceId)
      .eq('last_updated', Number(expectedSliceTs))
      .select('id, last_updated');

    if (updateErr) {
      throw new Error(`Lỗi cập nhật mảnh "${sliceId}": ${updateErr.message}`);
    }

    if (Array.isArray(updatedRows) && updatedRows.length > 0) {
      return Number(updatedRows[0].last_updated) || pushTs;
    }

    const { data: existing, error: checkErr } = await client
      .from('app_database')
      .select('id, last_updated')
      .eq('id', sliceId)
      .maybeSingle();

    if (checkErr) {
      throw new Error(`Lỗi kiểm tra phiên bản "${sliceId}": ${checkErr.message}`);
    }

    if (existing) {
      throw new SyncConflictError(existing.last_updated);
    }
  }

  const { data: patchedRows, error: patchErr } = await client
    .from('app_database')
    .update(dbRecord)
    .eq('id', sliceId)
    .select('id, last_updated');

  if (patchErr) {
    throw new Error(`Lỗi cập nhật mảnh "${sliceId}": ${patchErr.message}`);
  }

  if (Array.isArray(patchedRows) && patchedRows.length > 0) {
    return Number(patchedRows[0].last_updated) || pushTs;
  }

  const { error: upsertErr } = await client
    .from('app_database')
    .upsert({ id: sliceId, ...dbRecord }, { onConflict: 'id' });

  if (upsertErr) {
    throw new Error(`Lỗi tạo mới mảnh "${sliceId}": ${upsertErr.message}`);
  }

  return pushTs;
}

/**
 * Chuyển đổi an toàn dữ liệu sang cấu trúc 64 mảnh V4 (giữ nguyên bản cũ làm dự phòng).
 */
async function migratePayloadToV4InSupabase(client, sourcePayload) {
  const pushTs = Number(sourcePayload?.lastUpdated) || Date.now();
  const slices = buildV4SlicesFromPayload(sourcePayload);

  const records = Object.entries(slices).map(([id, s]) => ({
    id,
    data: s.data,
    last_updated: pushTs,
    updated_at: new Date(pushTs).toISOString()
  }));

  records.push({
    id: V4_MANIFEST_ID,
    data: {
      version: 4,
      shardCount: V4_SHARD_COUNT,
      c53ShardCount: V4_C53_SHARD_COUNT,
      migratedAt: new Date(pushTs).toISOString()
    },
    last_updated: pushTs,
    updated_at: new Date(pushTs).toISOString()
  });

  for (let i = 0; i < records.length; i += 10) {
    const chunk = records.slice(i, i + 10);
    const { error } = await client
      .from('app_database')
      .upsert(chunk, { onConflict: 'id' });
    if (error) {
      throw new Error(`Lỗi chuyển đổi dữ liệu V4: ${error.message}`);
    }
  }

  const nextSliceMeta = {};
  for (const [id, s] of Object.entries(slices)) {
    nextSliceMeta[id] = {
      lastUpdated: pushTs,
      fingerprint: s.fingerprint
    };
  }

  return {
    ...sourcePayload,
    assets: (sourcePayload.assets || []).map(hydrateCompactAsset),
    lastUpdated: pushTs,
    _v4SliceMeta: nextSliceMeta
  };
}

/**
 * Tải toàn bộ dữ liệu từ Supabase (ưu tiên V4 64 mảnh; tự chuyển từ V3/V2/'main' ở lần đầu).
 */
export async function fetchDataFromSupabase() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase chưa được cấu hình');
  }

  // 1. Lấy danh sách ID các mảnh V4 (~800 bytes) rồi tải theo từng nhóm nhỏ 16 mảnh để không bao giờ timeout trên gói Nano
  const { data: v4MetaRows, error: v4Err } = await client
    .from('app_database')
    .select('id, last_updated')
    .like('id', 'v4_%');

  if (v4Err) {
    throw new Error(v4Err.message);
  }

  const hasV4 = Array.isArray(v4MetaRows) && v4MetaRows.some(
    r => r.id === V4_MANIFEST_ID || r.id === V4_META_ID || r.id.startsWith(V4_ASSET_PREFIX)
  );

  if (hasV4) {
    const dataIds = v4MetaRows.map(r => r.id).filter(id => id && id !== V4_MANIFEST_ID);
    const chunks = [];
    for (let i = 0; i < dataIds.length; i += 16) {
      chunks.push(dataIds.slice(i, i + 16));
    }
    const v4Rows = [];
    for (let i = 0; i < chunks.length; i += 2) {
      const batch = chunks.slice(i, i + 2);
      const batchResults = await Promise.all(
        batch.map(async (ids) => {
          const { data, error } = await client
            .from('app_database')
            .select('id, data, last_updated')
            .in('id', ids);
          if (error) throw new Error(error.message);
          return data || [];
        })
      );
      for (const rows of batchResults) v4Rows.push(...rows);
    }
    return assemblePayloadFromV4Rows(v4Rows);
  }

  // Kiểm tra V3 trước
  const { data: v3Rows, error: v3Err } = await client
    .from('app_database')
    .select('id, data, last_updated')
    .like('id', 'v3_%');

  if (!v3Err && Array.isArray(v3Rows) && v3Rows.some(r => r.id === V3_MANIFEST_ID || r.id === V3_META_ID)) {
    const v3Payload = assemblePayloadFromLegacyShards(
      v3Rows,
      V3_SHARD_COUNT,
      V3_ASSET_PREFIX,
      V3_C53_PREFIX,
      V3_META_ID,
      V3_AUDIT_ID
    );
    try {
      return await migratePayloadToV4InSupabase(client, v3Payload);
    } catch (migErr) {
      console.warn('[Supabase V4] Chưa thể tự chuyển từ V3 sang V4:', migErr?.message || migErr);
      return v3Payload;
    }
  }

  // Kiểm tra V2
  const { data: v2Rows, error: v2Err } = await client
    .from('app_database')
    .select('id, data, last_updated')
    .like('id', 'v2_%');

  if (!v2Err && Array.isArray(v2Rows) && v2Rows.some(r => r.id === V2_MANIFEST_ID || r.id === V2_META_ID)) {
    const v2Payload = assemblePayloadFromLegacyShards(
      v2Rows,
      V2_SHARD_COUNT,
      V2_ASSET_PREFIX,
      V2_C53_PREFIX,
      V2_META_ID,
      V2_AUDIT_ID
    );
    try {
      return await migratePayloadToV4InSupabase(client, v2Payload);
    } catch (migErr) {
      console.warn('[Supabase V4] Chưa thể tự chuyển từ V2 sang V4:', migErr?.message || migErr);
      return v2Payload;
    }
  }

  // Fallback cuối: đọc từ 'main'
  const { data, error } = await client
    .from('app_database')
    .select('data, last_updated')
    .eq('id', 'main')
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data || !data.data) {
    return null;
  }

  const mainPayload = {
    ...data.data,
    lastUpdated: data.last_updated || data.data.lastUpdated || Date.now()
  };

  try {
    return await migratePayloadToV4InSupabase(client, mainPayload);
  } catch (migErr) {
    console.warn('[Supabase V4] Chưa thể tự chuyển từ main sang V4:', migErr?.message || migErr);
    return mainPayload;
  }
}

/**
 * Tải siêu nhanh dữ liệu cho trang quét QR (chỉ đọc các mảnh tài sản V4 + cấu hình năm C53).
 */
export async function fetchAssetFastFromSupabase(assetQuery) {
  const client = getSupabaseClient();
  if (!client) return null;

  const q = String(assetQuery || '').trim().toLowerCase();

  const { data: v4Rows, error: v4Err } = await client
    .from('app_database')
    .select('id, data')
    .or(`id.like.${V4_ASSET_PREFIX}%,id.eq.${V4_META_ID}`);

  if (!v4Err && Array.isArray(v4Rows) && v4Rows.length > 0) {
    const metaRow = v4Rows.find(r => r.id === V4_META_ID)?.data;
    const activeLedgerYear = Number(metaRow?.c53Config?.activeLedgerYear) || new Date().getFullYear();

    for (const r of v4Rows) {
      if (!r.id.startsWith(V4_ASSET_PREFIX) || !Array.isArray(r.data?.items)) continue;
      const found =
        r.data.items.find(a => String(a?.code || '').trim().toLowerCase() === q) ||
        r.data.items.find(a => String(a?.id || '').trim().toLowerCase() === q);
      if (found) {
        return {
          asset: hydrateCompactAsset(found),
          activeLedgerYear
        };
      }
    }
    return { asset: null, activeLedgerYear };
  }

  const full = await fetchDataFromSupabase();
  if (!full || !Array.isArray(full.assets)) return null;
  const matched =
    full.assets.find(a => String(a?.code || '').trim().toLowerCase() === q) ||
    full.assets.find(a => String(a?.id || '').trim().toLowerCase() === q) ||
    null;
  return {
    asset: matched ? hydrateCompactAsset(matched) : null,
    activeLedgerYear: Number(full?.c53Config?.activeLedgerYear) || new Date().getFullYear()
  };
}

/**
 * Kiểm tra nhanh xem mảnh V4 nào mới hơn bản trên máy và chỉ tải đúng mảnh đó.
 */
export async function fetchChangedV4Slices(knownSliceMeta = {}) {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase chưa được cấu hình');
  }

  const { data: versionRows, error: verErr } = await client
    .from('app_database')
    .select('id, last_updated')
    .like('id', 'v4_%');

  if (verErr) {
    throw new Error(verErr.message);
  }

  if (!Array.isArray(versionRows) || versionRows.length === 0) {
    return { changed: false, versionRows: [] };
  }

  const changedIds = [];
  for (const r of versionRows) {
    if (!r.id || r.id === V4_MANIFEST_ID) continue;
    const remoteTs = Number(r.last_updated) || 0;
    const localTs = Number(knownSliceMeta?.[r.id]?.lastUpdated || 0);
    if (remoteTs > localTs) {
      changedIds.push(r.id);
    }
  }

  if (changedIds.length === 0) {
    return { changed: false, versionRows };
  }

  const { data: changedRows, error: fetchErr } = await client
    .from('app_database')
    .select('id, data, last_updated')
    .in('id', changedIds);

  if (fetchErr) {
    throw new Error(fetchErr.message);
  }

  return {
    changed: true,
    changedRows: changedRows || [],
    versionRows
  };
}

/**
 * Hợp nhất các mảnh V4 vừa tải về vào payload hiện có.
 */
export function mergeChangedV4RowsIntoPayload(currentPayload, knownSliceMeta = {}, changedRows = []) {
  const nextSliceMeta = { ...(knownSliceMeta || {}) };
  let nextAssets = Array.isArray(currentPayload?.assets) ? [...currentPayload.assets] : [];
  let nextC53Events = Array.isArray(currentPayload?.c53Events) ? [...currentPayload.c53Events] : [];
  let nextMeta = {
    departments: currentPayload?.departments || [],
    locations: currentPayload?.locations || [],
    transfers: currentPayload?.transfers || [],
    recalls: currentPayload?.recalls || [],
    liquidations: currentPayload?.liquidations || [],
    inventorySessions: currentPayload?.inventorySessions || [],
    c53Config: currentPayload?.c53Config || {},
    trash: currentPayload?.trash || [],
    assetTypeOptions: currentPayload?.assetTypeOptions || [],
    conditionOptions: currentPayload?.conditionOptions || [],
    statusOptions: currentPayload?.statusOptions || []
  };
  let nextOrder = null;
  let nextAuditLogs = Array.isArray(currentPayload?.auditLogs) ? currentPayload.auditLogs : [];
  let maxTs = Number(currentPayload?.lastUpdated) || 0;

  const replacedAssetShards = new Map();
  const replacedC53Slices = new Map();

  for (const r of changedRows) {
    if (!r || !r.id || r.data === undefined) continue;
    const ts = Number(r.last_updated) || 0;
    if (ts > maxTs) maxTs = ts;
    nextSliceMeta[r.id] = {
      lastUpdated: ts,
      fingerprint: computeSliceFingerprint(r.data)
    };

    if (r.id.startsWith(V4_ASSET_PREFIX)) {
      const idx = Number(r.id.slice(V4_ASSET_PREFIX.length));
      if (Number.isInteger(idx)) {
        const items = Array.isArray(r.data?.items) ? r.data.items.map(hydrateCompactAsset) : [];
        replacedAssetShards.set(idx, items);
      }
    } else if (r.id.startsWith(V4_C53_PREFIX)) {
      const items = Array.isArray(r.data?.items) ? r.data.items.map(hydrateC53Event) : [];
      replacedC53Slices.set(r.id, items);
    } else if (r.id === V4_ORDER_ID) {
      if (Array.isArray(r.data?.assetOrder)) nextOrder = r.data.assetOrder;
    } else if (r.id === V4_META_ID) {
      nextMeta = {
        departments: Array.isArray(r.data?.departments) ? r.data.departments : nextMeta.departments,
        locations: Array.isArray(r.data?.locations) ? r.data.locations : nextMeta.locations,
        transfers: Array.isArray(r.data?.transfers) ? r.data.transfers : nextMeta.transfers,
        recalls: Array.isArray(r.data?.recalls) ? r.data.recalls : nextMeta.recalls,
        liquidations: Array.isArray(r.data?.liquidations) ? r.data.liquidations : nextMeta.liquidations,
        inventorySessions: Array.isArray(r.data?.inventorySessions) ? r.data.inventorySessions : nextMeta.inventorySessions,
        c53Config: r.data?.c53Config && typeof r.data.c53Config === 'object' ? r.data.c53Config : nextMeta.c53Config,
        trash: Array.isArray(r.data?.trash) ? r.data.trash : nextMeta.trash,
        assetTypeOptions: Array.isArray(r.data?.assetTypeOptions) ? r.data.assetTypeOptions : nextMeta.assetTypeOptions,
        conditionOptions: Array.isArray(r.data?.conditionOptions) ? r.data.conditionOptions : nextMeta.conditionOptions,
        statusOptions: Array.isArray(r.data?.statusOptions) ? r.data.statusOptions : nextMeta.statusOptions
      };
    } else if (r.id === V4_AUDIT_ID) {
      nextAuditLogs = Array.isArray(r.data?.auditLogs) ? r.data.auditLogs : nextAuditLogs;
    }
  }

  if (replacedAssetShards.size > 0 || Array.isArray(nextOrder)) {
    const preserved = nextAssets.filter(a => a && !replacedAssetShards.has(getAssetShardIndex(a.id)));
    const incoming = [];
    for (const items of replacedAssetShards.values()) {
      incoming.push(...items);
    }
    const allPool = [...incoming, ...preserved];
    if (Array.isArray(nextOrder) && nextOrder.length > 0) {
      const byId = new Map(allPool.map(a => [a.id, a]));
      const seen = new Set();
      const ordered = [];
      for (const id of nextOrder) {
        const item = byId.get(id);
        if (item && !seen.has(id)) {
          seen.add(id);
          ordered.push(item);
        }
      }
      const extras = [];
      for (const a of allPool) {
        if (a?.id && !seen.has(a.id)) {
          seen.add(a.id);
          extras.push(a);
        }
      }
      nextAssets = [...extras, ...ordered];
    } else {
      nextAssets = allPool;
    }
  }

  if (replacedC53Slices.size > 0) {
    const getEvSliceId = (ev) => `${V4_C53_PREFIX}${resolveEventYear(ev)}_${getC53ShardIndex(ev?.id)}`;
    const kept = nextC53Events.filter(ev => !replacedC53Slices.has(getEvSliceId(ev)));
    for (const items of replacedC53Slices.values()) {
      kept.push(...items);
    }
    kept.sort((a, b) => (Number(a?.createdAt) || 0) - (Number(b?.createdAt) || 0));
    nextC53Events = kept;
  }

  return {
    assets: nextAssets,
    departments: nextMeta.departments,
    locations: nextMeta.locations,
    transfers: nextMeta.transfers,
    recalls: nextMeta.recalls,
    liquidations: nextMeta.liquidations,
    inventorySessions: nextMeta.inventorySessions,
    c53Config: nextMeta.c53Config,
    trash: nextMeta.trash,
    assetTypeOptions: nextMeta.assetTypeOptions,
    conditionOptions: nextMeta.conditionOptions,
    statusOptions: nextMeta.statusOptions,
    auditLogs: nextAuditLogs,
    c53Events: nextC53Events,
    lastUpdated: maxTs || Date.now(),
    _v4SliceMeta: nextSliceMeta
  };
}

/**
 * Đẩy CHỈ NHỮNG MẢNH DỮ LIỆU THAY ĐỔI lên Supabase với Optimistic Locking từng mảnh.
 */
export async function pushDirtySlicesToSupabase(payload, knownSliceMeta = {}, options = {}) {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase chưa được cấu hình');
  }

  const { force = false, precomputedSlices = null } = options;
  const pushTs = Number(payload?.lastUpdated) || Date.now();
  const slices = precomputedSlices || buildV4SlicesFromPayload(payload, knownSliceMeta);
  const hasKnownMeta = knownSliceMeta && Object.keys(knownSliceMeta).length > 0;

  const dirtyIds = Object.keys(slices).filter(id => {
    if (force || !hasKnownMeta) return true;
    const prevFp = knownSliceMeta[id]?.fingerprint;
    return slices[id].fingerprint !== prevFp;
  });

  if (dirtyIds.length === 0) {
    const maxKnownTs = Math.max(
      0,
      ...Object.values(knownSliceMeta || {}).map(m => Number(m?.lastUpdated) || 0)
    );
    return {
      status: 'ok',
      lastUpdated: maxKnownTs || pushTs,
      updatedSliceMeta: { ...knownSliceMeta },
      pushedSlices: []
    };
  }

  if (force || !hasKnownMeta) {
    await client.from('app_database').upsert(
      {
        id: V4_MANIFEST_ID,
        data: {
          version: 4,
          shardCount: V4_SHARD_COUNT,
          c53ShardCount: V4_C53_SHARD_COUNT,
          updatedAt: new Date(pushTs).toISOString()
        },
        last_updated: pushTs,
        updated_at: new Date(pushTs).toISOString()
      },
      { onConflict: 'id' }
    );
  }

  const updatedSliceMeta = { ...(knownSliceMeta || {}) };
  let maxCommittedTs = 0;

  const results = [];
  for (let i = 0; i < dirtyIds.length; i += 8) {
    const batch = dirtyIds.slice(i, i + 8);
    const batchRes = await Promise.allSettled(
      batch.map(async (sliceId) => {
        const expectedSliceTs = hasKnownMeta ? (knownSliceMeta[sliceId]?.lastUpdated || 0) : 0;
        const committedTs = await pushSingleSlice(
          client,
          sliceId,
          slices[sliceId].data,
          expectedSliceTs,
          pushTs,
          force
        );
        return { sliceId, committedTs, fingerprint: slices[sliceId].fingerprint };
      })
    );
    results.push(...batchRes);
  }

  let firstConflictErr = null;
  let firstOtherErr = null;

  for (const r of results) {
    if (r.status === 'fulfilled') {
      const { sliceId, committedTs, fingerprint } = r.value;
      updatedSliceMeta[sliceId] = { lastUpdated: committedTs, fingerprint };
      if (committedTs > maxCommittedTs) maxCommittedTs = committedTs;
    } else {
      const err = r.reason;
      if ((err instanceof SyncConflictError || err?.code === 'SYNC_CONFLICT') && !firstConflictErr) {
        firstConflictErr = err;
      } else if (!firstOtherErr) {
        firstOtherErr = err;
      }
    }
  }

  if (firstConflictErr) {
    throw new SyncConflictError(
      firstConflictErr.serverLastUpdated,
      firstConflictErr.message,
      updatedSliceMeta
    );
  }
  if (firstOtherErr) {
    firstOtherErr.partialSliceMeta = updatedSliceMeta;
    throw firstOtherErr;
  }

  return {
    status: 'ok',
    lastUpdated: maxCommittedTs || pushTs,
    updatedSliceMeta,
    pushedSlices: dirtyIds
  };
}

export async function pushDataToSupabase(payload, options = {}) {
  return pushDirtySlicesToSupabase(payload, options.knownSliceMeta || {}, options);
}

export async function ensureDailySupabaseBackup(serverData, maxKeepDays = 7) {
  const client = getSupabaseClient();
  if (!client || !serverData || !Array.isArray(serverData.assets) || serverData.assets.length === 0) {
    return;
  }

  try {
    const now = new Date();
    const vnParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
    const backupId = `backup_${vnParts}`;

    const { data: existing, error: checkErr } = await client
      .from('app_database')
      .select('id')
      .eq('id', backupId)
      .maybeSingle();

    if (checkErr || existing) return;

    const cleanBackupPayload = { ...serverData };
    delete cleanBackupPayload._v4SliceMeta;
    delete cleanBackupPayload._v3SliceMeta;
    delete cleanBackupPayload._v2SliceMeta;

    const nowTs = Date.now();
    const { error: insertErr } = await client
      .from('app_database')
      .upsert(
        {
          id: backupId,
          data: cleanBackupPayload,
          last_updated: nowTs,
          updated_at: new Date(nowTs).toISOString()
        },
        { onConflict: 'id' }
      );

    if (insertErr) {
      console.warn('[Supabase Backup] Không thể tạo bản sao lưu ngày:', insertErr.message);
      return;
    }

    const { data: allBackups } = await client
      .from('app_database')
      .select('id')
      .like('id', 'backup_%');

    if (Array.isArray(allBackups) && allBackups.length > maxKeepDays) {
      const sortedIds = allBackups
        .map(b => b.id)
        .filter(id => /^backup_\d{4}-\d{2}-\d{2}$/.test(id))
        .sort()
        .reverse();
      const toDelete = sortedIds.slice(maxKeepDays);
      if (toDelete.length > 0) {
        await client.from('app_database').delete().in('id', toDelete);
      }
    }
  } catch (err) {
    console.warn('[Supabase Backup] Ngoại lệ khi sao lưu tự động:', err?.message || err);
  }
}

export function subscribeToSupabaseRealtime(onRemoteChange, onStatusChange) {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channelName = `realtime_db_${Date.now()}`;
  const channel = client.channel(channelName);

  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'app_database'
      },
      (payload) => {
        const rowId = payload?.new?.id || payload?.old?.id || '';
        if (!rowId) return;
        if (rowId === 'user_accounts' || rowId === 'warehouse_main' || rowId === 'warehouse_fire' || rowId.startsWith('backup_')) return;

        if (rowId.startsWith('v4_')) {
          onRemoteChange({
            kind: 'v4_slice',
            id: rowId,
            lastUpdated: Number(payload?.new?.last_updated) || Date.now(),
            row: payload?.new || null
          });
        } else if (rowId === 'main' && payload?.new?.data) {
          onRemoteChange({
            kind: 'legacy_main',
            data: {
              ...payload.new.data,
              lastUpdated: payload.new.last_updated || Date.now()
            }
          });
        }
      }
    )
    .subscribe((status) => {
      if (onStatusChange) {
        onStatusChange(status);
      }
    });

  return () => {
    try {
      client.removeChannel(channel);
    } catch (err) {
      console.warn('[Supabase Realtime] Lỗi khi hủy channel:', err);
    }
  };
}

export async function fetchUserAccountsFromSupabase() {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('app_database')
      .select('data, last_updated')
      .eq('id', 'user_accounts')
      .maybeSingle();

    if (error) {
      console.warn('[Supabase] Lỗi tải user_accounts:', error);
      return null;
    }

    if (!data || !data.data || !Array.isArray(data.data.accounts)) {
      return null;
    }

    return {
      accounts: data.data.accounts,
      lastUpdated: data.last_updated || data.data.lastUpdated || Date.now()
    };
  } catch (err) {
    console.warn('[Supabase] fetchUserAccountsFromSupabase ngoại lệ:', err);
    return null;
  }
}

export async function pushUserAccountsToSupabase(accounts) {
  const client = getSupabaseClient();
  if (!client) return { status: 'skipped', reason: 'Supabase client not ready' };

  try {
    const now = Date.now();
    const dbRecord = {
      id: 'user_accounts',
      data: {
        accounts: accounts,
        lastUpdated: now
      },
      last_updated: now,
      updated_at: new Date(now).toISOString()
    };

    const { error } = await client
      .from('app_database')
      .upsert(dbRecord, { onConflict: 'id' });

    if (error) {
      console.error('[Supabase] Lỗi lưu user_accounts:', error);
      throw new Error(`Lỗi cập nhật user_accounts Supabase: ${error.message}`);
    }

    return { status: 'ok', lastUpdated: now };
  } catch (err) {
    console.error('[Supabase] pushUserAccountsToSupabase ngoại lệ:', err);
    throw err;
  }
}

export function subscribeToUserAccountsRealtime(onAccountsReceived, onStatusChange) {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channelName = `realtime_user_accounts_${Date.now()}`;
  const channel = client.channel(channelName);

  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'app_database',
        filter: 'id=eq.user_accounts'
      },
      (payload) => {
        if (payload.new && payload.new.data && Array.isArray(payload.new.data.accounts)) {
          onAccountsReceived(payload.new.data.accounts);
        }
      }
    )
    .subscribe((status) => {
      if (onStatusChange) {
        onStatusChange(status);
      }
    });

  return () => {
    try {
      client.removeChannel(channel);
    } catch (err) {
      console.warn('[Supabase Realtime] Lỗi hủy channel user_accounts:', err);
    }
  };
}

export const WAREHOUSE_DOC_ID = 'warehouse_main';

export async function fetchWarehouseFromSupabase() {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('app_database')
      .select('data, last_updated')
      .eq('id', WAREHOUSE_DOC_ID)
      .maybeSingle();

    if (error) {
      console.warn('[Supabase] Lỗi tải dữ liệu kho:', error);
      return null;
    }

    if (!data || !data.data || typeof data.data !== 'object') {
      return null;
    }

    return {
      items: Array.isArray(data.data.items) ? data.data.items : [],
      slips: Array.isArray(data.data.slips) ? data.data.slips : [],
      logs: Array.isArray(data.data.logs) ? data.data.logs : [],
      categories: Array.isArray(data.data.categories) ? data.data.categories : [],
      lastUpdated: Number(data.last_updated || data.data.lastUpdated) || 0
    };
  } catch (err) {
    console.warn('[Supabase] fetchWarehouseFromSupabase ngoại lệ:', err);
    return null;
  }
}

export async function pushWarehouseToSupabase(payload) {
  const client = getSupabaseClient();
  if (!client) return { status: 'skipped', reason: 'Supabase client not ready' };

  try {
    const now = Number(payload?.lastUpdated) || Date.now();
    const dbRecord = {
      id: WAREHOUSE_DOC_ID,
      data: {
        items: Array.isArray(payload?.items) ? payload.items : [],
        slips: Array.isArray(payload?.slips) ? payload.slips : [],
        logs: Array.isArray(payload?.logs) ? payload.logs : [],
        categories: Array.isArray(payload?.categories) ? payload.categories : [],
        lastUpdated: now
      },
      last_updated: now,
      updated_at: new Date(now).toISOString()
    };

    const { error } = await client
      .from('app_database')
      .upsert(dbRecord, { onConflict: 'id' });

    if (error) {
      console.error('[Supabase] Lỗi lưu dữ liệu kho:', error);
      throw new Error(`Lỗi lưu dữ liệu kho Supabase: ${error.message}`);
    }

    return { status: 'ok', lastUpdated: now };
  } catch (err) {
    console.error('[Supabase] pushWarehouseToSupabase ngoại lệ:', err);
    throw err;
  }
}

export function subscribeToWarehouseRealtime(onWarehouseReceived, onStatusChange) {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channelName = `realtime_warehouse_${Date.now()}`;
  const channel = client.channel(channelName);

  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'app_database',
        filter: `id=eq.${WAREHOUSE_DOC_ID}`
      },
      (payload) => {
        if (payload?.new?.data && typeof payload.new.data === 'object') {
          onWarehouseReceived({
            items: Array.isArray(payload.new.data.items) ? payload.new.data.items : [],
            slips: Array.isArray(payload.new.data.slips) ? payload.new.data.slips : [],
            logs: Array.isArray(payload.new.data.logs) ? payload.new.data.logs : [],
            categories: Array.isArray(payload.new.data.categories) ? payload.new.data.categories : [],
            lastUpdated: Number(payload.new.last_updated || payload.new.data.lastUpdated) || Date.now()
          });
        }
      }
    )
    .subscribe((status) => {
      if (onStatusChange) {
        onStatusChange(status);
      }
    });

  return () => {
    try {
      client.removeChannel(channel);
    } catch (err) {
      console.warn('[Supabase Realtime] Lỗi hủy channel warehouse:', err);
    }
  };
}

export const WAREHOUSE_FIRE_DOC_ID = 'warehouse_fire';

function normalizeFirePayload(raw, fallbackUpdated = 0) {
  return {
    zones: Array.isArray(raw?.zones) ? raw.zones : [],
    locations: Array.isArray(raw?.locations) ? raw.locations : [],
    extinguishers: Array.isArray(raw?.extinguishers) ? raw.extinguishers : [],
    histories: Array.isArray(raw?.histories) ? raw.histories : [],
    lastUpdated: Number(fallbackUpdated || raw?.lastUpdated) || 0
  };
}

export async function fetchWarehouseFireFromSupabase() {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('app_database')
      .select('data, last_updated')
      .eq('id', WAREHOUSE_FIRE_DOC_ID)
      .maybeSingle();

    if (error) {
      console.warn('[Supabase] Lỗi tải dữ liệu PCCC:', error);
      return null;
    }

    if (!data || !data.data || typeof data.data !== 'object') {
      return null;
    }

    return normalizeFirePayload(data.data, data.last_updated || data.data.lastUpdated);
  } catch (err) {
    console.warn('[Supabase] fetchWarehouseFireFromSupabase ngoại lệ:', err);
    return null;
  }
}

export async function pushWarehouseFireToSupabase(payload) {
  const client = getSupabaseClient();
  if (!client) return { status: 'skipped', reason: 'Supabase client not ready' };

  try {
    const now = Number(payload?.lastUpdated) || Date.now();
    const normalized = normalizeFirePayload(payload, now);
    const dbRecord = {
      id: WAREHOUSE_FIRE_DOC_ID,
      data: normalized,
      last_updated: now,
      updated_at: new Date(now).toISOString()
    };

    const { error } = await client
      .from('app_database')
      .upsert(dbRecord, { onConflict: 'id' });

    if (error) {
      console.error('[Supabase] Lỗi lưu dữ liệu PCCC:', error);
      throw new Error(`Lỗi lưu dữ liệu PCCC Supabase: ${error.message}`);
    }

    return { status: 'ok', lastUpdated: now };
  } catch (err) {
    console.error('[Supabase] pushWarehouseFireToSupabase ngoại lệ:', err);
    throw err;
  }
}

export function subscribeToWarehouseFireRealtime(onFireReceived, onStatusChange) {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channelName = `realtime_warehouse_fire_${Date.now()}`;
  const channel = client.channel(channelName);

  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'app_database',
        filter: `id=eq.${WAREHOUSE_FIRE_DOC_ID}`
      },
      (payload) => {
        if (payload?.new?.data && typeof payload.new.data === 'object') {
          onFireReceived(
            normalizeFirePayload(
              payload.new.data,
              payload.new.last_updated || payload.new.data.lastUpdated || Date.now()
            )
          );
        }
      }
    )
    .subscribe((status) => {
      if (onStatusChange) {
        onStatusChange(status);
      }
    });

  return () => {
    try {
      client.removeChannel(channel);
    } catch (err) {
      console.warn('[Supabase Realtime] Lỗi hủy channel warehouse_fire:', err);
    }
  };
}
