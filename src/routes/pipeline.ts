import { Router, Request, Response } from 'express';
import { Orchestrator } from '../services/orchestrator';
import { HealthCheckResponse } from '../types';

const startTime = Date.now();

export function createPipelineRouter(orchestrator: Orchestrator): Router {
  const router = Router();

  router.get('/status/:candidateId', (req: Request, res: Response) => {
    const { candidateId } = req.params;
    const status = orchestrator.getStatus(candidateId);

    if (!status) {
      res.status(404).json({ error: 'Candidate not found', candidateId });
      return;
    }

    res.json(status);
  });

  return router;
}

export function healthCheck(_req: Request, res: Response): void {
  const response: HealthCheckResponse = {
    status: 'ok',
    uptime: Math.floor((Date.now() - startTime) / 1000),
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  };
  res.json(response);
}
