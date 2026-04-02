import { Orchestrator } from '../src/services/orchestrator';
import { VoiceService } from '../src/services/voice';
import { SmsService } from '../src/services/sms';
import { CrmSyncService } from '../src/services/crm-sync';
import { AppConfig } from '../src/config';
import {
  CandidateWebhookPayload,
  CallStatusCallback,
  CallCompletedPayload,
} from '../src/types';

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

const mockCandidate: CandidateWebhookPayload = {
  candidateId: 'cand-001',
  firstName: 'Sarah',
  lastName: 'Chen',
  phone: '+14155551234',
  email: 'sarah.chen@example.com',
  positionApplied: 'Senior Backend Engineer',
  source: 'careers-page',
};

describe('Orchestrator', () => {
  let orchestrator: Orchestrator;
  let voiceService: jest.Mocked<VoiceService>;
  let smsService: jest.Mocked<SmsService>;
  let crmSyncService: jest.Mocked<CrmSyncService>;

  beforeEach(() => {
    voiceService = {
      initiateCall: jest.fn().mockResolvedValue('CA_test_sid_001'),
      getCallDetails: jest.fn(),
      getTranscription: jest.fn(),
      generateTwimlResponse: jest.fn(),
    } as unknown as jest.Mocked<VoiceService>;

    smsService = {
      sendFollowUp: jest.fn().mockResolvedValue('SM_test_sid_001'),
      sendOutreachComplete: jest.fn().mockResolvedValue('SM_test_sid_002'),
    } as unknown as jest.Mocked<SmsService>;

    crmSyncService = {
      syncOutreachResult: jest.fn().mockResolvedValue(true),
      buildSyncPayload: jest.fn(),
    } as unknown as jest.Mocked<CrmSyncService>;

    orchestrator = new Orchestrator(mockConfig, voiceService, smsService, crmSyncService);
  });

  describe('handleNewCandidate', () => {
    it('should create an outreach record and initiate a call', async () => {
      const record = await orchestrator.handleNewCandidate(mockCandidate);

      expect(record.candidateId).toBe('cand-001');
      expect(record.candidate.firstName).toBe('Sarah');
      expect(record.candidate.positionApplied).toBe('Senior Backend Engineer');
      expect(record.callAttempts).toHaveLength(1);
      expect(record.callAttempts[0].callSid).toBe('CA_test_sid_001');
      expect(voiceService.initiateCall).toHaveBeenCalledWith(
        'cand-001',
        '+14155551234',
        'Sarah Chen',
        'Senior Backend Engineer',
      );
    });

    it('should generate a candidateId if none provided', async () => {
      const payload = { ...mockCandidate, candidateId: '' };
      const record = await orchestrator.handleNewCandidate(payload);

      expect(record.candidateId).toBeTruthy();
      expect(record.candidateId).not.toBe('');
    });

    it('should skip duplicate candidates', async () => {
      await orchestrator.handleNewCandidate(mockCandidate);
      await orchestrator.handleNewCandidate(mockCandidate);

      expect(voiceService.initiateCall).toHaveBeenCalledTimes(1);
    });

    it('should set status to failed if call initiation throws', async () => {
      voiceService.initiateCall.mockRejectedValueOnce(new Error('Twilio unreachable'));

      const record = await orchestrator.handleNewCandidate(mockCandidate);
      expect(record.status).toBe('failed');
    });
  });

  describe('handleCallStatus', () => {
    it('should update record on in-progress status', async () => {
      await orchestrator.handleNewCandidate(mockCandidate);

      const callback: CallStatusCallback = {
        CallSid: 'CA_test_sid_001',
        CallStatus: 'in-progress',
        To: '+14155551234',
        From: '+15551234567',
        Direction: 'outbound-api',
      };

      await orchestrator.handleCallStatus('cand-001', callback);

      const status = orchestrator.getStatus('cand-001');
      expect(status?.status).toBe('call_in_progress');
    });

    it('should update record on completed status', async () => {
      await orchestrator.handleNewCandidate(mockCandidate);

      const callback: CallStatusCallback = {
        CallSid: 'CA_test_sid_001',
        CallStatus: 'completed',
        To: '+14155551234',
        From: '+15551234567',
        Direction: 'outbound-api',
        CallDuration: '45',
      };

      await orchestrator.handleCallStatus('cand-001', callback);

      const status = orchestrator.getStatus('cand-001');
      expect(status?.status).toBe('call_completed');
    });

    it('should retry call on no-answer if attempts remain', async () => {
      voiceService.initiateCall
        .mockResolvedValueOnce('CA_test_sid_001')
        .mockResolvedValueOnce('CA_test_sid_002');

      await orchestrator.handleNewCandidate(mockCandidate);

      const callback: CallStatusCallback = {
        CallSid: 'CA_test_sid_001',
        CallStatus: 'no-answer',
        To: '+14155551234',
        From: '+15551234567',
        Direction: 'outbound-api',
      };

      await orchestrator.handleCallStatus('cand-001', callback);

      expect(voiceService.initiateCall).toHaveBeenCalledTimes(2);
      const record = orchestrator.getRecord('cand-001');
      expect(record?.callAttempts).toHaveLength(2);
    });

    it('should send SMS fallback after max call attempts exhausted', async () => {
      voiceService.initiateCall
        .mockResolvedValueOnce('CA_sid_1')
        .mockResolvedValueOnce('CA_sid_2')
        .mockResolvedValueOnce('CA_sid_3');

      await orchestrator.handleNewCandidate(mockCandidate);

      // Exhaust attempts 2 and 3
      for (let i = 1; i <= 2; i++) {
        const currentSid = `CA_sid_${i}`;
        await orchestrator.handleCallStatus('cand-001', {
          CallSid: currentSid,
          CallStatus: 'no-answer',
          To: '+14155551234',
          From: '+15551234567',
          Direction: 'outbound-api',
        });
      }

      // Third attempt no-answer triggers SMS
      await orchestrator.handleCallStatus('cand-001', {
        CallSid: 'CA_sid_3',
        CallStatus: 'no-answer',
        To: '+14155551234',
        From: '+15551234567',
        Direction: 'outbound-api',
      });

      expect(smsService.sendFollowUp).toHaveBeenCalledWith(
        'cand-001',
        '+14155551234',
        'Sarah Chen',
        'Senior Backend Engineer',
      );

      const record = orchestrator.getRecord('cand-001');
      expect(record?.smsSid).toBe('SM_test_sid_001');
      expect(record?.status).toBe('sms_sent');
    });

    it('should ignore callbacks for unknown candidates', async () => {
      await orchestrator.handleCallStatus('unknown-id', {
        CallSid: 'CA_unknown',
        CallStatus: 'completed',
        To: '+14155551234',
        From: '+15551234567',
        Direction: 'outbound-api',
      });

      expect(orchestrator.getStatus('unknown-id')).toBeNull();
    });
  });

  describe('handleCallCompleted', () => {
    it('should store transcript and sync to CRM', async () => {
      await orchestrator.handleNewCandidate(mockCandidate);

      const completedPayload: CallCompletedPayload = {
        CallSid: 'CA_test_sid_001',
        CallStatus: 'completed',
        CallDuration: '120',
        RecordingUrl: 'https://api.twilio.com/recordings/RE123',
        RecordingSid: 'RE123',
        TranscriptionText: 'Hi Sarah, thanks for applying. We would like to schedule an interview...',
        TranscriptionStatus: 'completed',
      };

      await orchestrator.handleCallCompleted('cand-001', completedPayload);

      const record = orchestrator.getRecord('cand-001');
      expect(record?.transcript).toBe(completedPayload.TranscriptionText);
      expect(record?.callSummary).toContain('Sarah Chen');
      expect(record?.callSummary).toContain('Senior Backend Engineer');
      expect(record?.callSummary).toContain('120 seconds');
      expect(record?.status).toBe('outreach_complete');
      expect(record?.crmSynced).toBe(true);
      expect(crmSyncService.syncOutreachResult).toHaveBeenCalled();
    });

    it('should handle CRM sync failure gracefully', async () => {
      crmSyncService.syncOutreachResult.mockResolvedValueOnce(false);

      await orchestrator.handleNewCandidate(mockCandidate);
      await orchestrator.handleCallCompleted('cand-001', {
        CallSid: 'CA_test_sid_001',
        CallStatus: 'completed',
        CallDuration: '60',
      });

      const record = orchestrator.getRecord('cand-001');
      expect(record?.crmSynced).toBe(false);
      expect(record?.crmSyncedAt).toBeNull();
      expect(record?.status).toBe('outreach_complete');
    });
  });

  describe('getStatus', () => {
    it('should return formatted pipeline status', async () => {
      await orchestrator.handleNewCandidate(mockCandidate);

      const status = orchestrator.getStatus('cand-001');

      expect(status).toMatchObject({
        candidateId: 'cand-001',
        candidateName: 'Sarah Chen',
        positionApplied: 'Senior Backend Engineer',
        callAttempts: 1,
        smsSent: false,
        transcript: null,
        crmSynced: false,
      });
      expect(status?.createdAt).toBeTruthy();
      expect(status?.updatedAt).toBeTruthy();
    });

    it('should return null for unknown candidate', () => {
      expect(orchestrator.getStatus('nonexistent')).toBeNull();
    });
  });
});
