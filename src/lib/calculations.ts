import { Subject, Attendance, Holiday, AttendanceStatus } from '../types/database.types';

/**
 * Returns true if the given date string falls within any holiday range.
 */
function isHoliday(dateStr: string, holidays: Holiday[]): boolean {
    if (!holidays || holidays.length === 0) return false;
    const d = new Date(dateStr);
    return holidays.some(h => {
        const start = new Date(h.start_date);
        const end = new Date(h.end_date);
        return d >= start && d <= end;
    });
}

export const calculateAttendanceStats = (
    subjects: Subject[],
    attendance: Attendance[],
    holidays: Holiday[] = []
) => {
    let totalAttended = 0;
    let totalExpected = 0;

    const subjectStats = subjects.map(subject => {
        const subjectAttendance = attendance.filter(a => Number(a.subject_id) === Number(subject.id));

        const prevAttended = Number(subject.previous_attended || 0);
        const prevConducted = Number(subject.previous_conducted || 0);

        // Exclude attendance records that fall on a holiday from both attended and conducted hours.
        // This handles the "keep & flag" conflict resolution case — those records stay in the DB
        // but are excluded from percentage calculation so the denominator stays honest.
        // status='no_class' records carry 0/0 hours and are excluded as well: the class was never
        // conducted, so it must not count toward the conducted-hours denominator.
        const nonHolidayAttendance = subjectAttendance.filter(a =>
            !isHoliday(a.date, holidays) && a.status !== 'no_class'
        );

        const baseAttended = nonHolidayAttendance.reduce((sum, a) => sum + Number(a.hours_attended), 0) + prevAttended;
        const baseTotal = nonHolidayAttendance.reduce((sum, a) => sum + Number(a.total_hours), 0) + prevConducted;

        // Midterm bonus (2 periods per midterm)
        const midtermsAttended = nonHolidayAttendance.filter(a => a.is_midterm).length;
        const bonus = midtermsAttended * 2;

        const finalAttended = baseAttended + bonus;
        const finalTotal = baseTotal;

        totalAttended += finalAttended;
        totalExpected += finalTotal;

        return {
            ...subject,
            attended: finalAttended,
            total: finalTotal,
            percentage: finalTotal > 0 ? (finalAttended / finalTotal) * 100 : 100
        };
    });

    const aggregatePercentage = totalExpected > 0 ? (totalAttended / totalExpected) * 100 : 100;

    return {
        aggregatePercentage,
        totalAttended,
        totalExpected,
        subjectStats,
        status: aggregatePercentage >= 75 ? 'safe' : aggregatePercentage >= 65 ? 'condonation' : 'detained'
    };
};

export const calculateBunkableHours = (attended: number, total: number, threshold = 0.75) => {
    if (total === 0) return 0;
    if (attended / total < threshold) return 0;
    return Math.max(0, Math.floor(attended / threshold - total));
};

export const calculateNeededHours = (attended: number, total: number, threshold = 0.75) => {
    if (total === 0) return 0;
    if (attended / total >= threshold) return 0;
    return Math.max(0, Math.ceil((threshold * total - attended) / (1 - threshold)));
};

export const getAttendanceTrend = (attendance: Attendance[], holidays: Holiday[] = []) => {
    const weeks: Record<string, { attended: number; total: number }> = {};

    attendance
        .filter(a => !isHoliday(a.date, holidays) && a.status !== 'no_class')
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
        .forEach(record => {
            const date = new Date(record.date);
            const weekStart = new Date(date.setDate(date.getDate() - date.getDay())).toISOString().split('T')[0];
            if (!weeks[weekStart]) weeks[weekStart] = { attended: 0, total: 0 };
            weeks[weekStart].attended += Number(record.hours_attended);
            weeks[weekStart].total += Number(record.total_hours);
        });

    return Object.entries(weeks).map(([date, data]) => ({
        date,
        percentage: data.total > 0 ? (data.attended / data.total) * 100 : 100
    }));
};
