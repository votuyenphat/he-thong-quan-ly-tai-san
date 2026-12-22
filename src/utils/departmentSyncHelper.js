// src/utils/departmentSyncHelper.js
// Hỗ trợ đổi tên đồng bộ & hợp nhất (gộp) các phòng/ban trùng tên thành 1 bản ghi duy nhất

import { cleanText, sanitizeAsset, deduplicateAndMergeLocationTree, isKhoaDepartment } from './normalize.js';

/**
 * Tìm các nhóm phòng/ban có tên chuẩn hóa giống nhau (>= 2 thẻ trùng tên).
 */
export function findDuplicateDepartmentGroups(departments = []) {
  if (!Array.isArray(departments) || departments.length < 2) return [];
  const groups = new Map();

  departments.forEach(dept => {
    if (!dept) return;
    const normName = cleanText(dept.name).toLowerCase();
    if (!normName) return;
    let entry = groups.get(normName);
    if (!entry) {
      entry = { key: normName, name: cleanText(dept.name), items: [] };
      groups.set(normName, entry);
    }
    entry.items.push(dept);
  });

  return Array.from(groups.values()).filter(g => g.items.length > 1);
}

/**
 * Phát hiện các tên phòng/ban cũ còn sót lại trên tài sản thuộc nhóm phòng ban đang xét
 * (bao gồm cả trường hợp trước đây đã từng đổi tên thẻ trên cây nhưng tên cũ như "KHOA KTCN CS4"
 * vẫn còn trong `departmentName`, `locationPath`, hoặc `currentUser` / `responsiblePerson`).
 */
export function detectStaleDepartmentNames(targetDepts = [], allDepartments = [], assets = []) {
  const deptsList = (Array.isArray(targetDepts) ? targetDepts : [targetDepts]).filter(Boolean);
  if (deptsList.length === 0 || !Array.isArray(assets)) return [];

  const targetIdSet = new Set(deptsList.map(d => cleanText(d.id).toLowerCase()).filter(Boolean));
  const targetCurrentNameSet = new Set(deptsList.map(d => cleanText(d.name).toLowerCase()).filter(Boolean));
  const otherActiveNames = new Set(
    (allDepartments || [])
      .filter(d => d && !targetIdSet.has(cleanText(d.id).toLowerCase()))
      .map(d => cleanText(d.name).toLowerCase())
      .filter(Boolean)
  );

  const staleMap = new Map();
  const tryRecordStale = (rawVal) => {
    const cleaned = cleanText(rawVal);
    const low = cleaned.toLowerCase();
    if (!low || targetCurrentNameSet.has(low) || otherActiveNames.has(low)) return;
    if (!staleMap.has(low)) {
      staleMap.set(low, cleaned);
    }
  };

  assets.forEach(a => {
    if (!a) return;
    const aIdLow = cleanText(a.departmentId).toLowerCase();
    const aNameLow = cleanText(a.departmentName).toLowerCase();
    const belongsToTarget = (aIdLow && targetIdSet.has(aIdLow)) || (aNameLow && targetCurrentNameSet.has(aNameLow));
    if (!belongsToTarget) return;

    tryRecordStale(a.departmentName);

    if (a.locationPath && typeof a.locationPath === 'string') {
      const parts = cleanText(a.locationPath).replace(/\s*;\s*/g, ' > ').split(/\s*>\s*/);
      parts.forEach(seg => {
        if (isKhoaDepartment(seg)) {
          tryRecordStale(seg);
        }
      });
    }

    if (isKhoaDepartment(a.currentUser)) {
      tryRecordStale(a.currentUser);
    }
    if (isKhoaDepartment(a.responsiblePerson)) {
      tryRecordStale(a.responsiblePerson);
    }
  });

  return Array.from(staleMap.values());
}

/**
 * Kết hợp thông tin từ các thẻ bị gộp: ưu tiên dữ liệu đang chỉnh sửa, điền bổ sung trường còn trống từ các thẻ còn lại.
 */
