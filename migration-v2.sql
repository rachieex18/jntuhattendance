-- ============================================================
-- JNTU ATTENDANCE v2 MIGRATION
-- Run this once against your database (Supabase Postgres).
-- All changes are ADDITIVE — no existing data is dropped.
-- ============================================================

-- ① Semester entity
CREATE TABLE IF NOT EXISTS semesters (
    id          SERIAL PRIMARY KEY,
    name        TEXT NOT NULL,
    start_date  DATE NOT NULL,
    end_date    DATE NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT chk_semester_dates CHECK (end_date > start_date)
);

-- Only one active semester at a time
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_semester
    ON semesters (is_active)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_semesters_dates ON semesters(start_date, end_date);

-- ② Add semester_id + faculty to timetable_entries
ALTER TABLE timetable_entries
    ADD COLUMN IF NOT EXISTS semester_id INTEGER REFERENCES semesters(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS faculty TEXT;

-- ③ One-day timetable overrides (swap or cancellation for a specific date)
CREATE TABLE IF NOT EXISTS timetable_overrides (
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

CREATE INDEX IF NOT EXISTS idx_overrides_date ON timetable_overrides(override_date);

-- ④ Holidays table
CREATE TABLE IF NOT EXISTS holidays (
    id           SERIAL PRIMARY KEY,
    title        TEXT NOT NULL,
    reason       TEXT,
    start_date   DATE NOT NULL,
    end_date     DATE NOT NULL,   -- same as start_date for a single day
    semester_id  INTEGER REFERENCES semesters(id) ON DELETE CASCADE,
    created_by   INTEGER REFERENCES users(id),
    created_at   TIMESTAMPTZ DEFAULT NOW(),
    updated_at   TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT chk_holiday_dates CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_holidays_dates ON holidays(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_holidays_semester ON holidays(semester_id);

-- ⑤ Admin audit log
CREATE TABLE IF NOT EXISTS admin_audit_log (
    id          SERIAL PRIMARY KEY,
    admin_id    INTEGER REFERENCES users(id),
    action      TEXT NOT NULL,
    target_id   INTEGER,
    target_type TEXT,
    details     JSONB DEFAULT '{}',
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_admin ON admin_audit_log(admin_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON admin_audit_log(created_at DESC);

-- ⑥ Create the archived "previous semester" for all existing data
--    (old timetable entries + attendance records up to now)
INSERT INTO semesters (name, start_date, end_date, is_active)
SELECT 'I Semester 2026-27', '2026-07-01', '2026-12-06', FALSE
WHERE NOT EXISTS (SELECT 1 FROM semesters WHERE name = 'I Semester 2026-27');

-- ⑦ Create the new active semester
INSERT INTO semesters (name, start_date, end_date, is_active)
SELECT 'II Semester 2026-27', '2026-12-14', '2027-04-30', TRUE
WHERE NOT EXISTS (SELECT 1 FROM semesters WHERE name = 'II Semester 2026-27');

-- ⑧ Backfill existing timetable_entries into the ARCHIVED semester
UPDATE timetable_entries
SET semester_id = (SELECT id FROM semesters WHERE name = 'I Semester 2026-27')
WHERE semester_id IS NULL;

-- ⑨ Local Postgres: RLS policies are only needed on Supabase.
--    For local dev, the backend connects directly via pg pool so RLS is not enforced.
--    If deploying to Supabase, replace the ALTER TABLE + CREATE POLICY lines below
--    with equivalent Supabase RLS policies in the dashboard.
-- (no RLS setup required for local Postgres)

-- ============================================================
-- Done. Next step: run the new timetable seed script to
-- populate timetable_entries for 'II Semester 2026-27'.
-- ============================================================
