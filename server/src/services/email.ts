// Envoi d'emails via l'API Resend (https://resend.com/docs/api-reference/emails/send-email).
// Avec l'expéditeur de test `onboarding@resend.dev`, Resend n'accepte d'envoyer qu'à
// l'adresse du compte Resend : il faudra un domaine vérifié pour la bêta.

const DEFAULT_FROM = 'FanTravel <onboarding@resend.dev>';

// Tests de bout en bout : les emails ne partent pas, le lien est gardé pour le test (jamais en production).
function captureForTests(): boolean {
  return process.env.E2E_TEST_HOOKS === '1' && process.env.NODE_ENV !== 'production';
}

export function isEmailConfigured(): boolean {
  return captureForTests() || Boolean(process.env.RESEND_API_KEY?.trim());
}

interface EmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendEmail({ to, subject, html, text }: EmailInput): Promise<void> {
  if (captureForTests()) {
    const { testOutbox } = await import('../routes/testHooks');
    const link = text.match(/https?:\/\/\S+/)?.[0];
    if (link) testOutbox.set(to.toLowerCase(), link);
    return;
  }
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) throw new Error('RESEND_API_KEY manquant : impossible d\'envoyer un email.');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM?.trim() || DEFAULT_FROM, to: [to], subject, html, text }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    // L'adresse du destinataire n'est pas journalisée.
    throw new Error(`Resend a refusé l'envoi (HTTP ${res.status}) : ${detail.slice(0, 300)}`);
  }
}

type EmailLocale = 'fr' | 'en' | 'nl' | 'bg' | 'ar';

const MAGIC_LINK_TEXTS: Record<EmailLocale, { subject: string; title: string; intro: string; button: string; ignore: string; plain: string }> = {
  fr: {
    subject: 'Ton lien de connexion FanTravel',
    title: 'Connexion à FanTravel',
    intro: 'Touche le bouton ci-dessous pour te connecter. Le lien est valable 10 minutes et ne sert qu’une fois.',
    button: 'Me connecter',
    ignore: 'Si tu n’as rien demandé, ignore cet email : personne ne pourra se connecter sans ce lien.',
    plain: 'Pour te connecter à FanTravel, ouvre ce lien (valable 10 minutes) :',
  },
  en: {
    subject: 'Your FanTravel sign-in link',
    title: 'Sign in to FanTravel',
    intro: 'Tap the button below to sign in. The link is valid for 10 minutes and works only once.',
    button: 'Sign me in',
    ignore: 'If you didn’t ask for this, ignore this email: nobody can sign in without this link.',
    plain: 'To sign in to FanTravel, open this link (valid for 10 minutes):',
  },
  nl: {
    subject: 'Je inloglink voor FanTravel',
    title: 'Inloggen bij FanTravel',
    intro: 'Tik op de knop hieronder om in te loggen. De link is 10 minuten geldig en werkt maar één keer.',
    button: 'Inloggen',
    ignore: 'Heb je hier niet om gevraagd? Negeer deze e-mail: zonder deze link kan niemand inloggen.',
    plain: 'Open deze link om in te loggen bij FanTravel (10 minuten geldig):',
  },
  bg: {
    subject: 'Твоят линк за вход във FanTravel',
    title: 'Вход във FanTravel',
    intro: 'Натисни бутона по-долу, за да влезеш. Линкът е валиден 10 минути и работи само веднъж.',
    button: 'Вход',
    ignore: 'Ако не си искал този линк, игнорирай имейла: без него никой не може да влезе.',
    plain: 'Отвори този линк, за да влезеш във FanTravel (валиден 10 минути):',
  },
  ar: {
    subject: 'رابط الدخول إلى FanTravel',
    title: 'الدخول إلى FanTravel',
    intro: 'اضغط على الزر أدناه لتسجيل الدخول. الرابط صالح لمدة 10 دقائق ويعمل مرة واحدة فقط.',
    button: 'تسجيل الدخول',
    ignore: 'إذا لم تطلب هذا الرابط، تجاهل هذه الرسالة: لا يمكن لأحد الدخول بدونه.',
    plain: 'لتسجيل الدخول إلى FanTravel، افتح هذا الرابط (صالح لمدة 10 دقائق):',
  },
};