export function buildMergedDepartmentFields(primaryDept, otherDepts = [], overrides = {}) {
  const candidates = [primaryDept, ...(Array.isArray(otherDepts) ? otherDepts : [])].filter(Boolean);
  const pickText = (field, fallback = '') => {
    if (overrides && overrides[field] !== undefined) {
      const explicit = cleanText(overrides[field]);
      if (explicit) return explicit;
    }
    for (const c of candidates) {
      const val = cleanText(c?.[field]);
      if (val) return val;
    }
    return fallback;
  };

  return {
    ...(primaryDept || {}),
    ...(overrides || {}),
    id: cleanText(overrides?.id || primaryDept?.id),
    code: pickText('code'),
    name: pickText('name'),
    manager: pickText('manager'),
    assetManager: pickText('assetManager'),
    location: pickText('location'),
    phone: pickText('phone'),
    description: pickText('description')
  };
}

/**
 * Thay thế phân đoạn vị trí khớp với tên khoa/phòng cũ bằng tên khoa/phòng mới.
 * VD: "Cơ sở 4 > KHU A > KHOA KTCN CS4 > XƯỞNG Ô TÔ" -> "Cơ sở 4 > KHU A > KHOA CƠ KHÍ > XƯỞNG Ô TÔ"
 */
export function replaceLocationDepartmentSegment(rawPath, oldNameLowSet, newName) {
  if (!rawPath || typeof rawPath !== 'string' || !oldNameLowSet || oldNameLowSet.size === 0 || !newName) {
    return rawPath;
  }
  const cleaned = cleanText(rawPath);
  if (!cleaned) return rawPath;
  const parts = cleaned.replace(/\s*;\s*/g, ' > ').split(/\s*>\s*/).map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return rawPath;

  let changed = false;
  const nextParts = parts.map(part => {
    if (oldNameLowSet.has(part.toLowerCase()) && part !== newName) {
      changed = true;
      return newName;
    }
    return part;
  });

  return changed ? nextParts.join(' > ') : rawPath;
}

/**
 * Đệ quy đổi tên node trên Cây vị trí địa lý nếu tên node khớp với tên khoa/phòng cũ, rồi gộp trùng nếu có.
 */
export function renameLocationTreeNodes(nodes, oldNameLowSet, newName) {
  if (!Array.isArray(nodes) || nodes.length === 0 || !oldNameLowSet || oldNameLowSet.size === 0 || !newName) {
    return { nextLocations: nodes, changed: false };
  }

  let changed = false;
  const walk = (list) => {
    return list.map(node => {
      if (!node) return node;
      const cleanNodeName = cleanText(node.name);
      const shouldRename = cleanNodeName && oldNameLowSet.has(cleanNodeName.toLowerCase()) && cleanNodeName !== newName;
      let childrenChanged = false;
      const nextChildren = Array.isArray(node.children) && node.children.length > 0
        ? walk(node.children)
        : node.children;

      if (nextChildren !== node.children) childrenChanged = true;
      if (shouldRename) changed = true;

      if (!shouldRename && !childrenChanged) return node;
      return {
        ...node,
        ...(shouldRename ? { name: newName } : {}),
        children: nextChildren
      };
    });
  };

  const walked = walk(nodes);
  if (!changed) return { nextLocations: nodes, changed: false };
  return {
    nextLocations: deduplicateAndMergeLocationTree(walked),
    changed: true
  };
}

/**
 * Đồng bộ toàn bộ tham chiếu phòng/ban (ID + Tên) trên tài sản, cây vị trí, sự kiện C53-HD,
 * phiếu điều chuyển/thu hồi/thanh lý và cấu hình C53.
 * Chỉ gán lại các bản ghi thuộc `absorbedDepts` hoặc các tên cũ nằm trong `extraOldNames`
 * (không động vào các phòng ban khác còn lại).
 */
