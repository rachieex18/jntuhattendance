/**
 * seed-v2.js — Seeds II Semester 2026-27 subjects & timetable for IDDMP and IIBMP.
 * Run AFTER migration-v2.sql has been applied.
 *
 *   node scratch/seed-v2.js
 */
import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../.env') });

const { Pool } = pg;
const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://apple@localhost:5432/attendance',
    ssl: process.env.DATABASE_URL?.includes('supabase') ? { rejectUnauthorized: false } : false,
});
const q = (text, params) => pool.query(text, params);

async function seed() {
    try {
        // ── Resolve the active semester ──────────────────────────────────────
        const { rows: semRows } = await q(
            "SELECT id FROM semesters WHERE name = 'II Semester 2026-27' LIMIT 1"
        );
        if (semRows.length === 0) {
            throw new Error("'II Semester 2026-27' semester not found. Run migration-v2.sql first.");
        }
        const semesterId = semRows[0].id;
        console.log(`Using semester id=${semesterId}`);

        // ── Clear only the NEW semester's entries (archived data untouched) ──
        await q('DELETE FROM timetable_entries WHERE semester_id = $1', [semesterId]);
        await q('DELETE FROM subjects WHERE user_id IS NULL AND section = $1', ['IDDMP']);
        await q('DELETE FROM subjects WHERE user_id IS NULL AND section = $1', ['IIBMP']);

        // ════════════════════════════════════════════════════════════════════
        // IDDMP — Room GJ-411
        // ════════════════════════════════════════════════════════════════════
        const iddmpSubjects = [
            { name: 'Computer Networks (CN)',                     type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Business Economics & Financial Analysis (BEFA)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Machine Learning (ML)',                      type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Computer Oriented Statistical Methods (COSM)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Operating Systems (OS)',                     type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Computer Networks Lab (CN Lab)',             type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Machine Learning Lab (ML Lab)',              type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Operating Systems Lab (OS Lab)',             type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Skill Development Lab (SD Lab)',             type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Computational Mathematics Lab (CM Lab)',     type: 'lab',    hours: 2.0, credits: 1.5 },
        ];

        for (const sub of iddmpSubjects) {
            await q(
                `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                 VALUES (NULL, $1, $2, $3, $4, 'IDDMP')`,
                [sub.name, sub.credits, sub.hours, sub.type]
            );
        }
        console.log('IDDMP subjects seeded.');

        // IDDMP timetable
        // Legend: periods are 10:00-11:30, 11:30-1:00, [lunch 1-2], 2:00-3:30, 3:30-5:00
        const iddmpTimetable = [
            // MONDAY
            { day: 'MONDAY', sub: 'Computer Networks (CN)',                 start: '10:00 AM', end: '11:30 AM', dur: 1.5, lab: false, room: 'GJ-411',  faculty: 'Dr. S. Shiva Reddy' },
            { day: 'MONDAY', sub: 'Business Economics & Financial Analysis (BEFA)', start: '11:30 AM', end: '1:00 PM', dur: 1.5, lab: false, room: 'GJ-411', faculty: 'HSS Department' },
            { day: 'MONDAY', sub: 'Computer Networks Lab (CN Lab)',         start: '2:00 PM',  end: '4:00 PM',  dur: 2.0, lab: true,  room: 'GJ-411',  faculty: 'Dr. OBV Ramanaiah / Dr. S. Shiva Reddy' },
            // TUESDAY
            { day: 'TUESDAY', sub: 'Computer Networks (CN)',                start: '10:00 AM', end: '11:30 AM', dur: 1.5, lab: false, room: 'GJ-411',  faculty: 'Dr. S. Shiva Reddy' },
            { day: 'TUESDAY', sub: 'Business Economics & Financial Analysis (BEFA)', start: '11:30 AM', end: '1:00 PM', dur: 1.5, lab: false, room: 'GJ-411', faculty: 'HSS Department' },
            { day: 'TUESDAY', sub: 'Operating Systems (OS)',                start: '2:00 PM',  end: '3:30 PM',  dur: 1.5, lab: false, room: 'GJ-411',  faculty: 'Dr. D. Vasumati' },
            // WEDNESDAY
            { day: 'WEDNESDAY', sub: 'Machine Learning (ML)',               start: '10:00 AM', end: '11:30 AM', dur: 1.5, lab: false, room: 'GJ-411',  faculty: 'Dr. V. Kamakshi Prasad' },
            { day: 'WEDNESDAY', sub: 'Computer Oriented Statistical Methods (COSM)', start: '11:30 AM', end: '1:00 PM', dur: 1.5, lab: false, room: 'GJ-411', faculty: 'Maths Department' },
            { day: 'WEDNESDAY', sub: 'Skill Development Lab (SD Lab)',      start: '2:00 PM',  end: '4:00 PM',  dur: 2.0, lab: true,  room: 'GJ-411',  faculty: 'Dr. V. Kamakshi Prasad / Ms. A. Renuka' },
            // THURSDAY
            { day: 'THURSDAY', sub: 'Machine Learning (ML)',                start: '10:00 AM', end: '11:30 AM', dur: 1.5, lab: false, room: 'GJ-411',  faculty: 'Dr. V. Kamakshi Prasad' },
            { day: 'THURSDAY', sub: 'Computer Oriented Statistical Methods (COSM)', start: '11:30 AM', end: '1:00 PM', dur: 1.5, lab: false, room: 'GJ-411', faculty: 'Maths Department' },
            { day: 'THURSDAY', sub: 'Machine Learning Lab (ML Lab)',        start: '2:00 PM',  end: '4:00 PM',  dur: 2.0, lab: true,  room: 'GJ-406',  faculty: 'Dr. V. Kamakshi Prasad / Mr. N. Sampath Kumar' },
            // FRIDAY
            { day: 'FRIDAY', sub: 'Operating Systems Lab (OS Lab)',         start: '10:00 AM', end: '12:00 PM', dur: 2.0, lab: true,  room: 'GJ-411',  faculty: 'Dr. D. Vasumati / Mr. N. Sampath Kumar' },
            { day: 'FRIDAY', sub: 'Operating Systems (OS)',                 start: '2:00 PM',  end: '3:30 PM',  dur: 1.5, lab: false, room: 'GJ-411',  faculty: 'Dr. D. Vasumati' },
            // SATURDAY
            { day: 'SATURDAY', sub: 'Computational Mathematics Lab (CM Lab)', start: '10:00 AM', end: '12:00 PM', dur: 2.0, lab: true, room: 'GJ-411', faculty: 'Maths Department' },
        ];

        for (const e of iddmpTimetable) {
            await q(
                `INSERT INTO timetable_entries (section, subject_name, day, start_time, end_time, duration, is_lab, room, faculty, semester_id)
                 VALUES ('IDDMP', $1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                [e.sub, e.day, e.start, e.end, e.dur, e.lab, e.room, e.faculty, semesterId]
            );
        }
        console.log('IDDMP timetable seeded.');

        // ════════════════════════════════════════════════════════════════════
        // IIBMP — Room 212
        // ════════════════════════════════════════════════════════════════════
        const iibmpSubjects = [
            { name: 'Computer Oriented Statistical Methods (COSM)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Operating Systems (OS)',                       type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Computer Networks (CN)',                       type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Machine Learning (ML)',                        type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Project Leadership (Online)',                  type: 'theory', hours: 1.0, credits: 2 },
            { name: 'German Language A2',                          type: 'theory', hours: 1.0, credits: 2 },
            { name: 'Machine Learning Lab (ML Lab)',                type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Operating Systems Lab (OS Lab)',               type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Computer Networks Lab (CN Lab)',               type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Skill Development Lab (SD Lab)',               type: 'lab',    hours: 2.0, credits: 1.5 },
            { name: 'Computational Mathematics Lab (CM Lab)',       type: 'lab',    hours: 2.0, credits: 1.5 },
        ];

        for (const sub of iibmpSubjects) {
            await q(
                `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                 VALUES (NULL, $1, $2, $3, $4, 'IIBMP')`,
                [sub.name, sub.credits, sub.hours, sub.type]
            );
        }
        console.log('IIBMP subjects seeded.');

        // IIBMP timetable
        const iibmpTimetable = [
            // MONDAY
            { day: 'MONDAY', sub: 'Skill Development Lab (SD Lab)',   start: '10:00 AM', end: '12:00 PM', dur: 2.0, lab: true,  room: 'Room 212', faculty: 'Mr. N. Naveen Kumar / Ms. P. Anusha' },
            { day: 'MONDAY', sub: 'Operating Systems Lab (OS Lab)',   start: '2:00 PM',  end: '4:00 PM',  dur: 2.0, lab: true,  room: 'Room 212', faculty: 'Mr. N. Naveen Kumar / Mr. Bala Krishna' },
            // TUESDAY
            { day: 'TUESDAY', sub: 'Computer Oriented Statistical Methods (COSM)', start: '10:00 AM', end: '11:30 AM', dur: 1.5, lab: false, room: 'Room 212', faculty: 'Maths Department' },
            { day: 'TUESDAY', sub: 'Operating Systems (OS)',          start: '11:30 AM', end: '1:00 PM',  dur: 1.5, lab: false, room: 'Room 212', faculty: 'Mr. Naveen Kumar' },
            { day: 'TUESDAY', sub: 'Machine Learning (ML)',           start: '2:00 PM',  end: '3:30 PM',  dur: 1.5, lab: false, room: 'Room 212', faculty: 'Dr. B. Kranthi Kiran' },
            // WEDNESDAY
            { day: 'WEDNESDAY', sub: 'Computer Oriented Statistical Methods (COSM)', start: '10:00 AM', end: '11:30 AM', dur: 1.5, lab: false, room: 'Room 212', faculty: 'Maths Department' },
            { day: 'WEDNESDAY', sub: 'Computer Networks (CN)',        start: '11:30 AM', end: '1:00 PM',  dur: 1.5, lab: false, room: 'Room 212', faculty: 'Dr. OBV Ramanaiah' },
            { day: 'WEDNESDAY', sub: 'Machine Learning Lab (ML Lab)', start: '2:00 PM',  end: '4:00 PM',  dur: 2.0, lab: true,  room: 'Room 212', faculty: 'Dr. B. Kranthi Kiran / Mr. N. Sampath Kumar' },
            // THURSDAY
            { day: 'THURSDAY', sub: 'Computational Mathematics Lab (CM Lab)', start: '10:00 AM', end: '12:00 PM', dur: 2.0, lab: true, room: 'Room 212', faculty: 'Maths Department' },
            { day: 'THURSDAY', sub: 'Machine Learning (ML)',          start: '2:00 PM',  end: '3:30 PM',  dur: 1.5, lab: false, room: 'Room 212', faculty: 'Dr. B. Kranthi Kiran' },
            // FRIDAY
            { day: 'FRIDAY', sub: 'Computer Networks (CN)',           start: '10:00 AM', end: '11:30 AM', dur: 1.5, lab: false, room: 'Room 212', faculty: 'Dr. OBV Ramanaiah' },
            { day: 'FRIDAY', sub: 'Operating Systems (OS)',           start: '11:30 AM', end: '1:00 PM',  dur: 1.5, lab: false, room: 'Room 212', faculty: 'Mr. Naveen Kumar' },
            { day: 'FRIDAY', sub: 'Computer Networks Lab (CN Lab)',   start: '2:00 PM',  end: '4:00 PM',  dur: 2.0, lab: true,  room: 'Room 212', faculty: 'Dr. OBV Ramanaiah / Dr. S. Shiva Reddy' },
            // SATURDAY: no classes for IIBMP
        ];

        for (const e of iibmpTimetable) {
            await q(
                `INSERT INTO timetable_entries (section, subject_name, day, start_time, end_time, duration, is_lab, room, faculty, semester_id)
                 VALUES ('IIBMP', $1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                [e.sub, e.day, e.start, e.end, e.dur, e.lab, e.room, e.faculty, semesterId]
            );
        }
        console.log('IIBMP timetable seeded.');
        console.log('Seed complete for II Semester 2026-27.');
    } catch (err) {
        console.error('Seeding failed:', err.message);
        process.exit(1);
    } finally {
        await pool.end();
    }
}

seed();
