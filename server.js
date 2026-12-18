import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

// Import our serverless handlers
import loginHandler from './handlers/login.js';
import signupHandler from './handlers/signup.js';
import verifyOtpHandler from './handlers/verify-otp.js';
import subjectsHandler from './handlers/subjects.js';
import attendanceHandler from './handlers/attendance.js';
import forgotPasswordHandler from './handlers/forgot-password.js';
import verifyResetCodeHandler from './handlers/verify-reset-code.js';
import resetPasswordHandler from './handlers/reset-password.js';
import friendsHandler from './handlers/friends.js';
import onboardingHandler from './handlers/onboarding.js';
import timetableHandler from './handlers/timetable.js';
import semestersHandler from './handlers/semesters.js';
import holidaysHandler from './handlers/holidays.js';

const app = express();
app.use(express.json());
app.use(cors());

// Helper to convert Vercel handler to Express route
const vercelToExpress = (handler) => async (req, res) => {
    try {
        await handler(req, res);
    } catch (error) {
        console.error('Error in route:', error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Internal Server Error' });
        }
    }
};

// Auth routes
app.post('/api/login', vercelToExpress(loginHandler));
app.post('/api/signup', vercelToExpress(signupHandler));
app.post('/api/verify-otp', vercelToExpress(verifyOtpHandler));
app.post('/api/forgot-password', vercelToExpress(forgotPasswordHandler));
app.post('/api/verify-reset-code', vercelToExpress(verifyResetCodeHandler));
app.post('/api/reset-password', vercelToExpress(resetPasswordHandler));

// App routes
app.get('/api/subjects', vercelToExpress(subjectsHandler));
app.post('/api/subjects', vercelToExpress(subjectsHandler));
app.delete('/api/subjects', vercelToExpress(subjectsHandler));
app.get('/api/attendance', vercelToExpress(attendanceHandler));
app.post('/api/attendance', vercelToExpress(attendanceHandler));
app.patch('/api/attendance', vercelToExpress(attendanceHandler));
app.delete('/api/attendance', vercelToExpress(attendanceHandler));
app.get('/api/friends', vercelToExpress(friendsHandler));
app.post('/api/friends', vercelToExpress(friendsHandler));
app.post('/api/onboarding', vercelToExpress(onboardingHandler));
app.get('/api/timetable', vercelToExpress(timetableHandler));
app.post('/api/timetable', vercelToExpress(timetableHandler));
app.get('/api/semesters', vercelToExpress(semestersHandler));
app.post('/api/semesters', vercelToExpress(semestersHandler));
app.get('/api/holidays', vercelToExpress(holidaysHandler));
app.post('/api/holidays', vercelToExpress(holidaysHandler));

// Health check
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
    console.log(`🚀 Backend server running on port ${PORT}`);
});
