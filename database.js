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
addLesson, getLessons, getAllLessons,
completeLesson, getCompletedLessons, isLessonCompleted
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
db.exec(`
CREATE TABLE IF NOT EXISTS student_progress (
  telegram_id INTEGER NOT NULL,
  lesson_id INTEGER NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, lesson_id)
);
`);

function completeLesson(studentId, lessonId) {
  return db.prepare(`
    INSERT OR IGNORE INTO student_progress
    (telegram_id, lesson_id, completed_at)
    VALUES (?, ?, ?)
  `).run(studentId, lessonId, Math.floor(Date.now() / 1000));
}

function getCompletedLessons(studentId) {
  return db.prepare(`
    SELECT lesson_id FROM student_progress
    WHERE telegram_id = ?
    ORDER BY completed_at ASC
  `).all(studentId);
}

function isLessonCompleted(studentId, lessonId) {
  return !!db.prepare(`
    SELECT 1 FROM student_progress
    WHERE telegram_id = ? AND lesson_id = ?
  `).get(studentId, lessonId);
}


db.exec(`
CREATE TABLE IF NOT EXISTS section_exams (
  telegram_id INTEGER NOT NULL,
  section TEXT NOT NULL,
  score REAL NOT NULL,
  passed INTEGER NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, section)
);
`);

function saveSectionExam(studentId, section, score) {
  const passed = score > 50 ? 1 : 0;

  return db.prepare(`
    INSERT INTO section_exams
    (telegram_id, section, score, passed, completed_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(telegram_id, section)
    DO UPDATE SET
      score = excluded.score,
      passed = excluded.passed,
      completed_at = excluded.completed_at
  `).run(
    studentId,
    section,
    score,
    passed,
    Math.floor(Date.now() / 1000)
  );
}

function hasPassedSectionExam(studentId, section) {
  return !!db.prepare(`
    SELECT 1 FROM section_exams
    WHERE telegram_id = ?
    AND section = ?
    AND passed = 1
  `).get(studentId, section);
}

module.exports.saveSectionExam = saveSectionExam;
module.exports.hasPassedSectionExam = hasPassedSectionExam;

db.exec(`
CREATE TABLE IF NOT EXISTS student_exam_sessions (
  telegram_id INTEGER PRIMARY KEY,
  section TEXT NOT NULL,
  question_index INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL
);
`);

function startExam(studentId, section) {
  return db.prepare(`
    INSERT INTO student_exam_sessions
    (telegram_id, section, question_index, score, started_at)
    VALUES (?, ?, 0, 0, ?)
    ON CONFLICT(telegram_id) DO UPDATE SET
      section = excluded.section,
      question_index = 0,
      score = 0,
      started_at = excluded.started_at
  `).run(studentId, section, Math.floor(Date.now() / 1000));
}

function getExamSession(studentId) {
  return db.prepare(`
    SELECT * FROM student_exam_sessions
    WHERE telegram_id = ?
  `).get(studentId);
}

function updateExamSession(studentId, questionIndex, score) {
  return db.prepare(`
    UPDATE student_exam_sessions
    SET question_index = ?, score = ?
    WHERE telegram_id = ?
  `).run(questionIndex, score, studentId);
}

function endExam(studentId) {
  return db.prepare(`
    DELETE FROM student_exam_sessions
    WHERE telegram_id = ?
  `).run(studentId);
}

module.exports.startExam = startExam;
module.exports.getExamSession = getExamSession;
module.exports.updateExamSession = updateExamSession;
module.exports.endExam = endExam;

db.exec(`
CREATE TABLE IF NOT EXISTS admin_exam_approvals (
  telegram_id INTEGER NOT NULL,
  section TEXT NOT NULL,
  admin_id INTEGER NOT NULL,
  approved_at INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, section)
);
`);

