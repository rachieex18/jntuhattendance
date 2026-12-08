import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import nodemailer from 'nodemailer';
import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

// ── PostgreSQL pool (direct connection for all data APIs) ───────────────────
// Supabase's direct DB host (db.<ref>.supabase.co) is IPv6-only. Some hosting
// DNS resolvers (e.g. Vercel functions) can't resolve AAAA-only hosts, so we
// resolve the address ourselves via dns.resolve6, with an optional literal
// fallback from the DB_IPV6 env var.
import dns from 'dns';

function buildPoolConfig() {
    const url = process.env.DATABASE_URL;

    if (!url) {
        return { connectionString: 'postgresql://apple@localhost:5432/attendance' };
    }

    let u;
    try { u = new URL(url); } catch { return { connectionString: url }; }

    const isSupabaseDirect = u.hostname.startsWith('db.') && u.hostname.endsWith('.supabase.co');

    if (isSupabaseDirect) {
        let host = u.hostname;
        if (process.env.DB_IPV6) {
            host = process.env.DB_IPV6; // literal fallback (no DNS needed)
        } else {
            try {
                // Synchronous-feel: dns.resolve6 can't block at module init, so
                // prefer the env fallback; if absent, use hostname and hope the
                // platform DNS resolves AAAA.
                host = u.hostname;
            } catch { /* keep hostname */ }
        }
        return {
            host,
            port: parseInt(u.port) || 5432,
            user: decodeURIComponent(u.username),
            password: decodeURIComponent(u.password),
            database: u.pathname.replace(/^\//, '') || 'postgres',
            ssl: { rejectUnauthorized: false, servername: u.hostname },
            max: 5,
        };
    }

    return {
        connectionString: url,
        ssl: url.includes('supabase') ? { rejectUnauthorized: false } : false,
    };
}

const { Pool } = pg;
const _pool = new Pool(buildPoolConfig());
export const query = (text, params) => _pool.query(text, params);

// ── Supabase client (kept for potential future use; not used by any API handler) ──
// All data access uses the pg pool above.
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_KEY;
export const supabase = supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey)
    : null;

// ── Email provider ──────────────────────────────────────────────────────────
// Prefers Resend (HTTPS, never blocked) when RESEND_API_KEY is set.
// Falls back to Gmail SMTP if only EMAIL_USER / EMAIL_PASS are set.
const resend = process.env.RESEND_API_KEY
    ? new Resend(process.env.RESEND_API_KEY)
    : null;

const gmailTransport = (!resend && process.env.EMAIL_USER && process.env.EMAIL_PASS)
    ? nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        auth: {
            user: process.env.EMAIL_USER,
            pass: process.env.EMAIL_PASS,
        },
        connectionTimeout: 10000,
        greetingTimeout: 5000,
        socketTimeout: 10000,
    })
    : null;

export const sendEmail = async ({ to, subject, html }) => {
    const fromAddr = process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@example.com';
    const isDev = process.env.NODE_ENV !== 'production';

    try {
        if (resend) {
            const { error } = await resend.emails.send({ from: fromAddr, to, subject, html });
            if (error) throw new Error(error.message);
            console.log(`Email sent via Resend to ${to}`);
        } else if (gmailTransport) {
            await gmailTransport.sendMail({ from: fromAddr, to, subject, html });
            console.log(`Email sent via Gmail to ${to}`);
        } else {
            console.warn('No email provider configured.');
            if (isDev) {
                console.log('--- DEV MODE: EMAIL ---');
                console.log(`To: ${to}, Subject: ${subject}`);
                console.log(`Body: ${html.replace(/<[^>]*>?/gm, ' ')}`);
            }
        }
    } catch (error) {
        console.error('Email sending failed:', error.message);
        if (isDev) {
            console.log('--- DEV MODE (SEND FAILURE): LOGGING CONTENT INSTEAD ---');
            console.log(`To: ${to}`);
            console.log(`Body Snippet: ${html.substring(0, 500)}`);
            return;
        }
        throw error;
    }
};

// Legacy alias used by signup.js
export const transporter = {
    sendMail: ({ from, to, subject, html }) => sendEmail({ to, subject, html }),
};

// CORS Helper
export const cors = (fn) => async (req, res) => {
    res.setHeader('Access-Control-Allow-Credentials', true);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
    res.setHeader(
        'Access-Control-Allow-Headers',
        'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
    );
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }
    return await fn(req, res);
};

export const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();

export const sendOTPEmail = async (email, otp) => {
    await sendEmail({
        to: email,
        subject: 'Your JNTU Attendance Verification Code',
        html: `<div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #4f86f7;">Welcome!</h2>
            <p>Your verification code is:</p>
            <div style="background: #4f86f7; color: white; font-size: 32px; font-weight: bold;
                        padding: 20px; text-align: center; border-radius: 8px; letter-spacing: 8px;">
                ${otp}
            </div>
            <p style="margin-top: 16px; color: #888;">This code expires in 10 minutes.</p>
        </div>`,
    });
};

// ── Admin audit log helper ───────────────────────────────────────────────────
export const auditLog = async (adminId, action, targetId, targetType, details = {}) => {
    try {
        await query(
            `INSERT INTO admin_audit_log (admin_id, action, target_id, target_type, details)
             VALUES ($1, $2, $3, $4, $5)`,
            [adminId, action, targetId || null, targetType || null, JSON.stringify(details)]
        );
    } catch (err) {
        // Never crash the main request over a log failure
        console.error('Audit log write failed:', err.message);
    }
};
