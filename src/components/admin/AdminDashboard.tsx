import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { Calendar, Plus, Edit2, Trash2, BookOpen, Layers, RefreshCw, CalendarDays, GraduationCap, ScrollText } from 'lucide-react';
import { toast } from 'sonner';
import { SemesterManager } from './SemesterManager';
import { HolidayManager } from './HolidayManager';
import type { Semester } from '../../types/database.types';

interface Subject {
    id: number;
    subject_name: string;
    subject_type: 'theory' | 'lab';
    credits: number;
    hours_per_week: number;
}

interface TimetableEntry {
    id: number;
    subject_name: string;
    day: string;
    start_time: string;
    end_time: string;
    duration: number;
    is_lab: boolean;
    room: string | null;
    faculty: string | null;
    semester_id: number;
}

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export function AdminDashboard() {
    const { user } = useAuth();
    const [section, setSection] = useState<'IIBMP' | 'IDDMP'>('IIBMP');
    const [tab, setTab] = useState<'subjects' | 'timetable' | 'holidays' | 'semesters'>('subjects');
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
    const [semesters, setSemesters] = useState<Semester[]>([]);
    const [activeSemesterId, setActiveSemesterId] = useState<number | null>(null);
    const [selectedSemesterId, setSelectedSemesterId] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);

    // Form states
    const [subjectModal, setSubjectModal] = useState<{ open: boolean; editId?: number }>({ open: false });
    const [subForm, setSubForm] = useState({ name: '', type: 'theory' as 'theory' | 'lab', credits: 3, hours: 3 });

    const [timetableModal, setTimetableModal] = useState<{ open: boolean; editId?: number }>({ open: false });
    const [timeForm, setTimeForm] = useState({
        subjectName: '',
        day: 'MONDAY',
        startTime: '10:00 AM',
        endTime: '11:30 AM',
        duration: 1.5,
        isLab: false,
        room: '',
        faculty: ''
    });

    // Override modal
    const [overrideModal, setOverrideModal] = useState<{ open: boolean; entryId?: number; entryName?: string }>({ open: false });
    const [overrideForm, setOverrideForm] = useState({
        date: '',
        type: 'cancelled' as 'cancelled' | 'swapped',
        replacementSubject: '',
        replacementFaculty: '',
        replacementRoom: '',
        reason: ''
    });

    useEffect(() => {
        fetch(`${API_BASE}/semesters`)
            .then(r => r.ok ? r.json() : [])
            .then((data: Semester[]) => {
                setSemesters(data);
                const active = data.find(s => s.is_active);
                if (active) {
                    setActiveSemesterId(active.id);
                    setSelectedSemesterId(active.id);
                }
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (user?.isAdmin && selectedSemesterId) {
            fetchData();
        }
    }, [user, section, tab, selectedSemesterId]);

    const fetchData = async () => {
        setLoading(true);
        try {
            if (tab === 'subjects') {
                const res = await fetch(`${API_BASE}/subjects?userId=${user?.id}&global=true&section=${section}`);
                const data = await res.json();
                if (res.ok) setSubjects(data);
            } else if (tab === 'timetable' && selectedSemesterId) {
                const res = await fetch(`${API_BASE}/timetable?userId=${user?.id}&section=${section}&semesterId=${selectedSemesterId}`);
                const data = await res.json();
                if (res.ok) setTimetable(data);
            }
        } catch (err) {
            toast.error('Failed to fetch data');
        } finally {
            setLoading(false);
        }
    };

    // ── Subject handlers ─────────────────────────────────────────────────────
    const handleSubjectSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!subForm.name) { toast.error('Subject name is required'); return; }
        try {
            const res = await fetch(`${API_BASE}/subjects`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user?.id, global: true, section,
                    subjectName: subForm.name, subjectType: subForm.type,
                    credits: subForm.credits, hoursPerWeek: subForm.hours
                })
            });
            const data = await res.json();
            if (res.ok) {
                toast.success(subjectModal.editId ? 'Subject updated' : 'Subject created');
                setSubjectModal({ open: false });
                setSubForm({ name: '', type: 'theory', credits: 3, hours: 3 });
                fetchData();
            } else {
                toast.error(data.error || 'Failed to save subject');
            }
        } catch { toast.error('Network error'); }
    };

    const handleDeleteSubject = async (id: number) => {
        if (!window.confirm('Delete this global subject? This will also affect all students in this section.')) return;
        try {
            const res = await fetch(`${API_BASE}/subjects?id=${id}`, { method: 'DELETE' });
            if (res.ok) { toast.success('Subject deleted'); fetchData(); }
            else { const data = await res.json(); toast.error(data.error); }
        } catch { toast.error('Network error'); }
    };

    // ── Timetable handlers ───────────────────────────────────────────────────
    const handleTimetableSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!timeForm.subjectName || !timeForm.startTime || !timeForm.endTime) {
            toast.error('Please fill all required fields'); return;
        }
        try {
            const isEdit = !!timetableModal.editId;
            const res = await fetch(`${API_BASE}/timetable`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user?.id,
                    action: isEdit ? 'edit' : 'add',
                    entryId: timetableModal.editId,
                    section,
                    semesterId: selectedSemesterId,
                    subjectName: timeForm.subjectName,
                    day: timeForm.day,
                    startTime: timeForm.startTime,
                    endTime: timeForm.endTime,
                    duration: timeForm.duration,
                    isLab: timeForm.isLab,
                    room: timeForm.room,
                    faculty: timeForm.faculty
                })
            });
            const data = await res.json();
            if (res.ok) {
                toast.success(isEdit ? 'Class updated' : 'Class added');
                setTimetableModal({ open: false });
                resetTimeForm();
                fetchData();
            } else {
                toast.error(data.error || 'Failed to save timetable entry');
            }
        } catch { toast.error('Network error'); }
    };

    const handleDeleteTimetable = async (id: number) => {
        if (!window.confirm('Delete this class from the timetable?')) return;
        try {
            const res = await fetch(`${API_BASE}/timetable`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: user?.id, action: 'delete', entryId: id })
            });
            if (res.ok) { toast.success('Class deleted'); fetchData(); }
            else { const data = await res.json(); toast.error(data.error); }
        } catch { toast.error('Network error'); }
    };

    const handleOverrideSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!overrideForm.date) { toast.error('Date is required'); return; }
        try {
            const res = await fetch(`${API_BASE}/timetable`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user?.id,
                    action: 'addOverride',
                    timetableEntryId: overrideModal.entryId,
                    overrideDate: overrideForm.date,
                    overrideType: overrideForm.type,
                    replacementSubject: overrideForm.replacementSubject || undefined,
                    replacementFaculty: overrideForm.replacementFaculty || undefined,
                    replacementRoom: overrideForm.replacementRoom || undefined,
                    reason: overrideForm.reason || undefined
                })
            });
            const data = await res.json();
            if (res.ok) {
                toast.success(`Override saved: ${overrideForm.type}`);
                setOverrideModal({ open: false });
                fetchData();
            } else {
                toast.error(data.error || 'Failed');
            }
        } catch { toast.error('Network error'); }
    };

    const resetTimeForm = () => setTimeForm({
        subjectName: '', day: 'MONDAY', startTime: '10:00 AM',
        endTime: '11:30 AM', duration: 1.5, isLab: false, room: '', faculty: ''
    });

    const activeSemesterName = semesters.find(s => s.id === activeSemesterId)?.name || 'None';
    const isViewingActive = selectedSemesterId === activeSemesterId;

    return (
        <div className="bg-surface rounded-xl border border-gray-800 p-6 shadow-lg animate-fadeIn text-text">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4 border-b border-gray-800 pb-6">
                <div>
                    <h2 className="text-2xl font-bold text-text-primary flex items-center gap-2">
                        <Layers className="w-6 h-6 text-primary-light" />
                        Admin Dashboard
                    </h2>
                    <p className="text-text-secondary text-sm mt-1">
                        Active semester: <span className="text-primary-light font-semibold">{activeSemesterName}</span>
                    </p>
                </div>
                <div className="flex gap-2 w-full md:w-auto flex-wrap">
                    <select
                        value={section}
                        onChange={e => setSection(e.target.value as any)}
                        className="bg-secondary text-white border border-gray-700 px-4 py-2 rounded-lg font-semibold outline-none focus:border-primary-light"
                    >
                        <option value="IIBMP">IIBMP Section</option>
                        <option value="IDDMP">IDDMP Section</option>
                    </select>
                    {semesters.length > 0 && (tab === 'timetable') && (
                        <select
                            value={selectedSemesterId || ''}
                            onChange={e => setSelectedSemesterId(parseInt(e.target.value))}
                            className="bg-secondary text-white border border-gray-700 px-4 py-2 rounded-lg font-semibold outline-none focus:border-primary-light"
                        >
                            {semesters.map(s => (
                                <option key={s.id} value={s.id}>
                                    {s.name}{s.is_active ? ' (Active)' : ''}
                                </option>
                            ))}
                        </select>
                    )}
                </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 mb-6 flex-wrap">
                {([
                    { key: 'subjects', label: 'Subjects', icon: BookOpen },
                    { key: 'timetable', label: 'Timetable', icon: Calendar },
                    { key: 'holidays', label: 'Holidays', icon: CalendarDays },
                    { key: 'semesters', label: 'Semesters', icon: GraduationCap },
                ] as const).map(({ key, label, icon: Icon }) => (
                    <button
                        key={key}
                        onClick={() => setTab(key)}
                        className={`px-4 py-2 rounded-lg font-bold text-sm transition-all flex items-center gap-2 ${
                            tab === key
                                ? 'bg-primary-light text-background'
                                : 'bg-secondary hover:bg-gray-800 text-text-secondary'
                        }`}
                    >
                        <Icon className="w-4 h-4" />
                        {label}
                    </button>
                ))}
            </div>

            {/* Archived semester warning */}
            {tab === 'timetable' && !isViewingActive && (
                <div className="mb-4 p-3 rounded-lg bg-yellow-900/20 border border-yellow-800/40 text-yellow-300 text-sm flex items-center gap-2">
                    <ScrollText className="w-4 h-4 flex-shrink-0" />
                    You are viewing an archived semester. Changes here do not affect attendance tracking.
                </div>
            )}

            {/* Delegate to sub-managers */}
            {tab === 'holidays' && <HolidayManager />}
            {tab === 'semesters' && <SemesterManager />}

            {/* Subjects + Timetable tabs */}
            {(tab === 'subjects' || tab === 'timetable') && (
                loading ? (
                    <div className="flex items-center justify-center p-20">
                        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary-light"></div>
                    </div>
                ) : tab === 'subjects' ? (
                    <div>
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-lg font-bold text-white">Global Subjects — {section}</h3>
                            <button
                                onClick={() => { setSubForm({ name: '', type: 'theory', credits: 3, hours: 3 }); setSubjectModal({ open: true }); }}
                                className="px-3 py-1.5 bg-primary-light text-background font-bold text-xs rounded hover:bg-white transition-all flex items-center gap-1"
                            >
                                <Plus className="w-3.5 h-3.5" /> Add Subject
                            </button>
                        </div>
                        <div className="overflow-x-auto rounded-lg border border-gray-800">
                            <table className="w-full text-left">
                                <thead className="bg-secondary text-gray-400 text-sm">
                                    <tr>
                                        <th className="p-4 pl-6">Subject</th>
                                        <th className="p-4">Type</th>
                                        <th className="p-4">Credits</th>
                                        <th className="p-4">Hrs/Week</th>
                                        <th className="p-4 text-right pr-6">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-800 bg-secondary/10">
                                    {subjects.length === 0 ? (
                                        <tr><td colSpan={5} className="p-8 text-center text-text-secondary">No subjects for this section.</td></tr>
                                    ) : subjects.map(sub => (
                                        <tr key={sub.id} className="hover:bg-secondary/40 transition-colors">
                                            <td className="p-4 pl-6 font-medium text-white">{sub.subject_name}</td>
                                            <td className="p-4 text-text-secondary capitalize text-xs">{sub.subject_type}</td>
                                            <td className="p-4 text-text-secondary">{sub.credits}</td>
                                            <td className="p-4 text-text-secondary">{sub.hours_per_week} hrs</td>
                                            <td className="p-4 text-right pr-6">
                                                <div className="flex gap-2 justify-end">
                                                    <button onClick={() => { setSubForm({ name: sub.subject_name, type: sub.subject_type, credits: sub.credits, hours: sub.hours_per_week }); setSubjectModal({ open: true, editId: sub.id }); }} className="p-1 hover:text-primary-light text-gray-500 transition-colors"><Edit2 className="w-4 h-4" /></button>
                                                    <button onClick={() => handleDeleteSubject(sub.id)} className="p-1 hover:text-danger text-gray-500 transition-colors"><Trash2 className="w-4 h-4" /></button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    /* Timetable tab */
                    <div>
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-lg font-bold text-white">
                                Timetable — {section}
                                {selectedSemesterId && (
                                    <span className="text-sm font-normal text-text-secondary ml-2">
                                        ({semesters.find(s => s.id === selectedSemesterId)?.name})
                                    </span>
                                )}
                            </h3>
                            {isViewingActive && (
                                <button
                                    onClick={async () => {
                                        const res = await fetch(`${API_BASE}/subjects?userId=${user?.id}&global=true&section=${section}`);
                                        const data = await res.json();
                                        if (res.ok && data.length > 0) {
                                            setSubjects(data);
                                            setTimeForm({ ...timeForm, subjectName: data[0].subject_name, isLab: data[0].subject_type === 'lab' });
                                            setTimetableModal({ open: true });
                                        } else {
                                            toast.error('Add subjects first before scheduling timetable.');
                                        }
                                    }}
                                    className="px-3 py-1.5 bg-primary-light text-background font-bold text-xs rounded hover:bg-white transition-all flex items-center gap-1"
                                >
                                    <Plus className="w-3.5 h-3.5" /> Add Class
                                </button>
                            )}
                        </div>
                        <div className="overflow-x-auto rounded-lg border border-gray-800">
                            <table className="w-full text-left">
                                <thead className="bg-secondary text-gray-400 text-sm">
                                    <tr>
                                        <th className="p-4 pl-6">Day</th>
                                        <th className="p-4">Subject</th>
                                        <th className="p-4">Time</th>
                                        <th className="p-4">Faculty</th>
                                        <th className="p-4">Room</th>
                                        {isViewingActive && <th className="p-4 text-right pr-6">Actions</th>}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-800 bg-secondary/10">
                                    {timetable.length === 0 ? (
                                        <tr><td colSpan={6} className="p-8 text-center text-text-secondary">No schedule for this section / semester.</td></tr>
                                    ) : timetable.map(entry => (
                                        <tr key={entry.id} className="hover:bg-secondary/40 transition-colors">
                                            <td className="p-4 pl-6 font-bold text-text-primary capitalize">{entry.day.toLowerCase()}</td>
                                            <td className="p-4 font-semibold text-white">{entry.subject_name}</td>
                                            <td className="p-4 text-text-secondary text-sm">{entry.start_time}–{entry.end_time} ({entry.duration}h)</td>
                                            <td className="p-4 text-text-secondary text-sm">{entry.faculty || '—'}</td>
                                            <td className="p-4 text-text-secondary text-sm">{entry.room || '—'}</td>
                                            {isViewingActive && (
                                                <td className="p-4 text-right pr-6">
                                                    <div className="flex gap-1 justify-end">
                                                        <button
                                                            onClick={async () => {
                                                                const sRes = await fetch(`${API_BASE}/subjects?userId=${user?.id}&global=true&section=${section}`);
                                                                const sData = await sRes.json();
                                                                if (sRes.ok) setSubjects(sData);
                                                                setTimeForm({ subjectName: entry.subject_name, day: entry.day, startTime: entry.start_time, endTime: entry.end_time, duration: entry.duration, isLab: entry.is_lab, room: entry.room || '', faculty: entry.faculty || '' });
                                                                setTimetableModal({ open: true, editId: entry.id });
                                                            }}
                                                            className="p-1 hover:text-primary-light text-gray-500 transition-colors" title="Edit"
                                                        ><Edit2 className="w-4 h-4" /></button>
                                                        <button
                                                            onClick={() => { setOverrideModal({ open: true, entryId: entry.id, entryName: entry.subject_name }); setOverrideForm({ date: '', type: 'cancelled', replacementSubject: '', replacementFaculty: '', replacementRoom: '', reason: '' }); }}
                                                            className="p-1 hover:text-warning text-gray-500 transition-colors" title="One-day override"
                                                        ><Calendar className="w-4 h-4" /></button>
                                                        <button onClick={() => handleDeleteTimetable(entry.id)} className="p-1 hover:text-danger text-gray-500 transition-colors" title="Delete"><Trash2 className="w-4 h-4" /></button>
                                                    </div>
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )
            )}

            {/* Subject Modal */}
            {subjectModal.open && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-surface border border-gray-800 p-6 rounded-2xl max-w-md w-full shadow-2xl">
                        <h3 className="text-xl font-bold text-white mb-4">{subjectModal.editId ? 'Edit Subject' : 'Add New Subject'}</h3>
                        <form onSubmit={handleSubjectSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm text-text-secondary mb-1">Subject Name</label>
                                <input type="text" value={subForm.name} onChange={e => setSubForm({ ...subForm, name: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required />
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Type</label>
                                    <select value={subForm.type} onChange={e => setSubForm({ ...subForm, type: e.target.value as any })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light">
                                        <option value="theory">Theory</option>
                                        <option value="lab">Lab</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Credits</label>
                                    <input type="number" step="0.5" min="0" value={subForm.credits} onChange={e => setSubForm({ ...subForm, credits: parseFloat(e.target.value) })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required />
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Hrs/Week</label>
                                    <input type="number" step="0.5" min="0" value={subForm.hours} onChange={e => setSubForm({ ...subForm, hours: parseFloat(e.target.value) })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required />
                                </div>
                            </div>
                            <div className="flex gap-3 justify-end pt-2">
                                <button type="button" onClick={() => setSubjectModal({ open: false })} className="px-4 py-2 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-colors">Cancel</button>
                                <button type="submit" className="px-4 py-2 bg-primary-light text-background font-bold rounded-lg hover:bg-white transition-colors">Save</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Timetable Modal */}
            {timetableModal.open && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-surface border border-gray-800 p-6 rounded-2xl max-w-lg w-full shadow-2xl">
                        <h3 className="text-xl font-bold text-white mb-4">{timetableModal.editId ? 'Edit Class' : 'Add Class'}</h3>
                        <form onSubmit={handleTimetableSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm text-text-secondary mb-1">Subject</label>
                                <select value={timeForm.subjectName} onChange={e => { const sub = subjects.find(s => s.subject_name === e.target.value); setTimeForm({ ...timeForm, subjectName: e.target.value, isLab: sub?.subject_type === 'lab' || false }); }} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required>
                                    {subjects.map(s => <option key={s.id} value={s.subject_name}>{s.subject_name}</option>)}
                                </select>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Day</label>
                                    <select value={timeForm.day} onChange={e => setTimeForm({ ...timeForm, day: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light">
                                        {DAYS.map(d => <option key={d} value={d}>{d.charAt(0) + d.slice(1).toLowerCase()}</option>)}
                                    </select>
                                </div>
                                <div className="flex items-center gap-3 pt-6">
                                    <label className="flex items-center gap-2 text-sm text-text-secondary cursor-pointer">
                                        <input type="checkbox" checked={timeForm.isLab} onChange={e => setTimeForm({ ...timeForm, isLab: e.target.checked })} className="w-4 h-4 accent-primary-light" />
                                        Lab session
                                    </label>
                                </div>
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Start</label>
                                    <input type="text" placeholder="10:00 AM" value={timeForm.startTime} onChange={e => setTimeForm({ ...timeForm, startTime: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required />
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">End</label>
                                    <input type="text" placeholder="11:30 AM" value={timeForm.endTime} onChange={e => setTimeForm({ ...timeForm, endTime: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required />
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Duration (hrs)</label>
                                    <input type="number" step="0.5" min="0.5" value={timeForm.duration} onChange={e => setTimeForm({ ...timeForm, duration: parseFloat(e.target.value) })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Room</label>
                                    <input type="text" placeholder="e.g. GJ-411" value={timeForm.room} onChange={e => setTimeForm({ ...timeForm, room: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" />
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Faculty</label>
                                    <input type="text" placeholder="e.g. Dr. S. Shiva Reddy" value={timeForm.faculty} onChange={e => setTimeForm({ ...timeForm, faculty: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" />
                                </div>
                            </div>
                            <div className="flex gap-3 justify-end pt-2">
                                <button type="button" onClick={() => setTimetableModal({ open: false })} className="px-4 py-2 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-colors">Cancel</button>
                                <button type="submit" className="px-4 py-2 bg-primary-light text-background font-bold rounded-lg hover:bg-white transition-colors">Save</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* One-day Override Modal */}
            {overrideModal.open && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                    <div className="bg-surface border border-gray-800 p-6 rounded-2xl max-w-md w-full shadow-2xl">
                        <h3 className="text-xl font-bold text-white mb-1">One-day Override</h3>
                        <p className="text-text-secondary text-sm mb-5">For: <span className="text-white font-semibold">{overrideModal.entryName}</span></p>
                        <form onSubmit={handleOverrideSubmit} className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Date *</label>
                                    <input type="date" value={overrideForm.date} onChange={e => setOverrideForm({ ...overrideForm, date: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" required />
                                </div>
                                <div>
                                    <label className="block text-sm text-text-secondary mb-1">Type</label>
                                    <select value={overrideForm.type} onChange={e => setOverrideForm({ ...overrideForm, type: e.target.value as any })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light">
                                        <option value="cancelled">Cancelled</option>
                                        <option value="swapped">Swapped / Replaced</option>
                                    </select>
                                </div>
                            </div>
                            {overrideForm.type === 'swapped' && (
                                <div className="space-y-3">
                                    <div>
                                        <label className="block text-sm text-text-secondary mb-1">Replacement Subject</label>
                                        <input type="text" value={overrideForm.replacementSubject} onChange={e => setOverrideForm({ ...overrideForm, replacementSubject: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-sm text-text-secondary mb-1">Replacement Faculty</label>
                                            <input type="text" value={overrideForm.replacementFaculty} onChange={e => setOverrideForm({ ...overrideForm, replacementFaculty: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" />
                                        </div>
                                        <div>
                                            <label className="block text-sm text-text-secondary mb-1">Room</label>
                                            <input type="text" value={overrideForm.replacementRoom} onChange={e => setOverrideForm({ ...overrideForm, replacementRoom: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" />
                                        </div>
                                    </div>
                                </div>
                            )}
                            <div>
                                <label className="block text-sm text-text-secondary mb-1">Reason</label>
                                <input type="text" placeholder="e.g. Faculty on leave" value={overrideForm.reason} onChange={e => setOverrideForm({ ...overrideForm, reason: e.target.value })} className="w-full bg-secondary border border-gray-700 rounded-lg p-2 text-white outline-none focus:border-primary-light" />
                            </div>
                            <div className="flex gap-3 justify-end pt-2">
                                <button type="button" onClick={() => setOverrideModal({ open: false })} className="px-4 py-2 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-colors">Cancel</button>
                                <button type="submit" className="px-4 py-2 bg-warning text-background font-bold rounded-lg hover:bg-yellow-400 transition-colors">Save Override</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
