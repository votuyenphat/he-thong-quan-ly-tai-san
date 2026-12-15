import {
  cleanText,
  removeVietnameseDiacritics,
  canonicalCondition,
  canonicalStatus,
  isFrequentlyTransferredCategory,
  getFloorSortKey,
  sortLocationNodes,
  deduplicateAndMergeLocationTree
} from './normalize.js';
import { isAssetActiveInCatalog } from './c53LedgerHelper.js';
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
  return /chưa phân/i.test(rawPath);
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
    const asset = assetList[i];
    if (!isAssetActiveInCatalog(asset)) continue;
    const rawLoc = asset?.locationPath;
    if (!rawLoc || typeof rawLoc !== 'string' || seenRawPaths.has(rawLoc)) continue;
    seenRawPaths.add(rawLoc);
    if (isUnassignedLocationPath(rawLoc)) continue;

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
 * Suy luận đường dẫn vị trí đại diện cho 1 Phòng/Khoa từ danh sách tài sản hiện có hoặc cây vị trí
 * (Dùng để gắn vị trí phòng/khoa cho "Tài sản hay điều chuyển" mà không đẩy vào "Chưa phân vị trí")
 */
export function inferDepartmentLocationPath(departmentName, assets = [], locations = []) {
  const deptClean = cleanText(departmentName);
  if (!deptClean) return '';
  const deptLower = deptClean.toLowerCase();
  const deptNoDau = removeVietnameseDiacritics(deptLower);

  const pathCounts = new Map();
  let exactRoomMatch = '';

  const list = Array.isArray(assets) ? assets : [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a || !isAssetActiveInCatalog(a)) continue;
    const aDept = cleanText(a.departmentName).toLowerCase();
    if (aDept !== deptLower) continue;
    if (isUnassignedLocationPath(a.locationPath)) continue;
    const parts = parseLocationParts(a.locationPath);
    if (parts.length === 0) continue;
    const full = parts.join(' > ');
    pathCounts.set(full, (pathCounts.get(full) || 0) + 1);

    if (!exactRoomMatch) {
      const leafLower = parts[parts.length - 1].toLowerCase();
      const leafNoDau = removeVietnameseDiacritics(leafLower);
      if (leafLower === deptLower || leafNoDau === deptNoDau || leafLower.includes(deptLower) || deptLower.includes(leafLower)) {
        exactRoomMatch = full;
      }
    }
  }

  if (exactRoomMatch) return exactRoomMatch;

  if (pathCounts.size > 0) {
    let bestPath = '';
    let bestCount = -1;
    for (const [p, cnt] of pathCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestPath = p;
      }
    }
    if (bestPath) return bestPath;
  }

  // Dự phòng: tìm node trên cây vị trí có tên trùng với tên Phòng/Khoa
  let matchedTreePath = '';
  const walkTree = (nodes, parentPath = '') => {
    if (!Array.isArray(nodes) || matchedTreePath) return;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node?.name) continue;
      const fullPath = parentPath ? `${parentPath} > ${node.name}` : node.name;
      const nLower = cleanText(node.name).toLowerCase();
      const nNoDau = removeVietnameseDiacritics(nLower);
      if (nLower === deptLower || nNoDau === deptNoDau) {
        matchedTreePath = fullPath;
        return;
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walkTree(node.children, fullPath);
        if (matchedTreePath) return;
      }
    }
  };
  walkTree(locations);

  return matchedTreePath;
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
  const deptInferredPathCache = new Map();
  let assignedCount = 0;

  const getFreqTransferFallbackParts = (asset) => {
    const deptKey = cleanText(asset.departmentName).toLowerCase();
    if (!deptKey) return [];
    if (!deptInferredPathCache.has(deptKey)) {
      deptInferredPathCache.set(deptKey, inferDepartmentLocationPath(asset.departmentName, list));
    }
    const inferred = deptInferredPathCache.get(deptKey);
    return inferred ? parseLocationParts(inferred) : [];
  };

  for (let i = 0; i < list.length; i++) {
    const asset = list[i];
    if (!isAssetActiveInCatalog(asset)) continue;

    // Lưu sẵn chuỗi tìm kiếm & phân loại chữ thường để bộ lọc chạy tức thì trên mỗi phím gõ
    searchMeta.set(asset, {
      searchBlob: `${asset.code || ''}\0${asset.name || ''}\0${asset.currentUser || ''}\0${asset.departmentName || ''}\0${asset.brand || ''}\0${asset.locationPath || ''}`.toLowerCase(),
      condLower: canonicalCondition(asset.condition).toLowerCase(),
      statusLower: canonicalStatus(asset.status).toLowerCase(),
      deptIdLower: cleanText(asset.departmentId).toLowerCase(),
      deptNameLower: cleanText(asset.departmentName).toLowerCase()
    });

    const isFreqTransfer = isFrequentlyTransferredCategory(asset);
    let parts = isUnassignedLocationPath(asset.locationPath) ? [] : parseLocationParts(asset.locationPath);

    if (parts.length === 0) {
      if (isFreqTransfer) {
        parts = getFreqTransferFallbackParts(asset);
        if (parts.length === 0) {
          // Tài sản hay điều chuyển gắn theo Phòng/Ban nên không đưa vào "Chưa phân vị trí"
          continue;
        }
      } else {
        unassignedAssets.push(asset);
        continue;
      }
    }

    assignedCount++;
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

  return {
    countsByPath,
    assetsByPath,
    unassignedAssets,
    unassignedCount: unassignedAssets.length,
    assignedCount,
    searchMeta
  };
}

