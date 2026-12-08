import { query, cors } from '../api/_lib.js';

export default cors(async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { userId, action } = req.body;
        if (!userId) return res.status(400).json({ error: 'Missing userId' });

        const numericUserId = parseInt(userId);

        // Action 1: Select Section (Onboarding / Settings Change)
        if (action === 'selectSection') {
            const { section, confirm } = req.body;
            if (!section || (section !== 'IIBMP' && section !== 'IDDMP')) {
                return res.status(400).json({ error: 'Invalid section' });
            }

            // Get user's current section to see if it's changing
            const { rows: userRows } = await query('SELECT section, onboarding_completed FROM users WHERE id = $1', [numericUserId]);
            const user = userRows[0];
            if (!user) return res.status(404).json({ error: 'User not found' });

            const isChange = user.section && user.section !== section;

            if (isChange && !confirm) {
                return res.status(200).json({ 
                    warningRequired: true,
                    message: "Changing your section will change your subjects and timetable. Your previous attendance data for the old section will not be automatically transferred." 
                });
            }

            // If changing section, we do not delete old attendance/subjects to preserve history
            // But we will update the user's section
            const { rows: updatedUser } = await query(
                `UPDATE users 
                 SET section = $1, onboarding_completed = true 
                 WHERE id = $2 RETURNING *`,
                [section, numericUserId]
            );

            // Populate the new section's default template subjects for the student
            const { rows: globalSubjects } = await query(
                'SELECT * FROM subjects WHERE user_id IS NULL AND section = $1',
                [section]
            );

            // Fetch the user's existing subjects for this section to prevent duplicates
            const { rows: existingUserSubjects } = await query(
                'SELECT subject_name FROM subjects WHERE user_id = $1 AND section = $2',
                [numericUserId, section]
            );
            const existingNames = new Set(existingUserSubjects.map(s => s.subject_name));

            for (const gSub of globalSubjects) {
                if (!existingNames.has(gSub.subject_name)) {
                    await query(
                        `INSERT INTO subjects (user_id, subject_name, credits, hours_per_week, subject_type, section)
                         VALUES ($1, $2, $3, $4, $5, $6)`,
                        [numericUserId, gSub.subject_name, gSub.credits, gSub.hours_per_week, gSub.subject_type, section]
                    );
                }
            }

            return res.status(200).json({
                success: true,
                user: {
                    id: updatedUser[0].id,
                    email: updatedUser[0].email,
                    fullName: updatedUser[0].full_name,
                    rollNumber: updatedUser[0].roll_number,
                    semester: updatedUser[0].semester,
                    branch: updatedUser[0].branch,
                    section: updatedUser[0].section,
                    onboardingCompleted: updatedUser[0].onboarding_completed,
                    isAdmin: updatedUser[0].is_admin
                }
            });
        }

        // Action 2: Setup/Edit Previous Attendance
        if (action === 'setupPreviousAttendance') {
            const { records } = req.body; // Array of { subjectName, conducted, attended }
            if (!Array.isArray(records)) {
                return res.status(400).json({ error: 'records must be an array' });
            }

            // Validate all records
            for (const rec of records) {
                const cond = parseInt(rec.conducted);
                const att = parseInt(rec.attended);

                if (isNaN(cond) || isNaN(att) || cond < 0 || att < 0) {
                    return res.status(400).json({ error: 'Values cannot be negative and must be whole numbers.' });
                }
                if (att > cond) {
                    return res.status(400).json({ error: 'Attended cannot be greater than conducted.' });
                }
            }

            // Save records
            for (const rec of records) {
                await query(
                    `INSERT INTO previous_attendance (user_id, subject_name, conducted, attended)
                     VALUES ($1, $2, $3, $4)
                     ON CONFLICT (user_id, subject_name)
                     DO UPDATE SET conducted = EXCLUDED.conducted, attended = EXCLUDED.attended`,
                    [numericUserId, rec.subjectName, parseInt(rec.conducted), parseInt(rec.attended)]
                );
            }

            return res.status(200).json({ success: true, message: 'Previous attendance saved successfully' });
        }

        // Action 3: Update Privacy Settings
        if (action === 'updatePrivacy') {
            const { allowFriendsView } = req.body;
            if (typeof allowFriendsView !== 'boolean') {
                return res.status(400).json({ error: 'allowFriendsView must be a boolean' });
            }

            const { rows: updated } = await query(
                'UPDATE users SET allow_friends_view = $1 WHERE id = $2 RETURNING *',
                [allowFriendsView, numericUserId]
            );

            return res.status(200).json({
                success: true,
                allowFriendsView: updated[0].allow_friends_view
            });
        }

        return res.status(400).json({ error: 'Invalid action' });
    } catch (error) {
        console.error('Onboarding API Error:', error);
        return res.status(500).json({ error: 'Internal Server Error', details: error.message });
    }
});
