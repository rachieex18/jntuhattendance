import { useState, useEffect } from 'react';
import { useAuth } from './useAuth';
import { Subject, Attendance, Holiday, AttendanceStatus } from '../types/database.types';
import { calculateAttendanceStats, calculateBunkableHours, calculateNeededHours, getAttendanceTrend } from '../lib/calculations';
import { toast } from 'sonner';

interface AttendanceStats {
    totalAttended: number;
    totalExpected: number;
    aggregatePercentage: number;
    status: 'safe' | 'condonation' | 'detained';
    subjectStats: Array<{
        id: string;
        subject_name: string;
        subject_type: string;
        credits: number;
        hours_per_week: number;
        attended: number;
        total: number;
        percentage: number;
        previous_conducted?: number;
        previous_attended?: number;
    }>;
    bunkableHours: number;
    neededHours: number;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export const useAttendance = () => {
    const { user } = useAuth();
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [attendance, setAttendance] = useState<Attendance[]>([]);
    const [holidays, setHolidays] = useState<Holiday[]>([]);
    const [stats, setStats] = useState<AttendanceStats | null>(null);
    const [trendData, setTrendData] = useState<Array<{ date: string, percentage: number }>>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (user) {
            fetchData(true);
        }
    }, [user]);

    const fetchData = async (isInitial = false) => {
        if (!user) return;

        if (isInitial) setLoading(true);
        try {
            // Fetch subjects
            const subjectsResponse = await fetch(`${API_BASE}/subjects?userId=${user.id}`);
            if (!subjectsResponse.ok) {
                console.error('Subjects fetch failed:', subjectsResponse.status);
                setSubjects([]);
                return;
            }
            const subjectsData = await subjectsResponse.json();

            // Fetch attendance
            const attendanceResponse = await fetch(`${API_BASE}/attendance?userId=${user.id}`);
            if (!attendanceResponse.ok) {
                console.error('Attendance fetch failed:', attendanceResponse.status);
                setAttendance([]);
                return;
            }
            const attendanceData = await attendanceResponse.json();

            // Fetch holidays for the active semester (used to exclude from percentage calculation)
            let fetchedHolidays: Holiday[] = [];
            try {
                const holidaysResponse = await fetch(`${API_BASE}/holidays?userId=${user.id}`);
                if (holidaysResponse.ok) {
                    const h = await holidaysResponse.json();
                    fetchedHolidays = Array.isArray(h) ? h : [];
                }
            } catch {
                // Holidays fetch failing is non-fatal
            }

            const fetchedSubjects = Array.isArray(subjectsData) ? subjectsData : [];
            const fetchedAttendance = Array.isArray(attendanceData) ? attendanceData : [];

            setSubjects(fetchedSubjects);
            setAttendance(fetchedAttendance);
            setHolidays(fetchedHolidays);

            const calculatedStats = calculateAttendanceStats(fetchedSubjects, fetchedAttendance, fetchedHolidays);
            const bunkable = calculateBunkableHours(calculatedStats.totalAttended, calculatedStats.totalExpected);
            const needed = calculateNeededHours(calculatedStats.totalAttended, calculatedStats.totalExpected);
            const trend = getAttendanceTrend(fetchedAttendance, fetchedHolidays);

            setStats({
                ...calculatedStats,
                bunkableHours: bunkable,
                neededHours: needed
            } as AttendanceStats);
            setTrendData(trend);
        } catch (error) {
            console.error('Error fetching attendance data:', error);
            toast.error("Failed to load attendance data. Please refresh.");
        } finally {
            if (isInitial) setLoading(false);
        }
    };

    const addSubject = async (subjectData: { subjectName: string; credits: number; hoursPerWeek: number; subjectType: string }, skipRefresh = false) => {
        if (!user) return { success: false, error: 'User not authenticated' };

        try {
            const response = await fetch(`${API_BASE}/subjects`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    userId: user.id,
                    ...subjectData,
                }),
            });

            if (response.ok) {
                if (!skipRefresh) await fetchData(); // Refresh data only if not skipped
                return { success: true };
            } else {
                const error = await response.json();
                return { success: false, error: error.error };
            }
        } catch (error) {
            return { success: false, error: 'Network error' };
        }
    };

    const batchAddSubjects = async (subjectsList: Array<{ subjectName: string; credits: number; hoursPerWeek: number; subjectType: string }>) => {
        if (!user) return { successCount: 0, total: subjectsList.length, error: 'User not authenticated' };

        const results = [];
        for (const sub of subjectsList) {
            const result = await addSubject(sub, true); // Skip refresh for each
            results.push(result);
        }

        await fetchData(false); // Fetch once at the end
        const successCount = results.filter(r => r.success).length;
        const firstError = results.find(r => !r.success)?.error;
        
        return { 
            successCount, 
            total: subjectsList.length,
            error: successCount === 0 ? firstError : (successCount < subjectsList.length ? 'Some subjects failed to save' : null)
        };
    };

    const addAttendance = async (attendanceData: {
        subjectId: number | string;
        date: string;
        status?: AttendanceStatus;
        hoursAttended?: number;
        totalHours?: number;
        substituteSubjectId?: number | string | null;
        timetableEntryId?: number | null;
        isMidterm?: boolean;
        notes?: string;
    }) => {
        if (!user) return { success: false, error: 'User not authenticated' };

        try {
            const response = await fetch(`${API_BASE}/attendance`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    userId: user.id,
                    ...attendanceData,
                }),
            });

            if (response.ok) {
                return { success: true };
            } else {
                const error = await response.json().catch(() => ({ error: 'Request failed' }));
                return { success: false, error: error.error || `Request failed (${response.status})` };
            }
        } catch (error) {
            return { success: false, error: 'Network error' };
        }
    };

    // PATCH — correct an existing attendance record (status, hours, notes, subject).
    const updateAttendance = async (payload: {
        id: number | string;
        status?: AttendanceStatus;
        subjectId?: number | string;
        substituteSubjectId?: number | string | null;
        hoursAttended?: number;
        totalHours?: number;
        notes?: string | null;
        timetableEntryId?: number | null;
        isMidterm?: boolean;
    }) => {
        if (!user) return { success: false, error: 'User not authenticated' };

        try {
            const response = await fetch(`${API_BASE}/attendance`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: user.id, ...payload }),
            });

            if (response.ok) {
                await fetchData();
                return { success: true };
            } else {
                const error = await response.json().catch(() => ({ error: 'Request failed' }));
                return { success: false, error: error.error || `Request failed (${response.status})` };
            }
        } catch (error) {
            return { success: false, error: 'Network error' };
        }
    };

    const deleteSubject = async (subjectId: string | number) => {
        if (!user) return { success: false, error: 'User not authenticated' };

        try {
            // Use query parameter for id
            const response = await fetch(`${API_BASE}/subjects?id=${subjectId}`, {
                method: 'DELETE',
            });

            if (response.ok) {
                await fetchData(); // Refresh data
                return { success: true };
            } else {
                const error = await response.json();
                return { success: false, error: error.error };
            }
        } catch (error) {
            return { success: false, error: 'Network error' };
        }
    };

    return {
        subjects,
        attendance,
        holidays,
        stats,
        trendData,
        loading,
        refresh: () => fetchData(false),
        addSubject,
        batchAddSubjects,
        addAttendance,
        updateAttendance,
        deleteSubject,
    };
};