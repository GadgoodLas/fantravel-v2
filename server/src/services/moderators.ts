// Décisions sur le rôle de modérateur, prises par l'administrateur ou par 3 modérateurs vérifiés du même club :
// valider une demande de vérification, retirer le rôle.
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, moderatorFlag, verificationRequest } from '../db/schema';
import { inBackground } from './background';
import { logModeration } from './moderationLog';
import { dateLocale, notifyUsers, tr } from './push';
import { endOfSeason } from './season';
import { PROOF_BUCKET, removeObjects } from './storage';

// Nombre de modérateurs du club qu'il faut pour valider un nouveau modérateur, ou retirer le rôle à l'un d'eux.
export const PEER_THRESHOLD = 3;
// Un signalement compte pendant 60 jours.
export const FLAG_WINDOW_DAYS = 60;

export async function pendingRequest(id: string) {
  const [request] = await db
    .select({ id: verificationRequest.id, userId: verificationRequest.userId, clubId: verificationRequest.clubId, proofPath: verificationRequest.proofUrl, clubName: club.name })
    .from(verificationRequest)
    .innerJoin(club, eq(verificationRequest.clubId, club.id))
    .where(and(eq(verificationRequest.id, id), eq(verificationRequest.status, 'pending')))
    .limit(1);
  return request ?? null;
}

type Request = NonNullable<Awaited<ReturnType<typeof pendingRequest>>>;

// Valide ou refuse une demande ; `by` = l'administrateur, ou le modérateur dont le vote a atteint le seuil.
export async function decideVerification(request: Request, approve: boolean, actorId: string, byPeers = false) {
  const until = endOfSeason();
  await db.transaction(async (tx) => {
    await tx
      .update(verificationRequest)
      .set({ status: approve ? 'approved' : 'rejected', reviewedBy: actorId, reviewedAt: new Date(), proofUrl: null, declaredName: null })
      .where(eq(verificationRequest.id, request.id));
    if (approve) {
      await tx
        .update(clubMember)
        .set({ role: 'moderator', verifiedUntil: until, verificationMethod: 'proof', mutedUntil: null })
        .where(and(eq(clubMember.userId, request.userId), eq(clubMember.clubId, request.clubId)));
    }
  });

  if (approve) {
    await logModeration({
      clubId: request.clubId,
      actorId,
      action: 'moderator_approved',
      targetType: 'user',
      targetId: request.userId,
      details: byPeers ? `Validé par ${PEER_THRESHOLD} modérateurs du club` : undefined,
    });
  }

  // Justificatif supprimé quelle que soit la décision : on ne garde aucune pièce personnelle.
  if (request.proofPath) {
    const path = request.proofPath;
    inBackground('Suppression du justificatif', () => removeObjects(PROOF_BUCKET, [path]));
  }
  inBackground('Notification vérification', () =>
    notifyUsers([request.userId], (locale) =>
      approve
        ? {
            title: tr(locale, { fr: '✅ Tu es modérateur vérifié', en: '✅ You are a verified moderator', nl: '✅ Je bent geverifieerd moderator', bg: '✅ Вече си проверен модератор', ar: '✅ أصبحت مشرفًا موثّقًا' }),
            body: `${request.clubName} · ${tr(locale, { fr: 'jusqu’au', en: 'until', nl: 'tot', bg: 'до', ar: 'حتى' })} ${until.toLocaleDateString(dateLocale(locale))}`,
            url: '/',
            tag: `verification-${request.clubId}`,
          }
        : {
            title: tr(locale, { fr: 'Vérification refusée', en: 'Verification declined', nl: 'Verificatie afgewezen', bg: 'Проверката е отказана', ar: 'رُفض التحقق' }),
            body: tr(locale, {
              fr: 'Le justificatif n’a pas pu être validé. Tu peux en envoyer un autre depuis ton profil.',
              en: 'Your proof could not be validated. You can send another one from your profile.',
              nl: 'Je bewijs kon niet worden goedgekeurd. Je kunt een nieuw bewijs sturen vanuit je profiel.',
              bg: 'Доказателството не можа да бъде одобрено. Можеш да изпратиш ново от профила си.',
              ar: 'لم نتمكن من قبول الإثبات. يمكنك إرسال إثبات آخر من ملفك الشخصي.',
            }),
            url: '/',
            tag: `verification-${request.clubId}`,
          },
    ),
  );
  return { status: approve ? ('approved' as const) : ('rejected' as const), verifiedUntil: approve ? until : null };
}

// Retire le rôle (redevient simple supporter). false si la personne n'était pas modérateur de ce club.
export async function revokeModerator(userId: string, clubId: string, actorId: string, byPeers = false): Promise<boolean> {
  const updated = await db
    .update(clubMember)
    .set({ role: 'fan', verifiedUntil: null, verificationMethod: null })
    .where(and(eq(clubMember.userId, userId), eq(clubMember.clubId, clubId), eq(clubMember.role, 'moderator')))
    .returning({ userId: clubMember.userId });
  if (updated.length === 0) return false;
  await db.delete(moderatorFlag).where(and(eq(moderatorFlag.clubId, clubId), eq(moderatorFlag.targetId, userId)));
  await logModeration({
    clubId,
    actorId,
    action: 'moderator_revoked',
    targetType: 'user',
    targetId: userId,
    details: byPeers ? `Signalé par ${PEER_THRESHOLD} modérateurs du club` : undefined,
  });
  const [c] = await db.select({ name: club.name }).from(club).where(eq(club.id, clubId));
  inBackground('Notification retrait du rôle', () =>
    notifyUsers([userId], (locale) => ({
      title: tr(locale, { fr: 'Rôle de modérateur retiré', en: 'Moderator role removed', nl: 'Moderatorrol ingetrokken', bg: 'Ролята на модератор е отнета', ar: 'سُحب دور المشرف' }),
      body: `${c?.name ?? ''} · ${tr(locale, {
        fr: 'Tu restes membre du club. Écris-nous via « Donner mon avis » si tu penses que c’est une erreur.',
        en: 'You stay a member of the club. Tell us via “Give feedback” if you think this is a mistake.',
        nl: 'Je blijft lid van de club. Laat het ons weten via “Feedback geven” als je denkt dat dit een vergissing is.',
        bg: 'Оставаш член на клуба. Пиши ни чрез „Дай мнение“, ако смяташ, че това е грешка.',
        ar: 'تبقى عضوًا في النادي. راسلنا عبر «أرسل رأيك» إذا كنت تعتقد أن هذا خطأ.',
      })}`,
      url: '/',
      tag: `moderator-${clubId}`,
    })),
  );
  return true;
}