export function syncDepartmentReferences({
  departments = [],
  targetDept,
  absorbedDepts = [],
  extraOldNames = [],
  replaceOldNameEverywhere = true,
  assets = [],
  locations = [],
  c53Events = [],
  transfers = [],
  recalls = [],
  liquidations = [],
  c53Config = {},
  sharedFilters = null
}) {
  const targetId = cleanText(targetDept?.id);
  const targetName = cleanText(targetDept?.name);
  const targetIdLower = targetId.toLowerCase();
  const targetNameLower = targetName.toLowerCase();

  const absorbedList = [targetDept, ...(Array.isArray(absorbedDepts) ? absorbedDepts : [])].filter(Boolean);
  const absorbedIdSet = new Set(
    absorbedList.map(d => cleanText(d?.id).toLowerCase()).filter(Boolean)
  );

  const remainingOtherDepts = (departments || []).filter(
    d => d && !absorbedIdSet.has(cleanText(d.id).toLowerCase())
  );
  const knownRemainingIdSet = new Set(
    remainingOtherDepts.map(d => cleanText(d.id).toLowerCase()).filter(Boolean)
  );
  const remainingOtherNameSet = new Set(
    remainingOtherDepts.map(d => cleanText(d.name).toLowerCase()).filter(Boolean)
  );

  // Chỉ khớp theo tên cũ nếu không có phòng/ban nào khác ngoài nhóm bị gộp đang giữ tên đó
  const safeOldNameSet = new Set();
  absorbedList.forEach(d => {
    const n = cleanText(d?.name).toLowerCase();
    if (n && !remainingOtherNameSet.has(n)) {
      safeOldNameSet.add(n);
    }
  });
  (Array.isArray(extraOldNames) ? extraOldNames : []).forEach(rawName => {
    const n = cleanText(rawName).toLowerCase();
    if (n && !remainingOtherNameSet.has(n)) {
      safeOldNameSet.add(n);
    }
  });

  // Tập tên cũ thực sự khác tên mới (dùng để thay thế triệt để trên locationPath, currentUser, transferOrigin...)
  const oldNamesToReplaceSet = new Set();
  safeOldNameSet.forEach(n => {
    if (n && n !== targetNameLower) {
      oldNamesToReplaceSet.add(n);
    }
  });

  const matchesAbsorbed = (itemDeptId, itemDeptName) => {
    const idLow = cleanText(itemDeptId).toLowerCase();
    const nameLow = cleanText(itemDeptName).toLowerCase();
    if (idLow && absorbedIdSet.has(idLow)) return true;
    if (nameLow && safeOldNameSet.has(nameLow) && (!idLow || !knownRemainingIdSet.has(idLow))) {
      return true;
    }
    return false;
  };

  const syncPair = (obj, idKey = 'departmentId', nameKey = 'departmentName') => {
    if (!obj || typeof obj !== 'object') return null;
    if (!matchesAbsorbed(obj[idKey], obj[nameKey])) return null;
    if (cleanText(obj[idKey]) === targetId && cleanText(obj[nameKey]) === targetName) return null;
    return { [idKey]: targetId, [nameKey]: targetName };
  };

  const replacePersonIfOldDept = (val) => {
    if (!replaceOldNameEverywhere || oldNamesToReplaceSet.size === 0) return null;
    const cleaned = cleanText(val);
    if (cleaned && oldNamesToReplaceSet.has(cleaned.toLowerCase()) && cleaned !== targetName) {
      return targetName;
    }
    return null;
  };

  const replaceLocIfOldDept = (val) => {
    if (!replaceOldNameEverywhere || oldNamesToReplaceSet.size === 0) return val;
    return replaceLocationDepartmentSegment(val, oldNamesToReplaceSet, targetName);
  };

  // 1. Cập nhật danh sách departments (giữ 1 bản ghi targetDept duy nhất)
  let insertedTarget = false;
  const nextDepartments = [];
  (departments || []).forEach(d => {
    if (!d) return;
    const dIdLow = cleanText(d.id).toLowerCase();
    if (dIdLow === targetIdLower) {
      if (!insertedTarget) {
        nextDepartments.push(targetDept);
        insertedTarget = true;
      }
      return;
    }
    if (absorbedIdSet.has(dIdLow)) return;
    nextDepartments.push(d);
  });
  if (!insertedTarget && targetDept) {
    nextDepartments.push(targetDept);
  }

  // 2. Đồng bộ assets (departmentId, departmentName, locationPath, currentUser, responsiblePerson, transferOrigin)
  let updatedAssetCount = 0;
  let assetsChanged = false;
  const nextAssets = (assets || []).map(a => {
    if (!a) return a;
    const patch = syncPair(a, 'departmentId', 'departmentName');
    const isAbsorbedAsset = Boolean(patch) || matchesAbsorbed(a.departmentId, a.departmentName);

    let nextTransferOrigin = a.transferOrigin;
    let originChanged = false;
    if (a.transferOrigin && typeof a.transferOrigin === 'object') {
      const originPatch = syncPair(a.transferOrigin, 'fromDepartmentId', 'fromDepartmentName');
      const nextFromLoc = replaceLocIfOldDept(a.transferOrigin.fromLocation);
      if (originPatch || nextFromLoc !== a.transferOrigin.fromLocation) {
        originChanged = true;
        nextTransferOrigin = {
          ...a.transferOrigin,
          ...(originPatch || {}),
          fromLocation: nextFromLoc
        };
      }
    }

    const nextLoc = (isAbsorbedAsset || replaceOldNameEverywhere)
      ? replaceLocIfOldDept(a.locationPath)
      : a.locationPath;
    const locChanged = nextLoc !== a.locationPath;

    const nextCurrentUser = isAbsorbedAsset ? replacePersonIfOldDept(a.currentUser) : null;
    const nextResponsible = isAbsorbedAsset ? replacePersonIfOldDept(a.responsiblePerson) : null;

    if (!patch && !originChanged && !locChanged && !nextCurrentUser && !nextResponsible) {
      return a;
    }

    assetsChanged = true;
    updatedAssetCount++;
    return sanitizeAsset({
      ...a,
      ...(patch || {}),
      ...(originChanged ? { transferOrigin: nextTransferOrigin } : {}),
      ...(locChanged ? { locationPath: nextLoc } : {}),
      ...(nextCurrentUser ? { currentUser: nextCurrentUser } : {}),
      ...(nextResponsible ? { responsiblePerson: nextResponsible } : {})
    });
  });

  // 3. Đồng bộ cây vị trí địa lý (nếu tên khoa cũ xuất hiện làm tên nhánh trên cây vị trí)
  let nextLocations = locations;
  let locationsChanged = false;
  if (replaceOldNameEverywhere && oldNamesToReplaceSet.size > 0 && Array.isArray(locations)) {
    const locRes = renameLocationTreeNodes(locations, oldNamesToReplaceSet, targetName);
    nextLocations = locRes.nextLocations;
    locationsChanged = locRes.changed;
  }

  // 4. Đồng bộ c53Events
  let eventsChanged = false;
  const syncSnapshotPeople = (snap) => {
    if (!snap || typeof snap !== 'object') return null;
    const cu = replacePersonIfOldDept(snap.currentUser);
    const rp = replacePersonIfOldDept(snap.responsiblePerson);
    if (!cu && !rp) return null;
    return {
      ...snap,
      ...(cu ? { currentUser: cu } : {}),
      ...(rp ? { responsiblePerson: rp } : {})
    };
  };

  const nextC53Events = (c53Events || []).map(ev => {
    if (!ev) return ev;
    const p1 = syncPair(ev, 'departmentId', 'departmentName');
    const p2 = syncPair(ev, 'fromDepartmentId', 'fromDepartmentName');
    const p3 = syncPair(ev, 'toDepartmentId', 'toDepartmentName');
    const nextLoc = replaceLocIfOldDept(ev.locationPath);
    const nextFromLoc = replaceLocIfOldDept(ev.fromLocation);
    const nextToLoc = replaceLocIfOldDept(ev.toLocation);
    const nextSnap = syncSnapshotPeople(ev.assetSnapshot);
    const nextPrevSnap = syncSnapshotPeople(ev.prevAssetSnapshot);

    const locDiff = nextLoc !== ev.locationPath || nextFromLoc !== ev.fromLocation || nextToLoc !== ev.toLocation;
    if (!p1 && !p2 && !p3 && !locDiff && !nextSnap && !nextPrevSnap) return ev;
    eventsChanged = true;
    return {
      ...ev,
      ...(p1 || {}),
      ...(p2 || {}),
      ...(p3 || {}),
      ...(locDiff ? { locationPath: nextLoc, fromLocation: nextFromLoc, toLocation: nextToLoc } : {}),
      ...(nextSnap ? { assetSnapshot: nextSnap } : {}),
      ...(nextPrevSnap ? { prevAssetSnapshot: nextPrevSnap } : {})
    };
  });

  // 5. Đồng bộ transfers
  let transfersChanged = false;
  const nextTransfers = (transfers || []).map(tf => {
    if (!tf) return tf;
    const pFrom = syncPair(tf, 'fromDepartmentId', 'fromDepartmentName');
    const pTo = syncPair(tf, 'toDepartmentId', 'toDepartmentName');
    const nextFromLoc = replaceLocIfOldDept(tf.fromLocation);
    const nextToLoc = replaceLocIfOldDept(tf.toLocation);
    const locDiff = nextFromLoc !== tf.fromLocation || nextToLoc !== tf.toLocation;
    let itemsChanged = false;
    const nextItems = Array.isArray(tf.items)
      ? tf.items.map(it => {
          const ip1 = syncPair(it, 'departmentId', 'departmentName');
          const ip2 = syncPair(it, 'fromDepartmentId', 'fromDepartmentName');
          const ip3 = syncPair(it, 'toDepartmentId', 'toDepartmentName');
          const itLoc = replaceLocIfOldDept(it?.fromLocation);
          const itLocDiff = itLoc !== it?.fromLocation;
          if (!ip1 && !ip2 && !ip3 && !itLocDiff) return it;
          itemsChanged = true;
          return {
            ...it,
            ...(ip1 || {}),
            ...(ip2 || {}),
            ...(ip3 || {}),
            ...(itLocDiff ? { fromLocation: itLoc } : {})
          };
        })
      : tf.items;
    if (!pFrom && !pTo && !locDiff && !itemsChanged) return tf;
    transfersChanged = true;
    return {
      ...tf,
      ...(pFrom || {}),
      ...(pTo || {}),
      ...(locDiff ? { fromLocation: nextFromLoc, toLocation: nextToLoc } : {}),
      ...(Array.isArray(tf.items) ? { items: nextItems } : {})
    };
  });

  // 6. Đồng bộ recalls
  let recallsChanged = false;
  const nextRecalls = (recalls || []).map(rc => {
    if (!rc) return rc;
    const p1 = syncPair(rc, 'departmentId', 'departmentName');
    const p2 = syncPair(rc, 'fromDepartmentId', 'fromDepartmentName');
    const nextFromLoc = replaceLocIfOldDept(rc.fromLocation);
    const locDiff = nextFromLoc !== rc.fromLocation;
    let itemsChanged = false;
    const nextItems = Array.isArray(rc.items)
      ? rc.items.map(it => {
          const ip1 = syncPair(it, 'departmentId', 'departmentName');
          const ip2 = syncPair(it, 'fromDepartmentId', 'fromDepartmentName');
          const itLoc = replaceLocIfOldDept(it?.fromLocation);
          const itLocDiff = itLoc !== it?.fromLocation;
          if (!ip1 && !ip2 && !itLocDiff) return it;
          itemsChanged = true;
          return {
            ...it,
            ...(ip1 || {}),
            ...(ip2 || {}),
            ...(itLocDiff ? { fromLocation: itLoc } : {})
          };
        })
      : rc.items;
    if (!p1 && !p2 && !locDiff && !itemsChanged) return rc;
    recallsChanged = true;
    return {
      ...rc,
      ...(p1 || {}),
      ...(p2 || {}),
      ...(locDiff ? { fromLocation: nextFromLoc } : {}),
      ...(Array.isArray(rc.items) ? { items: nextItems } : {})
    };
  });

  // 7. Đồng bộ liquidations
  let liquidationsChanged = false;
  const nextLiquidations = (liquidations || []).map(lq => {
    if (!lq) return lq;
    const p1 = syncPair(lq, 'departmentId', 'departmentName');
    let itemsChanged = false;
    const nextItems = Array.isArray(lq.items)
      ? lq.items.map(it => {
          const ip1 = syncPair(it, 'departmentId', 'departmentName');
          if (!ip1) return it;
          itemsChanged = true;
          return { ...it, ...ip1 };
        })
      : lq.items;
    if (!p1 && !itemsChanged) return lq;
    liquidationsChanged = true;
    return {
      ...lq,
      ...(p1 || {}),
      ...(Array.isArray(lq.items) ? { items: nextItems } : {})
    };
  });

  // 8. Đồng bộ c53Config (deptMetaByYear & archivedSnapshots)
  let c53ConfigChanged = false;
  let nextC53Config = c53Config || {};
  if (c53Config && typeof c53Config === 'object') {
    const rawMetaByYear = c53Config.deptMetaByYear || {};
    const nextMetaByYear = { ...rawMetaByYear };
    const mergeRowMaps = (base = {}, extra = {}) => ({ ...extra, ...base });

    Object.entries(rawMetaByYear).forEach(([fullKey, metaVal]) => {
      const sepIdx = fullKey.indexOf('|||');
      if (sepIdx < 0) return;
      const yearPart = fullKey.slice(0, sepIdx);
      const deptKeyPart = fullKey.slice(sepIdx + 3).toLowerCase();
      if (!absorbedIdSet.has(deptKeyPart) && !safeOldNameSet.has(deptKeyPart)) return;

      const targetFullKey = `${yearPart}|||${targetIdLower}`;
      if (fullKey === targetFullKey) return;

      const existingTargetMeta = nextMetaByYear[targetFullKey] || {};
      nextMetaByYear[targetFullKey] = {
        ...metaVal,
        ...existingTargetMeta,
        customNotesByRowKey: mergeRowMaps(existingTargetMeta.customNotesByRowKey, metaVal?.customNotesByRowKey),
        customRemainingPctByRowKey: mergeRowMaps(existingTargetMeta.customRemainingPctByRowKey, metaVal?.customRemainingPctByRowKey),
        customUseYearByRowKey: mergeRowMaps(existingTargetMeta.customUseYearByRowKey, metaVal?.customUseYearByRowKey)
      };
      delete nextMetaByYear[fullKey];
      c53ConfigChanged = true;
    });

    let snapshotsChanged = false;
    const nextSnapshots = Array.isArray(c53Config.archivedSnapshots)
      ? c53Config.archivedSnapshots.map(sn => {
          const patch = syncPair(sn, 'deptId', 'deptName');
          if (!patch) return sn;
          snapshotsChanged = true;
          return { ...sn, ...patch };
        })
      : c53Config.archivedSnapshots;

    if (c53ConfigChanged || snapshotsChanged) {
      c53ConfigChanged = true;
      nextC53Config = {
        ...c53Config,
        deptMetaByYear: nextMetaByYear,
        ...(Array.isArray(c53Config.archivedSnapshots) ? { archivedSnapshots: nextSnapshots } : {})
      };
    }
  }

  // 9. Đồng bộ bộ lọc dùng chung nếu đang lọc đúng phòng/ban vừa sửa hoặc gộp
  let nextSharedDept = null;
  if (sharedFilters?.dept && sharedFilters.dept !== 'ALL') {
    const sfLow = cleanText(sharedFilters.dept).toLowerCase();
    if (absorbedIdSet.has(sfLow) || safeOldNameSet.has(sfLow)) {
      if (cleanText(sharedFilters.dept) !== targetName) {
        nextSharedDept = targetName;
      }
    }
  }

  return {
    nextDepartments,
    nextAssets,
    assetsChanged,
    updatedAssetCount,
    nextLocations,
    locationsChanged,
    nextC53Events,
    eventsChanged,
    nextTransfers,
    transfersChanged,
    nextRecalls,
    recallsChanged,
    nextLiquidations,
    liquidationsChanged,
    nextC53Config,
    c53ConfigChanged,
    nextSharedDept,
    absorbedIds: Array.from(absorbedIdSet)
  };
}
