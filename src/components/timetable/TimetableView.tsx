import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { Calendar, Clock, MapPin } from 'lucide-react';
import { toast } from 'sonner';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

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
}

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

export function TimetableView() {
    const { user } = useAuth();
    const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeDay, setActiveDay] = useState<string>('');

    useEffect(() => {
        // Determine today's day name in English (e.g. MONDAY)
        const dayNames = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
        const today = dayNames[new Date().getDay()];
        setActiveDay(today === 'SUNDAY' ? 'MONDAY' : today); // Fallback to MONDAY on Sunday

        if (user) {
            fetchTimetable();
        }
    }, [user]);

    const fetchTimetable = async () => {
        try {
            const res = await fetch(`${API_BASE}/timetable?userId=${user?.id}`);
            const data = await res.json();
            if (res.ok) {
                setTimetable(data);
            } else {
                toast.error(data.error || 'Failed to fetch timetable');
            }
        } catch (err) {
            console.error(err);
            toast.error('Network error fetching timetable');
        } finally {
            setLoading(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center p-20">
                <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary-light"></div>
            </div>
        );
    }

    // Group timetable entries by day
    const groupedTimetable = timetable.reduce((acc, entry) => {
        const day = entry.day.toUpperCase();
        if (!acc[day]) acc[day] = [];
        acc[day].push(entry);
        return acc;
    }, {} as Record<string, TimetableEntry[]>);

    const dayEntries = groupedTimetable[activeDay] || [];

    return (
        <div className="bg-surface rounded-xl border border-gray-800 p-6 shadow-lg animate-fadeIn text-text">
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h2 className="text-2xl font-bold text-text-primary flex items-center gap-2">
                        <Calendar className="w-6 h-6 text-primary-light" />
                        Weekly Timetable
                    </h2>
                    <p className="text-text-secondary text-sm mt-1">Section: {user?.section}</p>
                </div>
            </div>

            {/* Day Selector Buttons */}
            <div className="flex flex-wrap gap-2 mb-8 border-b border-gray-800 pb-4">
                {DAYS.map((day) => {
                    const hasClasses = (groupedTimetable[day]?.length ?? 0) > 0;
                    const isToday = new Date().getDay() === DAYS.indexOf(day) + 1 || (new Date().getDay() === 0 && day === 'SUNDAY');
                    
                    return (
                        <button
                            key={day}
                            onClick={() => setActiveDay(day)}
                            className={`px-4 py-2 rounded-lg font-semibold text-sm transition-all ${
                                activeDay === day
                                    ? 'bg-primary-light text-background shadow-md'
                                    : isToday
                                    ? 'bg-primary/20 text-primary-light border border-primary/40'
                                    : 'bg-secondary hover:bg-gray-800 text-text-secondary'
                            }`}
                        >
                            {day.charAt(0) + day.slice(1).toLowerCase()}
                            {isToday && <span className="ml-1.5 text-[10px] uppercase font-bold tracking-wider opacity-80">(Today)</span>}
                        </button>
                    );
                })}
            </div>

            {/* Timetable Entries List */}
            <div>
                {dayEntries.length === 0 ? (
                    <div className="text-center py-12 bg-secondary/30 rounded-lg border border-dashed border-gray-800">
                        <Calendar className="w-8 h-8 mx-auto text-gray-600 mb-2" />
                        <p className="text-text-secondary">No classes scheduled for {activeDay.charAt(0) + activeDay.slice(1).toLowerCase()}</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {dayEntries.map((entry) => (
                            <div
                                key={entry.id}
                                className={`p-5 rounded-xl border transition-all flex flex-col justify-between ${
                                    entry.is_lab
                                        ? 'bg-purple-950/10 border-purple-900/40 hover:border-purple-800/60'
                                        : 'bg-blue-950/10 border-blue-900/40 hover:border-blue-800/60'
                                }`}
                            >
                                <div>
                                    <div className="flex justify-between items-start mb-3">
                                        <h3 className="font-bold text-white text-lg flex-grow pr-2">{entry.subject_name}</h3>
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                            entry.is_lab
                                                ? 'bg-purple-500/20 text-purple-300'
                                                : 'bg-blue-500/20 text-blue-300'
                                        }`}>
                                            {entry.is_lab ? 'Lab' : 'Theory'}
                                        </span>
                                    </div>

                                    <div className="space-y-2 text-sm text-text-secondary">
                                        <div className="flex items-center gap-2">
                                            <Clock className="w-4 h-4 text-gray-500" />
                                            <span>
                                                {entry.start_time} – {entry.end_time} ({entry.duration} {entry.duration === 1 ? 'hr' : 'hrs'})
                                            </span>
                                        </div>
                                        {entry.room && (
                                            <div className="flex items-center gap-2">
                                                <MapPin className="w-4 h-4 text-gray-500" />
                                                <span>Room: {entry.room}</span>
                                            </div>
                                        )}
                                        {entry.faculty && (
                                            <div className="flex items-center gap-2">
                                                <span className="w-4 h-4 text-gray-500 text-center text-xs">👤</span>
                                                <span>{entry.faculty}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
