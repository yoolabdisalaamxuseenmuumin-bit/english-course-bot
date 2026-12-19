CREATE TABLE IF NOT EXISTS students (
  telegram_id BIGINT PRIMARY KEY,
  first_name TEXT,
  username TEXT,
  status TEXT NOT NULL DEFAULT 'expired',
  access_until BIGINT NOT NULL DEFAULT 0,
  access_type TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  telegram_id BIGINT NOT NULL,
  amount DOUBLE PRECISION NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at BIGINT NOT NULL,
  approved_at BIGINT
);

CREATE TABLE IF NOT EXISTS reminders (
  telegram_id BIGINT NOT NULL,
  reminder_type TEXT NOT NULL,
  sent_at BIGINT NOT NULL,
  PRIMARY KEY (telegram_id, reminder_type, sent_at)
);

CREATE TABLE IF NOT EXISTS lessons (
  id BIGSERIAL PRIMARY KEY,
  section TEXT NOT NULL,
  lesson_number INTEGER NOT NULL,
  video_file_id TEXT,
  lesson_type TEXT NOT NULL DEFAULT 'video',
  content_text TEXT DEFAULT '',
  title_en TEXT NOT NULL,
  title_so TEXT NOT NULL,
  description_en TEXT DEFAULT '',
  description_so TEXT DEFAULT '',
  vocabulary TEXT DEFAULT '[]',
  created_at BIGINT NOT NULL,
  UNIQUE (section, lesson_number)
);

CREATE TABLE IF NOT EXISTS student_progress (
  telegram_id BIGINT NOT NULL,
  lesson_id BIGINT NOT NULL,
  completed_at BIGINT NOT NULL,
  PRIMARY KEY (telegram_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS section_exams (
  telegram_id BIGINT NOT NULL,
  section TEXT NOT NULL,
  score DOUBLE PRECISION NOT NULL,
  passed SMALLINT NOT NULL CHECK (passed IN (0, 1)),
  completed_at BIGINT NOT NULL,
  PRIMARY KEY (telegram_id, section)
);

CREATE TABLE IF NOT EXISTS student_exam_sessions (
  telegram_id BIGINT PRIMARY KEY,
  section TEXT NOT NULL,
  question_index INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  started_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_exam_approvals (
  telegram_id BIGINT NOT NULL,
  section TEXT NOT NULL,
  admin_id BIGINT NOT NULL,
  approved_at BIGINT NOT NULL,
  PRIMARY KEY (telegram_id, section)
);

CREATE TABLE IF NOT EXISTS exam_questions (
  id BIGSERIAL PRIMARY KEY,
  section TEXT NOT NULL,
  question TEXT NOT NULL,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  option_c TEXT NOT NULL,
  option_d TEXT NOT NULL,
  correct_answer INTEGER NOT NULL CHECK (correct_answer BETWEEN 0 AND 3),
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS student_section_access (
  telegram_id BIGINT NOT NULL,
  section_id TEXT NOT NULL,
  is_open SMALLINT NOT NULL CHECK (is_open IN (0, 1)),
  updated_by BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (telegram_id, section_id)
);


ALTER TABLE lessons
ADD COLUMN IF NOT EXISTS channel_message_id BIGINT;

CREATE TABLE IF NOT EXISTS channel_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL
);


ALTER TABLE lessons ALTER COLUMN video_file_id DROP NOT NULL;
ALTER TABLE lessons ADD COLUMN IF NOT EXISTS lesson_type TEXT NOT NULL DEFAULT 'video';
ALTER TABLE lessons ADD COLUMN IF NOT EXISTS content_text TEXT DEFAULT '';

-- SECTION 10: READING COURSE - SEPARATE EXAM SYSTEM

CREATE TABLE IF NOT EXISTS reading_exam_questions (
  id BIGSERIAL PRIMARY KEY,
  lesson_id BIGINT NOT NULL,
  question TEXT NOT NULL,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  option_c TEXT NOT NULL,
  option_d TEXT NOT NULL,
  correct_answer INTEGER NOT NULL CHECK (correct_answer BETWEEN 0 AND 3),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reading_questions_lesson
ON reading_exam_questions (lesson_id);

CREATE TABLE IF NOT EXISTS reading_exam_sessions (
  telegram_id BIGINT PRIMARY KEY,
  checkpoint INTEGER NOT NULL,
  question_ids BIGINT[] NOT NULL,
  question_index INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  started_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS reading_exam_results (
  telegram_id BIGINT NOT NULL,
  checkpoint INTEGER NOT NULL,
  score INTEGER NOT NULL,
  passed SMALLINT NOT NULL CHECK (passed IN (0, 1)),
  completed_at BIGINT NOT NULL,
  PRIMARY KEY (telegram_id, checkpoint)
);

CREATE TABLE IF NOT EXISTS reading_exam_approvals (
  telegram_id BIGINT NOT NULL,
  checkpoint INTEGER NOT NULL,
  admin_id BIGINT NOT NULL,
  approved_at BIGINT NOT NULL,
  PRIMARY KEY (telegram_id, checkpoint)
);