// Re-export deduplicateAndMergeLocationTree for convenience if needed
export { deduplicateAndMergeLocationTree };

function extractAreaIdentifier(areaName = '') {
  const clean = cleanText(areaName);
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const m = lower.match(/^(?:khu|tòa nhà|toa nha|tòa|toa|block|dãy|day|nhà|nha)\s+([a-z0-9]+)(?=$|[\s\-–(])/i);
  if (m) return m[1].toUpperCase();
  const compact = lower.match(/^(?:khu|tòa|toa|block|dãy|day)([a-z]\d?|\d+[a-z]?)$/i);
  if (compact) return compact[1].toUpperCase();
  if (/^[a-z]\d?$/i.test(clean)) return clean.toUpperCase();
  return '';
}

function formatNewAreaName(areaToken, siblingAreas = []) {
  const tokenUpper = cleanText(areaToken).toUpperCase();
  for (let i = 0; i < siblingAreas.length; i++) {
    const sibName = cleanText(siblingAreas[i]?.name);
    const m = sibName.match(/^(khu|tòa nhà|toa nha|tòa|toa|block|dãy|day)\s+[a-z0-9]+/i);
    if (m) {
      return `${m[1]} ${tokenUpper}`;
    }
  }
  return `KHU ${tokenUpper}`;
}

function formatNewFloorName(floorKey, campusNode) {
  const areas = Array.isArray(campusNode?.children) ? campusNode.children : [];
  let sampleFloorName = '';

  // Ưu tiên tái sử dụng đúng tên tầng cùng cấp (VD: TẦNG TRỆT, Tầng 2) đã tồn tại ở các khu khác trong cùng cơ sở
  for (let i = 0; i < areas.length; i++) {
    const floors = Array.isArray(areas[i]?.children) ? areas[i].children : [];
    for (let j = 0; j < floors.length; j++) {
      const fName = cleanText(floors[j]?.name);
      if (!fName) continue;
      if (!sampleFloorName) sampleFloorName = fName;
      if (getFloorSortKey(fName) === floorKey) {
        return fName;
      }
    }
  }

  const isUpperStyle = sampleFloorName
    ? sampleFloorName === sampleFloorName.toUpperCase() && /[A-ZÀ-Ỹ]/.test(sampleFloorName)
    : true;
  const usesLau = /^lầu\b|^lau\b/i.test(sampleFloorName);

  if (floorKey === 0) return isUpperStyle ? 'TẦNG TRỆT' : 'Tầng trệt';
  if (floorKey === 0.5) return isUpperStyle ? 'TẦNG LỬNG' : 'Tầng lửng';
  if (floorKey === 999) return isUpperStyle ? 'SÂN THƯỢNG' : 'Sân thượng';
  if (floorKey < 0) {
    const hamNum = Math.max(1, floorKey + 100);
    if (hamNum === 1) return isUpperStyle ? 'TẦNG HẦM' : 'Tầng hầm';
    return isUpperStyle ? `TẦNG HẦM ${hamNum}` : `Tầng hầm ${hamNum}`;
  }
  const prefix = usesLau
    ? (isUpperStyle ? 'LẦU' : 'Lầu')
    : (isUpperStyle ? 'TẦNG' : 'Tầng');
  return `${prefix} ${floorKey}`;
}

/**
 * Thu thập toàn bộ danh sách đường dẫn cha hợp lệ cho một node ở độ sâu targetDepth
 * (VD: depth=3 Phòng -> liệt kê toàn bộ Tầng; depth=2 Tầng -> liệt kê toàn bộ Khu; depth=1 Khu -> liệt kê toàn bộ Cơ sở)
 */
export function collectLocationParentOptions(tree, targetDepth, excludeFullPath = '') {
  if (!Array.isArray(tree) || targetDepth <= 0) return [];
  const wantedDepth = targetDepth - 1;
  const excludeNorm = excludeFullPath ? normalizeLocationPath(excludeFullPath) : '';
  const options = [];

  const traverse = (nodes, parentPath, depth) => {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node?.name) continue;
      const fullPath = parentPath ? `${parentPath} > ${node.name}` : node.name;
      const norm = normalizeLocationPath(fullPath);

      // Không cho phép chọn chính node đang sửa hoặc cấp con của nó làm cha
      if (excludeNorm && (norm === excludeNorm || norm.startsWith(`${excludeNorm} > `))) {
        continue;
      }

      if (depth === wantedDepth) {
        options.push(fullPath);
      } else if (depth < wantedDepth && Array.isArray(node.children) && node.children.length > 0) {
        traverse(node.children, fullPath, depth + 1);
      }
    }
  };

  traverse(tree, '', 0);
  return options;
}

