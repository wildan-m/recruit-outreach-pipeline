import express from 'express';
import request from 'supertest';
import { Orchestrator } from '../src/services/orchestrator';
import { VoiceService } from '../src/services/voice';
import { SmsService } from '../src/services/sms';
import { CrmSyncService } from '../src/services/crm-sync';
import { createWebhookRouter } from '../src/routes/webhooks';
import { createPipelineRouter, healthCheck } from '../src/routes/pipeline';
import { AppConfig } from '../src/config';

const mockConfig: AppConfig = {
  port: 3000,
  twilioAccountSid: 'AC_TEST',
  twilioAuthToken: 'test_token',
  twilioPhoneNumber: '+15551234567',
  baseUrl: 'https://test.example.com',
  crmWebhookUrl: 'https://crm.example.com/webhook',
  crmApiKey: 'test_key',
  callTimeoutSeconds: 30,
  smsDelayAfterNoAnswerMs: 0,
  maxCallAttempts: 3,
};

function createTestApp() {
  const voiceService = {
    initiateCall: jest.fn().mockResolvedValue('CA_test_001'),
    getCallDetails: jest.fn(),
    getTranscription: jest.fn(),
    generateTwimlResponse: jest.fn().mockReturnValue('<Response><Say>Hello</Say></Response>'),
  } as unknown as jest.Mocked<VoiceService>;

  const smsService = {
    sendFollowUp: jest.fn().mockResolvedValue('SM_test_001'),
    sendOutreachComplete: jest.fn(),
  } as unknown as jest.Mocked<SmsService>;

  const crmSyncService = {
    syncOutreachResult: jest.fn().mockResolvedValue(true),
    buildSyncPayload: jest.fn(),
  } as unknown as jest.Mocked<CrmSyncService>;

  const orchestrator = new Orchestrator(mockConfig, voiceService, smsService, crmSyncService);

  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.get('/health', healthCheck);
  app.use('/webhooks', createWebhookRouter(orchestrator, voiceService));
  app.use('/pipeline', createPipelineRouter(orchestrator));

  return { app, orchestrator, voiceService, smsService, crmSyncService };
}

describe('Webhook endpoints', () => {
  describe('POST /webhooks/candidate', () => {
    it('should accept a valid candidate payload and return 202', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post('/webhooks/candidate')
        .send({
          candidateId: 'cand-100',
          firstName: 'Alex',
          lastName: 'Rivera',
          phone: '+14155559876',
          email: 'alex@example.com',
          positionApplied: 'Frontend Engineer',
          source: 'linkedin',
        });

      expect(res.status).toBe(202);
      expect(res.body.accepted).toBe(true);
      expect(res.body.candidateId).toBe('cand-100');
    });

    it('should return 400 when required fields are missing', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post('/webhooks/candidate')
        .send({
          firstName: 'Alex',
          email: 'alex@example.com',
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Missing required fields');
    });

    it('should return 400 when phone is missing', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post('/webhooks/candidate')
        .send({
          candidateId: 'cand-200',
          firstName: 'Alex',
          lastName: 'Rivera',
          positionApplied: 'Designer',
          source: 'referral',
        });

      expect(res.status).toBe(400);
    });
  });

  describe('POST /webhooks/call-status', () => {
    it('should process call status callback with candidateId', async () => {
      const { app } = createTestApp();

      // First create a candidate
      await request(app).post('/webhooks/candidate').send({
        candidateId: 'cand-300',
        firstName: 'Jordan',
        lastName: 'Lee',
        phone: '+14155550000',
        email: 'jordan@example.com',
        positionApplied: 'DevOps Engineer',
        source: 'careers-page',
      });

      const res = await request(app)
        .post('/webhooks/call-status?candidateId=cand-300')
        .type('form')
        .send({
          CallSid: 'CA_test_001',
          CallStatus: 'in-progress',
          To: '+14155550000',
          From: '+15551234567',
          Direction: 'outbound-api',
        });

      expect(res.status).toBe(200);
    });

    it('should return 400 without candidateId', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post('/webhooks/call-status')
        .type('form')
        .send({
          CallSid: 'CA_unknown',
          CallStatus: 'completed',
        });

      expect(res.status).toBe(400);
    });

    it('should handle SMS status callbacks', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post('/webhooks/call-status?candidateId=cand-400&channel=sms')
        .type('form')
        .send({
          MessageSid: 'SM_test',
          MessageStatus: 'delivered',
        });

      expect(res.status).toBe(200);
    });
  });

  describe('POST /webhooks/call-completed', () => {
    it('should process call completed payload', async () => {
      const { app } = createTestApp();

      await request(app).post('/webhooks/candidate').send({
        candidateId: 'cand-500',
        firstName: 'Taylor',
        lastName: 'Kim',
        phone: '+14155551111',
        email: 'taylor@example.com',
        positionApplied: 'Product Manager',
        source: 'referral',
      });

      const res = await request(app)
        .post('/webhooks/call-completed?candidateId=cand-500')
        .send({
          CallSid: 'CA_test_001',
          CallStatus: 'completed',
          CallDuration: '90',
          TranscriptionText: 'Interview scheduling conversation...',
        });

      expect(res.status).toBe(200);
    });

    it('should return 400 without candidateId', async () => {
      const { app } = createTestApp();

      const res = await request(app)
        .post('/webhooks/call-completed')
        .send({ CallSid: 'CA_test', CallStatus: 'completed', CallDuration: '30' });

      expect(res.status).toBe(400);
    });
  });
});

describe('Pipeline endpoints', () => {
  describe('GET /pipeline/status/:candidateId', () => {
    it('should return candidate outreach status', async () => {
      const { app } = createTestApp();

      await request(app).post('/webhooks/candidate').send({
        candidateId: 'cand-600',
        firstName: 'Morgan',
        lastName: 'Patel',
        phone: '+14155552222',
        email: 'morgan@example.com',
        positionApplied: 'Data Scientist',
        source: 'job-board',
      });

      const res = await request(app).get('/pipeline/status/cand-600');

      expect(res.status).toBe(200);
      expect(res.body.candidateId).toBe('cand-600');
      expect(res.body.candidateName).toBe('Morgan Patel');
      expect(res.body.positionApplied).toBe('Data Scientist');
      expect(res.body.callAttempts).toBe(1);
    });

    it('should return 404 for unknown candidate', async () => {
      const { app } = createTestApp();

      const res = await request(app).get('/pipeline/status/nonexistent');

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Candidate not found');
    });
  });
});

describe('Health check', () => {
  it('should return health status', async () => {
    const { app } = createTestApp();

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.uptime).toBeGreaterThanOrEqual(0);
    expect(res.body.timestamp).toBeTruthy();
    expect(res.body.version).toBe('1.0.0');
  });
});
