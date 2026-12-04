const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');

let rawSqlDb = null;
let dbWrapper = null;
let initPromise = null;
let inTransaction = false;

function getDbPath() {
  if (process.env.DB_PATH) {
    return path.isAbsolute(process.env.DB_PATH)
      ? process.env.DB_PATH
      : path.join(__dirname, '..', process.env.DB_PATH);
  }
  if (process.env.VERCEL) {
    return '/tmp/payflow.db';
  }
  return path.join(__dirname, '..', 'database', 'payflow.db');
}

function persistDb() {
  if (!rawSqlDb || inTransaction) return;
  try {
    const dbPath = getDbPath();
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    const data = rawSqlDb.export();
    fs.writeFileSync(dbPath, Buffer.from(data));
  } catch (err) {
    console.error('DB persist warning:', err.message);
  }
}

function normalizeParams(args) {
  if (args.length === 0) return [];
  if (args.length === 1 && Array.isArray(args[0])) return args[0];
  return args.map(v => (v === undefined ? null : v));
}

function createWrapper(sqlDb) {
  return {
    pragma(str) {
      sqlDb.exec(`PRAGMA ${str};`);
    },
    exec(sql) {
      sqlDb.exec(sql);
      persistDb();
    },
    prepare(sql) {
      return {
        run(...args) {
          const params = normalizeParams(args);
          const stmt = sqlDb.prepare(sql);
          try {
            if (params.length) stmt.bind(params);
            stmt.step();
          } finally {
            stmt.free();
          }
          const changes = sqlDb.getRowsModified();
          const rowIdRes = sqlDb.exec('SELECT last_insert_rowid() AS id');
          const lastInsertRowid = rowIdRes[0]?.values?.[0]?.[0] || 0;
          persistDb();
          return { lastInsertRowid, changes };
        },
        get(...args) {
          const params = normalizeParams(args);
          const stmt = sqlDb.prepare(sql);
          try {
            if (params.length) stmt.bind(params);
            if (stmt.step()) {
              return stmt.getAsObject();
            }
            return undefined;
          } finally {
            stmt.free();
          }
        },
        all(...args) {
          const params = normalizeParams(args);
          const stmt = sqlDb.prepare(sql);
          const rows = [];
          try {
            if (params.length) stmt.bind(params);
            while (stmt.step()) {
              rows.push(stmt.getAsObject());
            }
          } finally {
            stmt.free();
          }
          return rows;
        }
      };
    },
    transaction(fn) {
      return (...args) => {
        inTransaction = true;
        sqlDb.exec('BEGIN TRANSACTION;');
        try {
          const result = fn(...args);
          sqlDb.exec('COMMIT;');
          inTransaction = false;
          persistDb();
          return result;
        } catch (err) {
          sqlDb.exec('ROLLBACK;');
          inTransaction = false;
          throw err;
        }
      };
    }
  };
}

async function initDb() {
  if (dbWrapper) return dbWrapper;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const distDir = path.dirname(require.resolve('sql.js'));
    const wasmPath = path.join(distDir, 'sql-wasm.wasm');
    const wasmBinary = fs.existsSync(wasmPath) ? fs.readFileSync(wasmPath) : undefined;
    const SQL = await initSqlJs({
      ...(wasmBinary ? { wasmBinary } : {}),
      locateFile: file => path.join(distDir, file)
    });

    const dbPath = getDbPath();
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    if (fs.existsSync(dbPath)) {
      const fileBuffer = fs.readFileSync(dbPath);
      rawSqlDb = new SQL.Database(fileBuffer);
    } else {
      rawSqlDb = new SQL.Database();
    }

    dbWrapper = createWrapper(rawSqlDb);
    dbWrapper.pragma('foreign_keys = ON');

    const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    dbWrapper.exec(schemaSql);

    return dbWrapper;
  })();

  return initPromise;
}

function getDb() {
  if (!dbWrapper) {
    throw new Error('Database not initialized yet. Call await initDb() first.');
  }
  return dbWrapper;
}

function resetDbForTests() {
  if (rawSqlDb) {
    rawSqlDb.close();
  }
  rawSqlDb = null;
  dbWrapper = null;
  initPromise = null;
}

function logAudit(businessId, userId, userName, action, entityType, entityId = null, details = '') {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_logs (business_id, user_id, user_name, action, entity_type, entity_id, details)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(businessId, userId || null, userName || 'System', action, entityType, entityId, details);
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

function createNotification(businessId, title, message, type = 'info', link = null, userId = null, isDemo = 0) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO notifications (business_id, user_id, type, title, message, read_status, link, is_demo)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?)
    `).run(businessId, userId, type, title, message, link, isDemo ? 1 : 0);
  } catch (err) {
    console.error('Notification error:', err.message);
  }
}

module.exports = {
  initDb,
  getDb,
  resetDbForTests,
  logAudit,
  createNotification
};
