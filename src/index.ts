import express from 'express';
import { loadConfig } from './config';
import { VoiceService } from './services/voice';
import { SmsService } from './services/sms';
import { CrmSyncService } from './services/crm-sync';
import { Orchestrator } from './services/orchestrator';
import { createWebhookRouter } from './routes/webhooks';
import { createPipelineRouter, healthCheck } from './routes/pipeline';
import { logger } from './utils/logger';

const config = loadConfig();

const voiceService = new VoiceService(config);
const smsService = new SmsService(config);
const crmSyncService = new CrmSyncService(config);
const orchestrator = new Orchestrator(config, voiceService, smsService, crmSyncService);

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/health', healthCheck);
app.use('/webhooks', createWebhookRouter(orchestrator, voiceService));
app.use('/pipeline', createPipelineRouter(orchestrator));

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.listen(config.port, () => {
  logger.info(`Recruit outreach pipeline running on port ${config.port}`, {
    baseUrl: config.baseUrl,
    maxCallAttempts: config.maxCallAttempts,
  });
});

export { app, orchestrator };
