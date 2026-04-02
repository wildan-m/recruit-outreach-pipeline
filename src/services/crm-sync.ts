import { AppConfig } from '../config';
import { OutreachRecord, CrmSyncPayload } from '../types';
import { logger } from '../utils/logger';

export class CrmSyncService {
  private webhookUrl: string;
  private apiKey: string;

  constructor(config: AppConfig) {
    this.webhookUrl = config.crmWebhookUrl;
    this.apiKey = config.crmApiKey;
  }

  async syncOutreachResult(record: OutreachRecord): Promise<boolean> {
    const payload = this.buildSyncPayload(record);

    logger.info('Syncing outreach result to CRM', {
      candidateId: record.candidateId,
      webhookUrl: this.webhookUrl,
    });

    try {
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { 'X-API-Key': this.apiKey } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const responseBody = await response.text();
        logger.error('CRM sync failed with non-OK response', {
          candidateId: record.candidateId,
          status: response.status,
          body: responseBody,
        });
        return false;
      }

      logger.info('CRM sync successful', {
        candidateId: record.candidateId,
        status: response.status,
      });

      return true;
    } catch (err) {
      logger.error('CRM sync request failed', {
        candidateId: record.candidateId,
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  buildSyncPayload(record: OutreachRecord): CrmSyncPayload {
    const lastAttempt = record.callAttempts[record.callAttempts.length - 1];

    let outreachChannel: 'voice' | 'sms' | 'voice+sms' = 'voice';
    if (record.smsSid && record.callAttempts.length > 0) {
      outreachChannel = 'voice+sms';
    } else if (record.smsSid) {
      outreachChannel = 'sms';
    }

    return {
      candidateId: record.candidateId,
      outreachChannel,
      callStatus: record.status,
      callDuration: lastAttempt?.duration ?? null,
      transcript: record.transcript,
      callSummary: record.callSummary,
      callAttempts: record.callAttempts.length,
      smsSent: record.smsSid !== null,
      completedAt: new Date().toISOString(),
    };
  }
}
