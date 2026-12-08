import { query, cors } from '../api/_lib.js';

export default cors(async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { email, otp } = req.body;

        const { rows: codeRows } = await query(
            'SELECT * FROM verification_codes WHERE email = $1',
            [email]
        );
        const storedCode = codeRows[0];

        if (!storedCode) {
            return res.status(400).json({ error: 'Invalid or expired OTP' });
        }

        if (new Date() > new Date(storedCode.expires_at)) {
            await query('DELETE FROM verification_codes WHERE email = $1', [email]);
            return res.status(400).json({ error: 'OTP has expired' });
        }

        if (storedCode.code !== otp) {
            return res.status(400).json({ error: 'Invalid OTP' });
        }

        const { rows: pendingRows } = await query(
            'SELECT * FROM pending_users WHERE email = $1',
            [email]
        );
        const userData = pendingRows[0];

        if (!userData) {
            return res.status(400).json({ error: 'User data not found' });
        }

        // Create user in database
        const { rows: newUserRows } = await query(
            `INSERT INTO users (email, password, full_name, roll_number, semester, branch, verified, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, true, NOW())
             RETURNING *`,
            [userData.email, userData.password, userData.full_name, userData.roll_number, userData.semester, userData.branch]
        );
        const newUser = newUserRows[0];

        if (!newUser) {
            return res.status(500).json({ error: 'Failed to create user' });
        }

        // Clean up temporary storage
        await query('DELETE FROM pending_users WHERE email = $1', [email]);
        await query('DELETE FROM verification_codes WHERE email = $1', [email]);

        res.status(200).json({
            message: 'Email verified successfully! Account created.',
            user: {
                id: newUser.id,
                email: newUser.email,
                fullName: newUser.full_name,
                rollNumber: newUser.roll_number,
                semester: newUser.semester,
                branch: newUser.branch,
                section: newUser.section,
                onboardingCompleted: newUser.onboarding_completed,
                isAdmin: newUser.is_admin
            },
        });

    } catch (error) {
        console.error('Verification error:', error);
        res.status(500).json({ error: 'Verification failed', details: error.message });
    }
});
