import Twilio from 'twilio';
import { AppConfig } from '../config';
import { logger } from '../utils/logger';

export class VoiceService {
  private client: Twilio.Twilio;
  private fromNumber: string;
  private baseUrl: string;
  private callTimeoutSeconds: number;

  constructor(config: AppConfig) {
    this.client = Twilio(config.twilioAccountSid, config.twilioAuthToken);
    this.fromNumber = config.twilioPhoneNumber;
    this.baseUrl = config.baseUrl;
    this.callTimeoutSeconds = config.callTimeoutSeconds;
  }

  async initiateCall(
    candidateId: string,
    toNumber: string,
    candidateName: string,
    positionApplied: string,
  ): Promise<string> {
    logger.info('Initiating outbound call', {
      candidateId,
      to: toNumber,
      position: positionApplied,
    });

    const twimlUrl = `${this.baseUrl}/twiml/outreach?name=${encodeURIComponent(candidateName)}&position=${encodeURIComponent(positionApplied)}`;

    const call = await this.client.calls.create({
      to: toNumber,
      from: this.fromNumber,
      url: twimlUrl,
      statusCallback: `${this.baseUrl}/webhooks/call-status?candidateId=${encodeURIComponent(candidateId)}`,
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
      statusCallbackMethod: 'POST',
      timeout: this.callTimeoutSeconds,
      record: true,
      recordingStatusCallback: `${this.baseUrl}/webhooks/call-completed?candidateId=${encodeURIComponent(candidateId)}`,
      recordingStatusCallbackMethod: 'POST',
    });

    logger.info('Call initiated successfully', {
      candidateId,
      callSid: call.sid,
      status: call.status,
    });

    return call.sid;
  }

  async getCallDetails(callSid: string): Promise<{
    status: string;
    duration: string | null;
    startTime: Date | null;
    endTime: Date | null;
  }> {
    const call = await this.client.calls(callSid).fetch();
    return {
      status: call.status,
      duration: call.duration,
      startTime: call.startTime,
      endTime: call.endTime,
    };
  }

  async getTranscription(recordingSid: string): Promise<string | null> {
    try {
      const transcriptions = await this.client
        .recordings(recordingSid)
        .transcriptions.list({ limit: 1 });

      if (transcriptions.length > 0) {
        return transcriptions[0].transcriptionText;
      }
      return null;
    } catch (err) {
      logger.error('Failed to fetch transcription', {
        recordingSid,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  generateTwimlResponse(candidateName: string, positionApplied: string): string {
    const escapedName = this.escapeXml(candidateName);
    const escapedPosition = this.escapeXml(positionApplied);

    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Matthew">
    Hello ${escapedName}. This is a call from the recruiting team regarding your application for the ${escapedPosition} position.
    We reviewed your profile and would like to schedule a brief conversation to discuss the role and next steps.
    Please press 1 if you are available to speak now, or press 2 to receive a text message with a link to schedule a callback at your convenience.
  </Say>
  <Gather numDigits="1" timeout="10" action="/twiml/gather-response">
    <Say voice="Polly.Matthew">Please press 1 to continue or 2 for a callback link.</Say>
  </Gather>
  <Say voice="Polly.Matthew">We did not receive a response. We will send you a text message with scheduling details. Thank you.</Say>
</Response>`;
  }

  private escapeXml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
}
