import { query, cors, auditLog } from '../api/_lib.js';

export default cors(async function handler(req, res) {
    try {
        // ── GET /api/semesters ───────────────────────────────────────────────
        if (req.method === 'GET') {
            const { rows } = await query(
                'SELECT * FROM semesters ORDER BY start_date DESC'
            );
            return res.status(200).json(rows);
        }

        // All write operations require admin
        const userId = req.body?.userId;
        if (!userId) return res.status(401).json({ error: 'Missing userId' });
        const numericUserId = parseInt(userId);

        const { rows: userRows } = await query(
            'SELECT is_admin FROM users WHERE id = $1', [numericUserId]
        );
        if (!userRows[0]?.is_admin) {
            return res.status(403).json({ error: 'Admin access required' });
        }

        // ── POST /api/semesters ──────────────────────────────────────────────
        if (req.method === 'POST') {
            const { action } = req.body;

            // ── action: create ───────────────────────────────────────────────
            if (action === 'create') {
                const { name, startDate, endDate, copyFromSemesterId } = req.body;

                if (!name || !startDate || !endDate) {
                    return res.status(400).json({ error: 'name, startDate and endDate are required' });
                }
                if (new Date(endDate) <= new Date(startDate)) {
                    return res.status(400).json({ error: 'endDate must be after startDate' });
                }

                // Check name uniqueness
                const { rows: existing } = await query(
                    'SELECT id FROM semesters WHERE LOWER(name) = LOWER($1)', [name]
                );
                if (existing.length > 0) {
                    return res.status(400).json({ error: 'A semester with this name already exists' });
                }

                // Insert new semester (not active yet)
                const { rows: newSem } = await query(
                    `INSERT INTO semesters (name, start_date, end_date, is_active)
                     VALUES ($1, $2, $3, FALSE) RETURNING *`,
                    [name, startDate, endDate]
                );
                const semesterId = newSem[0].id;

                // Copy timetable from previous semester if requested
                if (copyFromSemesterId) {
                    const { rows: entries } = await query(
                        'SELECT * FROM timetable_entries WHERE semester_id = $1',
                        [parseInt(copyFromSemesterId)]
                    );
                    for (const e of entries) {
                        await query(
                            `INSERT INTO timetable_entries
                             (section, subject_name, day, start_time, end_time, duration, is_lab, room, faculty, semester_id)
                             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
                            [e.section, e.subject_name, e.day, e.start_time, e.end_time,
                             e.duration, e.is_lab, e.room, e.faculty, semesterId]
                        );
                    }
                }

                await auditLog(numericUserId, 'semester.create', semesterId, 'semester', {
                    name, startDate, endDate, copiedFrom: copyFromSemesterId || null
                });

                return res.status(200).json(newSem[0]);
            }

            // ── action: activate ─────────────────────────────────────────────
            if (action === 'activate') {
                const { semesterId } = req.body;
                if (!semesterId) return res.status(400).json({ error: 'semesterId is required' });

                // Check the semester exists
                const { rows: semRows } = await query(
                    'SELECT * FROM semesters WHERE id = $1', [parseInt(semesterId)]
                );
                if (semRows.length === 0) {
                    return res.status(404).json({ error: 'Semester not found' });
                }

                // Deactivate current active semester
                await query('UPDATE semesters SET is_active = FALSE WHERE is_active = TRUE');

                // Activate the requested semester
                const { rows: activated } = await query(
                    'UPDATE semesters SET is_active = TRUE, updated_at = NOW() WHERE id = $1 RETURNING *',
                    [parseInt(semesterId)]
                );

                await auditLog(numericUserId, 'semester.activate', parseInt(semesterId), 'semester', {
                    name: semRows[0].name
                });

                return res.status(200).json(activated[0]);
            }

            // ── action: edit ─────────────────────────────────────────────────
            if (action === 'edit') {
                const { semesterId, name, startDate, endDate } = req.body;
                if (!semesterId) return res.status(400).json({ error: 'semesterId is required' });

                if (startDate && endDate && new Date(endDate) <= new Date(startDate)) {
                    return res.status(400).json({ error: 'endDate must be after startDate' });
                }

                const { rows: before } = await query('SELECT * FROM semesters WHERE id = $1', [parseInt(semesterId)]);
                if (before.length === 0) return res.status(404).json({ error: 'Semester not found' });

                const updated = {
                    name: name || before[0].name,
                    start_date: startDate || before[0].start_date,
                    end_date: endDate || before[0].end_date,
                };

                const { rows } = await query(
                    `UPDATE semesters SET name = $1, start_date = $2, end_date = $3, updated_at = NOW()
                     WHERE id = $4 RETURNING *`,
                    [updated.name, updated.start_date, updated.end_date, parseInt(semesterId)]
                );

                await auditLog(numericUserId, 'semester.edit', parseInt(semesterId), 'semester', {
                    before: before[0], after: rows[0]
                });

                return res.status(200).json(rows[0]);
            }

            return res.status(400).json({ error: 'Invalid action' });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('Semesters API Error:', error);
        return res.status(500).json({ error: 'Internal server error', details: error.message });
    }
});
