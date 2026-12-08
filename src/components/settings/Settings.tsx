import React, { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { Settings as SettingsIcon, User, Shield, AlertTriangle, Layers } from 'lucide-react';
import { toast } from 'sonner';

export const Settings = () => {
    const { user, setUser } = useAuth();
    const [section, setSection] = useState<'IIBMP' | 'IDDMP' | ''>('');
    const [allowFriendsView, setAllowFriendsView] = useState<boolean>(true);
    const [submittingSection, setSubmittingSection] = useState(false);
    const [submittingPrivacy, setSubmittingPrivacy] = useState(false);
    const [warningModal, setWarningModal] = useState<{ open: boolean; targetSection: 'IIBMP' | 'IDDMP' | '' }>({ open: false, targetSection: '' });

    useEffect(() => {
        if (user) {
            setSection(user.section || '');
            setAllowFriendsView(user.allowFriendsView !== false); // default to true
        }
    }, [user]);

    if (!user) return null;

    const handleSectionChangeClick = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const target = e.target.value as 'IIBMP' | 'IDDMP';
        if (target === user.section) return;

        setWarningModal({ open: true, targetSection: target });
    };

    const confirmSectionChange = async () => {
        const target = warningModal.targetSection;
        if (!target) return;

        setSubmittingSection(true);
        setWarningModal({ open: false, targetSection: '' });

        try {
            const res = await fetch('/api/onboarding', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user.id,
                    action: 'selectSection',
                    section: target,
                    confirm: true
                }),
            });
            const data = await res.json();

            if (res.ok) {
                const updatedUser = {
                    ...user,
                    section: target,
                    onboardingCompleted: true
                };
                setUser(updatedUser);
                localStorage.setItem('user', JSON.stringify(updatedUser));
                setSection(target);
                toast.success(`Section successfully changed to ${target}!`);
                // Reload page to refresh all subjects & timetable states
                window.location.reload();
            } else {
                toast.error(data.error || 'Failed to change section');
            }
        } catch (err) {
            toast.error('Network error changing section');
        } finally {
            setSubmittingSection(false);
        }
    };

    const handlePrivacyToggle = async (checked: boolean) => {
        setAllowFriendsView(checked);
        setSubmittingPrivacy(true);
        try {
            const res = await fetch('/api/onboarding', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: user.id,
                    action: 'updatePrivacy',
                    allowFriendsView: checked
                }),
            });
            const data = await res.json();

            if (res.ok) {
                const updatedUser = {
                    ...user,
                    allowFriendsView: checked
                };
                setUser(updatedUser);
                localStorage.setItem('user', JSON.stringify(updatedUser));
                toast.success('Privacy settings updated');
            } else {
                toast.error(data.error || 'Failed to update privacy settings');
                // Revert check
                setAllowFriendsView(!checked);
            }
        } catch (err) {
            toast.error('Network error updating privacy');
            setAllowFriendsView(!checked);
        } finally {
            setSubmittingPrivacy(false);
        }
    };

    return (
        <div className="bg-surface p-6 rounded-xl border border-gray-800 shadow-xl text-text animate-fadeIn max-w-2xl mx-auto">
            <h2 className="text-2xl font-bold text-primary-light mb-6 flex items-center gap-2">
                <SettingsIcon className="w-6 h-6" />
                Settings & Profile
            </h2>
            
            <div className="space-y-6">
                {/* Profile Card */}
                <div className="bg-secondary p-5 rounded-xl border border-gray-800">
                    <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                        <User className="w-5 h-5 text-accent" />
                        My Profile
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                        <p className="flex justify-between md:block"><span className="text-text-secondary md:block md:mb-1">Full Name</span> <span className="text-white font-semibold">{user.fullName}</span></p>
                        <p className="flex justify-between md:block"><span className="text-text-secondary md:block md:mb-1">Roll Number</span> <span className="text-white font-semibold">{user.rollNumber}</span></p>
                        <p className="flex justify-between md:block"><span className="text-text-secondary md:block md:mb-1">Email Address</span> <span className="text-white font-semibold">{user.email}</span></p>
                        <p className="flex justify-between md:block"><span className="text-text-secondary md:block md:mb-1">Branch</span> <span className="text-white font-semibold">{user.branch || 'Not Specified'}</span></p>
                    </div>
                </div>

                {/* Section selection */}
                <div className="bg-secondary p-5 rounded-xl border border-gray-800">
                    <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                        <Layers className="w-5 h-5 text-accent" />
                        Academic Program / Section
                    </h3>
                    <div className="flex flex-col gap-3">
                        <label className="text-sm text-text-secondary block">Active Section</label>
                        <select
                            value={section}
                            disabled={submittingSection}
                            onChange={handleSectionChangeClick}
                            className="bg-surface text-white border border-gray-700 px-4 py-3 rounded-lg font-semibold outline-none focus:border-primary-light disabled:opacity-50"
                        >
                            <option value="IIBMP">IIBMP (Integrated BTech MBA)</option>
                            <option value="IDDMP">IDDMP (Integrated Dual Degree)</option>
                        </select>
                        <p className="text-xs text-gray-500 mt-1">Section controls default subjects and class schedules templates automatically.</p>
                    </div>
                </div>

                {/* Privacy settings */}
                <div className="bg-secondary p-5 rounded-xl border border-gray-800">
                    <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                        <Shield className="w-5 h-5 text-accent" />
                        Privacy Settings
                    </h3>
                    <div className="space-y-4">
                        <label className="flex items-center justify-between cursor-pointer">
                            <div className="flex-1 pr-4">
                                <span className="text-sm font-semibold text-white block">Allow friends to view my attendance</span>
                                <span className="text-xs text-text-secondary">If disabled, friends will see a privacy block instead of your percentages.</span>
                            </div>
                            <input 
                                type="checkbox" 
                                checked={allowFriendsView}
                                disabled={submittingPrivacy}
                                onChange={(e) => handlePrivacyToggle(e.target.checked)}
                                className="rounded border-gray-700 bg-surface text-primary focus:ring-primary-light h-5 w-5 cursor-pointer" 
                            />
                        </label>
                    </div>
                </div>
            </div>

            {/* Warning Confirmation Modal */}
            {warningModal.open && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
                    <div className="bg-surface border border-red-900 p-6 rounded-2xl max-w-md w-full shadow-2xl">
                        <div className="flex items-center gap-3 text-danger mb-4">
                            <AlertTriangle className="w-8 h-8" />
                            <h3 className="text-xl font-bold">Warning: Section Change</h3>
                        </div>
                        <p className="text-text-secondary text-sm mb-6 leading-relaxed">
                            Changing your section will change your subjects and timetable. Your previous attendance data for the old section will not be automatically transferred.
                        </p>
                        <div className="flex gap-3 justify-end">
                            <button
                                onClick={() => setWarningModal({ open: false, targetSection: '' })}
                                className="px-4 py-2 bg-secondary text-white rounded-lg hover:bg-gray-800 transition-all font-semibold"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={confirmSectionChange}
                                className="px-4 py-2 bg-danger text-white rounded-lg hover:bg-red-700 transition-all font-bold"
                            >
                                Confirm Change
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};