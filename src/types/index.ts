export interface CandidateWebhookPayload {
  candidateId: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  positionApplied: string;
  source: string;
  resumeUrl?: string;
  metadata?: Record<string, string>;
}

export type OutreachStatus =
  | 'pending'
  | 'calling'
  | 'call_in_progress'
  | 'call_completed'
  | 'call_no_answer'
  | 'sms_sent'
  | 'sms_delivered'
  | 'callback_scheduled'
  | 'outreach_complete'
  | 'failed';

export interface CallAttempt {
  attemptNumber: number;
  callSid: string;
  initiatedAt: Date;
  status: string;
  duration?: number;
  endedAt?: Date;
}

export interface OutreachRecord {
  candidateId: string;
  candidate: CandidateWebhookPayload;
  status: OutreachStatus;
  callAttempts: CallAttempt[];
  currentCallSid: string | null;
  smsSid: string | null;
  smsDeliveredAt: Date | null;
  transcript: string | null;
  callSummary: string | null;
  crmSynced: boolean;
  crmSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CallStatusCallback {
  CallSid: string;
  CallStatus: TwilioCallStatus;
  To: string;
  From: string;
  Direction: string;
  CallDuration?: string;
  Timestamp?: string;
}

export type TwilioCallStatus =
  | 'queued'
  | 'ringing'
  | 'in-progress'
  | 'completed'
  | 'busy'
  | 'no-answer'
  | 'canceled'
  | 'failed';

export interface CallCompletedPayload {
  CallSid: string;
  CallStatus: string;
  CallDuration: string;
  RecordingUrl?: string;
  RecordingSid?: string;
  TranscriptionText?: string;
  TranscriptionStatus?: string;
}

export interface CrmSyncPayload {
  candidateId: string;
  outreachChannel: 'voice' | 'sms' | 'voice+sms';
  callStatus: string;
  callDuration: number | null;
  transcript: string | null;
  callSummary: string | null;
  callAttempts: number;
  smsSent: boolean;
  completedAt: string;
}

export interface PipelineStatusResponse {
  candidateId: string;
  candidateName: string;
  positionApplied: string;
  status: OutreachStatus;
  callAttempts: number;
  lastCallSid: string | null;
  smsSent: boolean;
  transcript: string | null;
  callSummary: string | null;
  crmSynced: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HealthCheckResponse {
  status: 'ok';
  uptime: number;
  timestamp: string;
  version: string;
}
