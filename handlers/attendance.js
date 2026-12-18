import { query, cors } from '../api/_lib.js';

const VALID_STATUSES = ['present', 'absent', 'no_class', 'substitute'];

/**
 * Resolves the storage values (subject_id, hours_attended, total_hours,
 * substitute_subject_id) for a requested attendance status.
 *
 * Semantics:
 *   present     → attended = duration, conducted = duration
 *   absent      → attended = 0,          conducted = duration
 *   no_class    → attended = 0,          conducted = 0
 *   substitute  → record goes against the ACTUAL subject taught
 *                 (substituteSubjectId), attended = conducted = duration
 */
const resolveStatusValues = ({ status, subjectId, substituteSubjectId, hoursAttended, totalHours }) => {
    const requestedStatus = VALID_STATUSES.includes(status) ? status : 'present';

    // Duration of the class. Accept explicit hours/total overrides, else default 1.
    let duration;
    if (typeof hoursAttended === 'number' && hoursAttended > 0) duration = hoursAttended;
    else if (typeof totalHours === 'number' && totalHours > 0) duration = totalHours;
    else if (hoursAttended != null && !isNaN(parseFloat(hoursAttended)) && parseFloat(hoursAttended) > 0) duration = parseFloat(hoursAttended);
    else if (totalHours != null && !isNaN(parseFloat(totalHours)) && parseFloat(totalHours) > 0) duration = parseFloat(totalHours);
    else duration = 1;

    // For present/substitute the student may explicitly choose how many hours they attended.
    let attendedHours = duration;
    let conductedHours = duration;

    switch (requestedStatus) {
        case 'present':
        case 'substitute': {
            if (totalHours != null && !isNaN(parseFloat(totalHours)) && parseFloat(totalHours) > 0) {
                conductedHours = parseFloat(totalHours);
            }
            if (hoursAttended != null && !isNaN(parseFloat(hoursAttended)) && parseFloat(hoursAttended) >= 0) {
                attendedHours = Math.min(parseFloat(hoursAttended), conductedHours);
            }
            break;
        }
        case 'absent': {
            attendedHours = 0;
            conductedHours = duration;
            if (totalHours != null && !isNaN(parseFloat(totalHours)) && parseFloat(totalHours) > 0) {
                conductedHours = parseFloat(totalHours);
            }
            break;
        }
        case 'no_class': {
            attendedHours = 0;
            conductedHours = 0;
            break;
        }
    }

    let finalSubjectId = parseInt(subjectId);
    let finalSubstituteSubjectId = null;

    if (requestedStatus === 'substitute') {
        if (!substituteSubjectId) {
            return { error: 'substituteSubjectId is required when status is substitute' };
        }
        finalSubjectId = parseInt(substituteSubjectId);
        finalSubstituteSubjectId = parseInt(substituteSubjectId);
    }

    if (isNaN(finalSubjectId)) {
        return { error: 'A valid subjectId is required' };
    }

    return {
        status: requestedStatus,
        subjectId: finalSubjectId,
        substituteSubjectId: finalSubstituteSubjectId,
        hoursAttended: attendedHours,
        totalHours: conductedHours
    };
};

