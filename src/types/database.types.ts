export type Profile = {
    id: string;
    full_name: string;
    roll_number: string | null;
    semester: number | null;
    branch: string | null;
    created_at: string;
    updated_at: string;
};

export type Subject = {
    id: string;
    user_id: string | null;
    subject_name: string;
    subject_code: string | null;
    credits: number;
    hours_per_week: number;
    subject_type: 'theory' | 'lab';
    section: 'IIBMP' | 'IDDMP' | null;
    created_at: string;
    previous_conducted?: number;
    previous_attended?: number;
};

export type Attendance = {
    id: string;
    subject_id: string;
    user_id: string;
    date: string;
    hours_attended: number;
    total_hours: number;
    is_midterm: boolean;
    notes: string | null;
    timetable_entry_id?: number | null;
    created_at: string;
    status?: 'present' | 'absent' | 'no_class' | 'substitute';
    substitute_subject_id?: string | null;
    substitute_subject_name?: string | null;
    subject_name?: string | null;
};

export type AttendanceStatus = Attendance['status'];

export type Timetable = {
    id: string;
    user_id: string;
    image_url: string | null;
    parsed_data: any;
    semester: number | null;
    created_at: string;
};

export type TimetableEntry = {
    id: number;
    section: 'IIBMP' | 'IDDMP';
    subject_name: string;
    day: 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
    start_time: string;
    end_time: string;
    duration: number;
    is_lab: boolean;
    room: string | null;
    faculty: string | null;
    semester_id: number;
    created_at: string;
    _override?: TimetableOverride;
};

export type TimetableOverride = {
    id: number;
    timetable_entry_id: number;
    override_date: string;
    override_type: 'cancelled' | 'swapped';
    replacement_subject: string | null;
    replacement_faculty: string | null;
    replacement_room: string | null;
    reason: string | null;
    created_by: number;
    created_at: string;
};

export type Semester = {
    id: number;
    name: string;
    start_date: string;
    end_date: string;
    is_active: boolean;
    created_at: string;
    updated_at: string;
};

export type Holiday = {
    id: number;
    title: string;
    reason: string | null;
    start_date: string;
    end_date: string;
    semester_id: number;
    created_by: number;
    created_by_name?: string;
    created_at: string;
    updated_at: string;
};

export type AdminAuditLog = {
    id: number;
    admin_id: number;
    action: string;
    target_id: number | null;
    target_type: string | null;
    details: Record<string, any>;
    created_at: string;
};

export type Friendship = {
    id: string;
    user_id: string;
    friend_id: string;
    status: 'pending' | 'accepted' | 'rejected';
    created_at: string;
};

export type PrivacySettings = {
    user_id: string;
    show_attendance_to_friends: boolean;
    show_subject_details: boolean;
    updated_at: string;
};
