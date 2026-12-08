import { query, cors } from '../api/_lib.js';

export default cors(async function handler(req, res) {
    try {
        const userId = req.query.userId || req.body?.userId;

        if (req.method === 'GET') {
            if (!userId) return res.status(400).json({ error: 'Missing userId' });

            const { rows } = await query(
                'SELECT * FROM attendance WHERE user_id = $1 ORDER BY date DESC',
                [parseInt(userId)]
            );
            return res.status(200).json(rows);
        }

        if (req.method === 'POST') {
            const { subjectId, date, hoursAttended, totalHours, isMidterm, notes, timetableEntryId } = req.body;
            if (!userId || !subjectId || !date) {
                return res.status(400).json({ error: 'Missing required fields' });
            }

            // ── Holiday check: block attendance marking on a holiday ─────────
            const { rows: holidayRows } = await query(
                `SELECT title FROM holidays
                 WHERE $1::date BETWEEN start_date AND end_date
                 LIMIT 1`,
                [date]
            );
            if (holidayRows.length > 0) {
                return res.status(400).json({
                    error: `Cannot mark attendance on a holiday: ${holidayRows[0].title}`,
                    isHoliday: true,
                    holidayTitle: holidayRows[0].title
                });
            }

            const { rows } = await query(
                `INSERT INTO attendance
                 (user_id, subject_id, date, hours_attended, total_hours, is_midterm, notes, timetable_entry_id)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (subject_id, user_id, date)
                 DO UPDATE SET hours_attended = EXCLUDED.hours_attended,
                               total_hours = EXCLUDED.total_hours,
                               is_midterm = EXCLUDED.is_midterm,
                               notes = EXCLUDED.notes,
                               timetable_entry_id = EXCLUDED.timetable_entry_id
                 RETURNING *`,
                [
                    parseInt(userId),
                    parseInt(subjectId),
                    date,
                    parseFloat(hoursAttended),
                    parseFloat(totalHours),
                    isMidterm || false,
                    notes || null,
                    timetableEntryId ? parseInt(timetableEntryId) : null
                ]
            );

            return res.status(200).json(rows[0]);
        }

        if (req.method === 'DELETE') {
            const { id } = req.query;
            if (!id) return res.status(400).json({ error: 'Missing record id' });

            const { rows } = await query(
                'DELETE FROM attendance WHERE id = $1 RETURNING *',
                [parseInt(id)]
            );

            if (rows.length === 0) {
                return res.status(404).json({ error: 'Attendance record not found' });
            }

            return res.status(200).json({ message: 'Attendance record deleted' });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('Attendance API Error:', error);
        return res.status(500).json({ error: 'Internal server error', details: error.message });
    }
});
