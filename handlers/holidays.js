import { query, cors, auditLog } from '../api/_lib.js';

// Helper: returns all dates in [start, end] as 'YYYY-MM-DD' strings
function dateRange(start, end) {
    const dates = [];
    const cur = new Date(start);
    const last = new Date(end);
    while (cur <= last) {
        dates.push(cur.toISOString().split('T')[0]);
        cur.setDate(cur.getDate() + 1);
    }
    return dates;
}

export default cors(async function handler(req, res) {
    try {
        const userId = req.query.userId || req.body?.userId;
        const numericUserId = userId ? parseInt(userId) : null;

        // ── GET /api/holidays ────────────────────────────────────────────────
        // Public (any logged-in user) — returns holidays for the active semester
        if (req.method === 'GET') {
            if (!userId) return res.status(400).json({ error: 'Missing userId' });

            // Optional: ?semesterId=X to fetch a specific semester's holidays
            const semIdParam = req.query.semesterId;
            let semesterId;
            if (semIdParam) {
                semesterId = parseInt(semIdParam);
            } else {
                const { rows } = await query('SELECT id FROM semesters WHERE is_active = TRUE LIMIT 1');
                if (rows.length === 0) return res.status(200).json([]);
                semesterId = rows[0].id;
            }

            const { rows: holidays } = await query(
                `SELECT h.*, u.full_name AS created_by_name
                 FROM holidays h
                 LEFT JOIN users u ON u.id = h.created_by
                 WHERE h.semester_id = $1
                 ORDER BY h.start_date ASC`,
                [semesterId]
            );
            return res.status(200).json(holidays);
        }

        // All writes require admin
        if (!numericUserId) return res.status(401).json({ error: 'Missing userId' });
        const { rows: userRows } = await query('SELECT is_admin FROM users WHERE id = $1', [numericUserId]);
        if (!userRows[0]?.is_admin) {
            return res.status(403).json({ error: 'Admin access required' });
        }

        if (req.method === 'POST') {
            const { action } = req.body;

            // ── action: create ───────────────────────────────────────────────
            if (action === 'create') {
                const { title, reason, startDate, endDate } = req.body;

                if (!title || !startDate) {
                    return res.status(400).json({ error: 'title and startDate are required' });
                }
                const effectiveEnd = endDate || startDate;
                if (new Date(effectiveEnd) < new Date(startDate)) {
                    return res.status(400).json({ error: 'endDate cannot be before startDate' });
                }

                // Get active semester
                const { rows: semRows } = await query('SELECT id FROM semesters WHERE is_active = TRUE LIMIT 1');
                if (semRows.length === 0) return res.status(400).json({ error: 'No active semester found' });
                const semesterId = semRows[0].id;

                // Check for duplicate (overlapping holiday already exists for these dates)
                const { rows: overlap } = await query(
                    `SELECT id, title, start_date, end_date FROM holidays
                     WHERE semester_id = $1
                       AND start_date <= $2 AND end_date >= $3`,
                    [semesterId, effectiveEnd, startDate]
                );
                if (overlap.length > 0) {
                    return res.status(400).json({
                        error: 'A holiday already covers some of these dates',
                        conflicts: overlap
                    });
                }

                // Check for existing attendance records on any of these dates
                const dates = dateRange(startDate, effectiveEnd);
                const { rows: attRows } = await query(
                    `SELECT a.date, COUNT(*) AS record_count
                     FROM attendance a
                     WHERE a.date = ANY($1::date[])
                     GROUP BY a.date
                     ORDER BY a.date`,
                    [dates]
                );

                if (attRows.length > 0) {
                    // Return conflict info — let the client decide (keep/delete/cancel)
                    return res.status(409).json({
                        conflict: true,
                        message: 'Attendance records exist on some of these dates.',
                        affectedDates: attRows,
                        // Include the data needed to proceed after user decision
                        pendingHoliday: { title, reason, startDate, endDate: effectiveEnd, semesterId }
                    });
                }

                // No conflicts — insert
                const { rows: newHol } = await query(
                    `INSERT INTO holidays (title, reason, start_date, end_date, semester_id, created_by)
                     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
                    [title, reason || null, startDate, effectiveEnd, semesterId, numericUserId]
                );

                await auditLog(numericUserId, 'holiday.create', newHol[0].id, 'holiday', {
                    title, startDate, endDate: effectiveEnd
                });

                return res.status(200).json(newHol[0]);
            }

            // ── action: createForce ──────────────────────────────────────────
            // Called after the user confirmed a conflict with 'keep' or 'delete'
            if (action === 'createForce') {
                const { title, reason, startDate, endDate, conflictResolution } = req.body;
                // conflictResolution: 'keep' | 'delete'

                if (!title || !startDate || !conflictResolution) {
                    return res.status(400).json({ error: 'title, startDate and conflictResolution are required' });
                }
                if (!['keep', 'delete'].includes(conflictResolution)) {
                    return res.status(400).json({ error: 'conflictResolution must be keep or delete' });
                }

                const effectiveEnd = endDate || startDate;

                const { rows: semRows } = await query('SELECT id FROM semesters WHERE is_active = TRUE LIMIT 1');
                if (semRows.length === 0) return res.status(400).json({ error: 'No active semester found' });
                const semesterId = semRows[0].id;

                const { rows: newHol } = await query(
                    `INSERT INTO holidays (title, reason, start_date, end_date, semester_id, created_by)
                     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
                    [title, reason || null, startDate, effectiveEnd, semesterId, numericUserId]
                );

                const details = { title, startDate, endDate: effectiveEnd, conflictResolution };

                if (conflictResolution === 'delete') {
                    const dates = dateRange(startDate, effectiveEnd);
                    const { rows: deleted } = await query(
                        `DELETE FROM attendance WHERE date = ANY($1::date[]) RETURNING id, date, user_id`,
                        [dates]
                    );
                    details.deletedRecords = deleted.length;
                    await auditLog(numericUserId, 'holiday.create_delete_records', newHol[0].id, 'holiday', details);
                } else {
                    // 'keep' — just flag in audit log
                    await auditLog(numericUserId, 'holiday.create_keep_records', newHol[0].id, 'holiday', details);
                }

                return res.status(200).json({ holiday: newHol[0], conflictResolution });
            }

            // ── action: edit ─────────────────────────────────────────────────
            if (action === 'edit') {
                const { holidayId, title, reason, startDate, endDate } = req.body;
                if (!holidayId) return res.status(400).json({ error: 'holidayId is required' });

                const { rows: before } = await query('SELECT * FROM holidays WHERE id = $1', [parseInt(holidayId)]);
                if (before.length === 0) return res.status(404).json({ error: 'Holiday not found' });

                const newStart = startDate || before[0].start_date;
                const newEnd = endDate || before[0].end_date;

                if (new Date(newEnd) < new Date(newStart)) {
                    return res.status(400).json({ error: 'endDate cannot be before startDate' });
                }

                // Check for duplicate (another holiday overlaps these dates, excluding self)
                const { rows: overlap } = await query(
                    `SELECT id, title FROM holidays
                     WHERE semester_id = $1 AND id != $2
                       AND start_date <= $3 AND end_date >= $4`,
                    [before[0].semester_id, parseInt(holidayId), newEnd, newStart]
                );
                if (overlap.length > 0) {
                    return res.status(400).json({
                        error: 'Another holiday already covers some of these dates',
                        conflicts: overlap
                    });
                }

                const { rows: updated } = await query(
                    `UPDATE holidays SET title = $1, reason = $2, start_date = $3, end_date = $4, updated_at = NOW()
                     WHERE id = $5 RETURNING *`,
                    [title || before[0].title, reason !== undefined ? reason : before[0].reason,
                     newStart, newEnd, parseInt(holidayId)]
                );

                await auditLog(numericUserId, 'holiday.edit', parseInt(holidayId), 'holiday', {
                    before: before[0], after: updated[0]
                });

                return res.status(200).json(updated[0]);
            }

            // ── action: delete ───────────────────────────────────────────────
            if (action === 'delete') {
                const { holidayId } = req.body;
                if (!holidayId) return res.status(400).json({ error: 'holidayId is required' });

                const { rows: existing } = await query('SELECT * FROM holidays WHERE id = $1', [parseInt(holidayId)]);
                if (existing.length === 0) return res.status(404).json({ error: 'Holiday not found' });

                await query('DELETE FROM holidays WHERE id = $1', [parseInt(holidayId)]);

                await auditLog(numericUserId, 'holiday.delete', parseInt(holidayId), 'holiday', {
                    title: existing[0].title,
                    startDate: existing[0].start_date,
                    endDate: existing[0].end_date
                });

                return res.status(200).json({ message: 'Holiday deleted' });
            }

            return res.status(400).json({ error: 'Invalid action' });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('Holidays API Error:', error);
        return res.status(500).json({ error: 'Internal server error', details: error.message });
    }
});
