import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { Plus, Edit2, Trash2, Loader2, AlertTriangle, Calendar } from 'lucide-react';
import { toast } from 'sonner';
import type { Holiday } from '../../types/database.types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

interface ConflictPayload {
    affectedDates: Array<{ date: string; record_count: number }>;
    pendingHoliday: { title: string; reason: string; startDate: string; endDate: string };
}

type ModalState =
    | { kind: 'closed' }
    | { kind: 'form'; editId?: number }
    | { kind: 'conflict'; conflict: ConflictPayload };

export function HolidayManager() {
    const { user } = useAuth();
    const [holidays, setHolidays] = useState<Holiday[]>([]);
    const [loading, setLoading] = useState(true);
    const [modal, setModal] = useState<ModalState>({ kind: 'closed' });
    const [form, setForm] = useState({ title: '', reason: '', startDate: '', endDate: '' });
    const [saving, setSaving] = useState(false);

    const fetchHolidays = async () => {
        setLoading(true);
        try {
            const r = await fetch(`${API_BASE}/holidays?userId=${user?.id}`);
            const data = await r.json();
            if (r.ok) setHolidays(data);
        } catch {
            toast.error('Failed to load holidays');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { if (user) fetchHolidays(); }, [user]);

    const openCreate = () => {
        setForm({ title: '', reason: '', startDate: '', endDate: '' });
        setModal({ kind: 'form' });
    };

    const openEdit = (h: Holiday) => {
        setForm({
            title: h.title,
            reason: h.reason || '',
            startDate: h.start_date.split('T')[0],
            endDate: h.end_date.split('T')[0]
        });
        setModal({ kind: 'form', editId: h.id });
    };

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.title || !form.startDate) {
            toast.error('Title and start date are required');
            return;
        }
        const effectiveEnd = form.endDate || form.startDate;
        if (new Date(effectiveEnd) < new Date(form.startDate)) {
            toast.error('End date cannot be before start date');
            return;
        }

        setSaving(true);
        try {
            const isEdit = modal.kind === 'form' && modal.editId;
            const r = await fetch(`${API_BASE}/holidays`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user?.id,
                    action: isEdit ? 'edit' : 'create',
                    holidayId: isEdit ? modal.editId : undefined,
                    title: form.title,
                    reason: form.reason || undefined,
                    startDate: form.startDate,
                    endDate: effectiveEnd
                })
            });
            const data = await r.json();

            if (r.status === 409 && data.conflict) {
                // Conflict — show resolution dialog
                setModal({ kind: 'conflict', conflict: data });
                return;
            }

            if (r.ok) {
                toast.success(isEdit ? 'Holiday updated' : 'Holiday added');
                setModal({ kind: 'closed' });
                fetchHolidays();
            } else {
                toast.error(data.error || 'Failed to save holiday');
            }
        } catch {
            toast.error('Network error');
        } finally {
            setSaving(false);
        }
    };

    const handleConflictResolution = async (resolution: 'keep' | 'delete') => {
        if (modal.kind !== 'conflict') return;
        const { pendingHoliday } = modal.conflict;

        setSaving(true);
        try {
            const r = await fetch(`${API_BASE}/holidays`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user?.id,
                    action: 'createForce',
                    title: pendingHoliday.title,
                    reason: pendingHoliday.reason,
                    startDate: pendingHoliday.startDate,
                    endDate: pendingHoliday.endDate,
                    conflictResolution: resolution
                })
            });
            const data = await r.json();

            if (r.ok) {
                const msg = resolution === 'delete'
                    ? `Holiday added. ${data.conflictResolution === 'delete' ? 'Conflicting attendance records were deleted.' : ''}`
                    : 'Holiday added. Existing attendance records were kept and flagged.';
                toast.success(msg);
                setModal({ kind: 'closed' });
                fetchHolidays();
            } else {
                toast.error(data.error || 'Failed');
            }
        } catch {
            toast.error('Network error');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (h: Holiday) => {
        if (!window.confirm(`Delete holiday "${h.title}" (${formatDate(h.start_date)}${h.end_date !== h.start_date ? ' – ' + formatDate(h.end_date) : ''})?\n\nThis will re-allow attendance marking on these dates.`)) return;

        try {
            const r = await fetch(`${API_BASE}/holidays`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: user?.id, action: 'delete', holidayId: h.id })
            });
            const data = await r.json();
            if (r.ok) {
                toast.success('Holiday deleted');
                fetchHolidays();
            } else {
                toast.error(data.error || 'Failed');
            }
        } catch {
            toast.error('Network error');
        }
    };

    const formatDate = (d: string) =>
        new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

    const isSingleDay = (h: Holiday) => h.start_date.split('T')[0] === h.end_date.split('T')[0];

    return (
        <div>
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h3 className="text-lg font-bold text-white">Holidays</h3>
                    <p className="text-text-secondary text-sm">Students cannot mark attendance on these dates.</p>
                </div>
                <button
                    onClick={openCreate}
                    className="px-3 py-1.5 bg-primary-light text-background font-bold text-xs rounded hover:bg-white transition-all flex items-center gap-1"
                >
                    <Plus className="w-3.5 h-3.5" /> Add Holiday
                </button>
            </div>

            {loading ? (
                <div className="flex justify-center p-10"><Loader2 className="w-6 h-6 animate-spin text-primary-light" /></div>
            ) : holidays.length === 0 ? (
                <div className="text-center py-16 text-text-secondary">
                    <Calendar className="w-12 h-12 mx-auto mb-3 text-gray-700" />
                    <p>No holidays defined for this semester.</p>
                </div>
            ) : (
                <div className="overflow-x-auto rounded-lg border border-gray-800">
                    <table className="w-full text-left">
                        <thead className="bg-secondary text-gray-400 text-sm">
                            <tr>
                                <th className="p-4 pl-6">Title</th>
                                <th className="p-4">Date(s)</th>
                                <th className="p-4">Reason</th>
                                <th className="p-4 text-right pr-6">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-800 bg-secondary/10">
                            {holidays.map(h => (
                                <tr key={h.id} className="hover:bg-secondary/40 transition-colors">
                                    <td className="p-4 pl-6 font-semibold text-white">{h.title}</td>
                                    <td className="p-4 text-text-secondary text-sm">
                                        {isSingleDay(h)
                                            ? formatDate(h.start_date)
                                            : `${formatDate(h.start_date)} – ${formatDate(h.end_date)}`}
                                    </td>
                                    <td className="p-4 text-text-secondary text-sm">{h.reason || '—'}</td>
                                    <td className="p-4 text-right pr-6">
                                        <div className="flex gap-2 justify-end">
                                            <button
                                                onClick={() => openEdit(h)}
                                                className="p-1 hover:text-primary-light text-gray-500 transition-colors"
                                                title="Edit"
                                            >
                                                <Edit2 className="w-4 h-4" />
                                            </button>
                                            <button
                                                onClick={() => handleDelete(h)}
                                                className="p-1 hover:text-danger text-gray-500 transition-colors"
                                                title="Delete"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Add / Edit modal */}
            {modal.kind === 'form' && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-surface border border-gray-800 p-6 rounded-2xl max-w-md w-full shadow-2xl">
                        <h3 className="text-xl font-bold text-white mb-5">
                            {modal.editId ? 'Edit Holiday' : 'Add Holiday'}
                        </h3>
                        <form onSubmit={handleFormSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm text-text-secondary mb-1">Title *</label>
                                <input
                                    type="text"
                                    placeholder="e.g. Diwali"
                                    value={form.title}
                                    onChange={e => setForm({ ...form, title: e.target.value })}
                                    className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-text-secondary mb-1">Reason / Note</label>
                                <input
                                    type="text"
                                    placeholder="e.g. University exam break"
                                    value={form.reason}
                                    onChange={e => setForm({ ...form, reason: e.target.value })}
                                    className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Start Date *</label>
                                    <input
                                        type="date"
                                        value={form.startDate}
                                        onChange={e => setForm({ ...form, startDate: e.target.value })}
                                        className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">End Date (range)</label>
                                    <input
                                        type="date"
                                        value={form.endDate}
                                        onChange={e => setForm({ ...form, endDate: e.target.value })}
                                        min={form.startDate}
                                        className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                    />
                                    <p className="text-xs text-gray-500 mt-0.5">Leave blank for a single day.</p>
                                </div>
                            </div>
                            <div className="flex gap-3 justify-end pt-2">
                                <button type="button" onClick={() => setModal({ kind: 'closed' })}
                                    className="px-4 py-2 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-colors">
                                    Cancel
                                </button>
                                <button type="submit" disabled={saving}
                                    className="px-4 py-2 bg-primary-light text-background font-bold rounded-lg hover:bg-white transition-colors disabled:opacity-50 flex items-center gap-2">
                                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                                    {modal.editId ? 'Save Changes' : 'Add Holiday'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Conflict resolution modal */}
            {modal.kind === 'conflict' && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-surface border border-orange-900/50 p-6 rounded-2xl max-w-lg w-full shadow-2xl">
                        <div className="flex items-start gap-3 mb-4">
                            <AlertTriangle className="w-6 h-6 text-orange-400 flex-shrink-0 mt-0.5" />
                            <div>
                                <h3 className="text-xl font-bold text-white">Attendance Records Exist</h3>
                                <p className="text-text-secondary text-sm mt-1">
                                    Students have already marked attendance on the following dates that fall within this holiday:
                                </p>
                            </div>
                        </div>

                        <div className="bg-secondary rounded-lg p-3 mb-5 space-y-1 max-h-40 overflow-y-auto">
                            {modal.conflict.affectedDates.map(d => (
                                <div key={d.date} className="flex justify-between text-sm">
                                    <span className="text-text-primary">{formatDate(d.date)}</span>
                                    <span className="text-gray-400">{d.record_count} record{Number(d.record_count) !== 1 ? 's' : ''}</span>
                                </div>
                            ))}
                        </div>

                        <p className="text-sm text-text-secondary mb-5">
                            The holiday will be added regardless. How should the existing attendance records be handled?
                        </p>

                        <div className="space-y-3">
                            <button
                                onClick={() => handleConflictResolution('keep')}
                                disabled={saving}
                                className="w-full p-3 bg-secondary hover:bg-gray-700 border border-gray-700 rounded-xl text-left transition-colors"
                            >
                                <p className="font-bold text-white text-sm">Keep records &amp; flag</p>
                                <p className="text-text-secondary text-xs mt-0.5">
                                    Records remain. The holiday date is added. The audit log notes the conflict.
                                </p>
                            </button>
                            <button
                                onClick={() => handleConflictResolution('delete')}
                                disabled={saving}
                                className="w-full p-3 bg-red-950/30 hover:bg-red-900/40 border border-red-900/50 rounded-xl text-left transition-colors"
                            >
                                <p className="font-bold text-danger text-sm">Delete those attendance records</p>
                                <p className="text-gray-400 text-xs mt-0.5">
                                    Permanently removes the conflicting records. This cannot be undone.
                                </p>
                            </button>
                            <button
                                onClick={() => setModal({ kind: 'closed' })}
                                disabled={saving}
                                className="w-full p-3 bg-secondary hover:bg-gray-700 border border-gray-700 rounded-xl text-center text-sm font-medium text-text-secondary transition-colors"
                            >
                                Cancel — Don't add this holiday
                            </button>
                        </div>
                        {saving && (
                            <div className="flex justify-center mt-3">
                                <Loader2 className="w-5 h-5 animate-spin text-primary-light" />
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
