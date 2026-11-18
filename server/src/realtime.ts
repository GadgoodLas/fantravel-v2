// Temps réel : un salon Socket.io par couple (match, club).
// Les supporters adverses sont dans des salons séparés. Rejoindre un salon exige une
// session valide ET l'adhésion au club ; l'envoi de messages passe par l'API REST,
// qui diffuse ensuite ici (une seule porte d'entrée pour les contrôles).
import type { Server, Socket } from 'socket.io';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from './auth';
import { isMember, matchForClub } from './services/matchRoom';
import { isUuid } from './utils/ids';

let io: Server | null = null;

export function roomName(matchId: string, clubId: string): string {
  return `match:${matchId}:club:${clubId}`;
}

// Diffuse un évènement à tous les membres connectés d'un salon (sans effet si le temps réel est absent, ex. tests).
export function emitToRoom(matchId: string, clubId: string, event: string, payload: unknown): void {
  io?.to(roomName(matchId, clubId)).emit(event, payload);
}

// Utilisateurs connectés en ce moment au salon (ils voient les messages en direct : pas de notification).
export async function roomMemberIds(matchId: string, clubId: string): Promise<Set<string>> {
  if (!io) return new Set();
  const sockets = await io.in(roomName(matchId, clubId)).fetchSockets();
  return new Set(sockets.map((s) => s.data.userId as string | null).filter((id): id is string => Boolean(id)));
}

interface JoinRequest {
  matchId?: unknown;
  clubId?: unknown;
}
type Ack = (result: { ok: true } | { ok: false; error: string }) => void;

export function attachRealtime(server: Server): void {
  io = server;

  // Identifie l'utilisateur à la connexion grâce au cookie de session.
  server.use(async (socket, next) => {
    try {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(socket.request.headers) });
      socket.data.userId = session?.user.id ?? null;
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  server.on('connection', (socket: Socket) => {
    socket.on('room:join', async (req: JoinRequest, ack?: Ack) => {
      const reply: Ack = typeof ack === 'function' ? ack : () => undefined;
      const userId = socket.data.userId as string | null;
      const { matchId, clubId } = req ?? {};
      if (!userId) return reply({ ok: false, error: 'Connexion requise.' });
      if (!isUuid(matchId) || !isUuid(clubId)) return reply({ ok: false, error: 'Salon introuvable.' });
      try {
        if (!(await matchForClub(matchId, clubId))) return reply({ ok: false, error: 'Salon introuvable.' });
        if (!(await isMember(userId, clubId))) return reply({ ok: false, error: 'Réservé aux membres du club.' });
        // Un seul salon à la fois par connexion.
        for (const room of socket.rooms) if (room.startsWith('match:')) await socket.leave(room);
        await socket.join(roomName(matchId, clubId));
        reply({ ok: true });
      } catch {
        reply({ ok: false, error: 'Erreur serveur.' });
      }
    });

    socket.on('room:leave', async () => {
      for (const room of socket.rooms) if (room.startsWith('match:')) await socket.leave(room);
    });
  });
}
