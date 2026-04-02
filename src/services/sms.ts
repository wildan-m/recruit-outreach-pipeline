import Twilio from 'twilio';
import { AppConfig } from '../config';
import { logger } from '../utils/logger';

export class SmsService {
  private client: Twilio.Twilio;
  private fromNumber: string;
  private baseUrl: string;

  constructor(config: AppConfig) {
    this.client = Twilio(config.twilioAccountSid, config.twilioAuthToken);
    this.fromNumber = config.twilioPhoneNumber;
    this.baseUrl = config.baseUrl;
  }

  async sendFollowUp(
    candidateId: string,
    toNumber: string,
    candidateName: string,
    positionApplied: string,
  ): Promise<string> {
    const callbackUrl = `${this.baseUrl}/schedule/${encodeURIComponent(candidateId)}`;

    const body = [
      `Hi ${candidateName}, this is the recruiting team.`,
      `We tried reaching you about the ${positionApplied} position.`,
      `Schedule a call at your convenience: ${callbackUrl}`,
    ].join(' ');

    logger.info('Sending SMS follow-up', {
      candidateId,
      to: toNumber,
    });

    const message = await this.client.messages.create({
      to: toNumber,
      from: this.fromNumber,
      body,
      statusCallback: `${this.baseUrl}/webhooks/call-status?candidateId=${encodeURIComponent(candidateId)}&channel=sms`,
    });

    logger.info('SMS sent successfully', {
      candidateId,
      messageSid: message.sid,
      status: message.status,
    });

    return message.sid;
  }

  async sendOutreachComplete(
    toNumber: string,
    candidateName: string,
  ): Promise<string> {
    const body = `Hi ${candidateName}, thank you for speaking with us. Our team will follow up shortly with next steps. If you have questions, reply to this message.`;

    const message = await this.client.messages.create({
      to: toNumber,
      from: this.fromNumber,
      body,
    });

    return message.sid;
  }
}