/**
 * Tự động suy luận vị trí đích mới (Khu / Tầng) khi người dùng đổi tên node trên cây vị trí.
 * Hỗ trợ:
 * 1. Nhập trực tiếp đường dẫn đầy đủ có dấu ">" (VD: "Cơ sở 1 > KHU D > TẦNG TRỆT > D0.4")
 * 2. Đổi tên phòng theo mã chuẩn Khu + Tầng (VD: "D0.4" -> KHU D > TẦNG TRỆT, "B2.05" -> KHU B > TẦNG 2, "A101" -> KHU A > TẦNG 1)
 * 3. Đổi tên phòng có ghi rõ Khu/Tầng trong tên (VD: "Hành lang Tầng 2 Khu B" -> KHU B > TẦNG 2)
 */
export function inferTargetLocationChange(rawInputName, currentFullPath, depth, effectiveTree = []) {
  const cleanInput = cleanText(rawInputName);
  const currentParts = parseLocationParts(currentFullPath);
  const currentParentPath = currentParts.length > 1 ? currentParts.slice(0, -1).join(' > ') : '';

  const fallbackResult = {
    resolvedName: cleanInput,
    targetParentPath: currentParentPath,
    currentParentPath,
    willMove: false,
    willCreateParents: [],
    reason: ''
  };

  if (!cleanInput || depth <= 0) {
    return fallbackResult;
  }

  // Kiểm tra sự tồn tại của từng cấp cha trên cây hiện hành
  const findMissingParentSegments = (targetParentPathStr) => {
    const segs = parseLocationParts(targetParentPathStr);
    const missing = [];
    let level = Array.isArray(effectiveTree) ? effectiveTree : [];
    for (let i = 0; i < segs.length; i++) {
      const segLower = segs[i].toLowerCase();
      const matched = level.find(n => cleanText(n?.name).toLowerCase() === segLower);
      if (!matched) {
        missing.push(...segs.slice(i));
        break;
      }
      level = Array.isArray(matched.children) ? matched.children : [];
    }
    return missing;
  };

  // Trường hợp 1: Người dùng gõ/dán trực tiếp đường dẫn phân cấp chứa dấu ">"
  if (cleanInput.includes('>')) {
    const typedParts = parseLocationParts(cleanInput);
    if (typedParts.length >= 2) {
      const resolvedName = typedParts[typedParts.length - 1];
      const typedAncestors = typedParts.slice(0, -1);
      const keepPrefixCount = Math.max(0, depth - typedAncestors.length);
      const mergedAncestors = [
        ...currentParts.slice(0, keepPrefixCount),
        ...typedAncestors
      ].slice(0, depth);
      const targetParentPath = mergedAncestors.join(' > ');
      const willMove = normalizeLocationPath(targetParentPath) !== normalizeLocationPath(currentParentPath);
      return {
        resolvedName,
        targetParentPath,
        currentParentPath,
        willMove,
        willCreateParents: willMove ? findMissingParentSegments(targetParentPath) : [],
        reason: willMove ? 'Theo đường dẫn đã nhập' : ''
      };
    }
  }

  // Trường hợp 2: Tự động suy luận Khu & Tầng khi đổi tên cấp PHÒNG (depth === 3)
  if (depth === 3 && currentParts.length >= 4) {
    const campusName = currentParts[0];
    const currentAreaName = currentParts[1];
    const currentFloorName = currentParts[2];

    const campusNode = (effectiveTree || []).find(
      c => cleanText(c?.name).toLowerCase() === campusName.toLowerCase()
    );
    const siblingAreas = Array.isArray(campusNode?.children) ? campusNode.children : [];

    let detectedAreaToken = '';
    let detectedFloorKey = null;

    // 2a. Nhận diện mã phòng có ký tự Khu + số Tầng kèm dấu phân cách: D0.4, A1.23B, Lab C4.02, P.D0.4, B2-01
    const dottedCodeMatch = cleanInput.match(
      /(?:^|[\s(.])([A-Za-z])(\d{1,2})[.\-_]\d+[A-Za-z0-9]*(?=$|[\s),;:/-])/i
    );
    if (dottedCodeMatch) {
      const letter = dottedCodeMatch[1].toUpperCase();
      const floorNum = parseInt(dottedCodeMatch[2], 10);
      if (!Number.isNaN(floorNum) && floorNum >= 0 && floorNum <= 30) {
        const hasMatchingAreaForLetter = siblingAreas.some(a => extractAreaIdentifier(a?.name) === letter);
        if (letter !== 'P' || hasMatchingAreaForLetter) {
          detectedAreaToken = letter;
        }
        detectedFloorKey = floorNum;
      }
    }

    // 2b. Nhận diện mã phòng 3 chữ số có chữ cái đầu: A101, B205, D004, Phòng A101
    if (!detectedAreaToken && detectedFloorKey === null) {
      const threeDigitCodeMatch = cleanInput.match(
        /(?:^|[\s(.])([A-Za-z])(\d)\d{2}[A-Za-z]?(?=$|[\s),;:/-])/i
      );
      if (threeDigitCodeMatch) {
        const letter = threeDigitCodeMatch[1].toUpperCase();
        const floorNum = parseInt(threeDigitCodeMatch[2], 10);
        const hasMatchingAreaForLetter = siblingAreas.some(a => extractAreaIdentifier(a?.name) === letter);
        if (letter !== 'P' || hasMatchingAreaForLetter) {
          detectedAreaToken = letter;
        }
        detectedFloorKey = floorNum;
      }
    }

    // 2c. Nhận diện từ khóa tường minh trong tên phòng: "KHU B", "TẦNG 2", "TẦNG TRỆT", "SÂN THƯỢNG"...
    if (!detectedAreaToken) {
      const explicitAreaMatch = cleanInput.match(
        /\b(?:khu|tòa nhà|toa nha|tòa|toa|block|dãy|day)\s+([a-z]\d?|\d+[a-z]?)(?=$|[\s,.)/-])/i
      );
      if (explicitAreaMatch) {
        detectedAreaToken = explicitAreaMatch[1].toUpperCase();
      }
    }

    if (detectedFloorKey === null) {
      const explicitFloorMatch = cleanInput.match(
        /\b(?:tầng|tang|lầu|lau)\s*(trệt|tret|hầm(?:\s*\d+)?|ham(?:\s*\d+)?|lửng|lung|thượng|thuong|g|\d{1,2})(?=$|[\s,.)/-])/i
      );
      if (explicitFloorMatch) {
        const floorPhrase = `tầng ${explicitFloorMatch[1]}`;
        detectedFloorKey = getFloorSortKey(floorPhrase);
      } else if (/\bsân\s*thượng\b|\bsan\s*thuong\b/i.test(cleanInput)) {
        detectedFloorKey = 999;
      }
    }

    // 2d. Nhận diện số phòng 3 chữ số thuần (VD: "205", "P.205", "Phòng 301") -> đổi tầng trong cùng Khu
    if (!detectedAreaToken && detectedFloorKey === null) {
      const pureThreeDigit = cleanInput.match(
        /(?:^|[\s(.])(?:phòng|phong|p\.?)?\s*(\d)\d{2}[A-Za-z]?(?=$|[\s),;:/-])/i
      );
      if (pureThreeDigit) {
        detectedFloorKey = parseInt(pureThreeDigit[1], 10);
      }
    }

    if (!detectedAreaToken && detectedFloorKey === null) {
      return fallbackResult;
    }

    // Xác định tên Khu đích (khớp với Khu sẵn có trong cơ sở hoặc tạo tên chuẩn theo phong cách cơ sở)
    let resolvedAreaNode = null;
    let resolvedAreaName = currentAreaName;
    if (detectedAreaToken) {
      resolvedAreaNode = siblingAreas.find(a => extractAreaIdentifier(a?.name) === detectedAreaToken) || null;
      resolvedAreaName = resolvedAreaNode
        ? cleanText(resolvedAreaNode.name)
        : formatNewAreaName(detectedAreaToken, siblingAreas);
    } else {
      resolvedAreaNode = siblingAreas.find(
        a => cleanText(a?.name).toLowerCase() === currentAreaName.toLowerCase()
      ) || null;
    }

    // Xác định tên Tầng đích trong Khu đích
    let resolvedFloorName = currentFloorName;
    if (detectedFloorKey !== null) {
      const areaFloors = Array.isArray(resolvedAreaNode?.children) ? resolvedAreaNode.children : [];
      const matchedFloor = areaFloors.find(f => getFloorSortKey(f?.name) === detectedFloorKey);
      resolvedFloorName = matchedFloor
        ? cleanText(matchedFloor.name)
        : formatNewFloorName(detectedFloorKey, campusNode);
    } else if (resolvedAreaNode && cleanText(resolvedAreaName).toLowerCase() !== currentAreaName.toLowerCase()) {
      // Nếu chỉ đổi Khu (giữ cùng bậc tầng), cố gắng khớp tên tầng cùng bậc bên Khu mới
      const curFloorRank = getFloorSortKey(currentFloorName);
      const areaFloors = Array.isArray(resolvedAreaNode.children) ? resolvedAreaNode.children : [];
      const matchedFloor = areaFloors.find(f => getFloorSortKey(f?.name) === curFloorRank);
      if (matchedFloor) {
        resolvedFloorName = cleanText(matchedFloor.name);
      }
    }

    const targetParentPath = `${campusName} > ${resolvedAreaName} > ${resolvedFloorName}`;
    const willMove = normalizeLocationPath(targetParentPath) !== normalizeLocationPath(currentParentPath);

    return {
      resolvedName: cleanInput,
      targetParentPath,
      currentParentPath,
      willMove,
      willCreateParents: willMove ? findMissingParentSegments(targetParentPath) : [],
      reason: willMove ? `Tự động nhận diện từ tên "${cleanInput}"` : ''
    };
  }

  return fallbackResult;
}