function adminApproveExam(studentId, section, adminId) {
  return db.prepare(`
    INSERT INTO admin_exam_approvals
    (telegram_id, section, admin_id, approved_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(telegram_id, section)
    DO UPDATE SET
      admin_id = excluded.admin_id,
      approved_at = excluded.approved_at
  `).run(studentId, section, adminId, Math.floor(Date.now() / 1000));
}

function hasAdminExamApproval(studentId, section) {
  return !!db.prepare(`
    SELECT 1 FROM admin_exam_approvals
    WHERE telegram_id = ? AND section = ?
  `).get(studentId, section);
}

module.exports.adminApproveExam = adminApproveExam;
module.exports.hasAdminExamApproval = hasAdminExamApproval;

// ADMIN MANAGED EXAM QUESTIONS
db.exec(`
CREATE TABLE IF NOT EXISTS exam_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section TEXT NOT NULL,
  question TEXT NOT NULL,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  option_c TEXT NOT NULL,
  option_d TEXT NOT NULL,
  correct_answer INTEGER NOT NULL CHECK(correct_answer BETWEEN 0 AND 3),
  created_at INTEGER NOT NULL
);
`);

function addExamQuestion(data) {
  return db.prepare(`
    INSERT INTO exam_questions
    (section, question, option_a, option_b, option_c, option_d, correct_answer, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.section,
    data.question,
    data.options[0],
    data.options[1],
    data.options[2],
    data.options[3],
    data.answer,
    Math.floor(Date.now() / 1000)
  );
}

function getExamQuestions(section) {
  return db.prepare(`
    SELECT * FROM exam_questions
    WHERE section = ?
    ORDER BY id ASC
  `).all(section);
}

function deleteExamQuestion(id) {
  return db.prepare(`
    DELETE FROM exam_questions WHERE id = ?
  `).run(id);
}

module.exports.addExamQuestion = addExamQuestion;
module.exports.getExamQuestions = getExamQuestions;
module.exports.deleteExamQuestion = deleteExamQuestion;

// ADMIN: GET ALL EXAM RESULTS
function getAllSectionExamResults() {
  return db.prepare(`
    SELECT
      e.telegram_id,
      s.first_name,
      s.username,
      e.section,
      e.score,
      e.passed,
      e.completed_at
    FROM section_exams e
    LEFT JOIN students s
      ON s.telegram_id = e.telegram_id
    ORDER BY e.completed_at DESC
  `).all();
}

module.exports.getAllSectionExamResults = getAllSectionExamResults;

// ADMIN: INDIVIDUAL STUDENT SECTION ACCESS
db.exec(`
CREATE TABLE IF NOT EXISTS student_section_access (
  telegram_id INTEGER NOT NULL,
  section_id TEXT NOT NULL,
  is_open INTEGER NOT NULL CHECK(is_open IN (0, 1)),
  updated_by INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, section_id)
);
`);

function setStudentSectionAccess(studentId, sectionId, isOpen, adminId) {
  return db.prepare(`
    INSERT INTO student_section_access
    (telegram_id, section_id, is_open, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(telegram_id, section_id) DO UPDATE SET
      is_open = excluded.is_open,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(
    Number(studentId),
    String(sectionId),
    isOpen ? 1 : 0,
    Number(adminId),
    Math.floor(Date.now() / 1000)
  );
}

function getStudentSectionAccess(studentId, sectionId) {
  return db.prepare(`
    SELECT * FROM student_section_access
    WHERE telegram_id = ? AND section_id = ?
  `).get(Number(studentId), String(sectionId));
}

function clearStudentSectionAccess(studentId, sectionId) {
  return db.prepare(`
    DELETE FROM student_section_access
    WHERE telegram_id = ? AND section_id = ?
  `).run(Number(studentId), String(sectionId));
}

module.exports.setStudentSectionAccess = setStudentSectionAccess;
module.exports.getStudentSectionAccess = getStudentSectionAccess;
module.exports.clearStudentSectionAccess = clearStudentSectionAccess;
