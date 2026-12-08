import React, { useState, useMemo, useEffect } from 'react';
import { format, getDay, parseISO } from 'date-fns';
import {
    Save, Calendar as CalendarIcon, Loader2, CheckCircle2, Circle,
    FilterX, Sparkles, AlertTriangle
} from 'lucide-react';
import { useAttendance } from '../../hooks/useAttendance';
import { useAuth } from '../../hooks/useAuth';
import { toast } from 'sonner';
import confetti from 'canvas-confetti';
import type { TimetableEntry, Holiday } from '../../types/database.types';

interface AttendanceEntryRecord {
    visited: boolean;
    hours: number;
    notes: string;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

export const AttendanceEntry = () => {
    const { user } = useAuth();
    const { subjects = [], addAttendance, refresh } = useAttendance();

    const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [entries, setEntries] = useState<Record<string, AttendanceEntryRecord>>({});
    const [loading, setLoading] = useState(false);
    const [showAll, setShowAll] = useState(false);
    const [isCelebrating, setIsCelebrating] = useState(false);

    // Live timetable state
    const [timetableForDate, setTimetableForDate] = useState<TimetableEntry[]>([]);
    const [timetableLoading, setTimetableLoading] = useState(false);
    const [timetableError, setTimetableError] = useState<string | null>(null);

    // Holiday state
    const [holiday, setHoliday] = useState<Holiday | null>(null);
    const [holidays, setHolidays] = useState<Holiday[]>([]);

    // Safe date parsing
    const safeDateObj = useMemo(() => {
        try { return parseISO(date); } catch { return new Date(); }
    }, [date]);

    // Fetch holidays once on mount
    useEffect(() => {
        if (!user) return;
        fetch(`${API_BASE}/holidays?userId=${user.id}`)
            .then(r => r.ok ? r.json() : [])
            .then(data => setHolidays(Array.isArray(data) ? data : []))
            .catch(() => {});
    }, [user]);

    // Check if selected date is a holiday
    useEffect(() => {
        if (!date || holidays.length === 0) {
            setHoliday(null);
            return;
        }
        const d = new Date(date);
        const found = holidays.find(h => {
            const start = new Date(h.start_date);
            const end = new Date(h.end_date);
            return d >= start && d <= end;
        });
        setHoliday(found || null);
    }, [date, holidays]);

    // Fetch live timetable for the selected date (applies overrides)
    useEffect(() => {
        if (!user || !date) return;
        setTimetableLoading(true);
        setTimetableError(null);
        fetch(`${API_BASE}/timetable?userId=${user.id}&date=${date}`)
            .then(r => r.ok ? r.json() : Promise.reject(new Error('Failed')))
            .then(data => {
                // Filter to the day matching the selected date
                const dayName = DAY_NAMES[getDay(parseISO(date))];
                const forDay = Array.isArray(data)
                    ? data.filter((e: TimetableEntry) => e.day === dayName)
                    : [];
                setTimetableForDate(forDay);
            })
            .catch(err => setTimetableError(err.message))
            .finally(() => setTimetableLoading(false));
    }, [user, date]);

    // Which subjects to show — either all subjects or filtered by today's timetable subjects
    const filteredSubjects = useMemo(() => {
        if (!Array.isArray(subjects) || subjects.length === 0) return [];
        if (showAll) return subjects;

        // Map timetable subject_name → timetable entry (for duration hints)
        const ttSubjectNames = new Set(
            timetableForDate.map(e => e.subject_name.toLowerCase())
        );
        if (ttSubjectNames.size === 0) return [];

        // Match subjects by exact name or if the timetable entry name contains the subject name
        return subjects.filter(sub => {
            const subLower = sub.subject_name.toLowerCase();
            // Direct match
            if (ttSubjectNames.has(subLower)) return true;
            // Partial: subject name is a substring of a timetable entry name or vice versa
            for (const ttName of ttSubjectNames) {
                if (ttName.includes(subLower) || subLower.includes(ttName)) return true;
            }
            return false;
        });
    }, [subjects, timetableForDate, showAll]);

    // Default hours hint from the timetable for a given subject
    const getDefaultHours = (subjectName: string): number => {
        const subLower = subjectName.toLowerCase();
        const entry = timetableForDate.find(e =>
            e.subject_name.toLowerCase() === subLower ||
            e.subject_name.toLowerCase().includes(subLower) ||
            subLower.includes(e.subject_name.toLowerCase())
        );
        if (entry) return entry.duration;
        return subjects.find(s => s.subject_name === subjectName)?.subject_type === 'lab' ? 2 : 1.5;
    };

    const handleEntryChange = (subjectId: string, field: keyof AttendanceEntryRecord, value: string | number | boolean) => {
        setEntries(prev => ({
            ...prev,
            [subjectId]: { ...prev[subjectId] || { visited: false, hours: 0, notes: '' }, [field]: value }
        }));
    };

    const toggleVisited = (subjectId: string) => {
        const subject = subjects.find(s => s.id === subjectId);
        const isCurrentlyVisited = !!entries[subjectId]?.visited;
        handleEntryChange(subjectId, 'visited', !isCurrentlyVisited);
        if (!isCurrentlyVisited && subject) {
            handleEntryChange(subjectId, 'hours', getDefaultHours(subject.subject_name));
        }
    };

    const handleMarkAll = () => {
        const newEntries = { ...entries };
        filteredSubjects.forEach(sub => {
            newEntries[sub.id] = { visited: true, hours: getDefaultHours(sub.subject_name), notes: '' };
        });
        setEntries(newEntries);
        toast.info('Marked all scheduled classes as attended');
    };

    const handleSubmit = async () => {
        if (holiday) {
            toast.error(`Today is a holiday: ${holiday.title}. Attendance cannot be marked.`);
            return;
        }

        const attendedSubjects = filteredSubjects.filter(sub => entries[sub.id]?.visited);
        if (attendedSubjects.length === 0) {
            toast.error('Please mark at least one subject as attended.');
            return;
        }

        setLoading(true);
        let successCount = 0;

        try {
            for (const sub of attendedSubjects) {
                const entry = entries[sub.id];
                const result = await addAttendance({
                    subjectId: Number(sub.id),
                    date,
                    hoursAttended: entry.hours,
                    totalHours: entry.hours,
                    isMidterm: false,
                    notes: entry.notes
                });
                if (result.success) {
                    successCount++;
                } else if (result.error?.includes('holiday')) {
                    toast.error(result.error);
                    break;
                }
            }

            if (successCount > 0) {
                confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 }, colors: ['#10b981', '#34d399', '#60a5fa'] });
                setIsCelebrating(true);
                toast.success(`${successCount} class${successCount > 1 ? 'es' : ''} saved!`, {
                    description: 'Your stats are recalculated!'
                });
                setTimeout(() => setIsCelebrating(false), 3000);
                await refresh();
                setEntries({});
            }
        } catch {
            toast.error('Sync failed.');
        } finally {
            setLoading(false);
        }
    };

    const getHourOptions = (subjectName: string, type: string) => {
        const defaultVal = getDefaultHours(subjectName);
        if (type === 'lab') {
            return [
                { label: `${defaultVal} hrs (Timetable)`, value: defaultVal },
                { label: '2 hrs (Standard Lab)', value: 2 },
                { label: '3 hrs (Long Lab)', value: 3 },
                { label: '0 hrs (Bunked)', value: 0 },
            ].filter((v, i, arr) => arr.findIndex(a => a.value === v.value) === i);
        }
        return [
            { label: `${defaultVal} hrs (Timetable)`, value: defaultVal },
            { label: '1.5 hrs (Lecture)', value: 1.5 },
            { label: '1 hr (Tutorial)', value: 1 },
            { label: '2 hrs (Double)', value: 2 },
            { label: '0 hrs (Bunked)', value: 0 },
        ].filter((v, i, arr) => arr.findIndex(a => a.value === v.value) === i);
    };

    const noTimetable = !timetableLoading && !timetableError && timetableForDate.length === 0 && !showAll;

    return (
        <div className="bg-surface p-6 rounded-xl border border-gray-800 shadow-xl max-w-4xl mx-auto animate-fadeIn relative overflow-hidden">
            {isCelebrating && (
                <div className="absolute inset-0 pointer-events-none z-50 flex items-center justify-center bg-success/5 animate-pulse">
                    <Sparkles className="w-64 h-64 text-success/10 rotate-12" />
                </div>
            )}

            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-10 gap-6">
                <div>
                    <h2 className="text-3xl font-black text-white flex items-center gap-3">
                        <CalendarIcon className="w-8 h-8 text-primary-light" />
                        Today's Agenda
                    </h2>
                    <p className="text-text-secondary text-sm font-medium mt-1">
                        Attendance for{' '}
                        <span className="text-primary-light font-bold underline underline-offset-4 decoration-primary-light/30">
                            {safeDateObj instanceof Date && !isNaN(safeDateObj.getTime())
                                ? format(safeDateObj, 'EEEE, MMMM do')
                                : 'Selected Date'}
                        </span>
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <button
                        onClick={() => setDate(format(new Date(), 'yyyy-MM-dd'))}
                        className="px-4 py-2 bg-primary/20 hover:bg-primary/40 text-primary-light rounded-xl text-xs font-black border border-primary-light/10 transition-all active:scale-95"
                    >
                        Jump to Today
                    </button>

                    <button
                        onClick={() => setShowAll(!showAll)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                            showAll
                                ? 'bg-warning/10 border-warning text-warning'
                                : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-400'
                        }`}
                    >
                        {showAll ? <FilterX className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                        {showAll ? 'Smart Filter Off' : "Smart Filter On"}
                    </button>

                    <button
                        onClick={handleMarkAll}
                        disabled={filteredSubjects.length === 0 || !!holiday}
                        className="p-2 px-4 bg-success/10 text-success hover:bg-success hover:text-white border border-success/20 rounded-xl text-xs font-bold transition-all flex items-center gap-2 disabled:opacity-30 self-stretch"
                    >
                        <CheckCircle2 className="w-4 h-4" />
                        Mark All Today
                    </button>

                    <div className="flex items-center gap-3 bg-secondary px-4 py-2 rounded-xl border border-primary-light/10 shadow-inner">
                        <input
                            type="date"
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                            className="bg-transparent text-text-primary outline-none text-sm font-black cursor-pointer"
                        />
                    </div>
                </div>
            </div>

            {/* Holiday banner */}
            {holiday && (
                <div className="mb-6 p-4 rounded-xl bg-orange-900/20 border border-orange-700/40 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-orange-400 mt-0.5 flex-shrink-0" />
                    <div>
                        <p className="text-orange-300 font-bold">{holiday.title}</p>
                        {holiday.reason && (
                            <p className="text-orange-400/80 text-sm mt-0.5">{holiday.reason}</p>
                        )}
                        <p className="text-orange-500 text-xs mt-1">Attendance cannot be marked on a holiday.</p>
                    </div>
                </div>
            )}

            {/* Timetable loading / error states */}
            {timetableLoading && (
                <div className="flex items-center gap-2 text-text-secondary text-sm mb-4">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading today's schedule...
                </div>
            )}

            <div className="space-y-4">
                {!holiday && (noTimetable ? (
                    <div className="py-20 text-center bg-secondary/30 rounded-3xl border border-dashed border-gray-800">
                        <div className="bg-gray-800/50 w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6">
                            <CalendarIcon className="w-12 h-12 text-gray-600" />
                        </div>
                        <h3 className="text-xl font-bold text-text-secondary">No Classes Scheduled</h3>
                        <p className="text-gray-500 text-sm mt-2 max-w-xs mx-auto">
                            {timetableError
                                ? `Could not load timetable: ${timetableError}`
                                : 'No timetable entries for this day. An admin can configure the timetable.'}
                        </p>
                        <div className="flex justify-center gap-3 mt-6">
                            <button
                                onClick={() => setShowAll(true)}
                                className="px-6 py-2 bg-primary-dark/30 text-primary-light border border-primary-light/20 rounded-xl text-sm font-bold hover:bg-primary-light hover:text-white transition-all"
                            >
                                Show All Subjects
                            </button>
                        </div>
                    </div>
                ) : (
                    filteredSubjects.map(subject => {
                        const entry = entries[subject.id] || { visited: false, hours: 0, notes: '' };
                        const ttEntry = timetableForDate.find(e =>
                            e.subject_name.toLowerCase().includes(subject.subject_name.toLowerCase()) ||
                            subject.subject_name.toLowerCase().includes(e.subject_name.toLowerCase())
                        );
                        return (
                            <div
                                key={subject.id}
                                className={`group transition-all duration-300 p-5 rounded-2xl border ${
                                    entry.visited
                                        ? 'bg-primary-dark/40 border-primary-light shadow-[0_0_20px_rgba(37,99,235,0.1)]'
                                        : 'bg-secondary border-gray-800 hover:border-gray-600'
                                }`}
                            >
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                                    <div
                                        className="flex items-center gap-5 flex-1 cursor-pointer select-none"
                                        onClick={() => toggleVisited(subject.id)}
                                    >
                                        <div className={`p-1 rounded-full transition-all duration-500 ${
                                            entry.visited ? 'text-primary-light scale-125 rotate-[360deg]' : 'text-gray-700 group-hover:text-gray-500'
                                        }`}>
                                            {entry.visited
                                                ? <CheckCircle2 className="w-10 h-10 drop-shadow-[0_0_8px_rgba(96,165,250,0.5)]" />
                                                : <Circle className="w-10 h-10" />}
                                        </div>
                                        <div>
                                            <h3 className={`font-bold text-lg transition-colors ${
                                                entry.visited ? 'text-white' : 'text-text-secondary group-hover:text-text-primary'
                                            }`}>
                                                {subject.subject_name}
                                            </h3>
                                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                                                <span className={`text-[10px] px-2 py-0.5 rounded-md font-black uppercase tracking-widest ${
                                                    subject.subject_type === 'lab'
                                                        ? 'bg-indigo-900/40 text-indigo-300'
                                                        : 'bg-amber-900/40 text-amber-300'
                                                }`}>
                                                    {subject.subject_type}
                                                </span>
                                                {ttEntry && (
                                                    <span className="text-[10px] text-gray-500 font-medium">
                                                        {ttEntry.start_time}–{ttEntry.end_time}
                                                        {ttEntry.room ? ` · ${ttEntry.room}` : ''}
                                                        {ttEntry._override?.override_type === 'swapped' && (
                                                            <span className="ml-1 text-yellow-400">(Rescheduled)</span>
                                                        )}
                                                    </span>
                                                )}
                                                {entry.visited && (
                                                    <span className="text-[10px] bg-primary/20 px-2 py-0.5 rounded text-primary-light uppercase font-black">
                                                        Selected: {entry.hours} hrs
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {entry.visited && (
                                        <div className="flex flex-wrap items-end gap-4">
                                            <div className="flex flex-col gap-1.5">
                                                <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Duration</label>
                                                <select
                                                    className="bg-surface border border-gray-700 rounded-xl px-3 py-2 text-sm outline-none focus:border-primary-light min-w-[160px] text-text-primary shadow-sm hover:border-gray-500 transition-colors"
                                                    value={entry.hours}
                                                    onChange={(e) => handleEntryChange(subject.id, 'hours', Number(e.target.value))}
                                                >
                                                    {getHourOptions(subject.subject_name, subject.subject_type).map(opt => (
                                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                    ))}
                                                </select>
                                            </div>

                                            <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
                                                <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Notes</label>
                                                <input
                                                    type="text"
                                                    placeholder="E.g. Lab work..."
                                                    className="bg-surface border border-gray-700 rounded-xl px-4 py-2 text-sm outline-none focus:border-primary-light w-full text-text-primary placeholder:text-gray-600 transition-all font-medium"
                                                    value={entry.notes}
                                                    onChange={(e) => handleEntryChange(subject.id, 'notes', e.target.value)}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })
                ))}

                {!holiday && (
                    <div className="pt-10">
                        <button
                            onClick={handleSubmit}
                            disabled={loading || filteredSubjects.length === 0 || !!holiday}
                            className={`group relative w-full py-6 rounded-3xl font-black text-2xl shadow-2xl flex items-center justify-center gap-4 transition-all active:scale-95 disabled:opacity-30 disabled:grayscale disabled:scale-100 ${
                                isCelebrating
                                    ? 'bg-success text-white scale-[1.02]'
                                    : 'bg-gradient-to-r from-primary to-primary-light hover:from-primary-light hover:to-primary text-white'
                            }`}
                        >
                            {loading ? (
                                <div className="flex items-center gap-3">
                                    <Loader2 className="w-8 h-8 animate-spin" />
                                    <span>Syncing...</span>
                                </div>
                            ) : isCelebrating ? (
                                <div className="flex items-center gap-3 animate-bounce">
                                    <CheckCircle2 className="w-8 h-8" />
                                    <span>Saved!</span>
                                </div>
                            ) : (
                                <>
                                    <Save className="w-8 h-8 group-hover:scale-125 transition-transform" />
                                    <span>Save Attendance</span>
                                </>
                            )}
                            <div className="absolute inset-0 rounded-3xl bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                        </button>
                        <p className="text-center text-[11px] text-gray-500 mt-5 uppercase tracking-[0.3em] font-black">
                            Cloud Database Status:{' '}
                            <span className="text-success inline-flex items-center gap-1">
                                Online <div className="w-1.5 h-1.5 bg-success rounded-full animate-ping"></div>
                            </span>
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};
