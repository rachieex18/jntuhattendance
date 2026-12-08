import { query, cors } from '../api/_lib.js';
import bcrypt from 'bcryptjs';

export default cors(async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const { resetToken, newPassword } = req.body;

    if (!resetToken || !newPassword) {
        return res.status(400).json({ error: 'Reset token and new password are required' });
    }
    if (newPassword.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    try {
        let email, code;
        try {
            const decoded = JSON.parse(Buffer.from(resetToken, 'base64').toString('utf8'));
            email = decoded.email;
            code = decoded.code;
        } catch {
            return res.status(400).json({ error: 'Invalid reset token' });
        }

        const { rows } = await query(
            'SELECT * FROM verification_codes WHERE email = $1',
            [email]
        );
        const storedEntry = rows[0];

        if (!storedEntry || storedEntry.code !== `RESET:${code}`) {
            return res.status(400).json({ error: 'Invalid or expired reset token. Please start over.' });
        }
        if (new Date() > new Date(storedEntry.expires_at)) {
            await query('DELETE FROM verification_codes WHERE email = $1', [email]);
            return res.status(400).json({ error: 'Reset token has expired. Please request a new one.' });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);

        const { rowCount } = await query(
            'UPDATE users SET password = $1 WHERE email = $2',
            [hashedPassword, email]
        );

        if (rowCount === 0) {
            return res.status(500).json({ error: 'Failed to update password — user not found.' });
        }

        await query('DELETE FROM verification_codes WHERE email = $1', [email]);

        return res.status(200).json({ message: 'Password reset successfully! You can now log in.' });
    } catch (error) {
        console.error('Reset password error:', error);
        return res.status(500).json({ error: 'Failed to reset password' });
    }
});
