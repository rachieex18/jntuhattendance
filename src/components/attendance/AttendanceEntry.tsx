import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { format, getDay, parseISO } from 'date-fns';
import {
    Save, Calendar as CalendarIcon, Loader2, CheckCircle2, Circle, XCircle,
    MinusCircle, ArrowLeftRight, Sparkles, AlertTriangle
} from 'lucide-react';
import { useAttendance } from '../../hooks/useAttendance';
import { useAuth } from '../../hooks/useAuth';
import { toast } from 'sonner';
import confetti from 'canvas-confetti';
import type { TimetableEntry, Holiday, Subject, AttendanceStatus } from '../../types/database.types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

type MarkStatus = 'present' | 'absent' | 'no_class' | 'substitute';

interface SlotState {
    status: MarkStatus | null;
    hours: number;
    notes: string;
    substituteSubjectId?: string;
    substituteStatus?: 'present' | 'absent';
}

interface Slot {
    key: string;
    subject: Subject | null;
    ttEntry?: TimetableEntry;
    name: string;
    duration: number;
    isLab: boolean;
    timetableEntryId?: number;
}

// ── Timetable cache helpers (localStorage, version-invalidated) ───────────────

interface TimetableCache {
    version: string;
    data: TimetableEntry[];
    fetchedAt: number;
}

const readTimetableCache = (key: string): TimetableCache | null => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as TimetableCache;
        if (!parsed || !Array.isArray(parsed.data)) return null;
        return parsed;
    } catch {
        return null;
    }
};

const writeTimetableCache = (key: string, cache: TimetableCache) => {
    try {
        localStorage.setItem(key, JSON.stringify(cache));
    } catch {
        // Storage full / unavailable — caching is best-effort
    }
};

