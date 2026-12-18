import React, { useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import {
    History as HistoryIcon, Loader2, Pencil, Trash2, X, CheckCircle2,
    XCircle, MinusCircle, ArrowLeftRight
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useAttendance } from '../../hooks/useAttendance';
import { toast } from 'sonner';
import type { Attendance, AttendanceStatus, TimetableEntry, Subject } from '../../types/database.types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

interface HistoryRecord extends Attendance {
    subject_name?: string | null;
    substitute_subject_name?: string | null;
}

interface EditDraft {
    id: string;
    status: AttendanceStatus;
    subjectId: string;
    substituteSubjectId: string;
    notes: string;
}

const STATUS_META: Record<string, { label: string; dot: string; chip: string; Icon: typeof CheckCircle2 }> = {
    present:     { label: 'Present',     dot: '🟢', chip: 'bg-success/20 text-success',   Icon: CheckCircle2 },
    absent:      { label: 'Absent',      dot: '🔴', chip: 'bg-danger/20 text-danger',     Icon: XCircle },
    no_class:    { label: 'No Class',    dot: '⚪', chip: 'bg-gray-700/40 text-gray-300', Icon: MinusCircle },
    substitute:  { label: 'Substitute',  dot: '🔵', chip: 'bg-primary/20 text-primary-light', Icon: ArrowLeftRight },
};

export const AttendanceHistory = () => {
    const { user } = useAuth();
    const { subjects = [], refresh } = useAttendance();

    const [records, setRecords] = useState<HistoryRecord[]>([]);
    const [timetableEntries, setTimetableEntries] = useState<TimetableEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [filterStatus, setFilterStatus] = useState<'all' | AttendanceStatus>('all');
    const [editing, setEditing] = useState<EditDraft | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!user) return;
        setLoading(true);
        Promise.all([
            fetch(`${API_BASE}/attendance?userId=${user.id}`).then(r => r.ok ? r.json() : []),
            fetch(`${API_BASE}/timetable?userId=${user.id}`).then(r => r.ok ? r.json() : [])
        ])
            .then(([attData, ttData]) => {
                setRecords(Array.isArray(attData) ? attData : []);
                setTimetableEntries(Array.isArray(ttData) ? ttData : []);
            })
            .catch(() => toast.error('Failed to load attendance history.'))
            .finally(() => setLoading(false));
    }, [user]);

    const subjectNameById = useMemo(() => {
        const map = new Map<string, string>();
        subjects.forEach(s => map.set(String(s.id), s.subject_name));
        return map;
    }, [subjects]);

    const ttSubjectById = useMemo(() => {
        const map = new Map<number, string>();
        timetableEntries.forEach(e => map.set(e.id, e.subject_name));
        return map;
    }, [timetableEntries]);

    const recordSubjectName = (r: HistoryRecord): string =>
        r.subject_name || subjectNameById.get(String(r.subject_id)) || `Subject #${r.subject_id}`;

    const scheduledNameFor = (r: HistoryRecord): string | null => {
        if (r.status !== 'substitute') return null;
        if (r.timetable_entry_id && ttSubjectById.has(r.timetable_entry_id)) {
            return ttSubjectById.get(r.timetable_entry_id)!;
        }
        return null;
    };

    const filtered = useMemo(() => {
        const list = filterStatus === 'all'
            ? records
            : records.filter(r => (r.status || 'present') === filterStatus);
        return list;
    }, [records, filterStatus]);

    // Group by date, descending
    const grouped = useMemo(() => {
        const groups = new Map<string, HistoryRecord[]>();
        [...filtered]
            .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id)))
            .forEach(r => {
                if (!groups.has(r.date)) groups.set(r.date, []);
                groups.get(r.date)!.push(r);
            });
        return Array.from(groups.entries());
    }, [filtered]);

    const openEdit = (r: HistoryRecord) => {
        setEditing({
            id: String(r.id),
            status: (r.status || 'present') as AttendanceStatus,
            subjectId: String(r.subject_id),
            substituteSubjectId: r.substitute_subject_id ? String(r.substitute_subject_id) : '',
            notes: r.notes || ''
        });
    };

    const saveEdit = async () => {
        if (!editing) return;
        setSaving(true);
        try {
            const res = await fetch(`${API_BASE}/attendance`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user?.id,
                    id: Number(editing.id),
                    status: editing.status,
                    subjectId: editing.status === 'substitute' && editing.substituteSubjectId
                        ? Number(editing.substituteSubjectId)
                        : Number(editing.subjectId),
                    substituteSubjectId: editing.status === 'substitute' && editing.substituteSubjectId
                        ? Number(editing.substituteSubjectId)
                        : null,
                    notes: editing.notes || null
                })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
                toast.error(err.error || 'Failed to update record.');
                return;
            }
            toast.success('Attendance record corrected.');
            setEditing(null);
            // Reload history + dashboard stats
            const attData = await fetch(`${API_BASE}/attendance?userId=${user?.id}`).then(r => r.ok ? r.json() : []);
            setRecords(Array.isArray(attData) ? attData : []);
            await refresh();
        } catch {
            toast.error('Network error while saving.');
        } finally {
            setSaving(false);
        }
    };

    const deleteRecord = async (r: HistoryRecord) => {
        try {
            const res = await fetch(`${API_BASE}/attendance?id=${r.id}`, { method: 'DELETE' });
            if (!res.ok) {
                toast.error('Failed to delete record.');
                return;
            }
            toast.success('Record deleted.');
            setRecords(prev => prev.filter(x => String(x.id) !== String(r.id)));
            await refresh();
        } catch {
            toast.error('Network error while deleting.');
        }
    };

    const substituteSubjectOptions: Subject[] = subjects;

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center p-20 gap-4">
                <Loader2 className="w-12 h-12 animate-spin text-primary-light" />
                <p className="text-text-secondary animate-pulse">Loading attendance history...</p>
            </div>
        );
    }

    return (
        <div className="bg-surface p-6 rounded-xl border border-gray-800 shadow-xl max-w-4xl mx-auto animate-fadeIn">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <div>
                    <h2 className="text-3xl font-black text-white flex items-center gap-3">
                        <HistoryIcon className="w-8 h-8 text-primary-light" />
                        Attendance History
                    </h2>
                    <p className="text-text-secondary text-sm font-medium mt-1">
                        Every recorded day, with Present / Absent / No Class / Substitute status.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {(['all', 'present', 'absent', 'no_class', 'substitute'] as const).map(f => (
                        <button
                            key={f}
                            onClick={() => setFilterStatus(f)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                                filterStatus === f
                                    ? 'bg-primary text-white border-primary'
                                    : 'bg-secondary border-gray-700 text-text-secondary hover:border-gray-500'
                            }`}
                        >
                            {f === 'all' ? 'All' : STATUS_META[f as string].label}
                        </button>
                    ))}
                </div>
            </div>

            {grouped.length === 0 ? (
                <div className="py-20 text-center bg-secondary/30 rounded-3xl border border-dashed border-gray-800">
                    <h3 className="text-xl font-bold text-text-secondary">No Records Yet</h3>
                    <p className="text-gray-500 text-sm mt-2">
                        Mark attendance from the "Mark Attendance" tab and it will show up here.
                    </p>
                </div>
            ) : (
                <div className="space-y-6">
                    {grouped.map(([dateStr, dayRecords]) => {
                        const dayTotal = dayRecords.reduce((s, r) => s + Number(r.total_hours), 0);
                        const dayAttended = dayRecords.reduce((s, r) => s + Number(r.hours_attended), 0);
                        return (
                            <div key={dateStr} className="rounded-2xl border border-gray-800 bg-secondary/40 overflow-hidden">
                                <div className="flex justify-between items-center px-5 py-3 bg-secondary border-b border-gray-800">
                                    <span className="text-text-primary font-black">
                                        {(() => {
                                            try { return format(parseISO(dateStr), 'EEEE, MMMM do yyyy'); }
                                            catch { return dateStr; }
                                        })()}
                                    </span>
                                    <span className="text-text-secondary text-xs font-bold">
                                        {dayAttended} / {dayTotal} hrs
                                    </span>
                                </div>
                                <div className="divide-y divide-gray-800">
                                    {dayRecords.map(r => {
                                        const status = (r.status || 'present') as AttendanceStatus;
                                        const meta = STATUS_META[status as string] || STATUS_META.present;
                                        const scheduled = scheduledNameFor(r);
                                        return (
                                            <div key={r.id} className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-5 py-4 hover:bg-secondary/60 transition-colors">
                                                <div className="flex items-center gap-4 min-w-0">
                                                    <span className="text-xl">{meta.dot}</span>
                                                    <div className="min-w-0">
                                                        <p className="text-text-primary font-bold truncate">
                                                            {status === 'substitute'
                                                                ? (r.substitute_subject_name || recordSubjectName(r))
                                                                : recordSubjectName(r)}
                                                        </p>
                                                        <p className="text-xs text-text-secondary mt-0.5">
                                                            {status === 'substitute' && scheduled && (
                                                                <span className="text-primary-light">
                                                                    Scheduled: {scheduled} → Actual: {r.substitute_subject_name || recordSubjectName(r)}
                                                                    {' · '}
                                                                </span>
                                                            )}
                                                            {Number(r.hours_attended)} / {Number(r.total_hours)} hrs
                                                            {r.is_midterm ? ' · midterm' : ''}
                                                            {r.notes ? ` · ${r.notes}` : ''}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className={`px-2 py-1 rounded-full text-[10px] font-black uppercase tracking-wide ${meta.chip}`}>
                                                        {meta.label}
                                                    </span>
                                                    <button
                                                        onClick={() => openEdit(r)}
                                                        className="p-2 rounded-lg bg-secondary border border-gray-700 text-text-secondary hover:text-primary-light hover:border-primary-light/40 transition-colors"
                                                        title="Correct this record"
                                                    >
                                                        <Pencil className="w-4 h-4" />
                                                    </button>
                                                    <button
                                                        onClick={() => deleteRecord(r)}
                                                        className="p-2 rounded-lg bg-secondary border border-gray-700 text-text-secondary hover:text-danger hover:border-danger/40 transition-colors"
                                                        title="Delete this record"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Edit modal */}
            {editing && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                    <div className="bg-surface border border-gray-800 rounded-2xl shadow-2xl w-full max-w-md p-6 animate-fadeIn">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-xl font-black text-text-primary">Correct Record</h3>
                            <button
                                onClick={() => setEditing(null)}
                                className="p-1.5 rounded-lg hover:bg-secondary text-text-secondary"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Status</label>
                        <div className="grid grid-cols-2 gap-2 mt-2 mb-5">
                            {(['present', 'absent', 'no_class', 'substitute'] as const).map(s => {
                                const meta = STATUS_META[s];
                                return (
                                    <button
                                        key={s}
                                        onClick={() => setEditing(prev => prev ? { ...prev, status: s } : prev)}
                                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-bold transition-all ${
                                            editing.status === s
                                                ? 'bg-primary/20 border-primary-light text-primary-light'
                                                : 'bg-secondary border-gray-700 text-text-secondary hover:border-gray-500'
                                        }`}
                                    >
                                        <span>{meta.dot}</span> {meta.label}
                                    </button>
                                );
                            })}
                        </div>

                        {editing.status === 'substitute' && (
                            <div className="mb-5">
                                <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Actual Subject</label>
                                <select
                                    className="mt-2 w-full bg-surface border border-gray-700 rounded-xl px-3 py-2 text-sm text-text-primary outline-none focus:border-primary-light"
                                    value={editing.substituteSubjectId}
                                    onChange={e => setEditing(prev => prev ? { ...prev, substituteSubjectId: e.target.value } : prev)}
                                >
                                    <option value="" disabled>Pick subject…</option>
                                    {substituteSubjectOptions.map(s => (
                                        <option key={s.id} value={String(s.id)}>{s.subject_name}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Notes</label>
                        <input
                            type="text"
                            className="mt-2 mb-6 w-full bg-surface border border-gray-700 rounded-xl px-4 py-2 text-sm text-text-primary outline-none focus:border-primary-light"
                            value={editing.notes}
                            onChange={e => setEditing(prev => prev ? { ...prev, notes: e.target.value } : prev)}
                            placeholder="Optional note"
                        />

                        <div className="flex justify-end gap-3">
                            <button
                                onClick={() => setEditing(null)}
                                className="px-4 py-2 rounded-xl border border-gray-700 bg-secondary text-text-secondary text-sm font-bold hover:border-gray-500"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={saveEdit}
                                disabled={saving || (editing.status === 'substitute' && !editing.substituteSubjectId)}
                                className="px-4 py-2 rounded-xl bg-gradient-to-r from-primary to-primary-light text-white text-sm font-bold disabled:opacity-40 flex items-center gap-2"
                            >
                                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                                Save Correction
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
