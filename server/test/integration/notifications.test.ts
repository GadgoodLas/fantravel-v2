// Notifications, sur une vraie base, avec un faux service d'envoi (rien ne part vraiment).
import { eq } from 'drizzle-orm';
import webpush from 'web-push';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/client';
import { match, meetup, meetupVote, pushSubscription, user } from '../../src/db/schema';
import { flushBackground } from '../../src/services/background';
import { runMeetupReminders } from '../../src/services/matchNotifications';
import { resetChatThrottle } from '../../src/services/push';
import { asUser, createUser, join, rivalry } from './fixtures';

vi.mock('web-push', () => ({
  default: { sendNotification: vi.fn(async () => ({ statusCode: 201 })) },
}));

const send = vi.mocked(webpush.sendNotification);

// Endpoints et contenus des notifications envoyées.
function sent() {
  return send.mock.calls.map(([sub, payload]) => ({ endpoint: (sub as { endpoint: string }).endpoint, ...JSON.parse(String(payload)) }));
}

async function subscribe(userId: string) {
  const endpoint = `https://push.example/${userId}`;
  const res = await asUser(userId).post('/api/me/push').send({ endpoint, keys: { p256dh: 'BKey', auth: 'authKey' } });
  expect(res.status).toBe(204);
  return endpoint;
}

beforeEach(() => {
  send.mockClear();
  resetChatThrottle();
});

describe('notifications (intégration)', () => {
  it('un appareil = un abonnement, rattaché au compte connecté', async () => {
    const a = await createUser('A');
    const b = await createUser('B');
    const endpoint = await subscribe(a);
    await asUser(b).post('/api/me/push').send({ endpoint, keys: { p256dh: 'BKey', auth: 'authKey' } });
    const rows = await db.select().from(pushSubscription).where(eq(pushSubscription.endpoint, endpoint));
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(b);
    expect((await asUser(a).post('/api/me/push').send({ endpoint: 'http://pas-https' })).status).toBe(400);
  });

  it('rendez-vous fixé : les présents sont prévenus, pas le modérateur ni les absents', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const moderator = await createUser('Modérateur');
    const absent = await createUser('Absent');
    await join(moderator, home, 'moderator');
    await join(absent, home);
    const fanEndpoint = await subscribe(homeFan);
    await subscribe(moderator);
    await subscribe(absent);
    await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });
    await asUser(moderator).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });

    const [m] = await db.select({ kickoffAt: match.kickoffAt }).from(match).where(eq(match.id, matchId));
    await asUser(moderator)
      .post(`/api/matches/${matchId}/meetups`)
      .send({ clubId: home, placeName: 'Bar Le Central', meetAt: new Date(m.kickoffAt.getTime() - 2 * 3_600_000).toISOString() });
    await flushBackground();

    expect(sent().map((n) => n.endpoint)).toEqual([fanEndpoint]);
    expect(sent()[0]).toMatchObject({ title: '📍 Rendez-vous fixé', url: '/?tab=match' });
    expect(sent()[0].body).toContain('Bar Le Central');
  });

  it('salon : les présents hors du salon sont prévenus, une fois par fenêtre de 5 min, dans leur langue', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const friend = await createUser('Friend');
    await join(friend, home);
    await db.update(user).set({ locale: 'en' }).where(eq(user.id, friend));
    const friendEndpoint = await subscribe(friend);
    await subscribe(homeFan);
    await asUser(friend).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });

    await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Premier' });
    await flushBackground();
    await new Promise((r) => setTimeout(r, 1_100)); // limite d'un message par seconde
    await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Deuxième' });
    await flushBackground();

    expect(sent().map((n) => n.endpoint)).toEqual([friendEndpoint]); // pas l'auteur, et une seule fois
    expect(sent()[0]).toMatchObject({ title: '💬 Match room' });
  });

  it('un abonnement refusé par le navigateur (410) est supprimé', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const friend = await createUser('Ami');
    await join(friend, home);
    const endpoint = await subscribe(friend);
    await asUser(friend).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });
    send.mockRejectedValueOnce(Object.assign(new Error('Gone'), { statusCode: 410 }));

    await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Allô ?' });
    await flushBackground();

    expect(await db.select().from(pushSubscription).where(eq(pushSubscription.endpoint, endpoint))).toHaveLength(0);
  });

  it('rappel 1 h avant : aux présents et aux votants, une seule fois', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const voter = await createUser('Votant');
    const moderator = await createUser('Modérateur');
    await join(voter, home);
    await join(moderator, home, 'moderator');
    const fanEndpoint = await subscribe(homeFan);
    const voterEndpoint = await subscribe(voter);
    await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });

    const now = new Date();
    const [created] = await db
      .insert(meetup)
      .values({ matchId, clubId: home, createdBy: moderator, placeName: 'Place du Marché', meetAt: new Date(now.getTime() + 40 * 60_000) })
      .returning({ id: meetup.id });
    await db.insert(meetupVote).values({ meetupId: created.id, userId: voter });

    expect(await runMeetupReminders(now)).toBe(2);
    expect(sent().map((n) => n.endpoint).sort()).toEqual([fanEndpoint, voterEndpoint].sort());
    expect(sent()[0].title).toBe('⏰ Rendez-vous dans 40 min');

    send.mockClear();
    expect(await runMeetupReminders(new Date(now.getTime() + 60_000))).toBe(0);
  });
});
