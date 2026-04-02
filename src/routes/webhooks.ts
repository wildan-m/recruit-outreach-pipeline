import { Router, Request, Response } from 'express';
import { Orchestrator } from '../services/orchestrator';
import { VoiceService } from '../services/voice';
import { CandidateWebhookPayload, CallStatusCallback, CallCompletedPayload } from '../types';
import { logger } from '../utils/logger';

export function createWebhookRouter(orchestrator: Orchestrator, voiceService: VoiceService): Router {
  const router = Router();

  router.post('/candidate', async (req: Request, res: Response) => {
    const payload = req.body as CandidateWebhookPayload;

    if (!payload.phone || !payload.firstName || !payload.lastName || !payload.positionApplied) {
      logger.warn('Invalid candidate webhook payload', {
        hasPhone: !!payload.phone,
        hasFirstName: !!payload.firstName,
        hasLastName: !!payload.lastName,
        hasPosition: !!payload.positionApplied,
      });
      res.status(400).json({
        error: 'Missing required fields: phone, firstName, lastName, positionApplied',
      });
      return;
    }

    try {
      const record = await orchestrator.handleNewCandidate(payload);
      res.status(202).json({
        accepted: true,
        candidateId: record.candidateId,
        status: record.status,
      });
    } catch (err) {
      logger.error('Failed to process candidate webhook', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/call-status', async (req: Request, res: Response) => {
    const candidateId = req.query.candidateId as string;
    const channel = req.query.channel as string | undefined;

    if (!candidateId) {
      res.status(400).json({ error: 'Missing candidateId query parameter' });
      return;
    }

    if (channel === 'sms') {
      logger.info('SMS status callback received', {
        candidateId,
        status: req.body.MessageStatus,
        messageSid: req.body.MessageSid,
      });
      res.status(200).send();
      return;
    }

    const callback = req.body as CallStatusCallback;

    try {
      await orchestrator.handleCallStatus(candidateId, callback);
      res.status(200).send();
    } catch (err) {
      logger.error('Failed to process call status callback', {
        candidateId,
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/call-completed', async (req: Request, res: Response) => {
    const candidateId = req.query.candidateId as string;

    if (!candidateId) {
      res.status(400).json({ error: 'Missing candidateId query parameter' });
      return;
    }

    const payload = req.body as CallCompletedPayload;

    try {
      await orchestrator.handleCallCompleted(candidateId, payload);
      res.status(200).send();
    } catch (err) {
      logger.error('Failed to process call completed webhook', {
        candidateId,
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/twiml/outreach', (req: Request, res: Response) => {
    const name = (req.query.name as string) || 'there';
    const position = (req.query.position as string) || 'the open';

    res.type('text/xml');
    res.send(voiceService.generateTwimlResponse(name, position));
  });

  return router;
}