/**
 * Đổi tên và/hoặc di chuyển một node vị trí (kèm toàn bộ nhánh con) sang đường dẫn cha mới.
 * Tự động tạo các cấp cha trung gian (Cơ sở / Khu / Tầng) nếu nhánh đích chưa tồn tại,
 * đồng thời gộp trùng và sắp xếp lại toàn bộ cây.
 */
export function moveOrRenameNodeInTree(tree, id, oldFullPath, { newName, newCode, targetParentPath } = {}) {
  const cleanNewName = cleanText(newName);
  if (!cleanNewName) return null;

  const targetOldNorm = oldFullPath ? normalizeLocationPath(oldFullPath) : '';
  let extractedNode = null;
  let matchedOldFullPath = cleanText(oldFullPath);
  let originalParentPath = '';

  const extractTarget = (nodes, ancestorPath = '') => {
    const kept = [];
    for (let i = 0; i < (nodes || []).length; i++) {
      const node = nodes[i];
      if (!node) continue;
      const curFullPath = ancestorPath ? `${ancestorPath} > ${node.name}` : node.name;
      const isTarget = targetOldNorm
        ? normalizeLocationPath(curFullPath) === targetOldNorm
        : node.id === id;

      if (isTarget && !extractedNode) {
        extractedNode = node;
        matchedOldFullPath = curFullPath;
        originalParentPath = ancestorPath;
        continue;
      }

      if (Array.isArray(node.children) && node.children.length > 0) {
        kept.push({
          ...node,
          children: extractTarget(node.children, curFullPath)
        });
      } else {
        kept.push(node);
      }
    }
    return kept;
  };

  const treeWithoutTarget = extractTarget(tree || [], '');
  if (!extractedNode) return null;

  const resolvedParentPath = targetParentPath !== undefined && targetParentPath !== null
    ? parseLocationParts(targetParentPath).join(' > ')
    : originalParentPath;

  const oldNorm = normalizeLocationPath(matchedOldFullPath);
  const newParentNorm = normalizeLocationPath(resolvedParentPath);

  // Chống vòng lặp: không cho phép di chuyển một nhánh vào bên trong chính nó hoặc cấp con của nó
  if (oldNorm && newParentNorm && (newParentNorm === oldNorm || newParentNorm.startsWith(`${oldNorm} > `))) {
    return null;
  }

  const updatedNode = {
    ...extractedNode,
    name: cleanNewName,
    code: newCode !== undefined ? cleanText(newCode) : extractedNode.code
  };

  const computedNewFullPath = resolvedParentPath
    ? `${resolvedParentPath} > ${cleanNewName}`
    : cleanNewName;

  const parentSegments = parseLocationParts(resolvedParentPath);

  // Chèn node vào đúng nhánh đích, tự động tạo các cấp trung gian nếu chưa có
  const insertAtParentSegments = (nodes, segs, depth = 0, ancestorPath = '') => {
    if (segs.length === 0) {
      return [...(nodes || []), updatedNode];
    }

    const head = segs[0];
    const rest = segs.slice(1);
    const headLower = head.toLowerCase();
    const curPath = ancestorPath ? `${ancestorPath} > ${head}` : head;

    let found = false;
    const mapped = (nodes || []).map(node => {
      if (cleanText(node?.name).toLowerCase() === headLower) {
        found = true;
        return {
          ...node,
          children: insertAtParentSegments(node.children || [], rest, depth + 1, curPath)
        };
      }
      return node;
    });

    if (found) return mapped;

    const safeId = `loc-${removeVietnameseDiacritics(curPath).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    const levelInfo = LEVEL_TYPES[Math.min(depth, 3)] || LEVEL_TYPES[3];
    const createdAncestor = {
      id: safeId,
      name: head,
      code: head.slice(0, 10).toUpperCase(),
      type: levelInfo.type,
      children: insertAtParentSegments([], rest, depth + 1, curPath)
    };

    return [...mapped, createdAncestor];
  };

  const rawNextTree = insertAtParentSegments(treeWithoutTarget, parentSegments, 0, '');
  const nextTree = deduplicateAndMergeLocationTree(rawNextTree);
  const moved = normalizeLocationPath(originalParentPath) !== newParentNorm;

  return {
    nextTree,
    oldFullPath: matchedOldFullPath,
    newFullPath: computedNewFullPath,
    newName: cleanNewName,
    moved
  };
}
