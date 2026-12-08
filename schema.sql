-- ============================================================
-- JNTU ATTENDANCE — CANONICAL SCHEMA (v2)
-- This is the authoritative schema. Run local-pg-schema.sql
-- first, then migration-v2.sql to bring up a fresh database.
-- ============================================================

-- Core user table
CREATE TABLE users (
    id                   SERIAL PRIMARY KEY,
    email                TEXT UNIQUE NOT NULL,
    password             TEXT NOT NULL,
    full_name            TEXT,
    roll_number          TEXT UNIQUE,
    semester             INTEGER,
    branch               TEXT,
    section              TEXT CHECK (section IN ('IIBMP', 'IDDMP')),
    verified             BOOLEAN DEFAULT FALSE,
    is_admin             BOOLEAN DEFAULT FALSE,
    onboarding_completed BOOLEAN DEFAULT FALSE,
    allow_friends_view   BOOLEAN DEFAULT TRUE,
    created_at           TIMESTAMPTZ DEFAULT NOW()
);

-- OTP + reset codes (shared table, distinguished by RESET: prefix)
CREATE TABLE verification_codes (
    email      TEXT PRIMARY KEY,
    code       TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Pre-verified signup staging
CREATE TABLE pending_users (
    email      TEXT PRIMARY KEY,
    password   TEXT NOT NULL,
    full_name  TEXT NOT NULL,
    roll_number TEXT NOT NULL,
    semester   INTEGER,
    branch     TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Password reset tokens
CREATE TABLE reset_tokens (
    token      TEXT PRIMARY KEY,
    email      TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    verified   BOOLEAN DEFAULT FALSE
);

-- Semesters
CREATE TABLE semesters (
    id         SERIAL PRIMARY KEY,
    name       TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date   DATE NOT NULL,
    is_active  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT chk_semester_dates CHECK (end_date > start_date)
);
CREATE UNIQUE INDEX idx_one_active_semester ON semesters (is_active) WHERE is_active = TRUE;

-- Global + per-user subjects (user_id IS NULL = global template for a section)
CREATE TABLE subjects (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER REFERENCES users(id) ON DELETE CASCADE,
    subject_name   TEXT NOT NULL,
    credits        DECIMAL DEFAULT 3,
    hours_per_week DECIMAL DEFAULT 4,
    subject_type   TEXT CHECK (subject_type IN ('theory', 'lab')),
    section        TEXT CHECK (section IN ('IIBMP', 'IDDMP')),
    created_at     TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, subject_name)
);

-- Timetable entries (one row per period per day, linked to a semester)
CREATE TABLE timetable_entries (
    id           SERIAL PRIMARY KEY,
    section      TEXT CHECK (section IN ('IIBMP', 'IDDMP')) NOT NULL,
    subject_name TEXT NOT NULL,
    day          TEXT NOT NULL CHECK (day IN ('MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY')),
    start_time   TEXT NOT NULL,
    end_time     TEXT NOT NULL,
    duration     DECIMAL NOT NULL,
    is_lab       BOOLEAN DEFAULT FALSE,
    room         TEXT,
    faculty      TEXT,
    semester_id  INTEGER NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- One-day overrides (cancellation or swap)
CREATE TABLE timetable_overrides (
    id                   SERIAL PRIMARY KEY,
    timetable_entry_id   INTEGER REFERENCES timetable_entries(id) ON DELETE CASCADE,
    override_date        DATE NOT NULL,
    override_type        TEXT NOT NULL CHECK (override_type IN ('cancelled', 'swapped')),
    replacement_subject  TEXT,
    replacement_faculty  TEXT,
    replacement_room     TEXT,
    reason               TEXT,
    created_by           INTEGER REFERENCES users(id),
    created_at           TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(timetable_entry_id, override_date)
);

-- Holidays (linked to a semester)
CREATE TABLE holidays (
    id          SERIAL PRIMARY KEY,
    title       TEXT NOT NULL,
    reason      TEXT,
    start_date  DATE NOT NULL,
    end_date    DATE NOT NULL,
    semester_id INTEGER REFERENCES semesters(id) ON DELETE CASCADE,
    created_by  INTEGER REFERENCES users(id),
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT chk_holiday_dates CHECK (end_date >= start_date)
);

-- Attendance records
CREATE TABLE attendance (
    id                 SERIAL PRIMARY KEY,
    subject_id         INTEGER REFERENCES subjects(id) ON DELETE CASCADE,
    user_id            INTEGER REFERENCES users(id) ON DELETE CASCADE,
    timetable_entry_id INTEGER REFERENCES timetable_entries(id) ON DELETE SET NULL,
    date               DATE NOT NULL,
    hours_attended     DECIMAL NOT NULL,
    total_hours        DECIMAL NOT NULL,
    is_midterm         BOOLEAN DEFAULT FALSE,
    notes              TEXT,
    created_at         TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(subject_id, user_id, date)
);

-- Previous-semester attendance carry-forward
CREATE TABLE previous_attendance (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER REFERENCES users(id) ON DELETE CASCADE,
    subject_name TEXT NOT NULL,
    conducted    INTEGER DEFAULT 0,
    attended     INTEGER DEFAULT 0,
    created_at   TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, subject_name)
);

-- Friend connections
CREATE TABLE friendships (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
    friend_id  INTEGER REFERENCES users(id) ON DELETE CASCADE,
    status     TEXT CHECK (status IN ('pending', 'accepted', 'rejected', 'blocked')) DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, friend_id)
);

-- Admin audit log
CREATE TABLE admin_audit_log (
    id          SERIAL PRIMARY KEY,
    admin_id    INTEGER REFERENCES users(id),
    action      TEXT NOT NULL,
    target_id   INTEGER,
    target_type TEXT,
    details     JSONB DEFAULT '{}',
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_users_email           ON users(email);
CREATE INDEX idx_users_roll_number     ON users(roll_number);
CREATE INDEX idx_subjects_user_id      ON subjects(user_id);
CREATE INDEX idx_attendance_user_id    ON attendance(user_id);
CREATE INDEX idx_attendance_subject_id ON attendance(subject_id);
CREATE INDEX idx_attendance_date       ON attendance(date);
CREATE INDEX idx_friendships_user_id   ON friendships(user_id);
CREATE INDEX idx_friendships_friend_id ON friendships(friend_id);
CREATE INDEX idx_holidays_dates        ON holidays(start_date, end_date);
CREATE INDEX idx_holidays_semester     ON holidays(semester_id);
CREATE INDEX idx_overrides_date        ON timetable_overrides(override_date);
CREATE INDEX idx_audit_log_created     ON admin_audit_log(created_at DESC);
