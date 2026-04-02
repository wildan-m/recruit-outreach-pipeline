import { v4 as uuidv4 } from 'uuid';
import {
  CandidateWebhookPayload,
  OutreachRecord,
  OutreachStatus,
  CallStatusCallback,
  CallCompletedPayload,
  PipelineStatusResponse,
  TwilioCallStatus,
} from '../types';
import { VoiceService } from './voice';
import { SmsService } from './sms';
import { CrmSyncService } from './crm-sync';
import { AppConfig } from '../config';
import { logger } from '../utils/logger';

const NO_ANSWER_STATUSES: TwilioCallStatus[] = ['no-answer', 'busy', 'canceled', 'failed'];

export class Orchestrator {
  private records: Map<string, OutreachRecord> = new Map();
  private callSidToCandidate: Map<string, string> = new Map();
  private voiceService: VoiceService;
  private smsService: SmsService;
  private crmSyncService: CrmSyncService;
  private config: AppConfig;

  constructor(
    config: AppConfig,
    voiceService: VoiceService,
    smsService: SmsService,
    crmSyncService: CrmSyncService,
  ) {
    this.config = config;
    this.voiceService = voiceService;
    this.smsService = smsService;
    this.crmSyncService = crmSyncService;
  }

  async handleNewCandidate(payload: CandidateWebhookPayload): Promise<OutreachRecord> {
    const candidateId = payload.candidateId || uuidv4();
    const normalizedPayload = { ...payload, candidateId };

    if (this.records.has(candidateId)) {
      logger.warn('Duplicate candidate webhook received, skipping', { candidateId });
      return this.records.get(candidateId)!;
    }

    const record: OutreachRecord = {
      candidateId,
      candidate: normalizedPayload,
      status: 'pending',
      callAttempts: [],
      currentCallSid: null,
      smsSid: null,
      smsDeliveredAt: null,
      transcript: null,
      callSummary: null,
      crmSynced: false,
      crmSyncedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    this.records.set(candidateId, record);

    logger.info('New candidate registered, initiating outreach', {
      candidateId,
      name: `${payload.firstName} ${payload.lastName}`,
      position: payload.positionApplied,
    });

    await this.initiateCall(record);
    return record;
  }

  async handleCallStatus(candidateId: string, callback: CallStatusCallback): Promise<void> {
    const record = this.records.get(candidateId);
    if (!record) {
      logger.warn('Call status received for unknown candidate', {
        candidateId,
        callSid: callback.CallSid,
      });
      return;
    }

    const callStatus = callback.CallStatus as TwilioCallStatus;

    logger.info('Call status update', {
      candidateId,
      callSid: callback.CallSid,
      status: callStatus,
    });

    const currentAttempt = record.callAttempts.find(a => a.callSid === callback.CallSid);
    if (currentAttempt) {
      currentAttempt.status = callStatus;
      if (callback.CallDuration) {
        currentAttempt.duration = parseInt(callback.CallDuration, 10);
      }
    }

    if (callStatus === 'in-progress') {
      this.updateStatus(record, 'call_in_progress');
      return;
    }

    if (callStatus === 'completed') {
      if (currentAttempt) {
        currentAttempt.endedAt = new Date();
      }
      this.updateStatus(record, 'call_completed');
      return;
    }

    if (NO_ANSWER_STATUSES.includes(callStatus)) {
      if (currentAttempt) {
        currentAttempt.endedAt = new Date();
      }
      await this.handleNoAnswer(record, callStatus);
    }
  }

  async handleCallCompleted(candidateId: string, payload: CallCompletedPayload): Promise<void> {
    const record = this.records.get(candidateId);
    if (!record) {
      logger.warn('Call completed event for unknown candidate', { candidateId });
      return;
    }

    if (payload.TranscriptionText) {
      record.transcript = payload.TranscriptionText;
    }

    record.callSummary = this.generateCallSummary(record, payload);
    record.updatedAt = new Date();

    logger.info('Call completed, syncing to CRM', {
      candidateId,
      duration: payload.CallDuration,
      hasTranscript: !!payload.TranscriptionText,
    });

    this.updateStatus(record, 'outreach_complete');

    const synced = await this.crmSyncService.syncOutreachResult(record);
    record.crmSynced = synced;
    if (synced) {
      record.crmSyncedAt = new Date();
    }
    record.updatedAt = new Date();
  }

  getStatus(candidateId: string): PipelineStatusResponse | null {
    const record = this.records.get(candidateId);
    if (!record) return null;

    const lastAttempt = record.callAttempts[record.callAttempts.length - 1];

    return {
      candidateId: record.candidateId,
      candidateName: `${record.candidate.firstName} ${record.candidate.lastName}`,
      positionApplied: record.candidate.positionApplied,
      status: record.status,
      callAttempts: record.callAttempts.length,
      lastCallSid: lastAttempt?.callSid ?? null,
      smsSent: record.smsSid !== null,
      transcript: record.transcript,
      callSummary: record.callSummary,
      crmSynced: record.crmSynced,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  getRecord(candidateId: string): OutreachRecord | undefined {
    return this.records.get(candidateId);
  }

  private async initiateCall(record: OutreachRecord): Promise<void> {
    const attemptNumber = record.callAttempts.length + 1;

    try {
      this.updateStatus(record, 'calling');

      const callSid = await this.voiceService.initiateCall(
        record.candidateId,
        record.candidate.phone,
        `${record.candidate.firstName} ${record.candidate.lastName}`,
        record.candidate.positionApplied,
      );

      record.currentCallSid = callSid;
      record.callAttempts.push({
        attemptNumber,
        callSid,
        initiatedAt: new Date(),
        status: 'queued',
      });

      this.callSidToCandidate.set(callSid, record.candidateId);
      record.updatedAt = new Date();

      logger.info('Call attempt created', {
        candidateId: record.candidateId,
        attemptNumber,
        callSid,
      });
    } catch (err) {
      logger.error('Failed to initiate call', {
        candidateId: record.candidateId,
        attemptNumber,
        error: err instanceof Error ? err.message : String(err),
      });

      this.updateStatus(record, 'failed');
    }
  }

  private async handleNoAnswer(record: OutreachRecord, callStatus: TwilioCallStatus): Promise<void> {
    this.updateStatus(record, 'call_no_answer');

    const attemptCount = record.callAttempts.length;

    if (attemptCount < this.config.maxCallAttempts) {
      logger.info('Retrying call', {
        candidateId: record.candidateId,
        attempt: attemptCount + 1,
        maxAttempts: this.config.maxCallAttempts,
        previousStatus: callStatus,
      });

      await this.delay(this.config.smsDelayAfterNoAnswerMs);
      await this.initiateCall(record);
      return;
    }

    logger.info('Max call attempts reached, sending SMS fallback', {
      candidateId: record.candidateId,
      attempts: attemptCount,
    });

    await this.sendSmsFallback(record);
  }

  private async sendSmsFallback(record: OutreachRecord): Promise<void> {
    try {
      const smsSid = await this.smsService.sendFollowUp(
        record.candidateId,
        record.candidate.phone,
        `${record.candidate.firstName} ${record.candidate.lastName}`,
        record.candidate.positionApplied,
      );

      record.smsSid = smsSid;
      this.updateStatus(record, 'sms_sent');

      logger.info('SMS fallback sent', {
        candidateId: record.candidateId,
        smsSid,
      });

      record.callSummary = this.generateNoAnswerSummary(record);

      const synced = await this.crmSyncService.syncOutreachResult(record);
      record.crmSynced = synced;
      if (synced) {
        record.crmSyncedAt = new Date();
      }
      record.updatedAt = new Date();
    } catch (err) {
      logger.error('SMS fallback failed', {
        candidateId: record.candidateId,
        error: err instanceof Error ? err.message : String(err),
      });
      this.updateStatus(record, 'failed');
    }
  }

  private generateCallSummary(record: OutreachRecord, payload: CallCompletedPayload): string {
    const duration = parseInt(payload.CallDuration, 10);
    const candidate = record.candidate;

    const parts = [
      `Outreach call to ${candidate.firstName} ${candidate.lastName} for ${candidate.positionApplied} position.`,
      `Call duration: ${duration} seconds.`,
      `Attempts: ${record.callAttempts.length}.`,
    ];

    if (payload.TranscriptionText) {
      parts.push(`Transcript available (${payload.TranscriptionText.length} chars).`);
    }

    if (record.smsSid) {
      parts.push('SMS follow-up was also sent prior to successful call.');
    }

    return parts.join(' ');
  }

  private generateNoAnswerSummary(record: OutreachRecord): string {
    const candidate = record.candidate;
    return [
      `Outreach to ${candidate.firstName} ${candidate.lastName} for ${candidate.positionApplied} position.`,
      `${record.callAttempts.length} call attempt(s) made, none answered.`,
      'SMS follow-up sent with scheduling link.',
    ].join(' ');
  }

  private updateStatus(record: OutreachRecord, status: OutreachStatus): void {
    record.status = status;
    record.updatedAt = new Date();
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
