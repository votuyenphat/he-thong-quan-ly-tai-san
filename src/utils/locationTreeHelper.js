import {
  cleanText,
  removeVietnameseDiacritics,
  canonicalCondition,
  canonicalStatus,
  sortLocationNodes,
  deduplicateAndMergeLocationTree
} from './normalize.js';
import { Building, Layers, MapPin, DoorOpen } from 'lucide-react';

// Level hierarchy definitions
export const LEVEL_TYPES = {
  0: { type: 'CAMPUS', label: 'Cơ sở', icon: Building, color: '#2563eb', bg: '#dbeafe' },
  1: { type: 'AREA', label: 'Khu/Tòa', icon: Layers, color: '#059669', bg: '#d1fae5' },
  2: { type: 'FLOOR', label: 'Tầng', icon: MapPin, color: '#d97706', bg: '#fef3c7' },
  3: { type: 'ROOM', label: 'Phòng', icon: DoorOpen, color: '#6366f1', bg: '#e0e7ff' }
};

const SEMICOLON_SPLIT_RE = /\s*;\s*/g;
const PATH_SPLIT_RE = /\s*>\s*/;

/**
 * Tách chuỗi đường dẫn vị trí thành mảng các cấp đã chuẩn hóa NFC & khoảng trắng
 */
export function parseLocationParts(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return [];
  const cleaned = cleanText(rawPath);
  if (!cleaned) return [];
  const parts = cleaned.replace(SEMICOLON_SPLIT_RE, ' > ').split(PATH_SPLIT_RE);
  const result = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    if (p) result.push(p);
  }
  return result;
}

/**
 * Chuẩn hóa đường dẫn vị trí về dạng khóa chuẩn chữ thường: "cơ sở 1 > khu a > tầng 1"
 */
export function normalizeLocationPath(rawPath) {
  const parts = parseLocationParts(rawPath);
  return parts.length > 0 ? parts.join(' > ').toLowerCase() : '';
}

/**
 * Kiểm tra đường dẫn vị trí có đang trống hoặc chưa phân bổ hay không
 */
export function isUnassignedLocationPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return true;
  if (!rawPath.trim()) return true;
  return rawPath.includes('Chưa phân');
}

// Check if an asset locationPath belongs to a specific location node
export function isAssetAtLocation(assetLoc, nodeFullPath) {
  if (!assetLoc || typeof assetLoc !== 'string') return false;
  if (!nodeFullPath || typeof nodeFullPath !== 'string') return false;

  const a = normalizeLocationPath(assetLoc);
  const f = normalizeLocationPath(nodeFullPath);
  if (!a || !f) return false;

  return a === f || a.startsWith(`${f} > `);
}

/**
 * Thay thế tiền tố đường dẫn vị trí phân cấp (ví dụ khi đổi tên Cơ sở / Khu / Tầng / Phòng)
 * Ví dụ: replaceLocationPathPrefix("Cơ sở chính > KHU A > TẦNG 1 > A1.3", "Cơ sở chính", "Cơ sở 1")
 *   -> "Cơ sở 1 > KHU A > TẦNG 1 > A1.3"
 */
export function replaceLocationPathPrefix(rawPath, oldFullPath, newFullPath) {
  if (!rawPath || typeof rawPath !== 'string') return rawPath;
  if (!oldFullPath || !newFullPath) return rawPath;

  const pathParts = parseLocationParts(rawPath);
  const oldParts = parseLocationParts(oldFullPath);
  const newParts = parseLocationParts(newFullPath);

  if (oldParts.length === 0 || newParts.length === 0 || pathParts.length < oldParts.length) {
    return rawPath;
  }

  for (let i = 0; i < oldParts.length; i++) {
    if (pathParts[i].toLowerCase() !== oldParts[i].toLowerCase()) {
      return rawPath;
    }
  }

  return [...newParts, ...pathParts.slice(oldParts.length)].join(' > ');
}

/**
 * Build dynamic tree merging formal locations with paths extracted from assets (Single-Pass Map Builder)
 * Đồng bộ 100% giữa Cây Vị Trí Địa Lý và các màn hình chọn vị trí
 */
