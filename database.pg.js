const { Pool, types } = require("pg");

types.setTypeParser(20, value => Number(value));

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing from .env");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

pool.on("error", error => {
  console.error("Neon database pool error:", error.message);
});

async function initDatabase() {
  const fs = require("node:fs");
  const path = require("node:path");
  const schema = fs.readFileSync(
    path.join(__dirname, "schema-neon.sql"),
    "utf8"
  );
  await pool.query(schema);
  console.log("PostgreSQL tables ready.");
}

function now() {
  return Math.floor(Date.now() / 1000);
}

async function getStudent(id) {
  const result = await pool.query(
    "SELECT * FROM students WHERE telegram_id = $1",
    [id]
  );
  return result.rows[0] || null;
}

async function setAccess(id, name, username, days, type) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query(
      "SELECT * FROM students WHERE telegram_id = $1 FOR UPDATE",
      [id]
    );

    const old = result.rows[0];
    const current = now();
    const base = old && Number(old.access_until) > current
      ? Number(old.access_until)
      : current;

    const until = base + Number(days) * 86400;

    await client.query(`
      INSERT INTO students
      (telegram_id, first_name, username, status,
       access_until, access_type, created_at, updated_at)
      VALUES ($1, $2, $3, 'active', $4, $5, $6, $7)
      ON CONFLICT (telegram_id) DO UPDATE SET
        first_name = EXCLUDED.first_name,
        username = EXCLUDED.username,
        status = 'active',
        access_until = EXCLUDED.access_until,
        access_type = EXCLUDED.access_type,
        updated_at = EXCLUDED.updated_at
    `, [
      id, name || "", username || "", until,
      type, old ? old.created_at : current, current
    ]);

    await client.query("COMMIT");
    return until;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function revokeAccess(id) {
  return pool.query(`
    UPDATE students
    SET status = 'revoked', access_until = 0, updated_at = $2
    WHERE telegram_id = $1
  `, [id, now()]);
}

async function hasAccess(id) {
  const student = await getStudent(id);
  return !!student &&
    student.status === "active" &&
    Number(student.access_until) > now();
}

async function getExpired() {
  const result = await pool.query(`
    SELECT * FROM students
    WHERE status = 'active' AND access_until <= $1
  `, [now()]);
  return result.rows;
}

async function getStudents() {
  const result = await pool.query(
    "SELECT * FROM students ORDER BY updated_at DESC"
  );
  return result.rows;
}

async function savePayment(id, amount = 3) {
  const result = await pool.query(`
    INSERT INTO payments
    (telegram_id, amount, status, created_at)
    VALUES ($1, $2, 'pending', $3)
    RETURNING id
  `, [id, amount, now()]);

  return {
    changes: result.rowCount,
    lastInsertRowid: result.rows[0]
      ? Number(result.rows[0].id) : 0
  };
}

async function approvePayment(id) {
  const result = await pool.query(`
    UPDATE payments
    SET status = 'approved', approved_at = $2
    WHERE id = (
      SELECT id FROM payments
      WHERE telegram_id = $1 AND status = 'pending'
      ORDER BY id DESC LIMIT 1
    )
  `, [id, now()]);
  return { changes: result.rowCount };
}

async function rejectPayment(id) {
  const result = await pool.query(`
    UPDATE payments
    SET status = 'rejected'
    WHERE id = (
      SELECT id FROM payments
      WHERE telegram_id = $1 AND status = 'pending'
      ORDER BY id DESC LIMIT 1
    )
  `, [id]);
  return { changes: result.rowCount };
}

async function hasPendingPayment(id) {
  const result = await pool.query(`
    SELECT id FROM payments
    WHERE telegram_id = $1 AND status = 'pending'
    ORDER BY id DESC LIMIT 1
  `, [id]);
  return result.rowCount > 0;
}

async function getPendingPayments() {
  const result = await pool.query(`
    SELECT DISTINCT ON (p.telegram_id)
      p.id, p.telegram_id, p.amount, p.created_at,
      s.first_name, s.username
    FROM payments p
    LEFT JOIN students s ON s.telegram_id = p.telegram_id
    WHERE p.status = 'pending'
    ORDER BY p.telegram_id, p.id DESC
    LIMIT 30
  `);
  return result.rows;
}

async function countPayments(status) {
  const result = await pool.query(
    "SELECT COUNT(*) AS total FROM payments WHERE status = $1",
    [status]
  );
  return Number(result.rows[0].total);
}

async function expireStudent(id, updatedAt = now()) {
  return pool.query(`
    UPDATE students SET status = 'expired', updated_at = $2
    WHERE telegram_id = $1
  `, [id, updatedAt]);
}

