import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { assertProductionSecrets, getEnv } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { generalApiLimiter } from './middleware/rateLimit.js';
import adminAuthRoutes from './routes/adminAuth.js';
import adminRoutes from './routes/admin.js';
import publicRoutes from './routes/public.js';

const app = express();
const env = getEnv();

// Trust Vercel / reverse proxy headers for accurate rate-limiting IP extraction
app.set('trust proxy', 1);

const missingSecrets = assertProductionSecrets();
if (missingSecrets.length > 0) {
  console.warn(
    `[CONFIG WARNING] Missing strong production secrets: ${missingSecrets.join(', ')}. Set them in Vercel Environment Variables.`
  );
}

// Security headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);

// CORS allowlist
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (
        env.corsOrigins.includes(origin) ||
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
        (!env.isProduction && /^http:\/\/localhost:\d+$/.test(origin))
      ) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS policy.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Global rate limiter for API
app.use('/api', generalApiLimiter);

// API Routes
app.use('/api', publicRoutes);
app.use('/api/admin', adminAuthRoutes);
app.use('/api/admin', adminRoutes);

// 404 handler for unknown API routes
app.use('/api/*', (_req, res) => {
  res.status(404).json({
    success: false,
    message: 'API endpoint not found.',
  });
});

// Centralized error handler
app.use(errorHandler);

export default app;