export default cors(async function handler(req, res) {
    try {
        const userId = req.query.userId || req.body?.userId;
        const numericUserId = userId ? parseInt(userId) : null;

        // ── GET /api/attendance ────────────────────────────────────────────────
        if (req.method === 'GET') {
            if (!numericUserId) return res.status(400).json({ error: 'Missing userId' });

            const { rows } = await query(
                `SELECT a.*, s.subject_name, sub.subject_name AS substitute_subject_name
                 FROM attendance a
                 LEFT JOIN subjects s ON s.id = a.subject_id
                 LEFT JOIN subjects sub ON sub.id = a.substitute_subject_id
                 WHERE a.user_id = $1
                 ORDER BY a.date DESC, a.id DESC`,
                [numericUserId]
            );
            return res.status(200).json(rows);
        }

        // ── POST /api/attendance (create or upsert) ───────────────────────────
        if (req.method === 'POST') {
            const { subjectId, date, status, hoursAttended, totalHours, isMidterm, notes, timetableEntryId, substituteSubjectId } = req.body;
            if (!numericUserId || !subjectId || !date) {
                return res.status(400).json({ error: 'userId, subjectId and date are required' });
            }
            if (status && !VALID_STATUSES.includes(status)) {
                return res.status(400).json({ error: `status must be one of: ${VALID_STATUSES.join(', ')}` });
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

            const resolved = resolveStatusValues({ status, subjectId, substituteSubjectId, hoursAttended, totalHours });
            if (resolved.error) return res.status(400).json({ error: resolved.error });

            const { rows } = await query(
                `INSERT INTO attendance
                 (user_id, subject_id, date, hours_attended, total_hours, is_midterm, notes, timetable_entry_id, status, substitute_subject_id)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 ON CONFLICT (subject_id, user_id, date)
                 DO UPDATE SET hours_attended = EXCLUDED.hours_attended,
                               total_hours = EXCLUDED.total_hours,
                               is_midterm = EXCLUDED.is_midterm,
                               notes = EXCLUDED.notes,
                               timetable_entry_id = EXCLUDED.timetable_entry_id,
                               status = EXCLUDED.status,
                               substitute_subject_id = EXCLUDED.substitute_subject_id
                 RETURNING *`,
                [
                    numericUserId,
                    resolved.subjectId,
                    date,
                    resolved.hoursAttended,
                    resolved.totalHours,
                    isMidterm || false,
                    notes || null,
                    timetableEntryId ? parseInt(timetableEntryId) : null,
                    resolved.status,
                    resolved.substituteSubjectId
                ]
            );

            return res.status(200).json(rows[0]);
        }

        // ── PATCH /api/attendance (correct an existing record) ─────────────────
        if (req.method === 'PATCH') {
            const { id, status, hoursAttended, totalHours, notes, subjectId, substituteSubjectId, date, timetableEntryId, isMidterm } = req.body;
            const recordId = id ?? req.query.id;
            if (!recordId) return res.status(400).json({ error: 'Record id is required' });
            if (status && !VALID_STATUSES.includes(status)) {
                return res.status(400).json({ error: `status must be one of: ${VALID_STATUSES.join(', ')}` });
            }

            const { rows: existingRows } = await query(
                'SELECT * FROM attendance WHERE id = $1', [parseInt(recordId)]
            );
            if (existingRows.length === 0) {
                return res.status(404).json({ error: 'Attendance record not found' });
            }
            const prev = existingRows[0];

            // Resolve against the previous record where the patch omits fields.
            const effSubjectId = subjectId ?? prev.subject_id;
            const effSubstitute = status === 'substitute'
                ? (substituteSubjectId ?? prev.substitute_subject_id ?? subjectId)
                : substituteSubjectId ?? null;
            const effStatus = status ?? prev.status;
            // When correcting from absent/no_class → present, use total_hours as the
            // attended-hours basis (the class duration), not the stored hours_attended=0.
            const statusChanged = status && status !== prev.status;
            const needsHoursReset = statusChanged && ['present', 'substitute'].includes(status) && ['absent', 'no_class'].includes(prev.status);
            const effHours = hoursAttended ?? (needsHoursReset ? prev.total_hours : prev.hours_attended);
            const effTotal = totalHours ?? prev.total_hours;

            // If changing the subject, the unique key (subject_id,user_id,date) must stay valid.
            const dupCheckSubject = effStatus === 'substitute' ? effSubstitute : effSubjectId;
            const { rows: dup } = await query(
                `SELECT id FROM attendance
                 WHERE user_id = $1 AND subject_id = $2 AND date = $3 AND id != $4`,
                [prev.user_id, parseInt(dupCheckSubject), date || prev.date, parseInt(recordId)]
            );
            if (dup.length > 0) {
                return res.status(409).json({ error: 'Another record already exists for this subject on that date' });
            }

            const resolved = resolveStatusValues({
                status: effStatus,
                subjectId: effSubjectId,
                substituteSubjectId: effStatus === 'substitute' ? effSubstitute : undefined,
                hoursAttended: effHours,
                totalHours: effTotal
            });
            if (resolved.error) return res.status(400).json({ error: resolved.error });

            const finalSubjectId = effStatus === 'substitute' ? resolved.subjectId : parseInt(effSubjectId);
            const finalSubstitute = effStatus === 'substitute' ? resolved.substituteSubjectId : null;

            const { rows } = await query(
                `UPDATE attendance
                 SET subject_id = $1,
                     date = $2,
                     hours_attended = $3,
                     total_hours = $4,
                     is_midterm = $5,
                     notes = $6,
                     timetable_entry_id = $7,
                     status = $8,
                     substitute_subject_id = $9
                 WHERE id = $10
                 RETURNING *`,
                [
                    finalSubjectId,
                    date || prev.date,
                    resolved.hoursAttended,
                    resolved.totalHours,
                    isMidterm !== undefined ? isMidterm : prev.is_midterm,
                    notes !== undefined ? notes : prev.notes,
                    timetableEntryId ? parseInt(timetableEntryId) : prev.timetable_entry_id,
                    resolved.status,
                    finalSubstitute,
                    parseInt(recordId)
                ]
            );

            return res.status(200).json(rows[0]);
        }

        // ── DELETE /api/attendance ─────────────────────────────────────────────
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
