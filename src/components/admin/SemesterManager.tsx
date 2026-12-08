import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { Plus, Edit2, CheckCircle2, Loader2, Archive, Zap } from 'lucide-react';
import { toast } from 'sonner';
import type { Semester } from '../../types/database.types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export function SemesterManager() {
    const { user } = useAuth();
    const [semesters, setSemesters] = useState<Semester[]>([]);
    const [loading, setLoading] = useState(true);
    const [modal, setModal] = useState<{ open: boolean; editId?: number; copyFromId?: number }>({ open: false });
    const [form, setForm] = useState({ name: '', startDate: '', endDate: '' });
    const [copyMode, setCopyMode] = useState<'none' | number>('none');
    const [activating, setActivating] = useState<number | null>(null);

    const fetchSemesters = async () => {
        setLoading(true);
        try {
            const r = await fetch(`${API_BASE}/semesters`);
            const data = await r.json();
            if (r.ok) setSemesters(data);
        } catch {
            toast.error('Failed to load semesters');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchSemesters(); }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.name || !form.startDate || !form.endDate) {
            toast.error('All fields are required');
            return;
        }
        if (new Date(form.endDate) <= new Date(form.startDate)) {
            toast.error('End date must be after start date');
            return;
        }

        try {
            const isEdit = !!modal.editId;
            const r = await fetch(`${API_BASE}/semesters`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user?.id,
                    action: isEdit ? 'edit' : 'create',
                    semesterId: modal.editId,
                    name: form.name,
                    startDate: form.startDate,
                    endDate: form.endDate,
                    copyFromSemesterId: !isEdit && copyMode !== 'none' ? copyMode : undefined
                })
            });
            const data = await r.json();
            if (r.ok) {
                toast.success(isEdit ? 'Semester updated' : 'Semester created');
                setModal({ open: false });
                fetchSemesters();
            } else {
                toast.error(data.error || 'Failed');
            }
        } catch {
            toast.error('Network error');
        }
    };

    const handleActivate = async (sem: Semester) => {
        if (sem.is_active) return;
        if (!window.confirm(
            `Activate "${sem.name}"?\n\nThe currently active semester will be archived (read-only). ` +
            `All attendance marking will switch to this semester's timetable. Existing data is preserved.`
        )) return;

        setActivating(sem.id);
        try {
            const r = await fetch(`${API_BASE}/semesters`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: user?.id, action: 'activate', semesterId: sem.id })
            });
            const data = await r.json();
            if (r.ok) {
                toast.success(`"${sem.name}" is now the active semester`);
                fetchSemesters();
            } else {
                toast.error(data.error || 'Failed to activate');
            }
        } catch {
            toast.error('Network error');
        } finally {
            setActivating(null);
        }
    };

    const openCreate = () => {
        setForm({ name: '', startDate: '', endDate: '' });
        setCopyMode('none');
        setModal({ open: true });
    };

    const openEdit = (sem: Semester) => {
        setForm({
            name: sem.name,
            startDate: sem.start_date.split('T')[0],
            endDate: sem.end_date.split('T')[0]
        });
        setModal({ open: true, editId: sem.id });
    };

    return (
        <div>
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h3 className="text-lg font-bold text-white">Semesters</h3>
                    <p className="text-text-secondary text-sm">Only the active semester is used for attendance and timetable.</p>
                </div>
                <button
                    onClick={openCreate}
                    className="px-3 py-1.5 bg-primary-light text-background font-bold text-xs rounded hover:bg-white transition-all flex items-center gap-1"
                >
                    <Plus className="w-3.5 h-3.5" /> New Semester
                </button>
            </div>

            {loading ? (
                <div className="flex justify-center p-10"><Loader2 className="w-6 h-6 animate-spin text-primary-light" /></div>
            ) : (
                <div className="space-y-3">
                    {semesters.length === 0 && (
                        <p className="text-text-secondary text-center py-8">No semesters found. Create one to get started.</p>
                    )}
                    {semesters.map(sem => (
                        <div
                            key={sem.id}
                            className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all ${
                                sem.is_active
                                    ? 'bg-primary-dark/20 border-primary-light/40'
                                    : 'bg-secondary border-gray-800'
                            }`}
                        >
                            <div className="flex items-center gap-3">
                                {sem.is_active
                                    ? <Zap className="w-5 h-5 text-primary-light flex-shrink-0" />
                                    : <Archive className="w-5 h-5 text-gray-500 flex-shrink-0" />}
                                <div>
                                    <p className="font-bold text-white">{sem.name}</p>
                                    <p className="text-text-secondary text-xs">
                                        {new Date(sem.start_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                                        {' – '}
                                        {new Date(sem.end_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                                    </p>
                                </div>
                                {sem.is_active && (
                                    <span className="text-[10px] bg-primary-light/20 text-primary-light px-2 py-0.5 rounded-full font-black uppercase">
                                        Active
                                    </span>
                                )}
                            </div>
                            <div className="flex gap-2">
                                <button
                                    onClick={() => openEdit(sem)}
                                    className="p-1.5 hover:text-primary-light text-gray-500 transition-colors"
                                    title="Edit"
                                >
                                    <Edit2 className="w-4 h-4" />
                                </button>
                                {!sem.is_active && (
                                    <button
                                        onClick={() => handleActivate(sem)}
                                        disabled={activating === sem.id}
                                        className="flex items-center gap-1.5 px-3 py-1.5 bg-primary/20 hover:bg-primary text-primary-light hover:text-white text-xs font-bold rounded-lg transition-all disabled:opacity-50"
                                        title="Set as active"
                                    >
                                        {activating === sem.id
                                            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            : <CheckCircle2 className="w-3.5 h-3.5" />}
                                        Activate
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Modal */}
            {modal.open && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-surface border border-gray-800 p-6 rounded-2xl max-w-md w-full shadow-2xl">
                        <h3 className="text-xl font-bold text-white mb-5">
                            {modal.editId ? 'Edit Semester' : 'New Semester'}
                        </h3>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm text-text-secondary mb-1">Semester Name</label>
                                <input
                                    type="text"
                                    placeholder="e.g. II Semester 2026-27"
                                    value={form.name}
                                    onChange={e => setForm({ ...form, name: e.target.value })}
                                    className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                    required
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Start Date</label>
                                    <input
                                        type="date"
                                        value={form.startDate}
                                        onChange={e => setForm({ ...form, startDate: e.target.value })}
                                        className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">End Date</label>
                                    <input
                                        type="date"
                                        value={form.endDate}
                                        onChange={e => setForm({ ...form, endDate: e.target.value })}
                                        className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                        required
                                    />
                                </div>
                            </div>

                            {!modal.editId && semesters.length > 0 && (
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Copy Timetable From</label>
                                    <select
                                        value={copyMode === 'none' ? '' : copyMode}
                                        onChange={e => setCopyMode(e.target.value ? parseInt(e.target.value) : 'none')}
                                        className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light"
                                    >
                                        <option value="">Start blank</option>
                                        {semesters.map(s => (
                                            <option key={s.id} value={s.id}>{s.name}</option>
                                        ))}
                                    </select>
                                    <p className="text-xs text-gray-500 mt-1">
                                        Copies all timetable entries as a starting point. You can edit them afterwards.
                                    </p>
                                </div>
                            )}

                            <div className="flex gap-3 justify-end pt-2">
                                <button
                                    type="button"
                                    onClick={() => setModal({ open: false })}
                                    className="px-4 py-2 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 bg-primary-light text-background font-bold rounded-lg hover:bg-white transition-colors"
                                >
                                    {modal.editId ? 'Save Changes' : 'Create Semester'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
