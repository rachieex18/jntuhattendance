import React, { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { toast } from 'sonner';

interface Subject {
    id: number;
    subject_name: string;
    subject_type: 'theory' | 'lab';
}

export function Onboarding() {
    const { user, setUser } = useAuth();
    const [step, setStep] = useState<1 | 2>(1);
    const [section, setSection] = useState<'IIBMP' | 'IDDMP' | null>(null);
    const [hasPreviousAttendance, setHasPreviousAttendance] = useState<boolean | null>(null);
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [prevAttendance, setPrevAttendance] = useState<Record<string, { conducted: string; attended: string }>>({});
    const [submitting, setSubmitting] = useState(false);

    if (!user) return null;

    const handleSelectSection = async () => {
        if (!section) {
            toast.error('Please select your section.');
            return;
        }

        setSubmitting(true);
        try {
            const res = await fetch('/api/onboarding', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user.id,
                    action: 'selectSection',
                    section,
                }),
            });
            const data = await res.json();

            if (res.ok) {
                // Save updated user to state (temporarily keep onboardingCompleted = false if we want step 2,
                // or true on server. We will update user context fully at the very end).
                toast.success(`Section ${section} selected!`);

                // Fetch default subjects for this section to display in Step 2
                const subRes = await fetch(`/api/subjects?userId=${user.id}`);
                const subData = await subRes.json();
                if (subRes.ok) {
                    setSubjects(subData);
                    // Initialize inputs
                    const initialInputs: Record<string, { conducted: string; attended: string }> = {};
                    subData.forEach((s: Subject) => {
                        initialInputs[s.subject_name] = { conducted: '0', attended: '0' };
                    });
                    setPrevAttendance(initialInputs);
                }

                setStep(2);
            } else {
                toast.error(data.error || 'Failed to select section');
            }
        } catch (err) {
            console.error(err);
            toast.error('Failed to communicate with server');
        } finally {
            setSubmitting(false);
        }
    };

    const handlePreviousInputChange = (subjectName: string, field: 'conducted' | 'attended', value: string) => {
        setPrevAttendance(prev => ({
            ...prev,
            [subjectName]: {
                ...prev[subjectName],
                [field]: value
            }
        }));
    };

    const handleCompleteOnboarding = async () => {
        setSubmitting(true);
        try {
            if (hasPreviousAttendance === true) {
                // Validate inputs
                const records = Object.entries(prevAttendance).map(([subjectName, vals]) => {
                    const conducted = parseInt(vals.conducted);
                    const attended = parseInt(vals.attended);

                    if (isNaN(conducted) || isNaN(attended) || conducted < 0 || attended < 0) {
                        throw new Error('All values must be positive whole numbers');
                    }
                    if (attended > conducted) {
                        throw new Error(`Attended hours cannot be greater than conducted for ${subjectName}`);
                    }

                    return { subjectName, conducted, attended };
                });

                const res = await fetch('/api/onboarding', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        userId: user.id,
                        action: 'setupPreviousAttendance',
                        records
                    }),
                });
                const data = await res.json();
                if (!res.ok) {
                    toast.error(data.error || 'Failed to save previous attendance');
                    setSubmitting(false);
                    return;
                }
            }

            // Successfully finished onboarding!
            const updatedUser = {
                ...user,
                section: section,
                onboardingCompleted: true
            };
            setUser(updatedUser);
            localStorage.setItem('user', JSON.stringify(updatedUser));
            toast.success('Onboarding complete! Welcome to your Dashboard.');
        } catch (err: any) {
            toast.error(err.message || 'An error occurred during validation');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="max-w-2xl mx-auto my-12 p-8 bg-surface rounded-2xl shadow-2xl border border-gray-800 text-text">
            {step === 1 && (
                <div>
                    <h2 className="text-3xl font-extrabold text-primary-light mb-2 text-center">Select Your Section</h2>
                    <p className="text-text-secondary text-center mb-8">This is required to set up your subjects and timetable.</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                        <button
                            onClick={() => setSection('IIBMP')}
                            className={`p-6 rounded-xl border-2 transition-all text-left ${
                                section === 'IIBMP'
                                    ? 'border-primary-light bg-primary/10 shadow-lg'
                                    : 'border-gray-800 bg-secondary hover:border-gray-700'
                            }`}
                        >
                            <h3 className="text-xl font-bold text-white mb-2">IIBMP Section</h3>
                            <p className="text-sm text-text-secondary">Integrated BTech MBA Program (IIBMP) curriculum, default subjects, and timetable.</p>
                        </button>

                        <button
                            onClick={() => setSection('IDDMP')}
                            className={`p-6 rounded-xl border-2 transition-all text-left ${
                                section === 'IDDMP'
                                    ? 'border-primary-light bg-primary/10 shadow-lg'
                                    : 'border-gray-800 bg-secondary hover:border-gray-700'
                            }`}
                        >
                            <h3 className="text-xl font-bold text-white mb-2">IDDMP Section</h3>
                            <p className="text-sm text-text-secondary">Integrated Dual Degree Program (IDDMP) curriculum, default subjects, and timetable.</p>
                        </button>
                    </div>

                    <button
                        onClick={handleSelectSection}
                        disabled={!section || submitting}
                        className="w-full py-3 bg-primary-light text-background font-bold rounded-lg hover:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {submitting ? 'Setting up Section...' : 'Continue'}
                    </button>
                </div>
            )}

            {step === 2 && (
                <div>
                    <h2 className="text-3xl font-extrabold text-primary-light mb-2 text-center">Previous Attendance</h2>
                    <p className="text-text-secondary text-center mb-8">Did you attend classes before starting to use this app?</p>

                    {hasPreviousAttendance === null ? (
                        <div className="flex flex-col gap-4 mb-8">
                            <button
                                onClick={() => setHasPreviousAttendance(true)}
                                className="w-full py-4 bg-secondary border border-gray-850 hover:border-gray-700 rounded-xl font-bold text-white text-center transition-all"
                            >
                                Yes, I want to input my previous attendance
                            </button>
                            <button
                                onClick={() => setHasPreviousAttendance(false)}
                                className="w-full py-4 bg-secondary border border-gray-850 hover:border-gray-700 rounded-xl font-medium text-text-secondary text-center transition-all"
                            >
                                No, start with clean records (0% attendance)
                            </button>
                        </div>
                    ) : hasPreviousAttendance === false ? (
                        <div className="mb-8">
                            <div className="p-4 bg-blue-950/20 border border-blue-900 rounded-lg mb-6">
                                <p className="text-sm text-blue-300">
                                    You have selected clean records. Your attendance calculation will begin from the first class you mark as Present or Absent on the dashboard.
                                </p>
                            </div>
                            <div className="flex justify-between gap-4">
                                <button
                                    onClick={() => setHasPreviousAttendance(null)}
                                    className="px-6 py-3 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-colors"
                                >
                                    Back
                                </button>
                                <button
                                    onClick={handleCompleteOnboarding}
                                    disabled={submitting}
                                    className="flex-grow py-3 bg-primary-light text-background font-bold rounded-lg hover:bg-white transition-colors"
                                >
                                    {submitting ? 'Completing...' : 'Enter Dashboard'}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div>
                            <p className="text-sm text-text-secondary mb-6">
                                Enter the total conducted classes and classes you attended for each subject before using this tracker. These values will be added to your current logs.
                            </p>

                            <div className="space-y-4 max-h-[350px] overflow-y-auto mb-8 pr-2">
                                {subjects.map((sub) => (
                                    <div key={sub.id} className="p-4 bg-secondary rounded-lg border border-gray-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                        <div className="flex-1">
                                            <span className="font-semibold text-white block">{sub.subject_name}</span>
                                            <span className="text-xs text-text-secondary capitalize">{sub.subject_type}</span>
                                        </div>
                                        <div className="flex items-center gap-4">
                                            <div>
                                                <label className="block text-[10px] text-text-secondary uppercase mb-1">Conducted</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={prevAttendance[sub.subject_name]?.conducted || '0'}
                                                    onChange={(e) => handlePreviousInputChange(sub.subject_name, 'conducted', e.target.value)}
                                                    className="w-20 px-2 py-1 bg-surface border border-gray-700 rounded text-white text-center"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] text-text-secondary uppercase mb-1">Attended</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={prevAttendance[sub.subject_name]?.attended || '0'}
                                                    onChange={(e) => handlePreviousInputChange(sub.subject_name, 'attended', e.target.value)}
                                                    className="w-20 px-2 py-1 bg-surface border border-gray-700 rounded text-white text-center"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="flex justify-between gap-4">
                                <button
                                    onClick={() => setHasPreviousAttendance(null)}
                                    className="px-6 py-3 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-colors"
                                >
                                    Back
                                </button>
                                <button
                                    onClick={handleCompleteOnboarding}
                                    disabled={submitting}
                                    className="flex-grow py-3 bg-primary-light text-background font-bold rounded-lg hover:bg-white transition-colors"
                                >
                                    {submitting ? 'Saving Previous Attendance...' : 'Save & Enter Dashboard'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
