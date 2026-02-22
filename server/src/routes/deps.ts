import { Router, Request, Response } from 'express';
import { sessionManager } from '../index';

const router = Router();

/**
 * Agent or user requests npm install - server broadcasts to client
 * Client handles it via WebContainer's processManager
 */
router.post('/install', (req: Request, res: Response) => {
  const { sessionId, packages, dev = false } = req.body as {
    sessionId: string;
    packages: string[];
    dev?: boolean;
  };

  if (!sessionId || !packages?.length) {
    res.status(400).json({ error: 'sessionId and packages[] required' });
    return;
  }

  // Validate package names (basic security: only allow valid npm package names)
  const validPkgName = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(@[^\s]+)?$/;
  const invalid = packages.filter(p => !validPkgName.test(p));
  if (invalid.length > 0) {
    res.status(400).json({ error: `Invalid package names: ${invalid.join(', ')}` });
    return;
  }

  const command = `npm install ${dev ? '--save-dev ' : ''}${packages.join(' ')}`;

  // Broadcast install command to client via WebSocket
  sessionManager.broadcast(sessionId, {
    type: 'run_command',
    command,
    packages,
    dev,
  });

  res.json({ ok: true, command, packages });
});

export default router;
