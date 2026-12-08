import { query, cors } from '../api/_lib.js';

export default cors(async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const { email, code } = req.body;
    if (!email || !code) return res.status(400).json({ error: 'Email and code are required' });

    try {
        const { rows } = await query(
            'SELECT * FROM verification_codes WHERE email = $1',
            [email]
        );
        const storedEntry = rows[0];

        if (!storedEntry) {
            return res.status(400).json({ error: 'Invalid or expired reset code' });
        }

        if (storedEntry.code !== `RESET:${code}`) {
            return res.status(400).json({ error: 'Invalid reset code' });
        }

        if (new Date() > new Date(storedEntry.expires_at)) {
            await query('DELETE FROM verification_codes WHERE email = $1', [email]);
            return res.status(400).json({ error: 'Reset code has expired. Please request a new one.' });
        }

        const resetToken = Buffer.from(JSON.stringify({ email, code })).toString('base64');

        return res.status(200).json({
            message: 'Code verified. You may now reset your password.',
            resetToken,
        });
    } catch (error) {
        console.error('Verify reset code error:', error);
        return res.status(500).json({ error: 'Failed to verify code' });
    }
});
