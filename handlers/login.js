import { query, cors } from '../api/_lib.js';
import bcrypt from 'bcryptjs';

export default cors(async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const { email, rollNumber, password } = req.body;
    const identifier = email || rollNumber;

    if (!identifier || !password) {
        return res.status(400).json({ error: 'Roll number/Email and password are required' });
    }

    try {
        const { rows } = await query(
            `SELECT * FROM users
             WHERE (email = $1 OR roll_number = $1) AND verified = TRUE`,
            [identifier]
        );
        const user = rows[0];

        if (!user) {
            return res.status(400).json({ error: 'Invalid credentials or unverified account' });
        }

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) {
            return res.status(400).json({ error: 'Invalid credentials' });
        }

        res.status(200).json({
            message: 'Login successful',
            user: {
                id: user.id,
                email: user.email,
                fullName: user.full_name,
                rollNumber: user.roll_number,
                semester: user.semester,
                branch: user.branch,
                section: user.section,
                onboardingCompleted: user.onboarding_completed,
                isAdmin: user.is_admin,
                allowFriendsView: user.allow_friends_view
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});
