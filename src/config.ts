export interface AppConfig {
  port: number;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioPhoneNumber: string;
  baseUrl: string;
  crmWebhookUrl: string;
  crmApiKey: string;
  callTimeoutSeconds: number;
  smsDelayAfterNoAnswerMs: number;
  maxCallAttempts: number;
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optionalEnv(key: string, fallback: string): string {
  return process.env[key] || fallback;
}

export function loadConfig(): AppConfig {
  return {
    port: parseInt(optionalEnv('PORT', '3000'), 10),
    twilioAccountSid: requireEnv('TWILIO_ACCOUNT_SID'),
    twilioAuthToken: requireEnv('TWILIO_AUTH_TOKEN'),
    twilioPhoneNumber: requireEnv('TWILIO_PHONE_NUMBER'),
    baseUrl: requireEnv('BASE_URL'),
    crmWebhookUrl: requireEnv('CRM_WEBHOOK_URL'),
    crmApiKey: optionalEnv('CRM_API_KEY', ''),
    callTimeoutSeconds: parseInt(optionalEnv('CALL_TIMEOUT_SECONDS', '30'), 10),
    smsDelayAfterNoAnswerMs: parseInt(optionalEnv('SMS_DELAY_AFTER_NO_ANSWER_MS', '5000'), 10),
    maxCallAttempts: parseInt(optionalEnv('MAX_CALL_ATTEMPTS', '3'), 10),
  };
}
