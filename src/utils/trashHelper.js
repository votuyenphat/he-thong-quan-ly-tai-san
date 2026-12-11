// src/utils/trashHelper.js
import { cleanText, removeVietnameseDiacritics, deduplicateAndMergeLocationTree } from './normalize.js';
import { LEVEL_TYPES, parseLocationParts, normalizeLocationPath } from './locationTreeHelper.js';

export const TRASH_RETENTION_DAYS = 30;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/**
 * Tự động lọc bỏ các bản ghi trong Thùng rác đã quá thời hạn lưu trữ (30 ngày)
 */
export function pruneExpiredTrash(trashList, nowTs = Date.now()) {
  if (!Array.isArray(trashList)) return [];
  return trashList.filter(entry => {
    if (!entry || typeof entry !== 'object') return false;
    const deletedAtTs = Number(entry.deletedAtTs) || Date.parse(entry.deletedAt || '') || 0;
    if (!deletedAtTs) return true;
    return nowTs - deletedAtTs <= TRASH_RETENTION_MS;
  });
}

/**
 * Tính số ngày còn lại trước khi bản ghi tự động bị xóa vĩnh viễn
 */
export function getTrashRemainingDays(entry, nowTs = Date.now()) {
  const deletedAtTs = Number(entry?.deletedAtTs) || Date.parse(entry?.deletedAt || '') || nowTs;
  const remainingMs = deletedAtTs + TRASH_RETENTION_MS - nowTs;
  return Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
}

/**
 * Đếm tổng số tài sản đang nằm trong Thùng rác
 */
export function countTrashAssets(trashList) {
  if (!Array.isArray(trashList)) return 0;
  return trashList.reduce((sum, entry) => sum + (Array.isArray(entry?.assets) ? entry.assets.length : 0), 0);
}

/**
 * Chèn lại một node vị trí (kèm toàn bộ nhánh con của nó) vào cây vị trí theo đường dẫn gốc
 */
export function mergeRestoredLocationNode(existingLocations, deletedFullPath, restoredNode) {
  const safeTree = Array.isArray(existingLocations) ? structuredClone(existingLocations) : [];
  const parts = parseLocationParts(deletedFullPath);

  if (parts.length === 0) {
    if (restoredNode && restoredNode.name) {
      safeTree.push(structuredClone(restoredNode));
      return deduplicateAndMergeLocationTree(safeTree);
    }
    return deduplicateAndMergeLocationTree(safeTree);
  }

  const makeNodeId = (pathStr) =>
    `loc-${removeVietnameseDiacritics(pathStr).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

  const cloneToInsert = restoredNode && typeof restoredNode === 'object'
    ? {
        ...structuredClone(restoredNode),
        name: cleanText(restoredNode.name) || parts[parts.length - 1],
        children: Array.isArray(restoredNode.children) ? structuredClone(restoredNode.children) : []
      }
    : {
        id: makeNodeId(parts.join(' > ')),
        code: '',
        name: parts[parts.length - 1],
        type: LEVEL_TYPES[Math.min(parts.length - 1, 3)]?.type || 'ROOM',
        children: []
      };

  let cursor = safeTree;
  for (let i = 0; i < parts.length - 1; i++) {
    const partName = parts[i];
    const partNorm = partName.toLowerCase();
    let found = cursor.find(n => cleanText(n?.name).toLowerCase() === partNorm);
    if (!found) {
      const partialPath = parts.slice(0, i + 1).join(' > ');
      found = {
        id: makeNodeId(partialPath),
        code: '',
        name: partName,
        type: LEVEL_TYPES[Math.min(i, 3)]?.type || 'ROOM',
        children: []
      };
      cursor.push(found);
    }
    if (!Array.isArray(found.children)) {
      found.children = [];
    }
    cursor = found.children;
  }

  cursor.push(cloneToInsert);
  return deduplicateAndMergeLocationTree(safeTree);
}

/**
 * Kiểm tra bản ghi thùng rác có thuộc phòng ban của quản lý phòng hay không
 */
export function isTrashEntryVisibleToUser(entry, currentUser, isSuperAdmin) {
  if (isSuperAdmin) return true;
  if (!entry || !currentUser) return false;

  const userEmail = cleanText(currentUser.email).toLowerCase();
  if (userEmail && cleanText(entry.deletedByEmail).toLowerCase() === userEmail) {
    return true;
  }

  const userDeptId = cleanText(currentUser.departmentId).toLowerCase();
  const userDeptName = cleanText(currentUser.departmentName).toLowerCase();
  if (!userDeptId && !userDeptName) return false;

  if (entry.department) {
    const dId = cleanText(entry.department.id).toLowerCase();
    const dName = cleanText(entry.department.name).toLowerCase();
    if ((userDeptId && dId === userDeptId) || (userDeptName && dName === userDeptName)) {
      return true;
    }
  }

  if (Array.isArray(entry.assets) && entry.assets.length > 0) {
    return entry.assets.some(a => {
      const aDeptId = cleanText(a?.departmentId).toLowerCase();
      const aDeptName = cleanText(a?.departmentName).toLowerCase();
      return (userDeptId && aDeptId === userDeptId) || (userDeptName && aDeptName === userDeptName);
    });
  }

  if (entry.location?.deletedFullPath && userDeptName) {
    return normalizeLocationPath(entry.location.deletedFullPath).includes(userDeptName);
  }

  return false;
}
