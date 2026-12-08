/**
 * Single catch-all serverless function for ALL /api/* routes.
 * (Vercel Hobby plan allows max 12 functions; consolidating 14 handlers into one.)
 */
import { cors } from './_lib.js';

import loginHandler from '../handlers/login.js';
import signupHandler from '../handlers/signup.js';
import verifyOtpHandler from '../handlers/verify-otp.js';
import forgotPasswordHandler from '../handlers/forgot-password.js';
import verifyResetCodeHandler from '../handlers/verify-reset-code.js';
import resetPasswordHandler from '../handlers/reset-password.js';
import subjectsHandler from '../handlers/subjects.js';
import attendanceHandler from '../handlers/attendance.js';
import timetableHandler from '../handlers/timetable.js';
import semestersHandler from '../handlers/semesters.js';
import holidaysHandler from '../handlers/holidays.js';
import friendsHandler from '../handlers/friends.js';
import onboardingHandler from '../handlers/onboarding.js';

const ROUTES = {
    'login':            loginHandler,
    'signup':           signupHandler,
    'verify-otp':       verifyOtpHandler,
    'forgot-password':  forgotPasswordHandler,
    'verify-reset-code': verifyResetCodeHandler,
    'reset-password':   resetPasswordHandler,
    'subjects':         subjectsHandler,
    'attendance':       attendanceHandler,
    'timetable':        timetableHandler,
    'semesters':        semestersHandler,
    'holidays':         holidaysHandler,
    'friends':          friendsHandler,
    'onboarding':       onboardingHandler,
};

export default cors(async function handler(req, res) {
    // Extract the route name: /api/<route>[/anything-else]
    const url = req.url || '';
    const match = url.match(/^\/api\/([^/?]+)/);
    const route = match ? match[1] : null;

    const handler = ROUTES[route];
    if (!handler) {
        return res.status(404).json({ error: `Unknown API route: /api/${route}` });
    }
    return handler(req, res);
});
