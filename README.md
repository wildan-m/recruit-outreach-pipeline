# recruit-outreach-pipeline

Automated recruitment outreach pipeline that triggers voice and SMS campaigns when new candidates enter the system. Receives CRM webhooks, orchestrates multi-channel outreach via Twilio, and syncs results back to the source system.

## How it works

1. Your CRM sends a webhook when a candidate reaches a specific pipeline stage
2. The system initiates an outbound call via Twilio
3. If the candidate doesn't answer after configured retry attempts, an SMS with a scheduling link is sent
4. On call completion, the transcript and summary are synced back to the CRM via webhook

## Setup

```bash
npm install
cp .env.example .env
# Fill in your Twilio credentials and CRM webhook URL
npm run build
npm start
```

For development:
```bash
npm run dev
```

## Configuration

All configuration is via environment variables (see `.env.example`):

| Variable | Description |
|---|---|
| `TWILIO_ACCOUNT_SID` | Twilio account SID |
| `TWILIO_AUTH_TOKEN` | Twilio auth token |
| `TWILIO_PHONE_NUMBER` | Outbound caller ID (Twilio number) |
| `BASE_URL` | Public URL for Twilio callbacks (use ngrok for local dev) |
| `CRM_WEBHOOK_URL` | Endpoint to POST call results back to your CRM |
| `CRM_API_KEY` | API key for CRM webhook authentication |
| `MAX_CALL_ATTEMPTS` | Number of call retries before SMS fallback (default: 3) |
| `CALL_TIMEOUT_SECONDS` | Ring timeout per attempt (default: 30) |

## API Endpoints

### `POST /webhooks/candidate`

Receives new candidate data from the CRM. Triggers the outreach sequence immediately.

```json
{
  "candidateId": "cand-4821",
  "firstName": "Sarah",
  "lastName": "Chen",
  "phone": "+14155551234",
  "email": "sarah.chen@example.com",
  "positionApplied": "Senior Backend Engineer",
  "source": "careers-page"
}
```

Response (`202 Accepted`):
```json
{
  "accepted": true,
  "candidateId": "cand-4821",
  "status": "calling"
}
```

### `POST /webhooks/call-status?candidateId=cand-4821`

Twilio call status callback. Receives status updates (`ringing`, `in-progress`, `completed`, `no-answer`, etc.) and drives the retry/fallback logic.

### `POST /webhooks/call-completed?candidateId=cand-4821`

Twilio recording/transcription callback. Receives transcript text, recording URL, and call duration. Triggers CRM sync.

### `GET /pipeline/status/:candidateId`

Returns current outreach status for a candidate.

```json
{
  "candidateId": "cand-4821",
  "candidateName": "Sarah Chen",
  "positionApplied": "Senior Backend Engineer",
  "status": "outreach_complete",
  "callAttempts": 1,
  "lastCallSid": "CA9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4",
  "smsSent": false,
  "transcript": "Hi Sarah, thanks for applying...",
  "callSummary": "Outreach call to Sarah Chen for Senior Backend Engineer position. Call duration: 120 seconds. Attempts: 1. Transcript available (247 chars).",
  "crmSynced": true,
  "createdAt": "2025-01-15T10:30:00.000Z",
  "updatedAt": "2025-01-15T10:32:45.000Z"
}
```

### `GET /health`

Health check endpoint.

## CRM Sync Payload

When a call completes or SMS fallback fires, the system POSTs this to your `CRM_WEBHOOK_URL`:

```json
{
  "candidateId": "cand-4821",
  "outreachChannel": "voice",
  "callStatus": "outreach_complete",
  "callDuration": 120,
  "transcript": "Hi Sarah, thanks for applying...",
  "callSummary": "Outreach call to Sarah Chen for Senior Backend Engineer position. Call duration: 120 seconds. Attempts: 1.",
  "callAttempts": 1,
  "smsSent": false,
  "completedAt": "2025-01-15T10:32:45.000Z"
}
```

## Testing

```bash
npm test
```

## Architecture

```
CRM Webhook ──> /webhooks/candidate ──> Orchestrator ──> Twilio Voice API
                                             │
                                             ├── Call answered ──> Record/Transcribe ──> CRM Sync
                                             │
                                             └── No answer (x3) ──> SMS Fallback ──> CRM Sync
```

The orchestrator maintains an in-memory record for each candidate tracking call attempts, status transitions, transcripts, and CRM sync state. All Twilio interactions use the official SDK with real API calls configured via environment variables.
