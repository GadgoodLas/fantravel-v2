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

export function magicLinkEmail(url: string): Omit<EmailInput, 'to'> {
  return {
    subject: 'Ton lien de connexion FanTravel',
    text: `Pour te connecter à FanTravel, ouvre ce lien (valable 10 minutes) :\n\n${url}\n\nSi tu n'as rien demandé, ignore cet email.`,
    html: `<!doctype html>
<html lang="fr">
  <body style="margin:0;padding:24px;background:#f4f6f4;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0b1d14">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;padding:24px">
      <h1 style="margin:0 0 12px;font-size:20px">Connexion à FanTravel</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5">Touche le bouton ci-dessous pour te connecter. Le lien est valable 10 minutes et ne sert qu'une fois.</p>
      <p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#1a7f4b;color:#ffffff;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:24px">Me connecter</a></p>
      <p style="margin:0;font-size:13px;color:#5c6b61">Si tu n'as rien demandé, ignore cet email : personne ne pourra se connecter sans ce lien.</p>
    </div>
  </body>
</html>`,
  };
}