// La langue de l'app au moment de la demande, transmise dans l'adresse de retour (?lang=…).
export function linkLocale(url: string): EmailLocale {
  try {
    const callback = new URL(url).searchParams.get('callbackURL');
    const lang = callback ? new URL(callback, 'https://fantravel.app').searchParams.get('lang') : null;
    return lang === 'en' || lang === 'nl' || lang === 'bg' || lang === 'ar' ? lang : 'fr';
  } catch {
    return 'fr';
  }
}

export function magicLinkEmail(url: string, locale: EmailLocale = linkLocale(url)): Omit<EmailInput, 'to'> {
  const t = MAGIC_LINK_TEXTS[locale];
  return {
    subject: t.subject,
    text: `${t.plain}\n\n${url}\n\n${t.ignore}`,
    html: `<!doctype html>
<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">
  <body style="margin:0;padding:24px;background:#f4f6f4;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0b1d14">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;padding:24px">
      <h1 style="margin:0 0 12px;font-size:20px">${t.title}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5">${t.intro}</p>
      <p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#1a7f4b;color:#ffffff;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:24px">${t.button}</a></p>
      <p style="margin:0;font-size:13px;color:#5c6b61">${t.ignore}</p>
    </div>
  </body>
</html>`,
  };
}

// ---------- « Préviens-moi » : la fiche d'un déplacement a changé ----------

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const TRIP_TEXTS: Record<EmailLocale, { subject: (match: string) => string; intro: string; button: string; why: string }> = {
  fr: {
    subject: (m) => `Infos du déplacement : ${m}`,
    intro: 'La fiche de ton déplacement vient d’être mise à jour.',
    button: 'Voir la fiche',
    why: 'Tu reçois cet email car tu as touché « Préviens-moi » pour ce match. Pour arrêter : onglet Déplacement, « Ne plus me prévenir ».',
  },
  en: {
    subject: (m) => `Away trip info: ${m}`,
    intro: 'The guide for your away trip has just been updated.',
    button: 'See the guide',
    why: 'You are getting this email because you tapped “Notify me” for this match. To stop: Away trip tab, “Stop notifying me”.',
  },
  nl: {
    subject: (m) => `Info over de uitwedstrijd: ${m}`,
    intro: 'De info over je uitwedstrijd is zojuist bijgewerkt.',
    button: 'Bekijk de info',
    why: 'Je krijgt deze e-mail omdat je voor deze wedstrijd op “Houd me op de hoogte” hebt getikt. Stoppen: tabblad Uitwedstrijd, “Geen berichten meer”.',
  },
  bg: {
    subject: (m) => `Информация за гостуването: ${m}`,
    intro: 'Информацията за твоето гостуване току-що беше обновена.',
    button: 'Виж информацията',
    why: 'Получаваш този имейл, защото натисна „Извести ме“ за този мач. За да спреш: раздел „Гостуване“, „Не ме известявай повече“.',
  },
  ar: {
    subject: (m) => `معلومات التنقّل: ${m}`,
    intro: 'تم للتو تحديث معلومات تنقّلك.',
    button: 'عرض المعلومات',
    why: 'وصلتك هذه الرسالة لأنك ضغطت على «أعلمني» لهذه المباراة. للإيقاف: تبويب التنقّل ثم «إيقاف الإشعار».',
  },
};

export function tripEmail(match: string, url: string, locale: EmailLocale): Omit<EmailInput, 'to'> {
  const t = TRIP_TEXTS[locale];
  return {
    subject: t.subject(match),
    text: `${t.intro}\n${match}\n\n${url}\n\n${t.why}`,
    html: `<!doctype html>
<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">
  <body style="margin:0;padding:24px;background:#f4f6f4;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0b1d14">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;padding:24px">
      <h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(match)}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5">${t.intro}</p>
      <p style="margin:0 0 24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1a7f4b;color:#ffffff;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:24px">${t.button}</a></p>
      <p style="margin:0;font-size:13px;color:#5c6b61">${t.why}</p>
    </div>
  </body>
</html>`,
  };
}
