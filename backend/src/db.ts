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

    await seedDefaultGroups(db);
    await seedDefaultSubjects(db);
    await seedDefaultSubgroups(db);
  }
  return dbInstance;
}

const DEFAULT_GROUPS: Array<{ code: string; displayName: string }> = [
  { code: "CS-101", displayName: "CS-101" },
  { code: "МН-3", displayName: "МН-3" },
  { code: "PH-204", displayName: "PH-204" }
];

const DEFAULT_SUBGROUPS: Array<{ groupId: string; name: string; position: number }> = [
  { groupId: "МН-3", name: "МН-31", position: 1 },
  { groupId: "МН-3", name: "МН-32", position: 2 }
];

const DEFAULT_SUBJECTS: Array<{ name: string; defaultLessonType: string }> = [
  { name: "Алгоритми", defaultLessonType: "lecture" },
  { name: "Архітектура комп'ютерів", defaultLessonType: "lecture" },
  { name: "Вища математика", defaultLessonType: "lecture" },
  { name: "Практика з математики", defaultLessonType: "seminar" }
];

async function seedDefaultGroups(db: Database<sqlite3.Database, sqlite3.Statement>) {
  const insert = await db.prepare(
    `INSERT OR IGNORE INTO academic_groups (code, displayName) VALUES (?, ?)`
  );
  try {
    for (const item of DEFAULT_GROUPS) {
      await insert.run(item.code, item.displayName);
    }
  } finally {
    await insert.finalize();
  }
}

async function seedDefaultSubgroups(db: Database<sqlite3.Database, sqlite3.Statement>) {
  const insert = await db.prepare(
    `INSERT OR IGNORE INTO group_subgroups (groupId, name, position) VALUES (?, ?, ?)`
  );
  try {
    for (const item of DEFAULT_SUBGROUPS) {
      await insert.run(item.groupId, item.name, item.position);
    }
  } finally {
    await insert.finalize();
  }
}

async function seedDefaultSubjects(db: Database<sqlite3.Database, sqlite3.Statement>) {
  const insert = await db.prepare(
    `INSERT OR IGNORE INTO subjects (name, defaultLessonType) VALUES (?, ?)`
  );
  try {
    for (const item of DEFAULT_SUBJECTS) {
      await insert.run(item.name, item.defaultLessonType);
    }
  } finally {
    await insert.finalize();
  }
}

export async function closeDb() {
  if (dbInstance) {
    const db = await dbInstance;
    await db.close();
    dbInstance = null;
  }
}
