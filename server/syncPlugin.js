// server/syncPlugin.js
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.resolve(DATA_DIR, 'database.json');
const WAREHOUSE_FILE = path.resolve(DATA_DIR, 'warehouse.json');
const WAREHOUSE_FIRE_FILE = path.resolve(DATA_DIR, 'warehouse_fire.json');

const DEFAULT_WAREHOUSE_FIRE_DB = {
  lastUpdated: 0,
  zones: [],
  locations: [],
  extinguishers: [],
  histories: []
};

const DEFAULT_WAREHOUSE_DB = {
  lastUpdated: 0,
  items: [],
  slips: [],
  logs: [],
  categories: ['Vật tư điện', 'Vật tư nước', 'Dụng cụ vệ sinh', 'Vật tư khác']
};

const DEFAULT_DB = {
  lastUpdated: 0,
  assets: [],
  departments: [],
  locations: [],
  transfers: [],
  recalls: [],
  liquidations: [],
  inventorySessions: [],
  c53Ledgers: null,
  auditLogs: [],
  assetTypeOptions: [],
  conditionOptions: [],
  statusOptions: [],
  c53Events: [],
  c53Config: {},
  trash: []
};

// Đảm bảo thư mục lưu trữ dữ liệu tồn tại
function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

// Đọc CSDL từ file
function readDb() {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2), 'utf-8');
    return { ...DEFAULT_DB };
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[Sync Server] Lỗi đọc database.json:', err);
    return { ...DEFAULT_DB };
  }
}

// Lưu CSDL vào file (ghi tạm rồi đổi tên để tránh hỏng file)
function writeDb(data) {
  ensureDataDir();
  const tmpFile = `${DB_FILE}.tmp`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
    return true;
  } catch (err) {
    console.error('[Sync Server] Lỗi ghi database.json:', err);
    return false;
  }
}

function readWarehouseDb() {
  ensureDataDir();
  if (!fs.existsSync(WAREHOUSE_FILE)) {
    fs.writeFileSync(WAREHOUSE_FILE, JSON.stringify(DEFAULT_WAREHOUSE_DB, null, 2), 'utf-8');
    return { ...DEFAULT_WAREHOUSE_DB };
  }
  try {
    const raw = fs.readFileSync(WAREHOUSE_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[Sync Server] Lỗi đọc warehouse.json:', err);
    return { ...DEFAULT_WAREHOUSE_DB };
  }
}

function writeWarehouseDb(data) {
  ensureDataDir();
  const tmpFile = `${WAREHOUSE_FILE}.tmp`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, WAREHOUSE_FILE);
    return true;
  } catch (err) {
    console.error('[Sync Server] Lỗi ghi warehouse.json:', err);
    return false;
  }
}

function readWarehouseFireDb() {
  ensureDataDir();
  if (!fs.existsSync(WAREHOUSE_FIRE_FILE)) {
    fs.writeFileSync(WAREHOUSE_FIRE_FILE, JSON.stringify(DEFAULT_WAREHOUSE_FIRE_DB, null, 2), 'utf-8');
    return { ...DEFAULT_WAREHOUSE_FIRE_DB };
  }
  try {
    const raw = fs.readFileSync(WAREHOUSE_FIRE_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[Sync Server] Lỗi đọc warehouse_fire.json:', err);
    return { ...DEFAULT_WAREHOUSE_FIRE_DB };
  }
}

function writeWarehouseFireDb(data) {
  ensureDataDir();
  const tmpFile = `${WAREHOUSE_FIRE_FILE}.tmp`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, WAREHOUSE_FIRE_FILE);
    return true;
  } catch (err) {
    console.error('[Sync Server] Lỗi ghi warehouse_fire.json:', err);
    return false;
  }
}

