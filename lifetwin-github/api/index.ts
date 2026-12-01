import express from 'express';
import configRoutes from '../server/routes/configRoutes.ts';
import profileRoutes from '../server/routes/profileRoutes.ts';
import healthRoutes from '../server/routes/healthRoutes.ts';
import importRoutes from '../server/routes/importRoutes.ts';
import aiRoutes from '../server/routes/aiRoutes.ts';
import experimentRoutes from '../server/routes/experimentRoutes.ts';
import voiceRoutes from '../server/routes/voiceRoutes.ts';

const app = express();

app.set('trust proxy', true);
app.use(express.json({ limit: '4mb' }));

// Simple in-memory rate limiter for AI endpoints
const requestCounts = new Map<string, { count: number; resetAt: number }>();
app.use('/api/ai', (req, res, next) => {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const bucket = requestCounts.get(key);
  if (!bucket || now > bucket.resetAt) {
    requestCounts.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  if (bucket.count >= 40) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment before sending more requests.' });
    return;
  }
  bucket.count += 1;
  next();
});

app.use('/api/config', configRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/health', healthRoutes);
app.use('/api/import', importRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/experiments', experimentRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api', healthRoutes);

export default app;
