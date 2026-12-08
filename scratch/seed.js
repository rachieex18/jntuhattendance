import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../.env') });

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL || 'postgresql://apple@localhost:5432/attendance';
const pool = new Pool({ connectionString });
const query = (text, params) => pool.query(text, params);

async function seedInitialTimetables() {
    try {
        console.log('Seeding initial subjects and timetables into local PostgreSQL...');

        // 1. Clear existing timetable entries and global subjects
        await query('DELETE FROM timetable_entries');
        await query('DELETE FROM subjects WHERE user_id IS NULL');

        // 2. Define IIBMP Global Subjects
        const iibmpSubjects = [
            { name: 'Data Base Management Systems (DBMS)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Object Oriented Programming through Java (OOPJ)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Innovation and Entrepreneurship (I&E)', type: 'theory', hours: 1.0, credits: 3 },
            { name: 'Discrete Mathematics (DM)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Computer Organization and Architecture (COA)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Software Engineering (SE)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'German Language', type: 'theory', hours: 2.0, credits: 3 },
            { name: 'DBMS Lab', type: 'lab', hours: 2.0, credits: 1.5 },
            { name: 'GERMAN Lab', type: 'lab', hours: 2.0, credits: 1.5 },
            { name: 'SE Lab', type: 'lab', hours: 2.0, credits: 1.5 },
            { name: 'OOPJ Lab', type: 'lab', hours: 2.0, credits: 1.5 }
        ];

        for (const sub of iibmpSubjects) {
            await query(
                `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                 VALUES (NULL, $1, $2, $3, $4, 'IIBMP')`,
                [sub.name, sub.credits, sub.hours, sub.type]
            );
        }
        console.log('✔ IIBMP global subjects seeded.');

        // 3. Define IDDMP Global Subjects
        const iddmpSubjects = [
            { name: 'Discrete Mathematics (DM)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Computer Organization and Architecture (COA)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Object Oriented Programming through Java (OOPJ)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Software Engineering (SE)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Data Base Management Systems (DBMS)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'Innovation and Entrepreneurship (I&E)', type: 'theory', hours: 1.0, credits: 3 },
            { name: 'Environmental Science (ES)', type: 'theory', hours: 1.5, credits: 3 },
            { name: 'DBMS Lab', type: 'lab', hours: 2.0, credits: 1.5 },
            { name: 'Skill Development Lab (SD Lab)', type: 'lab', hours: 2.0, credits: 1.5 },
            { name: 'Software Engineering Lab (SE Lab)', type: 'lab', hours: 2.0, credits: 1.5 },
            { name: 'OOPJ Lab', type: 'lab', hours: 2.0, credits: 1.5 }
        ];

        for (const sub of iddmpSubjects) {
            await query(
                `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                 VALUES (NULL, $1, $2, $3, $4, 'IDDMP')`,
                [sub.name, sub.credits, sub.hours, sub.type]
            );
        }
        console.log('✔ IDDMP global subjects seeded.');

        // 4. Seed IIBMP Timetable entries
        const iibmpTimetable = [
            // MONDAY
            { day: 'MONDAY', sub: 'DBMS Lab', start: '10:00 AM', end: '12:00 PM', duration: 2.0, isLab: true, room: 'LH-1' },
            { day: 'MONDAY', sub: 'DBMS', start: '2:00 PM', end: '3:30 PM', duration: 1.5, isLab: false, room: 'LH-1' },
            { day: 'MONDAY', sub: 'OOPJ', start: '3:30 PM', end: '5:00 PM', duration: 1.5, isLab: false, room: 'LH-1' },
            // TUESDAY
            { day: 'TUESDAY', sub: 'GERMAN Lab', start: '10:00 AM', end: '12:00 PM', duration: 2.0, isLab: true, room: 'GERMAN LAB' },
            { day: 'TUESDAY', sub: 'I&E', start: '2:00 PM', end: '3:00 PM', duration: 1.0, isLab: false, room: 'LH-1' },
            { day: 'TUESDAY', sub: 'DM', start: '3:30 PM', end: '5:00 PM', duration: 1.5, isLab: false, room: 'LH-1' },
            // WEDNESDAY
            { day: 'WEDNESDAY', sub: 'COA', start: '10:00 AM', end: '11:30 AM', duration: 1.5, isLab: false, room: 'LH-1' },
            { day: 'WEDNESDAY', sub: 'I&E', start: '11:30 AM', end: '12:30 PM', duration: 1.0, isLab: false, room: 'LH-1' },
            { day: 'WEDNESDAY', sub: 'SE Lab', start: '2:00 PM', end: '4:00 PM', duration: 2.0, isLab: true, room: 'LH-1' },
            { day: 'WEDNESDAY', sub: 'SE', start: '4:00 PM', end: '5:30 PM', duration: 1.5, isLab: false, room: 'LH-1' },
            // THURSDAY
            { day: 'THURSDAY', sub: 'DBMS', start: '10:00 AM', end: '11:30 AM', duration: 1.5, isLab: false, room: 'LH-1' },
            { day: 'THURSDAY', sub: 'OOPJ', start: '11:30 AM', end: '1:00 PM', duration: 1.5, isLab: false, room: 'LH-1' },
            { day: 'THURSDAY', sub: 'SE', start: '2:00 PM', end: '3:30 PM', duration: 1.5, isLab: false, room: 'LH-1' },
            { day: 'THURSDAY', sub: 'OOPJ Lab', start: '3:30 PM', end: '5:30 PM', duration: 2.0, isLab: true, room: 'LH-1' },
            // FRIDAY
            { day: 'FRIDAY', sub: 'DM', start: '10:00 AM', end: '11:30 AM', duration: 1.5, isLab: false, room: 'LH-1' },
            { day: 'FRIDAY', sub: 'COA', start: '11:30 AM', end: '1:00 PM', duration: 1.5, isLab: false, room: 'LH-1' },
            { day: 'FRIDAY', sub: 'German Language', start: '2:00 PM', end: '4:00 PM', duration: 2.0, isLab: false, room: 'LH-1' }
        ];

        for (const entry of iibmpTimetable) {
            await query(
                `INSERT INTO timetable_entries (section, subject_name, day, start_time, end_time, duration, is_lab, room)
                 VALUES ('IIBMP', $1, $2, $3, $4, $5, $6, $7)`,
                [entry.sub, entry.day, entry.start, entry.end, entry.duration, entry.isLab, entry.room]
            );
        }
        console.log('✔ IIBMP timetable seeded.');

        // 5. Seed IDDMP Timetable entries
        const iddmpTimetable = [
            // MONDAY
            { day: 'MONDAY', sub: 'DBMS Lab', start: '10:00 AM', end: '12:00 PM', duration: 2.0, isLab: true, room: 'LH-2' },
            { day: 'MONDAY', sub: 'DBMS', start: '2:00 PM', end: '3:30 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'MONDAY', sub: 'OOPJ', start: '3:30 PM', end: '5:00 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            // TUESDAY
            { day: 'TUESDAY', sub: 'Skill Development Lab (SD Lab)', start: '10:00 AM', end: '12:00 PM', duration: 2.0, isLab: true, room: 'LH-2' },
            { day: 'TUESDAY', sub: 'I&E', start: '2:00 PM', end: '3:00 PM', duration: 1.0, isLab: false, room: 'LH-2' },
            { day: 'TUESDAY', sub: 'DM', start: '3:30 PM', end: '5:00 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            // WEDNESDAY
            { day: 'WEDNESDAY', sub: 'ES', start: '10:00 AM', end: '11:30 AM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'WEDNESDAY', sub: 'I&E', start: '11:30 AM', end: '12:30 PM', duration: 1.0, isLab: false, room: 'LH-2' },
            { day: 'WEDNESDAY', sub: 'Software Engineering Lab (SE Lab)', start: '2:00 PM', end: '4:00 PM', duration: 2.0, isLab: true, room: 'LH-2' },
            // THURSDAY
            { day: 'THURSDAY', sub: 'COA', start: '10:00 AM', end: '11:30 AM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'THURSDAY', sub: 'OOPJ', start: '11:30 AM', end: '1:00 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'THURSDAY', sub: 'SE', start: '2:00 PM', end: '3:30 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'THURSDAY', sub: 'OOPJ Lab', start: '3:30 PM', end: '5:30 PM', duration: 2.0, isLab: true, room: 'LH-2' },
            // FRIDAY
            { day: 'FRIDAY', sub: 'SE', start: '10:00 AM', end: '11:30 AM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'FRIDAY', sub: 'COA', start: '11:30 AM', end: '1:00 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'FRIDAY', sub: 'DM', start: '2:00 PM', end: '3:30 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            { day: 'FRIDAY', sub: 'DBMS', start: '3:30 PM', end: '5:00 PM', duration: 1.5, isLab: false, room: 'LH-2' },
            // SATURDAY
            { day: 'SATURDAY', sub: 'Environmental Science (ES)', start: '10:00 AM', end: '11:30 AM', duration: 1.5, isLab: false, room: 'LH-2' }
        ];

        for (const entry of iddmpTimetable) {
            await query(
                `INSERT INTO timetable_entries (section, subject_name, day, start_time, end_time, duration, is_lab, room)
                 VALUES ('IDDMP', $1, $2, $3, $4, $5, $6, $7)`,
                [entry.sub, entry.day, entry.start, entry.end, entry.duration, entry.isLab, entry.room]
            );
        }
        console.log('✔ IDDMP timetable seeded.');
        console.log('✔ Seeding complete!');
    } catch (err) {
        console.error('❌ Seeding failed:', err);
    } finally {
        await pool.end();
    }
}

seedInitialTimetables();