// Middleware xử lý request API /api/sync và /api/warehouse
export function handleSyncRequest(req, res, next) {
  const url = req.url || '';

  if (url === '/api/warehouse-fire' || url.startsWith('/api/warehouse-fire?')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (req.method === 'GET') {
      const wf = readWarehouseFireDb();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 200;
      res.end(JSON.stringify(wf));
      return;
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          const current = readWarehouseFireDb();
          const updated = {
            ...current,
            zones: Array.isArray(payload.zones) ? payload.zones : current.zones,
            locations: Array.isArray(payload.locations) ? payload.locations : current.locations,
            extinguishers: Array.isArray(payload.extinguishers) ? payload.extinguishers : current.extinguishers,
            histories: Array.isArray(payload.histories) ? payload.histories : current.histories,
            lastUpdated: payload.lastUpdated || Date.now()
          };
          const success = writeWarehouseFireDb(updated);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (success) {
            res.statusCode = 200;
            res.end(JSON.stringify({ status: 'ok', lastUpdated: updated.lastUpdated }));
          } else {
            res.statusCode = 500;
            res.end(JSON.stringify({ status: 'error', message: 'Failed to write warehouse_fire file' }));
          }
        } catch (err) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.statusCode = 400;
          res.end(JSON.stringify({ status: 'error', message: 'Invalid JSON payload' }));
        }
      });
      return;
    }
  }

  if (url === '/api/warehouse' || url.startsWith('/api/warehouse?')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (req.method === 'GET') {
      const wh = readWarehouseDb();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 200;
      res.end(JSON.stringify(wh));
      return;
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          const current = readWarehouseDb();
          const updated = {
            ...current,
            items: Array.isArray(payload.items) ? payload.items : current.items,
            slips: Array.isArray(payload.slips) ? payload.slips : current.slips,
            logs: Array.isArray(payload.logs) ? payload.logs : current.logs,
            categories: Array.isArray(payload.categories) ? payload.categories : current.categories,
            lastUpdated: payload.lastUpdated || Date.now()
          };
          const success = writeWarehouseDb(updated);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (success) {
            res.statusCode = 200;
            res.end(JSON.stringify({ status: 'ok', lastUpdated: updated.lastUpdated }));
          } else {
            res.statusCode = 500;
            res.end(JSON.stringify({ status: 'error', message: 'Failed to write warehouse file' }));
          }
        } catch (err) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.statusCode = 400;
          res.end(JSON.stringify({ status: 'error', message: 'Invalid JSON payload' }));
        }
      });
      return;
    }
  }

  if (!url.startsWith('/api/sync')) {
    return next();
  }

  // Headers CORS & JSON
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Client-Version');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  // 1. Endpoint kiểm tra phiên bản nhẹ: /api/sync/version
  if (url === '/api/sync/version' || url.startsWith('/api/sync/version?')) {
    if (req.method === 'GET') {
      const db = readDb();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 200;
      res.end(JSON.stringify({
        status: 'ok',
        lastUpdated: db.lastUpdated || 0,
        assetCount: (db.assets || []).length,
        departmentCount: (db.departments || []).length,
        serverTime: Date.now()
      }));
      return;
    }
  }

  // 2. Endpoint đặt lại CSDL: /api/sync/reset
  if (url === '/api/sync/reset' || url.startsWith('/api/sync/reset?')) {
    if (req.method === 'POST') {
      const fresh = { ...DEFAULT_DB, lastUpdated: Date.now() };
      writeDb(fresh);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 200;
      res.end(JSON.stringify({ status: 'ok', message: 'Database reset successfully', lastUpdated: fresh.lastUpdated }));
      return;
    }
  }

  // 3. Endpoint chính: /api/sync (GET: đọc dữ liệu, POST: ghi dữ liệu)
  if (url === '/api/sync' || url.startsWith('/api/sync?')) {
    if (req.method === 'GET') {
      const db = readDb();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 200;
      res.end(JSON.stringify(db));
      return;
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          const current = readDb();

          // Cập nhật các danh mục dữ liệu nếu có trong payload
          const updated = {
            ...current,
            assets: Array.isArray(payload.assets) ? payload.assets : current.assets,
            departments: Array.isArray(payload.departments) ? payload.departments : current.departments,
            locations: Array.isArray(payload.locations) ? payload.locations : current.locations,
            transfers: Array.isArray(payload.transfers) ? payload.transfers : current.transfers,
            recalls: Array.isArray(payload.recalls) ? payload.recalls : current.recalls,
            liquidations: Array.isArray(payload.liquidations) ? payload.liquidations : current.liquidations,
            inventorySessions: Array.isArray(payload.inventorySessions) ? payload.inventorySessions : current.inventorySessions,
            c53Ledgers: payload.c53Ledgers && typeof payload.c53Ledgers === 'object' ? payload.c53Ledgers : current.c53Ledgers,
            auditLogs: Array.isArray(payload.auditLogs) ? payload.auditLogs : current.auditLogs,
            assetTypeOptions: Array.isArray(payload.assetTypeOptions) ? payload.assetTypeOptions : current.assetTypeOptions,
            conditionOptions: Array.isArray(payload.conditionOptions) ? payload.conditionOptions : current.conditionOptions,
            statusOptions: Array.isArray(payload.statusOptions) ? payload.statusOptions : current.statusOptions,
            c53Events: Array.isArray(payload.c53Events) ? payload.c53Events : (current.c53Events || []),
            c53Config: payload.c53Config && typeof payload.c53Config === 'object' ? payload.c53Config : (current.c53Config || {}),
            trash: Array.isArray(payload.trash) ? payload.trash : (current.trash || []),
            lastUpdated: payload.lastUpdated || Date.now()
          };

          const success = writeDb(updated);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (success) {
            res.statusCode = 200;
            res.end(JSON.stringify({
              status: 'ok',
              message: 'Synchronized successfully',
              lastUpdated: updated.lastUpdated
            }));
          } else {
            res.statusCode = 500;
            res.end(JSON.stringify({ status: 'error', message: 'Failed to write database file' }));
          }
        } catch (err) {
          console.error('[Sync Server] Lỗi parse JSON payload:', err);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.statusCode = 400;
          res.end(JSON.stringify({ status: 'error', message: 'Invalid JSON payload' }));
        }
      });
      return;
    }
  }

  next();
}

// Vite plugin export
export default function syncPlugin() {
  return {
    name: 'vite-plugin-sync-server',
    configureServer(server) {
      server.middlewares.use(handleSyncRequest);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleSyncRequest);
    }
  };
}