async function markReminder(id, type, sentAt) {
  const result = await pool.query(`
    INSERT INTO reminders (telegram_id, reminder_type, sent_at)
    VALUES ($1, $2, $3)
    ON CONFLICT DO NOTHING
  `, [id, type, sentAt]);

  return { changes: result.rowCount };
}

async function addLesson(data) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      [data.section]
    );

    const numberResult = await client.query(`
      SELECT COALESCE(MAX(lesson_number), 0) + 1 AS next_number
      FROM lessons WHERE section = $1
    `, [data.section]);

    const result = await client.query(`
      INSERT INTO lessons
      (section, lesson_number, video_file_id, lesson_type, content_text,
       title_en, title_so, description_en, description_so, vocabulary, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING id
    `, [
      data.section,
      Number(numberResult.rows[0].next_number),
      data.video_file_id || null,
      data.lesson_type || "video",
      data.content_text || "",
      data.title_en,
      data.title_so,
      data.description_en || "",
      data.description_so || "",
      typeof data.vocabulary === "string"
        ? data.vocabulary
        : JSON.stringify(data.vocabulary || []),
      now()
    ]);

    await client.query("COMMIT");
    return {
      changes: 1,
      lastInsertRowid: Number(result.rows[0].id),
      section: data.section,
      lesson_number: Number(numberResult.rows[0].next_number),
      title_en: data.title_en,
      title_so: data.title_so
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateLesson(id, data) {
  const result = await pool.query(`
    UPDATE lessons
    SET title_en = COALESCE($2, title_en),
        title_so = COALESCE($3, title_so),
        content_text = COALESCE($4, content_text)
    WHERE id = $1
    RETURNING *
  `, [
    id,
    data.title_en ?? null,
    data.title_so ?? null,
    data.content_text ?? null
  ]);

  return result.rows[0] || null;
}

async function getLessons(section) {
  const result = await pool.query(`
    SELECT * FROM lessons
    WHERE section = $1
    ORDER BY lesson_number ASC
  `, [section]);
  return result.rows;
}

async function getAllLessons() {
  const result = await pool.query(
    "SELECT * FROM lessons ORDER BY section, lesson_number"
  );
  return result.rows;
}


async function saveLessonChannelMessage(section, lessonNumber, messageId) {
  const result = await pool.query(`
    UPDATE lessons
    SET channel_message_id = $3
    WHERE section = $1 AND lesson_number = $2
  `, [section, lessonNumber, messageId]);

  if (!result.rowCount) {
    throw new Error("Casharka lama helin markii Channel message la kaydinayay.");
  }
}

async function getChannelSetting(key) {
  const result = await pool.query(
    "SELECT setting_value FROM channel_settings WHERE setting_key = $1",
    [key]
  );
  return result.rows[0]?.setting_value || null;
}

async function setChannelSetting(key, value) {
  await pool.query(`
    INSERT INTO channel_settings (setting_key, setting_value)
    VALUES ($1, $2)
    ON CONFLICT (setting_key)
    DO UPDATE SET setting_value = EXCLUDED.setting_value
  `, [key, String(value)]);
}

async function completeLesson(studentId, lessonId) {
  const result = await pool.query(`
    INSERT INTO student_progress
    (telegram_id, lesson_id, completed_at)
    VALUES ($1, $2, $3)
    ON CONFLICT (telegram_id, lesson_id) DO NOTHING
  `, [studentId, lessonId, now()]);

  return { changes: result.rowCount };
}

async function getCompletedLessons(studentId) {
  const result = await pool.query(`
    SELECT lesson_id FROM student_progress
    WHERE telegram_id = $1
  `, [studentId]);

  return result.rows.map(row => Number(row.lesson_id));
}

async function isLessonCompleted(studentId, lessonId) {
  const result = await pool.query(`
    SELECT 1 FROM student_progress
    WHERE telegram_id = $1 AND lesson_id = $2
  `, [studentId, lessonId]);

  return result.rowCount > 0;
}

async function saveSectionExam(studentId, section, score) {
  const passed = Number(score) > 50 ? 1 : 0;

  await pool.query(`
    INSERT INTO section_exams
    (telegram_id, section, score, passed, completed_at)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (telegram_id, section) DO UPDATE SET
      score = EXCLUDED.score,
      passed = EXCLUDED.passed,
      completed_at = EXCLUDED.completed_at
  `, [studentId, section, score, passed, now()]);

  return passed;
}

async function hasPassedSectionExam(studentId, section) {
  const result = await pool.query(`
    SELECT 1 FROM section_exams
    WHERE telegram_id = $1 AND section = $2 AND passed = 1
  `, [studentId, section]);

  return result.rowCount > 0;
}

async function startExam(studentId, section) {
  await pool.query(`
    INSERT INTO student_exam_sessions
    (telegram_id, section, question_index, score, started_at)
    VALUES ($1, $2, 0, 0, $3)
    ON CONFLICT (telegram_id) DO UPDATE SET
      section = EXCLUDED.section,
      question_index = 0,
      score = 0,
      started_at = EXCLUDED.started_at
  `, [studentId, section, now()]);
}

async function getExamSession(studentId) {
  const result = await pool.query(`
    SELECT * FROM student_exam_sessions
    WHERE telegram_id = $1
  `, [studentId]);

  return result.rows[0] || null;
}

async function updateExamSession(studentId, questionIndex, score) {
  return pool.query(`
    UPDATE student_exam_sessions
    SET question_index = $2, score = $3
    WHERE telegram_id = $1
  `, [studentId, questionIndex, score]);
}

async function endExam(studentId) {
  return pool.query(
    "DELETE FROM student_exam_sessions WHERE telegram_id = $1",
    [studentId]
  );
}

async function adminApproveExam(studentId, section, adminId) {
  await pool.query(`
    INSERT INTO admin_exam_approvals
    (telegram_id, section, admin_id, approved_at)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (telegram_id, section) DO UPDATE SET
      admin_id = EXCLUDED.admin_id,
      approved_at = EXCLUDED.approved_at
  `, [studentId, section, adminId, now()]);
}

async function hasAdminExamApproval(studentId, section) {
  const result = await pool.query(`
    SELECT 1 FROM admin_exam_approvals
    WHERE telegram_id = $1 AND section = $2
  `, [studentId, section]);

  return result.rowCount > 0;
}

async function addExamQuestion(section, question, a, b, c, d, correctAnswer) {
  const result = await pool.query(`
    INSERT INTO exam_questions
    (section, question, option_a, option_b, option_c, option_d,
     correct_answer, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    RETURNING id
  `, [section, question, a, b, c, d, correctAnswer, now()]);

  return {
    changes: 1,
    lastInsertRowid: Number(result.rows[0].id)
  };
}

async function getExamQuestions(section) {
  const result = await pool.query(`
    SELECT * FROM exam_questions
    WHERE section = $1 ORDER BY id ASC
  `, [section]);

  return result.rows;
}

async function deleteExamQuestion(id) {
  const result = await pool.query(
    "DELETE FROM exam_questions WHERE id = $1",
    [id]
  );
  return { changes: result.rowCount };
}

async function getAllSectionExamResults() {
  const result = await pool.query(`
    SELECT e.*, s.first_name, s.username
    FROM section_exams e
    LEFT JOIN students s ON s.telegram_id = e.telegram_id
    ORDER BY e.completed_at DESC
  `);
  return result.rows;
}

async function setStudentSectionAccess(studentId, sectionId, isOpen, adminId) {
  await pool.query(`
    INSERT INTO student_section_access
    (telegram_id, section_id, is_open, updated_by, updated_at)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (telegram_id, section_id) DO UPDATE SET
      is_open = EXCLUDED.is_open,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at
  `, [studentId, sectionId, isOpen ? 1 : 0, adminId, now()]);
}

async function getStudentSectionAccess(studentId, sectionId) {
  const result = await pool.query(`
    SELECT * FROM student_section_access
    WHERE telegram_id = $1 AND section_id = $2
  `, [studentId, sectionId]);

  return result.rows[0] || null;
}

async function clearStudentSectionAccess(studentId, sectionId) {
  return pool.query(`
    DELETE FROM student_section_access
    WHERE telegram_id = $1 AND section_id = $2
  `, [studentId, sectionId]);
}

// SECTION 10: READING COURSE EXAM DATABASE FUNCTIONS

async function addReadingExamQuestion(lessonId, question, a, b, c, d, correctAnswer) {
  const result = await pool.query(`
    INSERT INTO reading_exam_questions
    (lesson_id, question, option_a, option_b, option_c, option_d,
     correct_answer, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    RETURNING id
  `, [lessonId, question, a, b, c, d, correctAnswer, now()]);

  return {
    changes: 1,
    lastInsertRowid: Number(result.rows[0].id)
  };
}

async function getReadingExamQuestions(lessonIds) {
  if (!Array.isArray(lessonIds) || lessonIds.length === 0) return [];

  const result = await pool.query(`
    SELECT id, lesson_id, question, option_a, option_b,
           option_c, option_d
    FROM reading_exam_questions
    WHERE lesson_id = ANY($1::bigint[])
    ORDER BY lesson_id ASC, id ASC
  `, [lessonIds]);

  return result.rows;
}

async function getReadingExamQuestion(id) {
  const result = await pool.query(`
    SELECT * FROM reading_exam_questions WHERE id = $1
  `, [id]);

  return result.rows[0] || null;
}

async function deleteReadingExamQuestion(id) {
  const result = await pool.query(`
    DELETE FROM reading_exam_questions WHERE id = $1
  `, [id]);

  return { changes: result.rowCount };
}

async function startReadingExam(studentId, checkpoint, questionIds) {
  await pool.query(`
    INSERT INTO reading_exam_sessions
    (telegram_id, checkpoint, question_ids, question_index, score, started_at)
    VALUES ($1, $2, $3, 0, 0, $4)
    ON CONFLICT (telegram_id) DO UPDATE SET
      checkpoint = EXCLUDED.checkpoint,
      question_ids = EXCLUDED.question_ids,
      question_index = 0,
      score = 0,
      started_at = EXCLUDED.started_at
  `, [studentId, checkpoint, questionIds, now()]);
}

async function getReadingExamSession(studentId) {
  const result = await pool.query(`
    SELECT * FROM reading_exam_sessions
    WHERE telegram_id = $1
  `, [studentId]);

  return result.rows[0] || null;
}

async function updateReadingExamSession(studentId, questionIndex, score) {
  return pool.query(`
    UPDATE reading_exam_sessions
    SET question_index = $2, score = $3
    WHERE telegram_id = $1
  `, [studentId, questionIndex, score]);
}

async function endReadingExam(studentId) {
  return pool.query(`
    DELETE FROM reading_exam_sessions WHERE telegram_id = $1
  `, [studentId]);
}

async function saveReadingExamResult(studentId, checkpoint, score) {
  const passed = Number(score) > 50 ? 1 : 0;

  await pool.query(`
    INSERT INTO reading_exam_results
    (telegram_id, checkpoint, score, passed, completed_at)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (telegram_id, checkpoint) DO UPDATE SET
      score = EXCLUDED.score,
      passed = EXCLUDED.passed,
      completed_at = EXCLUDED.completed_at
  `, [studentId, checkpoint, score, passed, now()]);

  return passed;
}

async function hasPassedReadingExam(studentId, checkpoint) {
  const result = await pool.query(`
    SELECT 1 FROM reading_exam_results
    WHERE telegram_id = $1 AND checkpoint = $2 AND passed = 1
  `, [studentId, checkpoint]);

  return result.rowCount > 0;
}

async function approveReadingExam(studentId, checkpoint, adminId) {
  await pool.query(`
    INSERT INTO reading_exam_approvals
    (telegram_id, checkpoint, admin_id, approved_at)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (telegram_id, checkpoint) DO UPDATE SET
      admin_id = EXCLUDED.admin_id,
      approved_at = EXCLUDED.approved_at
  `, [studentId, checkpoint, adminId, now()]);
}

async function hasReadingExamApproval(studentId, checkpoint) {
  const result = await pool.query(`
    SELECT 1 FROM reading_exam_approvals
    WHERE telegram_id = $1 AND checkpoint = $2
  `, [studentId, checkpoint]);

  return result.rowCount > 0;
}

async function getAllReadingExamResults() {
  const result = await pool.query(`
    SELECT e.*, s.first_name, s.username
    FROM reading_exam_results e
    LEFT JOIN students s ON s.telegram_id = e.telegram_id
    ORDER BY e.completed_at DESC
  `);

  return result.rows;
}

module.exports = {
  initDatabase,
  pool,
  getStudent,
  setAccess,
  revokeAccess,
  hasAccess,
  getExpired,
  getStudents,
  getPendingPayments,
  savePayment,
  approvePayment,
  rejectPayment,
  hasPendingPayment,
  countPayments,
  expireStudent,
  markReminder,
  addLesson,
  getLessons,
  updateLesson,
  getAllLessons,

  saveLessonChannelMessage,
  getChannelSetting,
  setChannelSetting,

  completeLesson,
  getCompletedLessons,
  isLessonCompleted,
  saveSectionExam,
  hasPassedSectionExam,
  startExam,
  getExamSession,
  updateExamSession,
  endExam,
  adminApproveExam,
  hasAdminExamApproval,
  addExamQuestion,
  getExamQuestions,
  deleteExamQuestion,
  getAllSectionExamResults,
  setStudentSectionAccess,
  getStudentSectionAccess,
   clearStudentSectionAccess,

  addReadingExamQuestion,
  getReadingExamQuestions,
  getReadingExamQuestion,
  deleteReadingExamQuestion,
  startReadingExam,
  getReadingExamSession,
  updateReadingExamSession,
  endReadingExam,
  saveReadingExamResult,
  hasPassedReadingExam,
  approveReadingExam,
  hasReadingExamApproval,
  getAllReadingExamResults
};
