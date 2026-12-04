const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');
const { Pool } = require('pg');

let rawSqlDb = null;
let pgPool = null;
let dbWrapper = null;
let initPromise = null;
let inTransaction = false;

function getPostgresUrl() {
  return process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || '';
}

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

function toPgPlaceholders(sql) {
  let idx = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function createSqliteWrapper(sqlDb) {
  const wrapper = {
    dialect: 'sqlite',
    pragma(str) {
      sqlDb.exec(`PRAGMA ${str};`);
    },
    async exec(sql) {
      sqlDb.exec(sql);
      persistDb();
    },
    prepare(sql) {
      return {
        async run(...args) {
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
        async get(...args) {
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
        async all(...args) {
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
      return async (...args) => {
        inTransaction = true;
        sqlDb.exec('BEGIN TRANSACTION;');
        try {
          const result = await fn(...args);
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
  return wrapper;
}

function createPostgresWrapper(pool) {
  const makeQueryable = (client) => ({
    dialect: 'postgres',
    pragma() {},
    async exec(sql) {
      await client.query(sql);
    },
    prepare(sql) {
      const pgSql = toPgPlaceholders(sql);
      return {
        async run(...args) {
          const params = normalizeParams(args);
          const isInsert = /^\s*INSERT\s+INTO\s+/i.test(pgSql);
          const finalSql = isInsert && !/RETURNING\s+/i.test(pgSql)
            ? `${pgSql.replace(/;\s*$/, '')} RETURNING id`
            : pgSql;
          const res = await client.query(finalSql, params);
          return {
            lastInsertRowid: res.rows?.[0]?.id || 0,
            changes: res.rowCount || 0
          };
        },
        async get(...args) {
          const params = normalizeParams(args);
          const res = await client.query(pgSql, params);
          return res.rows[0];
        },
        async all(...args) {
          const params = normalizeParams(args);
          const res = await client.query(pgSql, params);
          return res.rows;
        }
      };
    }
  });

  const base = makeQueryable(pool);
  base.transaction = (fn) => {
    return async (...args) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(...args);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    };
  };
  return base;
}

async function initDb() {
  if (dbWrapper) return dbWrapper;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const pgUrl = getPostgresUrl();
    if (pgUrl) {
      pgPool = new Pool({
        connectionString: pgUrl,
        ssl: pgUrl.includes('localhost') || pgUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false }
      });
      dbWrapper = createPostgresWrapper(pgPool);
      const schemaPath = path.join(__dirname, '..', 'database', 'schema.postgres.sql');
      const schemaSql = fs.readFileSync(schemaPath, 'utf8');
      await dbWrapper.exec(schemaSql);
      console.log('PAYFLOW connected to Supabase PostgreSQL.');
      return dbWrapper;
    }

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

    dbWrapper = createSqliteWrapper(rawSqlDb);
    dbWrapper.pragma('foreign_keys = ON');

    const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await dbWrapper.exec(schemaSql);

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

async function logAudit(businessId, userId, userName, action, entityType, entityId = null, details = '') {
  try {
    const db = getDb();
    await db.prepare(`
      INSERT INTO audit_logs (business_id, user_id, user_name, action, entity_type, entity_id, details)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(businessId, userId || null, userName || 'System', action, entityType, entityId, details);
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

async function createNotification(businessId, title, message, type = 'info', link = null, userId = null, isDemo = 0) {
  try {
    const db = getDb();
    await db.prepare(`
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
  logAudit,
  createNotification
};