export const AttendanceEntry = () => {
    const { user } = useAuth();
    const { subjects = [], addAttendance, refresh } = useAttendance();

    const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [entries, setEntries] = useState<Record<string, SlotState>>({});
    const [loading, setLoading] = useState(false);
    const [showAll, setShowAll] = useState(false);
    const [isCelebrating, setIsCelebrating] = useState(false);

    // Live timetable state (hydrated from cache when available)
    const [timetableForDate, setTimetableForDate] = useState<TimetableEntry[]>([]);
    const [timetableLoading, setTimetableLoading] = useState(false);
    const [timetableError, setTimetableError] = useState<string | null>(null);

    // Holiday state
    const [holiday, setHoliday] = useState<Holiday | null>(null);
    const [holidays, setHolidays] = useState<Holiday[]>([]);

    const sectionKey = user?.section || 'ALL';
    const cacheBase = `tt_cache_${user?.id ?? 'anon'}_${sectionKey}`;
    const versionKey = `tt_ver_${user?.id ?? 'anon'}_${sectionKey}`;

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

    // ── Timetable loading with localStorage cache + version revalidation ─────
    const loadTimetable = useCallback(async (d: string) => {
        if (!user) return;
        const datedKey = `${cacheBase}_${d}`;

        // 1. Serve cached dated data instantly (no spinner)
        const cached = readTimetableCache(datedKey);
        if (cached) {
            setTimetableForDate(cached.data);
            setTimetableError(null);
            setTimetableLoading(false);
        } else {
            setTimetableForDate([]);
            setTimetableLoading(true);
        }

        try {
            // 2. Cheap background version check
            let version: string | null = null;
            try {
                const vRes = await fetch(`${API_BASE}/timetable?userId=${user.id}&versionOnly=true`);
                if (vRes.ok) {
                    const vData = await vRes.json();
                    version = vData.version || null;
                }
            } catch {
                // Version check is best-effort; fall through to full fetch if we have no cache
            }

            const storedVersion = localStorage.getItem(versionKey);

            // 3. Cache is fresh and we already have dated data → done
            if (cached && version && storedVersion === version) {
                setTimetableLoading(false);
                return;
            }

            // 4. Refetch the dated timetable (applies overrides server-side)
            const res = await fetch(`${API_BASE}/timetable?userId=${user.id}&date=${d}`);
            if (!res.ok) throw new Error('Failed to load timetable');
            const data: TimetableEntry[] = await res.json();

            const dayName = DAY_NAMES[getDay(parseISO(d))];
            const forDay = Array.isArray(data)
                ? data.filter((e: TimetableEntry) => e.day === dayName)
                : [];

            setTimetableForDate(forDay);
            setTimetableError(null);
            writeTimetableCache(datedKey, {
                version: version || 'unknown',
                data: forDay,
                fetchedAt: Date.now()
            });
            if (version) localStorage.setItem(versionKey, version);

            // Version bump → drop every stale dated cache for this section
            if (version && storedVersion && storedVersion !== version) {
                Object.keys(localStorage)
                    .filter(k => k.startsWith(`${cacheBase}_`))
                    .forEach(k => localStorage.removeItem(k));
            }
        } catch (err) {
            setTimetableError(err instanceof Error ? err.message : 'Failed');
        } finally {
            setTimetableLoading(false);
        }
    }, [user, cacheBase, versionKey]);

    useEffect(() => {
        if (!user || !date) return;
        loadTimetable(date);
    }, [user, date, loadTimetable]);

    // ── Build the slot list for the selected date ────────────────────────────
    const slots: Slot[] = useMemo(() => {
        const nameMatches = (ttName: string, subName: string) => {
            const a = ttName.toLowerCase();
            const b = subName.toLowerCase();
            return a === b || a.includes(b) || b.includes(a);
        };

        if (showAll || timetableForDate.length === 0) {
            return subjects.map(sub => ({
                key: `sub-${sub.id}`,
                subject: sub,
                name: sub.subject_name,
                duration: sub.subject_type === 'lab' ? 2 : 1.5,
                isLab: sub.subject_type === 'lab'
            }));
        }

        return timetableForDate.map((e, idx) => {
            const subject = subjects.find(s => nameMatches(e.subject_name, s.subject_name)) || null;
            return {
                key: `tt-${e.id}-${idx}`,
                subject,
                ttEntry: e,
                name: e.subject_name,
                duration: e.duration || (subject?.subject_type === 'lab' ? 2 : 1.5),
                isLab: subject ? subject.subject_type === 'lab' : !!e.is_lab,
                timetableEntryId: e.id
            };
        });
    }, [subjects, timetableForDate, showAll]);

    const getHourOptions = (slot: Slot) => {
        const defaultVal = slot.duration;
        if (slot.isLab) {
            return [
                { label: `${defaultVal} hrs (Timetable)`, value: defaultVal },
                { label: '2 hrs (Standard Lab)', value: 2 },
                { label: '3 hrs (Long Lab)', value: 3 },
            ].filter((v, i, arr) => arr.findIndex(a => a.value === v.value) === i);
        }
        return [
            { label: `${defaultVal} hrs (Timetable)`, value: defaultVal },
            { label: '1.5 hrs (Lecture)', value: 1.5 },
            { label: '1 hr (Tutorial)', value: 1 },
            { label: '2 hrs (Double)', value: 2 },
        ].filter((v, i, arr) => arr.findIndex(a => a.value === v.value) === i);
    };

    // Subjects available as substitute picks (section-filtered when possible)
    const substituteOptions = useMemo(() => {
        if (!user?.section) return subjects;
        const inSection = subjects.filter(s => !s.section || s.section === user.section);
        return inSection.length > 0 ? inSection : subjects;
    }, [subjects, user]);

    const setSlot = (key: string, patch: Partial<SlotState>) => {
        setEntries(prev => ({
            ...prev,
            [key]: { ...(prev[key] || { status: null, hours: 0, notes: '' }), ...patch }
        }));
    };

    const markStatus = (slot: Slot, status: MarkStatus) => {
        setSlot(slot.key, {
            status,
            hours: status === 'present' ? slot.duration : status === 'substitute' ? slot.duration : 0,
            substituteSubjectId: status === 'substitute'
                ? (entries[slot.key]?.substituteSubjectId || String(substituteOptions[0]?.id || ''))
                : undefined,
            substituteStatus: status === 'substitute'
                ? (entries[slot.key]?.substituteStatus || 'present')
                : undefined
        });
    };

    const handleMarkAll = () => {
        const next: Record<string, SlotState> = { ...entries };
        slots.forEach(slot => {
            next[slot.key] = {
                status: 'present',
                hours: slot.duration,
                notes: ''
            };
        });
        setEntries(next);
        toast.info('Marked all scheduled classes as attended');
    };

    const handleSubmit = async () => {
        if (holiday) {
            toast.error(`Today is a holiday: ${holiday.title}. Attendance cannot be marked.`);
            return;
        }

        const decided = slots.filter(s => entries[s.key]?.status);
        if (decided.length === 0) {
            toast.error('Please mark at least one slot as Present, Absent, No Class or Substitute.');
            return;
        }

        setLoading(true);
        let successCount = 0;

        try {
            // Aggregate per subject — the DB unique key is (subject_id, user_id, date),
            // so multiple slots of the same subject in one day merge into one record.
            interface Agg {
                subjectId: number;
                attended: number;
                conducted: number;
                status: AttendanceStatus;
                notes: string | null;
                timetableEntryId: number | null;
            }
            const bySubject = new Map<number, Agg>();

            const bump = (
                subjectId: number | null | undefined,
                attended: number,
                conducted: number,
                status: AttendanceStatus,
                notes: string | null,
                timetableEntryId: number | null
            ) => {
                if (!subjectId) return;
                const id = Number(subjectId);
                const existing = bySubject.get(id);
                if (!existing) {
                    bySubject.set(id, {
                        subjectId: id, attended, conducted, status, notes, timetableEntryId
                    });
                } else {
                    existing.attended += attended;
                    existing.conducted += conducted;
                    // A subject that had both a attended slot and an absent slot today
                    // resolves by whichever produced attended hours.
                    if (status !== 'no_class') {
                        existing.status = existing.attended > 0 ? 'present' : 'absent';
                    }
                    existing.notes = notes || existing.notes;
                    existing.timetableEntryId = existing.timetableEntryId ?? timetableEntryId;
                }
            };

            for (const slot of decided) {
                const entry = entries[slot.key]!;
                const ttId = slot.timetableEntryId ?? null;

                if (entry.status === 'no_class') {
                    // Scheduled subject was not conducted — recorded for history, 0/0 hours.
                    bump(slot.subject ? Number(slot.subject.id) : null, 0, 0, 'no_class', entry.notes || null, ttId);
                } else if (entry.status === 'absent') {
                    bump(slot.subject ? Number(slot.subject.id) : null, 0, slot.duration, 'absent', entry.notes || null, ttId);
                } else if (entry.status === 'present') {
                    bump(slot.subject ? Number(slot.subject.id) : null, entry.hours || slot.duration, entry.hours || slot.duration, 'present', entry.notes || null, ttId);
                } else if (entry.status === 'substitute') {
                    // Record against the ACTUAL subject taught in this slot.
                    const actualSubjectId = entry.substituteSubjectId ? Number(entry.substituteSubjectId) : null;
                    if (!actualSubjectId) {
                        toast.error('Pick the substitute subject that was actually taught.');
                        setLoading(false);
                        return;
                    }
                    if (entry.substituteStatus === 'absent') {
                        bump(actualSubjectId, 0, slot.duration, 'absent', entry.notes || null, ttId);
                    } else {
                        bump(actualSubjectId, slot.duration, slot.duration, 'substitute', entry.notes || null, ttId);
                    }
                }
            }

            // Send the aggregated records
            for (const agg of bySubject.values()) {
                const result = await addAttendance({
                    subjectId: agg.subjectId,
                    date,
                    status: agg.status === 'present'
                        ? (agg.attended > 0 && agg.conducted > agg.attended ? 'present' : 'present')
                        : agg.status,
                    hoursAttended: agg.attended,
                    totalHours: agg.conducted,
                    timetableEntryId: agg.timetableEntryId,
                    notes: agg.notes ?? undefined,
                    isMidterm: false
                });
                if (result.success) {
                    successCount++;
                } else if (result.error && /holiday/i.test(result.error)) {
                    toast.error(result.error);
                    break;
                } else if (result.error) {
                    toast.error(result.error);
                }
            }

            if (successCount > 0) {
                confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 }, colors: ['#10b981', '#34d399', '#60a5fa'] });
                setIsCelebrating(true);
                toast.success(`${successCount} record${successCount > 1 ? 's' : ''} saved!`, {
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

    const statusButton = (
        slot: Slot,
        status: MarkStatus,
        Icon: React.ComponentType<{ className?: string }>,
        label: string,
        activeCls: string
    ) => {
        const active = entries[slot.key]?.status === status;
        return (
            <button
                key={status}
                onClick={() => markStatus(slot, status)}
                title={label}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wide border transition-all active:scale-95 ${
                    active ? activeCls : 'bg-secondary border-gray-700 text-gray-400 hover:border-gray-500 hover:text-text-primary'
                }`}
            >
                <Icon className="w-4 h-4" />
                {label}
            </button>
        );
    };

    const noTimetable = !timetableLoading && !timetableError && timetableForDate.length === 0 && !showAll;
    const decidedCount = slots.filter(s => entries[s.key]?.status).length;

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
                        {showAll ? 'Smart Filter Off' : 'Smart Filter On'}
                    </button>

                    <button
                        onClick={handleMarkAll}
                        disabled={slots.length === 0 || !!holiday}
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
                    slots.map(slot => {
                        const entry: SlotState = entries[slot.key] || { status: null, hours: 0, notes: '' };
                        const decided = !!entry.status;
                        return (
                            <div
                                key={slot.key}
                                className={`group transition-all duration-300 p-5 rounded-2xl border ${
                                    decided
                                        ? 'bg-primary-dark/40 border-primary-light shadow-[0_0_20px_rgba(37,99,235,0.1)]'
                                        : 'bg-secondary border-gray-800 hover:border-gray-600'
                                }`}
                            >
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                                    <div className="flex items-center gap-5 flex-1">
                                        <div className={`p-1 rounded-full transition-all duration-500 ${
                                            entry.status === 'present' || entry.status === 'substitute'
                                                ? 'text-success scale-110'
                                                : entry.status === 'absent'
                                                    ? 'text-danger scale-110'
                                                    : entry.status === 'no_class'
                                                        ? 'text-gray-400'
                                                        : 'text-gray-700 group-hover:text-gray-500'
                                        }`}>
                                            {entry.status === 'present' || entry.status === 'substitute'
                                                ? <CheckCircle2 className="w-9 h-9" />
                                                : entry.status === 'absent'
                                                    ? <XCircle className="w-9 h-9" />
                                                    : entry.status === 'no_class'
                                                        ? <MinusCircle className="w-9 h-9" />
                                                        : <Circle className="w-9 h-9" />}
                                        </div>
                                        <div>
                                            <h3 className={`font-bold text-lg transition-colors ${
                                                decided ? 'text-white' : 'text-text-secondary group-hover:text-text-primary'
                                            }`}>
                                                {slot.name}
                                                {!slot.subject && (
                                                    <span className="ml-2 text-[10px] uppercase font-black text-warning">
                                                        (not in your subjects)
                                                    </span>
                                                )}
                                            </h3>
                                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                                                {slot.isLab && (
                                                    <span className="text-[10px] px-2 py-0.5 rounded-md font-black uppercase tracking-widest bg-indigo-900/40 text-indigo-300">
                                                        lab
                                                    </span>
                                                )}
                                                {slot.ttEntry && (
                                                    <span className="text-[10px] text-gray-500 font-medium">
                                                        {slot.ttEntry.start_time}–{slot.ttEntry.end_time}
                                                        {slot.ttEntry.room ? ` · ${slot.ttEntry.room}` : ''}
                                                        {slot.ttEntry._override?.override_type === 'swapped' && (
                                                            <span className="ml-1 text-yellow-400">(Rescheduled)</span>
                                                        )}
                                                    </span>
                                                )}
                                                <span className="text-[10px] text-gray-500">
                                                    {slot.duration} hrs scheduled
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 justify-end">
                                        {statusButton(slot, 'present', CheckCircle2, 'Present', 'bg-success/20 border-success text-success')}
                                        {statusButton(slot, 'absent', XCircle, 'Absent', 'bg-danger/20 border-danger text-danger')}
                                        {statusButton(slot, 'no_class', MinusCircle, 'No Class', 'bg-gray-700/40 border-gray-500 text-gray-300')}
                                        {statusButton(slot, 'substitute', ArrowLeftRight, 'Substitute', 'bg-primary/20 border-primary-light text-primary-light')}
                                    </div>
                                </div>

                                {/* Details revealed once a status is chosen */}
                                {entry.status === 'present' && (
                                    <div className="flex flex-wrap items-end gap-4 mt-4 pt-4 border-t border-gray-700/50">
                                        <div className="flex flex-col gap-1.5">
                                            <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Duration</label>
                                            <select
                                                className="bg-surface border border-gray-700 rounded-xl px-3 py-2 text-sm outline-none focus:border-primary-light min-w-[160px] text-text-primary shadow-sm hover:border-gray-500 transition-colors"
                                                value={entry.hours}
                                                onChange={(e) => setSlot(slot.key, { hours: Number(e.target.value) })}
                                            >
                                                {getHourOptions(slot).map(opt => (
                                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
                                            <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Notes</label>
                                            <input
                                                type="text"
                                                placeholder="E.g. Extra class held..."
                                                className="bg-surface border border-gray-700 rounded-xl px-4 py-2 text-sm outline-none focus:border-primary-light w-full text-text-primary placeholder:text-gray-600 transition-all font-medium"
                                                value={entry.notes}
                                                onChange={(e) => setSlot(slot.key, { notes: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                )}

                                {entry.status === 'absent' && (
                                    <div className="flex flex-wrap items-end gap-4 mt-4 pt-4 border-t border-gray-700/50">
                                        <span className="text-xs text-danger font-bold">
                                            Marked absent for {slot.duration} hrs — counts as conducted but not attended.
                                        </span>
                                        <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
                                            <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Notes</label>
                                            <input
                                                type="text"
                                                placeholder="Reason (optional)"
                                                className="bg-surface border border-gray-700 rounded-xl px-4 py-2 text-sm outline-none focus:border-primary-light w-full text-text-primary placeholder:text-gray-600 transition-all font-medium"
                                                value={entry.notes}
                                                onChange={(e) => setSlot(slot.key, { notes: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                )}

                                {entry.status === 'substitute' && (
                                    <div className="flex flex-wrap items-end gap-4 mt-4 pt-4 border-t border-gray-700/50">
                                        <div className="flex flex-col gap-1.5">
                                            <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Actual Subject Taught</label>
                                            <select
                                                className="bg-surface border border-gray-700 rounded-xl px-3 py-2 text-sm outline-none focus:border-primary-light min-w-[240px] text-text-primary shadow-sm hover:border-gray-500 transition-colors"
                                                value={entry.substituteSubjectId || ''}
                                                onChange={(e) => setSlot(slot.key, { substituteSubjectId: e.target.value })}
                                            >
                                                <option value="" disabled>Pick subject…</option>
                                                {substituteOptions.map(sub => (
                                                    <option key={sub.id} value={String(sub.id)}>{sub.subject_name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="flex flex-col gap-1.5">
                                            <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">You Were</label>
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => setSlot(slot.key, { substituteStatus: 'present' })}
                                                    className={`px-3 py-2 rounded-xl text-xs font-black border transition-all ${
                                                        entry.substituteStatus !== 'absent'
                                                            ? 'bg-success/20 border-success text-success'
                                                            : 'bg-secondary border-gray-700 text-gray-400'
                                                    }`}
                                                >
                                                    Present
                                                </button>
                                                <button
                                                    onClick={() => setSlot(slot.key, { substituteStatus: 'absent' })}
                                                    className={`px-3 py-2 rounded-xl text-xs font-black border transition-all ${
                                                        entry.substituteStatus === 'absent'
                                                            ? 'bg-danger/20 border-danger text-danger'
                                                            : 'bg-secondary border-gray-700 text-gray-400'
                                                    }`}
                                                >
                                                    Absent
                                                </button>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
                                            <label className="text-[10px] text-gray-500 font-black uppercase tracking-tighter">Notes</label>
                                            <input
                                                type="text"
                                                placeholder="E.g. OS taken instead of CN"
                                                className="bg-surface border border-gray-700 rounded-xl px-4 py-2 text-sm outline-none focus:border-primary-light w-full text-text-primary placeholder:text-gray-600 transition-all font-medium"
                                                value={entry.notes}
                                                onChange={(e) => setSlot(slot.key, { notes: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })
                ))}

                {!holiday && (
                    <div className="pt-10">
                        <button
                            onClick={handleSubmit}
                            disabled={loading || slots.length === 0 || decidedCount === 0 || !!holiday}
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
                            {decidedCount > 0
                                ? `${decidedCount} slot${decidedCount > 1 ? 's' : ''} ready to save`
                                : 'Cloud Database Status:'}
                            {decidedCount === 0 && (
                                <span className="text-success inline-flex items-center gap-1 ml-2">
                                    Online <div className="w-1.5 h-1.5 bg-success rounded-full animate-ping"></div>
                                </span>
                            )}
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};
