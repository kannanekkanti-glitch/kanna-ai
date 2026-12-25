import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { capabilities, env } from './config/env';
import { errorHandler } from './middleware/auth';
import { accountRouter } from './routes/account';
import { aiRouter } from './routes/ai';
import { calendarRouter } from './routes/calendar';
import { intelligenceRouter } from './routes/intelligence';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(','),
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again.' },
});

app.use('/api', apiLimiter);

app.get('/health', (_req, res) => {
  res.json({
    service: 'kanna-backend',
    status: 'ok',
    timestamp: new Date().toISOString(),
    capabilities,
  });
});

app.use('/api/ai', aiRouter);
app.use('/api/intelligence', intelligenceRouter);
app.use('/api/calendar', calendarRouter);
app.use('/api/account', accountRouter);

app.use(errorHandler);

app.listen(env.PORT, () => {
  console.log(`KANNA API server running on http://localhost:${env.PORT}`);
  console.log('Capabilities:', capabilities);
});
