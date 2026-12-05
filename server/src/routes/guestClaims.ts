// POST /api/guest-claims { tokens, code } — sans compte, avant l'envoi du lien de connexion : le code voyage
// dans l'adresse de retour et permet de reprendre ses « J'y vais » dans un autre navigateur. Toujours 204.
import { Router } from 'express';
import { guestTokenHash, prepareClaim, tokenHashes } from '../services/guests';

export const guestClaimsRouter = Router();

guestClaimsRouter.post('/', async (req, res) => {
  const input = (req.body ?? {}) as { tokens?: unknown; code?: unknown };
  const codeHash = guestTokenHash(input.code);
  if (codeHash) await prepareClaim(tokenHashes(input.tokens), codeHash);
  res.status(204).end();
});