export function buildEffectiveLocationTree(locations, assets) {
  // Cấu trúc builder dạng Map lồng nhau để tra cứu O(1) thay vì .find() tuyến tính
  const rootMap = new Map();

  const mergeFormalNodes = (rawNodes, targetMap, parentPath, depth) => {
    if (!Array.isArray(rawNodes)) return;
    for (let i = 0; i < rawNodes.length; i++) {
      const rawNode = rawNodes[i];
      if (!rawNode || !rawNode.name) continue;
      const normName = cleanText(rawNode.name);
      if (!normName) continue;

      const currentPath = parentPath ? `${parentPath} > ${normName}` : normName;
      const key = normName.toLowerCase();
      let entry = targetMap.get(key);

      if (!entry) {
        const safeId = `loc-${removeVietnameseDiacritics(currentPath).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
        const { children: _rawChildren, ...rest } = rawNode;
        entry = {
          node: {
            ...rest,
            id: safeId,
            name: normName,
            code: cleanText(rawNode.code),
            type: rawNode.type || (LEVEL_TYPES[Math.min(depth, 3)] || LEVEL_TYPES[3]).type,
            children: []
          },
          currentPath,
          childMap: new Map()
        };
        targetMap.set(key, entry);
      } else if (!entry.node.code && rawNode.code) {
        entry.node.code = cleanText(rawNode.code);
      }

      if (Array.isArray(rawNode.children) && rawNode.children.length > 0) {
        mergeFormalNodes(rawNode.children, entry.childMap, entry.currentPath, depth + 1);
      }
    }
  };

  mergeFormalNodes(locations || [], rootMap, '', 0);

  // Loại bỏ các chuỗi locationPath trùng nhau trước khi tách cấp (VD: 2000 tài sản trong 150 phòng -> chỉ xử lý 150 chuỗi duy nhất)
  const seenRawPaths = new Set();
  const assetList = assets || [];

  for (let i = 0; i < assetList.length; i++) {
    const rawLoc = assetList[i]?.locationPath;
    if (!rawLoc || typeof rawLoc !== 'string' || seenRawPaths.has(rawLoc)) continue;
    seenRawPaths.add(rawLoc);
    if (!rawLoc.trim()) continue;

    const parts = parseLocationParts(rawLoc);
    if (parts.length === 0) continue;

    let currentMap = rootMap;
    let parentPath = '';

    for (let idx = 0; idx < parts.length; idx++) {
      const cleanPart = parts[idx];
      const key = cleanPart.toLowerCase();
      let entry = currentMap.get(key);

      if (!entry) {
        const currentPath = parentPath ? `${parentPath} > ${cleanPart}` : cleanPart;
        const depth = Math.min(idx, 3);
        const safeId = `loc-${removeVietnameseDiacritics(currentPath).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
        entry = {
          node: {
            id: safeId,
            name: cleanPart,
            code: cleanPart.slice(0, 10).toUpperCase(),
            type: (LEVEL_TYPES[depth] || LEVEL_TYPES[3]).type,
            children: []
          },
          currentPath,
          childMap: new Map()
        };
        currentMap.set(key, entry);
      }

      parentPath = entry.currentPath;
      currentMap = entry.childMap;
    }
  }

  const finalizeLevel = (levelMap, parentPath) => {
    if (levelMap.size === 0) return [];
    const nodes = [];
    for (const entry of levelMap.values()) {
      entry.node.children = entry.childMap.size > 0
        ? finalizeLevel(entry.childMap, entry.currentPath)
        : [];
      nodes.push(entry.node);
    }
    return sortLocationNodes(nodes, parentPath);
  };

  return finalizeLevel(rootMap, '');
}

/**
 * Xây dựng chỉ mục vị trí & tìm kiếm cho toàn bộ tài sản trong 1 lần duyệt duy nhất O(N).
 * Giúp việc đếm số lượng tài sản trên từng node và lọc danh sách tài sản tại mọi cấp đạt tốc độ O(1).
 */
export function buildLocationAssetIndex(assets) {
  const countsByPath = new Map();
  const assetsByPath = new Map();
  const unassignedAssets = [];
  const searchMeta = new WeakMap();
  const list = Array.isArray(assets) ? assets : [];

  for (let i = 0; i < list.length; i++) {
    const asset = list[i];
    if (!asset) continue;

    // Lưu sẵn chuỗi tìm kiếm & phân loại chữ thường để bộ lọc chạy tức thì trên mỗi phím gõ
    searchMeta.set(asset, {
      searchBlob: `${asset.code || ''}\0${asset.name || ''}\0${asset.currentUser || ''}\0${asset.departmentName || ''}\0${asset.brand || ''}\0${asset.locationPath || ''}`.toLowerCase(),
      condLower: canonicalCondition(asset.condition).toLowerCase(),
      statusLower: canonicalStatus(asset.status).toLowerCase(),
      deptIdLower: cleanText(asset.departmentId).toLowerCase(),
      deptNameLower: cleanText(asset.departmentName).toLowerCase()
    });

    if (isUnassignedLocationPath(asset.locationPath)) {
      unassignedAssets.push(asset);
    }

    if (asset.locationPath && typeof asset.locationPath === 'string' && asset.locationPath.trim()) {
      const parts = parseLocationParts(asset.locationPath);
      let prefix = '';
      for (let j = 0; j < parts.length; j++) {
        const partLower = parts[j].toLowerCase();
        prefix = prefix ? `${prefix} > ${partLower}` : partLower;

        countsByPath.set(prefix, (countsByPath.get(prefix) || 0) + 1);
        let bucket = assetsByPath.get(prefix);
        if (!bucket) {
          bucket = [asset];
          assetsByPath.set(prefix, bucket);
        } else {
          bucket.push(asset);
        }
      }
    }
  }

  return {
    countsByPath,
    assetsByPath,
    unassignedAssets,
    unassignedCount: unassignedAssets.length,
    assignedCount: list.length - unassignedAssets.length,
    searchMeta
  };
}

// Re-export deduplicateAndMergeLocationTree for convenience if needed
export { deduplicateAndMergeLocationTree };
