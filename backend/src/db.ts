import sqlite3 from "sqlite3";
import { open, Database } from "sqlite";

sqlite3.verbose();

let dbInstance: Promise<Database<sqlite3.Database, sqlite3.Statement>> | null = null;

export async function getDb() {
  if (!dbInstance) {
    const dbFile = process.env.DB_FILE ?? "data.sqlite";
    dbInstance = open({ filename: dbFile, driver: sqlite3.Database });
    const db = await dbInstance;
    await db.exec("PRAGMA foreign_keys = ON");
    await db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT NOT NULL,
        groupId TEXT,
        fullName TEXT,
        mustChangePassword INTEGER NOT NULL DEFAULT 0
      );
    `);
    try {
      await db.exec(`ALTER TABLE users ADD COLUMN fullName TEXT`);
    } catch (error) {
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }
    try {
      await db.exec(`ALTER TABLE users ADD COLUMN mustChangePassword INTEGER NOT NULL DEFAULT 0`);
    } catch (error) {
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }
    await db.exec(`
      CREATE TABLE IF NOT EXISTS schedule (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        groupId TEXT NOT NULL,
        subject TEXT NOT NULL,
        teacherId TEXT NOT NULL,
        classroom TEXT NOT NULL,
        comment TEXT,
        dayOfWeek INTEGER NOT NULL,
        timeSlot TEXT NOT NULL,
        weekType TEXT NOT NULL,
        lessonType TEXT NOT NULL DEFAULT 'lecture'
      );
    `);
    await db.exec(`
      CREATE TABLE IF NOT EXISTS academic_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        displayName TEXT NOT NULL
      );
    `);
    try {
      await db.exec(`ALTER TABLE schedule ADD COLUMN subgroups TEXT`);
    } catch (error) {
      // ignore if column already exists
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }
    try {
      await db.exec(`ALTER TABLE schedule ADD COLUMN lessonType TEXT DEFAULT 'lecture'`);
    } catch (error) {
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }
    try {
      await db.exec(`ALTER TABLE schedule ADD COLUMN isStreamLecture INTEGER DEFAULT 0`);
    } catch (error) {
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }
    try {
      await db.exec(`ALTER TABLE schedule ADD COLUMN comment TEXT`);
    } catch (error) {
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }
    await db.exec(`UPDATE schedule SET lessonType = COALESCE(lessonType, 'lecture')`);

    await db.exec(`
      CREATE TABLE IF NOT EXISTS group_subgroups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        groupId TEXT NOT NULL,
        name TEXT NOT NULL,
        position INTEGER NOT NULL,
        UNIQUE(groupId, position),
        UNIQUE(groupId, name)
      );
    `);

    await db.exec(`
      CREATE TABLE IF NOT EXISTS subjects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        defaultLessonType TEXT NOT NULL DEFAULT 'lecture'
      );
    `);

    await db.exec(`
      CREATE TABLE IF NOT EXISTS schedule_change_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scheduleId INTEGER NOT NULL,
        teacherId TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        payload TEXT NOT NULL,
        note TEXT,
        subgroupName TEXT,
        stream TEXT,
        originalEntry TEXT NOT NULL,
        resolutionNote TEXT,
        resolvedBy TEXT,
        resolvedAt TEXT,
        createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(scheduleId) REFERENCES schedule(id) ON DELETE CASCADE
      );
    `);
    await db.exec(
      `CREATE INDEX IF NOT EXISTS idx_change_requests_status ON schedule_change_requests (status, createdAt DESC);`
    );
    await db.exec(
      `CREATE INDEX IF NOT EXISTS idx_change_requests_teacher ON schedule_change_requests (teacherId, createdAt DESC);`
    );
    try {
      await db.exec(`ALTER TABLE schedule_change_requests ADD COLUMN stream TEXT`);
    } catch (error) {
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }

    await db.exec(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId INTEGER,
        username TEXT,
        action TEXT NOT NULL,
        entityType TEXT NOT NULL,
        entityId TEXT,
        details TEXT,
        createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.exec(`CREATE INDEX IF NOT EXISTS idx_audit_logs_createdAt ON audit_logs (createdAt DESC);`);
    await db.exec(`CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entityType, entityId);`);

    await db.exec(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId INTEGER NOT NULL,
        tokenHash TEXT NOT NULL UNIQUE,
        createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        lastUsedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expiresAt TEXT NOT NULL,
        rememberMe INTEGER NOT NULL DEFAULT 0,
        userAgent TEXT,
        ipAddress TEXT,
        FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
      );
    `);
    await db.exec(`CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (userId);`);
    await db.exec(`CREATE INDEX IF NOT EXISTS idx_user_sessions_expires ON user_sessions (expiresAt);`);
    try {
      await db.exec(`ALTER TABLE user_sessions ADD COLUMN rememberMe INTEGER NOT NULL DEFAULT 0`);
    } catch (error) {
      if (!(error instanceof Error && /duplicate column name/i.test(error.message))) {
        throw error;
      }
    }

    await db.exec(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId INTEGER NOT NULL,
        endpoint TEXT NOT NULL UNIQUE,
        subscription TEXT NOT NULL,
        scopeRole TEXT NOT NULL CHECK(scopeRole IN ('student', 'teacher')),
        groupId TEXT,
        teacherId TEXT,
        createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
      );
    `);
    await db.exec(
      `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_group ON push_subscriptions (groupId);`
    );
    await db.exec(
      `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_teacher ON push_subscriptions (teacherId);`
    );

    await db.exec(`
      CREATE TABLE IF NOT EXISTS study_calendar_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        startDate TEXT NOT NULL,
        startWeekVariant TEXT NOT NULL CHECK(startWeekVariant IN ('variant1', 'variant2'))
      );
    `);
    await db.run(
      `INSERT OR IGNORE INTO study_calendar_settings (id, startDate, startWeekVariant)
       VALUES (1, '2025-09-01', 'variant1')`
    );

  }
  return dbInstance;
}

export async function closeDb() {
  if (dbInstance) {
    const db = await dbInstance;
    await db.close();
    dbInstance = null;
  }
}
