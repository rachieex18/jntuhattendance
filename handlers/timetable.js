import { query, cors, auditLog } from '../api/_lib.js';

const DAY_ORDER = `CASE day
  WHEN 'MONDAY'    THEN 1
  WHEN 'TUESDAY'   THEN 2
  WHEN 'WEDNESDAY' THEN 3
  WHEN 'THURSDAY'  THEN 4
  WHEN 'FRIDAY'    THEN 5
  WHEN 'SATURDAY'  THEN 6
  WHEN 'SUNDAY'    THEN 7
  END`;

export default cors(async function handler(req, res) {
    try {
        const userId = req.query.userId || req.body?.userId;
        const numericUserId = userId ? parseInt(userId) : null;

        // ── GET /api/timetable ───────────────────────────────────────────────
        if (req.method === 'GET') {
            if (!numericUserId) return res.status(400).json({ error: 'Missing userId' });

            const { rows: userRows } = await query(
                'SELECT section, is_admin FROM users WHERE id = $1', [numericUserId]
            );
            const user = userRows[0];
            if (!user) return res.status(404).json({ error: 'User not found' });

            // Which section to fetch (admin can request any; students use their own)
            const targetSection = (user.is_admin && req.query.section)
                ? req.query.section
                : user.section;

            if (!targetSection) return res.status(200).json([]);

            // Which semester — default to active
            let semesterId;
            if (req.query.semesterId) {
                semesterId = parseInt(req.query.semesterId);
            } else {
                const { rows: semRows } = await query(
                    'SELECT id FROM semesters WHERE is_active = TRUE LIMIT 1'
                );
                if (semRows.length === 0) return res.status(200).json([]);
                semesterId = semRows[0].id;
            }

            // ── Version-only endpoint (used for client-side timetable caching) ──
            // Returns a cheap fingerprint: entry count + last entry update +
            // override count + last override update. Clients refetch only when it changes.
            if (req.query.versionOnly || req.query.cacheVersion) {
                const { rows: versionRows } = await query(
                    `SELECT
                        (SELECT COUNT(*) FROM timetable_entries WHERE section = $1 AND semester_id = $2) AS entry_count,
                        (SELECT COALESCE(MAX(created_at)::text, 'none') FROM timetable_entries WHERE section = $1 AND semester_id = $2) AS entry_updated,
                        (SELECT COUNT(*) FROM timetable_overrides o
                           JOIN timetable_entries e ON e.id = o.timetable_entry_id
                          WHERE e.section = $1 AND e.semester_id = $2) AS override_count,
                        (SELECT COALESCE(MAX(o.created_at)::text, 'none') FROM timetable_overrides o
                           JOIN timetable_entries e ON e.id = o.timetable_entry_id
                          WHERE e.section = $1 AND e.semester_id = $2) AS override_updated`,
                    [targetSection, semesterId]
                );
                const v = versionRows[0];
                return res.status(200).json({
                    version: `${v.entry_count}:${v.entry_updated}:${v.override_count}:${v.override_updated}`
                });
            }

            const { rows: timetable } = await query(
                `SELECT * FROM timetable_entries
                 WHERE section = $1 AND semester_id = $2
                 ORDER BY ${DAY_ORDER} ASC, start_time ASC`,
                [targetSection, semesterId]
            );

            // If a specific date is requested, apply overrides for that date
            const overrideDate = req.query.date; // YYYY-MM-DD
            if (overrideDate) {
                const { rows: overrides } = await query(
                    `SELECT * FROM timetable_overrides WHERE override_date = $1`,
                    [overrideDate]
                );
                const overrideMap = new Map(overrides.map(o => [o.timetable_entry_id, o]));

                return res.status(200).json(
                    timetable
                        .filter(e => {
                            const ov = overrideMap.get(e.id);
                            return !ov || ov.override_type !== 'cancelled';
                        })
                        .map(e => {
                            const ov = overrideMap.get(e.id);
                            if (ov && ov.override_type === 'swapped') {
                                return {
                                    ...e,
                                    subject_name: ov.replacement_subject || e.subject_name,
                                    faculty: ov.replacement_faculty || e.faculty,
                                    room: ov.replacement_room || e.room,
                                    _override: ov
                                };
                            }
                            return e;
                        })
                );
            }

            return res.status(200).json(timetable);
        }

        // ── POST /api/timetable ──────────────────────────────────────────────
        if (req.method === 'POST') {
            if (!numericUserId) return res.status(401).json({ error: 'Missing userId' });

            // Admin check for all write operations
            const { rows: userRows } = await query(
                'SELECT is_admin FROM users WHERE id = $1', [numericUserId]
            );
            if (!userRows[0]?.is_admin) {
                return res.status(403).json({ error: 'Admin access required' });
            }

            const { action } = req.body;

            // ── add ──────────────────────────────────────────────────────────
            if (action === 'add') {
                const { section, subjectName, day, startTime, endTime, duration, isLab, room, faculty, semesterId } = req.body;

                if (!section || !subjectName || !day || !startTime || !endTime || !duration || !semesterId) {
                    return res.status(400).json({ error: 'section, subjectName, day, startTime, endTime, duration and semesterId are required' });
                }

                // Enforce: can only write to the active semester
                const { rows: semCheck } = await query('SELECT is_active FROM semesters WHERE id = $1', [parseInt(semesterId)]);
                if (!semCheck[0]?.is_active) {
                    return res.status(403).json({ error: 'Cannot modify an archived semester. Activate it first.' });
                }

                // Check for overlapping period within same section/day/semester
                const { rows: overlap } = await query(
                    `SELECT id FROM timetable_entries
                     WHERE section = $1 AND day = $2 AND semester_id = $3
                       AND NOT (end_time <= $4 OR start_time >= $5)`,
                    [section, day.toUpperCase(), parseInt(semesterId), startTime, endTime]
                );
                if (overlap.length > 0) {
                    return res.status(400).json({ error: 'This time slot overlaps with an existing entry' });
                }

                const { rows } = await query(
                    `INSERT INTO timetable_entries
                     (section, subject_name, day, start_time, end_time, duration, is_lab, room, faculty, semester_id)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
                    [section, subjectName, day.toUpperCase(), startTime, endTime,
                     parseFloat(duration), isLab || false, room || null, faculty || null, parseInt(semesterId)]
                );

                await auditLog(numericUserId, 'timetable.add', rows[0].id, 'timetable_entry', rows[0]);
                return res.status(200).json(rows[0]);
            }

            // ── edit ─────────────────────────────────────────────────────────
            if (action === 'edit') {
                const { entryId, section, subjectName, day, startTime, endTime, duration, isLab, room, faculty } = req.body;
                if (!entryId) return res.status(400).json({ error: 'entryId is required' });

                const { rows: before } = await query(
                    'SELECT te.*, s.is_active FROM timetable_entries te JOIN semesters s ON s.id = te.semester_id WHERE te.id = $1',
                    [parseInt(entryId)]
                );
                if (before.length === 0) return res.status(404).json({ error: 'Entry not found' });
                const prev = before[0];

                // Enforce: can only edit in the active semester
                if (!prev.is_active) {
                    return res.status(403).json({ error: 'Cannot modify an archived semester.' });
                }

                const newSection = section || prev.section;
                const newDay = (day || prev.day).toUpperCase();
                const newStart = startTime || prev.start_time;
                const newEnd = endTime || prev.end_time;

                // Overlap check (excluding self)
                const { rows: overlap } = await query(
                    `SELECT id FROM timetable_entries
                     WHERE section = $1 AND day = $2 AND semester_id = $3 AND id != $4
                       AND NOT (end_time <= $5 OR start_time >= $6)`,
                    [newSection, newDay, prev.semester_id, parseInt(entryId), newStart, newEnd]
                );
                if (overlap.length > 0) {
                    return res.status(400).json({ error: 'This time slot overlaps with an existing entry' });
                }

                const { rows } = await query(
                    `UPDATE timetable_entries
                     SET section=$1, subject_name=$2, day=$3, start_time=$4, end_time=$5,
                         duration=$6, is_lab=$7, room=$8, faculty=$9
                     WHERE id=$10 RETURNING *`,
                    [newSection, subjectName || prev.subject_name, newDay, newStart, newEnd,
                     parseFloat(duration) || prev.duration, isLab !== undefined ? isLab : prev.is_lab,
                     room !== undefined ? room : prev.room, faculty !== undefined ? faculty : prev.faculty,
                     parseInt(entryId)]
                );

                await auditLog(numericUserId, 'timetable.edit', parseInt(entryId), 'timetable_entry', {
                    before: prev, after: rows[0]
                });
                return res.status(200).json(rows[0]);
            }

            // ── delete ───────────────────────────────────────────────────────
            if (action === 'delete') {
                const { entryId } = req.body;
                if (!entryId) return res.status(400).json({ error: 'entryId is required' });

                const { rows: existing } = await query(
                    'SELECT te.*, s.is_active FROM timetable_entries te JOIN semesters s ON s.id = te.semester_id WHERE te.id = $1',
                    [parseInt(entryId)]
                );
                if (existing.length === 0) return res.status(404).json({ error: 'Entry not found' });

                if (!existing[0].is_active) {
                    return res.status(403).json({ error: 'Cannot modify an archived semester.' });
                }

                await query('DELETE FROM timetable_entries WHERE id = $1', [parseInt(entryId)]);

                await auditLog(numericUserId, 'timetable.delete', parseInt(entryId), 'timetable_entry', existing[0]);
                return res.status(200).json({ message: 'Entry deleted' });
            }

            // ── addOverride: cancel or swap a class on a specific date ───────
            if (action === 'addOverride') {
                const { timetableEntryId, overrideDate, overrideType, replacementSubject,
                        replacementFaculty, replacementRoom, reason } = req.body;

                if (!timetableEntryId || !overrideDate || !overrideType) {
                    return res.status(400).json({ error: 'timetableEntryId, overrideDate and overrideType are required' });
                }
                if (!['cancelled', 'swapped'].includes(overrideType)) {
                    return res.status(400).json({ error: 'overrideType must be cancelled or swapped' });
                }

                const { rows } = await query(
                    `INSERT INTO timetable_overrides
                     (timetable_entry_id, override_date, override_type, replacement_subject,
                      replacement_faculty, replacement_room, reason, created_by)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                     ON CONFLICT (timetable_entry_id, override_date)
                     DO UPDATE SET override_type=$3, replacement_subject=$4, replacement_faculty=$5,
                                   replacement_room=$6, reason=$7, created_by=$8
                     RETURNING *`,
                    [parseInt(timetableEntryId), overrideDate, overrideType,
                     replacementSubject || null, replacementFaculty || null, replacementRoom || null,
                     reason || null, numericUserId]
                );

                await auditLog(numericUserId, `timetable.override.${overrideType}`, rows[0].id, 'timetable_override', rows[0]);
                return res.status(200).json(rows[0]);
            }

            // ── deleteOverride ───────────────────────────────────────────────
            if (action === 'deleteOverride') {
                const { overrideId } = req.body;
                if (!overrideId) return res.status(400).json({ error: 'overrideId is required' });

                const { rows: existing } = await query(
                    'SELECT * FROM timetable_overrides WHERE id = $1', [parseInt(overrideId)]
                );
                if (existing.length === 0) return res.status(404).json({ error: 'Override not found' });

                await query('DELETE FROM timetable_overrides WHERE id = $1', [parseInt(overrideId)]);

                await auditLog(numericUserId, 'timetable.override.delete', parseInt(overrideId), 'timetable_override', existing[0]);
                return res.status(200).json({ message: 'Override deleted' });
            }

            // ── seed: seed II Sem timetable from the Node script ─────────────
            if (action === 'seed') {
                // This is now done via scratch/seed-v2.js, not inline.
                // Keeping the route stub so existing admin UI doesn't 404.
                return res.status(200).json({
                    message: 'Please run: node scratch/seed-v2.js to seed II Semester timetable data.'
                });
            }

            return res.status(400).json({ error: 'Invalid action' });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('Timetable API Error:', error);
        return res.status(500).json({ error: 'Internal server error', details: error.message });
    }
});
