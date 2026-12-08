import { query, cors } from '../api/_lib.js';

export default cors(async function handler(req, res) {
    try {
        const userIdQuery = req.query.userId;
        const idQuery = req.query.id;

        if (req.method === 'GET') {
            if (!userIdQuery) return res.status(400).json({ error: 'Missing userId' });

            const numericUserId = parseInt(userIdQuery);

            // 1. Get user details
            const { rows: userRows } = await query('SELECT section, is_admin FROM users WHERE id = $1', [numericUserId]);
            const user = userRows[0];
            if (!user) return res.status(404).json({ error: 'User not found' });

            // If user is admin and requests global template subjects
            if (user.is_admin && req.query.global === 'true') {
                const targetSection = req.query.section || 'IIBMP';
                const { rows: globalSubjects } = await query(
                    'SELECT * FROM subjects WHERE user_id IS NULL AND section = $1 ORDER BY id ASC',
                    [targetSection]
                );
                return res.status(200).json(globalSubjects);
            }

            const section = user.section;
            if (!section) {
                // If section is not set yet, return empty list (needs onboarding)
                return res.status(200).json([]);
            }

            // 2. Fetch all global subjects for the user's section
            const { rows: globalSubjects } = await query(
                'SELECT * FROM subjects WHERE user_id IS NULL AND section = $1',
                [section]
            );

            // 3. Fetch user's active subjects for this section, joining with previous attendance
            const { rows: userSubjects } = await query(
                `SELECT s.*, 
                        COALESCE(p.conducted, 0) as previous_conducted, 
                        COALESCE(p.attended, 0) as previous_attended
                 FROM subjects s
                 LEFT JOIN previous_attendance p ON p.user_id = s.user_id AND p.subject_name = s.subject_name
                 WHERE s.user_id = $1 AND s.section = $2`,
                [numericUserId, section]
            );

            // 4. Sync global subjects to user subjects
            const userSubjectNames = new Set(userSubjects.map(s => s.subject_name));
            const globalSubjectNames = new Set(globalSubjects.map(s => s.subject_name));

            // Add missing global subjects to user
            for (const gSub of globalSubjects) {
                if (!userSubjectNames.has(gSub.subject_name)) {
                    const { rows: newSubRows } = await query(
                        `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                         VALUES ($1, $2, $3, $4, $5, $6)
                         RETURNING *`,
                        [numericUserId, gSub.subject_name, gSub.credits, gSub.hours_per_week, gSub.subject_type, section]
                    );
                    const newSub = newSubRows[0];
                    newSub.previous_conducted = 0;
                    newSub.previous_attended = 0;
                    userSubjects.push(newSub);
                } else {
                    // Update user subject info if credits/type/hours_per_week changed globally
                    const uSub = userSubjects.find(s => s.subject_name === gSub.subject_name);
                    if (uSub && (uSub.credits !== gSub.credits || uSub.hours_per_week !== gSub.hours_per_week || uSub.subject_type !== gSub.subject_type)) {
                        await query(
                            `UPDATE subjects SET credits = $1, hours_per_week = $2, subject_type = $3
                             WHERE id = $4`,
                            [gSub.credits, gSub.hours_per_week, gSub.subject_type, uSub.id]
                        );
                        uSub.credits = gSub.credits;
                        uSub.hours_per_week = gSub.hours_per_week;
                        uSub.subject_type = gSub.subject_type;
                    }
                }
            }

            // Delete subjects from user that were deleted globally
            const subjectsToDelete = userSubjects.filter(s => !globalSubjectNames.has(s.subject_name));
            for (const sToDelete of subjectsToDelete) {
                await query('DELETE FROM subjects WHERE id = $1', [sToDelete.id]);
            }

            // Filter out deleted subjects from the returned list
            const finalSubjects = userSubjects.filter(s => globalSubjectNames.has(s.subject_name));

            return res.status(200).json(finalSubjects);
        }

        if (req.method === 'POST') {
            const { userId, subjectName, credits, hoursPerWeek, subjectType, section, global: isGlobal } = req.body;

            if (!subjectName) {
                return res.status(400).json({ error: 'Subject name is required' });
            }

            const numericUserId = userId ? parseInt(userId) : null;
            const targetSection = section || 'IIBMP';

            // Verify admin permissions if modifying globally or if requester is admin
            if (isGlobal === true || !numericUserId) {
                if (numericUserId) {
                    const { rows: userRows } = await query('SELECT is_admin FROM users WHERE id = $1', [numericUserId]);
                    if (!userRows[0]?.is_admin) {
                        return res.status(403).json({ error: 'Unauthorized: Admin access required' });
                    }
                }

                // Check if already exists globally
                const { rows: existing } = await query(
                    'SELECT id FROM subjects WHERE user_id IS NULL AND subject_name = $1 AND section = $2',
                    [subjectName, targetSection]
                );

                if (existing.length > 0) {
                    const { rows: updated } = await query(
                        `UPDATE subjects SET credits = $1, hours_per_week = $2, subject_type = $3
                         WHERE id = $4 RETURNING *`,
                        [parseInt(credits) || 3, parseFloat(hoursPerWeek) || 0, subjectType, existing[0].id]
                    );
                    return res.status(200).json(updated[0]);
                } else {
                    const { rows: inserted } = await query(
                        `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                         VALUES (NULL, $1, $2, $3, $4, $5)
                         RETURNING *`,
                        [subjectName, parseInt(credits) || 3, parseFloat(hoursPerWeek) || 0, subjectType, targetSection]
                    );
                    return res.status(200).json(inserted[0]);
                }
            }

            // Normal user creating an individual custom subject (fallback)
            const { rows: inserted } = await query(
                `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (user_id, subject_name)
                 DO UPDATE SET credits = EXCLUDED.credits, hours_per_week = EXCLUDED.hours_per_week, subject_type = EXCLUDED.subject_type
                 RETURNING *`,
                [numericUserId, subjectName, parseInt(credits) || 3, parseFloat(hoursPerWeek) || 0, subjectType, targetSection]
            );

            return res.status(200).json(inserted[0]);
        }

        if (req.method === 'DELETE') {
            if (!idQuery) return res.status(400).json({ error: 'Missing subject id' });

            const { rows: deletedRows } = await query(
                'DELETE FROM subjects WHERE id = $1 RETURNING *',
                [parseInt(idQuery)]
            );

            if (deletedRows.length === 0) {
                return res.status(404).json({ error: 'Subject not found' });
            }

            return res.status(200).json({ message: 'Subject deleted successfully' });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('Subjects API Fatal Error:', error);
        return res.status(500).json({ error: 'Internal Server Error', details: error.message });
    }
});
