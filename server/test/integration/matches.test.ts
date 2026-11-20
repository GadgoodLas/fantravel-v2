// Page match, sur une vraie base : salon réservé aux membres, présence, rendez-vous, messages, fiche du stade.
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { club, match, message } from '../../src/db/schema';
import { asUser, createClub, createMatch, createUser, join, rivalry } from './fixtures';

describe('page match (intégration)', () => {
  it('le salon est réservé aux membres ; le nombre de présents reste public', async () => {
    const { home, homeFan, awayFan, matchId } = await rivalry();
    await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });
    await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Rendez-vous 18 h' });

    const member = await asUser(homeFan).get(`/api/matches/${matchId}/room?clubId=${home}`);
    expect(member.body.viewer).toMatchObject({ isMember: true, attendance: 'going' });
    expect(member.body.messages).toHaveLength(1);
    expect(member.body.attendees).toHaveLength(1);

    const rival = await asUser(awayFan).get(`/api/matches/${matchId}/room?clubId=${home}`);
    expect(rival.body.viewer.isMember).toBe(false);
    expect(rival.body).toMatchObject({ goingCount: 1, attendees: [], meetups: [], messages: [] });
  });

  it('un club qui ne joue pas ce match n’a pas de salon', async () => {
    const { matchId } = await rivalry();
    const outsider = await createClub('Club hors match');
    expect((await asUser(null).get(`/api/matches/${matchId}/room?clubId=${outsider}`)).status).toBe(404);
  });

  it('un supporter adverse ne peut pas écrire dans le salon ni se déclarer présent', async () => {
    const { home, awayFan, matchId } = await rivalry();
    expect((await asUser(awayFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Intrus' })).status).toBe(403);
    expect((await asUser(awayFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' })).status).toBe(403);
  });

  it('« Je suis au stade » seulement le jour du match', async () => {
    const { home, homeFan, matchId } = await rivalry(); // match dans 7 jours
    expect((await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'at_stadium' })).status).toBe(400);

    const today = await createMatch(home, await createClub('Adversaire du jour'), new Date(Date.now() + 2 * 3_600_000));
    expect((await asUser(homeFan).put(`/api/matches/${today}/attendance`).send({ clubId: home, status: 'at_stadium' })).status).toBe(200);
  });

  it('un message renvoyé avec le même identifiant client n’est enregistré qu’une fois', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const payload = { clientId: 'client-abcdef12', clubId: home, body: 'Envoyé deux fois' };
    const first = await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send(payload);
    const second = await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send(payload);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(await db.select().from(message).where(eq(message.matchId, matchId))).toHaveLength(1);
  });

  it('rendez-vous : proposé par un modérateur vérifié uniquement, avant le coup d’envoi', async () => {
    const { home, homeFan, awayFan, matchId } = await rivalry();
    const moderator = await createUser('Modérateur');
    const expired = await createUser('Modérateur expiré');
    await join(moderator, home, 'moderator');
    await join(expired, home, 'expired-moderator');
    const [m] = await db.select({ kickoffAt: match.kickoffAt }).from(match).where(eq(match.id, matchId));
    const meetAt = new Date(m.kickoffAt.getTime() - 2 * 3_600_000).toISOString();
    const tooLate = new Date(m.kickoffAt.getTime() + 3_600_000).toISOString();
    const body = { clubId: home, placeName: 'Bar Le Central', meetAt };

    expect((await asUser(homeFan).post(`/api/matches/${matchId}/meetups`).send(body)).status).toBe(403);
    expect((await asUser(expired).post(`/api/matches/${matchId}/meetups`).send(body)).status).toBe(403);
    expect((await asUser(moderator).post(`/api/matches/${matchId}/meetups`).send({ ...body, meetAt: tooLate })).status).toBe(400);
    const created = await asUser(moderator).post(`/api/matches/${matchId}/meetups`).send(body);
    expect(created.status).toBe(201);

    const meetupId = created.body[0].id;
    expect((await asUser(homeFan).put(`/api/matches/${matchId}/meetups/${meetupId}/vote`).send({ clubId: home })).status).toBe(200);
    expect((await asUser(awayFan).put(`/api/matches/${matchId}/meetups/${meetupId}/vote`).send({ clubId: home })).status).toBe(403);

    const room = await asUser(homeFan).get(`/api/matches/${matchId}/room?clubId=${home}`);
    expect(room.body.meetups[0]).toMatchObject({ placeName: 'Bar Le Central', votes: 1, votedByMe: true });
  });

  it('un modérateur modifie puis supprime un rendez-vous ; un supporter ne peut pas', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const moderator = await createUser('Modérateur');
    await join(moderator, home, 'moderator');
    const kickoff = (await db.select().from(match).where(eq(match.id, matchId)))[0].kickoffAt.getTime();
    const at = (h: number) => new Date(kickoff - h * 3_600_000).toISOString();
    const created = await asUser(moderator).post(`/api/matches/${matchId}/meetups`).send({ clubId: home, placeName: 'Petit café', meetAt: at(2) });
    const meetupId = created.body[0].id;
    await asUser(homeFan).put(`/api/matches/${matchId}/meetups/${meetupId}/vote`).send({ clubId: home });

    const change = { clubId: home, placeName: 'Grande place', meetAt: at(3) };
    expect((await asUser(homeFan).patch(`/api/matches/${matchId}/meetups/${meetupId}`).send(change)).status).toBe(403);
    expect((await asUser(moderator).patch(`/api/matches/${matchId}/meetups/${meetupId}`).send({ ...change, meetAt: at(-1) })).status).toBe(400);
    const updated = await asUser(moderator).patch(`/api/matches/${matchId}/meetups/${meetupId}`).send(change);
    expect(updated.status).toBe(200);
    // Nouveau lieu : les « OK » donnés pour l'ancien repartent de zéro.
    expect(updated.body[0]).toMatchObject({ id: meetupId, placeName: 'Grande place', meetAt: at(3), votes: 0 });

    expect((await asUser(homeFan).delete(`/api/matches/${matchId}/meetups/${meetupId}?clubId=${home}`)).status).toBe(403);
    const removed = await asUser(moderator).delete(`/api/matches/${matchId}/meetups/${meetupId}?clubId=${home}`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual([]);
    expect((await asUser(moderator).delete(`/api/matches/${matchId}/meetups/${meetupId}?clubId=${home}`)).status).toBe(404);
  });

  it('infos de dernière minute : épinglées par un modérateur, visibles de tous, 3 au plus', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const moderator = await createUser('Modérateur');
    await join(moderator, home, 'moderator');
    const url = `/api/matches/${matchId}/alerts`;

    expect((await asUser(homeFan).post(url).send({ clubId: home, body: 'Métro fermé' })).status).toBe(403);
    expect((await asUser(moderator).post(url).send({ clubId: home, body: '  ' })).status).toBe(400);
    const posted = await asUser(moderator).post(url).send({ clubId: home, body: 'Métro L10 fermé, prenez la L8' });
    expect(posted.status).toBe(201);
    expect(posted.body[0]).toMatchObject({ body: 'Métro L10 fermé, prenez la L8' });

    // Visible même sans compte.
    const anonymous = await asUser(null).get(`/api/matches/${matchId}/room?clubId=${home}`);
    expect(anonymous.body.alerts).toHaveLength(1);

    await asUser(moderator).post(url).send({ clubId: home, body: 'Deux' });
    await asUser(moderator).post(url).send({ clubId: home, body: 'Trois' });
    expect((await asUser(moderator).post(url).send({ clubId: home, body: 'Quatre' })).status).toBe(409);

    const alertId = posted.body[0].id;
    expect((await asUser(homeFan).delete(`${url}/${alertId}?clubId=${home}`)).status).toBe(403);
    const removed = await asUser(moderator).delete(`${url}/${alertId}?clubId=${home}`);
    expect(removed.status).toBe(200);
    expect(removed.body.map((a: { body: string }) => a.body)).toEqual(['Trois', 'Deux']);
  });

  it('fiche du stade : modérateurs des deux clubs seulement ; devient le stade du club qui reçoit', async () => {
    const { home, away, homeFan, matchId } = await rivalry();
    const awayModerator = await createUser('Modérateur visiteur');
    await join(awayModerator, away, 'moderator');
    const sheet = { name: 'Stade du Test', city: 'Testville', awayGate: 'Porte 7', gatesOpenMinutes: 90, bannedItems: 'Fumigènes\nBouteilles' };

    expect((await asUser(homeFan).put(`/api/matches/${matchId}/stadium`).send(sheet)).status).toBe(403);
    expect((await asUser(awayModerator).put(`/api/matches/${matchId}/stadium`).send({ ...sheet, gatesOpenMinutes: 999 })).status).toBe(400);
    const saved = await asUser(awayModerator).put(`/api/matches/${matchId}/stadium`).send(sheet);
    expect(saved.status).toBe(200);
    expect(saved.body.stadium).toMatchObject({ name: 'Stade du Test', awayGate: 'Porte 7', gatesOpenMinutes: 90 });

    const publicView = await asUser(null).get(`/api/matches/${matchId}/stadium`);
    expect(publicView.body).toMatchObject({ canEdit: false, stadium: { name: 'Stade du Test' } });

    const [homeClub] = await db.select({ stadiumId: club.stadiumId }).from(club).where(eq(club.id, home));
    expect(homeClub.stadiumId).toBe(saved.body.stadium.id);

    // Prochain match à domicile : la fiche est déjà là.
    const nextHome = await createMatch(home, await createClub('Autre visiteur'));
    expect((await asUser(null).get(`/api/matches/${nextHome}/stadium`)).body.stadium.name).toBe('Stade du Test');
  });
});
