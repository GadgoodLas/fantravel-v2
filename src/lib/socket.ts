// Connexion temps réel unique pour l'app (même origine : Vite relaie /socket.io vers l'API).
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  socket ??= io({ autoConnect: false, withCredentials: true, transports: ['websocket', 'polling'] });
  return socket;
}
