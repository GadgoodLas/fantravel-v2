// Temps réel : un message n'arrive qu'aux membres du bon salon ; un non-membre ne peut pas entrer.
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attachRealtime } from '../../src/realtime';
import { app, asUser, createUser, join, rivalry } from './fixtures';
import { TEST_USER_HEADER } from './session';

let http: HttpServer;
let url: string;
const sockets: Socket[] = [];

beforeEach(async () => {
  http = createServer(app);
  attachRealtime(new Server(http));
  await new Promise<void>((resolve) => http.listen(0, resolve));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const s of sockets.splice(0)) s.disconnect();
  await new Promise<void>((resolve) => http.close(() => resolve()));
});

function socketFor(userId: string): Socket {
  const socket = connect(url, { transports: ['websocket'], extraHeaders: { [TEST_USER_HEADER]: userId }, forceNew: true });
  sockets.push(socket);
  return socket;
}

function joinRoom(socket: Socket, matchId: string, clubId: string): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => socket.emit('room:join', { matchId, clubId }, resolve));
}

describe('temps réel (intégration)', () => {
  it('un non-membre ne peut pas rejoindre le salon d’un club', async () => {
    const { home, awayFan, matchId } = await rivalry();
    expect(await joinRoom(socketFor(awayFan), matchId, home)).toEqual({ ok: false, error: 'Réservé aux membres du club.' });
  });

  it('un message n’arrive qu’au salon de son club', async () => {
    const { home, away, homeFan, awayFan, matchId } = await rivalry();
    const friend = await createUser('Ami');
    await join(friend, home);

    const friendSocket = socketFor(friend);
    const rivalSocket = socketFor(awayFan);
    expect(await joinRoom(friendSocket, matchId, home)).toEqual({ ok: true });
    expect(await joinRoom(rivalSocket, matchId, away)).toEqual({ ok: true });

    const rivalReceived: unknown[] = [];
    rivalSocket.on('message:new', (m) => rivalReceived.push(m));
    const received = new Promise<{ body: string }>((resolve) => friendSocket.once('message:new', resolve));

    await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'On se retrouve où ?' });

    expect((await received).body).toBe('On se retrouve où ?');
    await new Promise((r) => setTimeout(r, 200));
    expect(rivalReceived).toHaveLength(0);
  });
});
