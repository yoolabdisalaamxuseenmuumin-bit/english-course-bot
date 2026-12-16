const { DatabaseSync } = require("node:sqlite");

const db = new DatabaseSync("academy.db");

db.exec(`
CREATE TABLE IF NOT EXISTS students (
  telegram_id INTEGER PRIMARY KEY,
  first_name TEXT,
  username TEXT,
  status TEXT NOT NULL DEFAULT 'expired',
  access_until INTEGER NOT NULL DEFAULT 0,
  access_type TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id INTEGER NOT NULL,
  amount REAL NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  approved_at INTEGER
);

CREATE TABLE IF NOT EXISTS reminders (
  telegram_id INTEGER NOT NULL,
  reminder_type TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, reminder_type, sent_at)
);
`);

function getStudent(id) {
  return db.prepare(
    "SELECT * FROM students WHERE telegram_id = ?"
  ).get(id);
}

function setAccess(id, name, username, days, type) {
  const now = Math.floor(Date.now() / 1000);
  const old = getStudent(id);
  const base = old && old.access_until > now
    ? old.access_until : now;
  const until = base + days * 86400;

  db.prepare(`
    INSERT INTO students
    (telegram_id, first_name, username, status,
     access_until, access_type, created_at, updated_at)
    VALUES (?, ?, ?, 'active', ?, ?, ?, ?)
    ON CONFLICT(telegram_id) DO UPDATE SET
      first_name = excluded.first_name,
      username = excluded.username,
      status = 'active',
      access_until = excluded.access_until,
      access_type = excluded.access_type,
      updated_at = excluded.updated_at
  `).run(id, name || "", username || "", until,
         type, old ? old.created_at : now, now);

  return until;
}

function revokeAccess(id) {
  db.prepare(`
    UPDATE students
    SET status = 'revoked', access_until = 0,
        updated_at = ?
    WHERE telegram_id = ?
  `).run(Math.floor(Date.now() / 1000), id);
}

function hasAccess(id) {
  const s = getStudent(id);
  return !!s && s.status === "active" &&
    s.access_until > Math.floor(Date.now() / 1000);
}

function getExpired() {
  return db.prepare(`
    SELECT * FROM students
    WHERE status = 'active' AND access_until <= ?
  `).all(Math.floor(Date.now() / 1000));
}

function getStudents() {
  return db.prepare(
    "SELECT * FROM students ORDER BY updated_at DESC"
  ).all();
}

function savePayment(id, amount = 3) {
  return db.prepare(`
    INSERT INTO payments
    (telegram_id, amount, status, created_at)
    VALUES (?, ?, 'pending', ?)
  `).run(id, amount, Math.floor(Date.now() / 1000));
}

function approvePayment(id) {
  const now = Math.floor(Date.now() / 1000);
  db.prepare(`
    UPDATE payments SET status = 'approved', approved_at = ?
    WHERE telegram_id = ? AND status = 'pending'
  `).run(now, id);
}

function rejectPayment(id) {
  db.prepare(`
    UPDATE payments SET status = 'rejected'
    WHERE telegram_id = ? AND status = 'pending'
  `).run(id);
}

function markReminder(id, type, sentAt) {
  return db.prepare(`
    INSERT OR IGNORE INTO reminders
    (telegram_id, reminder_type, sent_at)
    VALUES (?, ?, ?)
  `).run(id, type, sentAt);
}
module.exports = {
  db, getStudent, setAccess, revokeAccess,
  hasAccess, getExpired, getStudents,
  savePayment, approvePayment, rejectPayment,
  markReminder,
  addLesson, getLessons, getAllLessons
};

db.exec(`
CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section TEXT NOT NULL,
  lesson_number INTEGER NOT NULL,
  video_file_id TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_so TEXT NOT NULL,
  description_en TEXT DEFAULT '',
  description_so TEXT DEFAULT '',
  vocabulary TEXT DEFAULT '[]',
  created_at INTEGER NOT NULL,
  UNIQUE(section, lesson_number)
);
`);

function addLesson(data) {
  const number = db.prepare(`
    SELECT COALESCE(MAX(lesson_number), 0) + 1 AS next
    FROM lessons WHERE section = ?
  `).get(data.section).next;

  return db.prepare(`
    INSERT INTO lessons (
      section, lesson_number, video_file_id,
      title_en, title_so, description_en,
      description_so, vocabulary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.section, number, data.video_file_id,
    data.title_en, data.title_so,
    data.description_en || '',
    data.description_so || '',
    JSON.stringify(data.vocabulary || []),
    Math.floor(Date.now() / 1000)
  );
}

function getLessons(section) {
  return db.prepare(`
    SELECT * FROM lessons
    WHERE section = ?
    ORDER BY lesson_number ASC
  `).all(section);
}

function getAllLessons() {
  return db.prepare(`
    SELECT * FROM lessons
    ORDER BY section, lesson_number
  `).all();
}
