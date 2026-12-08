import { query, generateOTP, sendOTPEmail, cors } from '../api/_lib.js';
import bcrypt from 'bcryptjs';

export default cors(async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { email, password, fullName, rollNumber, semester, branch } = req.body;

        if (!email || !password || !fullName || !rollNumber) {
            return res.status(400).json({ error: 'Required fields missing' });
        }

        // Check if user already exists
        const { rows: existingUsers } = await query(
            'SELECT * FROM users WHERE email = $1 OR roll_number = $2',
            [email, rollNumber]
        );

        if (existingUsers.length > 0) {
            return res.status(400).json({ error: 'User with this email or roll number already exists' });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Generate OTP
        const otp = generateOTP();

        // Store user data temporarily in pending_users table
        await query(
            `INSERT INTO pending_users (email, password, full_name, roll_number, semester, branch, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, NOW())
             ON CONFLICT (email) 
             DO UPDATE SET password = EXCLUDED.password, full_name = EXCLUDED.full_name, 
                           roll_number = EXCLUDED.roll_number, semester = EXCLUDED.semester, branch = EXCLUDED.branch`,
            [email, hashedPassword, fullName, rollNumber, parseInt(semester) || null, branch]
        );

        // Store OTP in verification_codes table
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        await query(
            `INSERT INTO verification_codes (email, code, expires_at, created_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (email)
             DO UPDATE SET code = EXCLUDED.code, expires_at = EXCLUDED.expires_at`,
            [email, otp, expiresAt]
        );

        // Send OTP email
        await sendOTPEmail(email, otp);

        res.status(200).json({
            message: 'OTP sent to your email. Please verify to complete signup.',
            email: email,
        });

    } catch (error) {
        console.error('Signup error:', error);
        res.status(500).json({ error: 'Signup failed', details: error.message });
    }
});
