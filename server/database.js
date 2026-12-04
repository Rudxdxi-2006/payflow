const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

let dbInstance = null;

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

function getDb() {
  if (dbInstance) return dbInstance;

  const dbPath = getDbPath();
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  dbInstance = new Database(dbPath);
  dbInstance.pragma('journal_mode = WAL');
  dbInstance.pragma('foreign_keys = ON');

  const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  dbInstance.exec(schemaSql);

  return dbInstance;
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
  getDb,
  logAudit,
  createNotification
};
