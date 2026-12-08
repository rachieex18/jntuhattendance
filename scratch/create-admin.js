/**
 * create-admin.js — Creates an admin user directly in the local DB.
 * Usage:
 *   node scratch/create-admin.js
 *
 * Edit the USER object below before running.
 */
import pg from 'pg';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../.env') });

// ── Edit these before running ────────────────────────────────────────────────
const USER = {
    email:      'admin@jntu.ac.in',
    password:   'Admin@1234',
    fullName:   'Admin',
    rollNumber: 'ADMIN001',
    section:    'IDDMP',   // 'IDDMP' or 'IIBMP'
};
// ─────────────────────────────────────────────────────────────────────────────

const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://apple@localhost:5432/attendance',
});

async function run() {
    try {
        const hashed = await bcrypt.hash(USER.password, 10);

        const { rows } = await pool.query(
            `INSERT INTO users
               (email, password, full_name, roll_number, section, verified, is_admin, onboarding_completed)
             VALUES ($1, $2, $3, $4, $5, TRUE, TRUE, TRUE)
             ON CONFLICT (email)
             DO UPDATE SET is_admin = TRUE, verified = TRUE, onboarding_completed = TRUE
             RETURNING id, email, full_name, is_admin`,
            [USER.email, hashed, USER.fullName, USER.rollNumber, USER.section]
        );

        console.log('Admin user ready:', rows[0]);
        console.log(`\nLogin with:\n  Email:    ${USER.email}\n  Password: ${USER.password}`);
    } catch (err) {
        console.error('Failed:', err.message);
    } finally {
        await pool.end();
    }
}

run();
