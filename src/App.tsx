// Écran provisoire (étapes 1 et 2) : recherche de club, prochain match, connexion.
// Il sera remplacé à l'étape 3 par l'onboarding et les 3 onglets.
// La lecture reste libre ; la connexion ne sera exigée que pour agir (poster, écrire…).
import { useEffect, useState, type FormEvent } from 'react';
import { api, type AppConfig, type ClubSummary, type NextMatch } from './api';
import { authClient, sendMagicLink, signInWithGoogle } from './authClient';

export function App() {
  const [query, setQuery] = useState('');
  const [clubs, setClubs] = useState<ClubSummary[]>([]);
  const [selected, setSelected] = useState<ClubSummary | null>(null);
  const [nextMatch, setNextMatch] = useState<NextMatch | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      api
        .searchClubs(query)
        .then((rows) => {
          setClubs(rows);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!selected) return;
    setNextMatch(null);
    setError(null);
    api
      .nextMatch(selected.id)
      .then(setNextMatch)
      .catch((e: Error) => setError(e.message));
  }, [selected]);

  return (
    <main className="app">
      <header className="top-bar">
        <h1>FanTravel</h1>
        <AuthBar />
      </header>

      {selected ? (
        <section>
          <button className="link" onClick={() => setSelected(null)}>
            ← Changer de club
          </button>
          <div className="club-header">
            {selected.logoUrl && <img src={selected.logoUrl} alt="" />}
            <h2>{selected.name}</h2>
          </div>
          {nextMatch ? <MatchCard match={nextMatch} /> : !error && <p>Chargement du prochain match…</p>}
        </section>
      ) : (
        <section>
          <label htmlFor="search">Choisis ton club</label>
          <input
            id="search"
            type="search"
            placeholder="Rechercher un club…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <ul className="club-list">
            {clubs.map((c) => (
              <li key={c.id}>
                <button onClick={() => setSelected(c)}>
                  {c.logoUrl && <img src={c.logoUrl} alt="" />}
                  <span>{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {clubs.length === 0 && !error && <p className="muted">Aucun club. As-tu lancé l'import ?</p>}
        </section>
      )}

      {error && <p className="error">{error}</p>}
    </main>
  );
}

function AuthBar() {
  const { data, isPending } = authClient.useSession();
  const [open, setOpen] = useState(false);

  if (isPending) return null;

  if (!data) {
    return (
      <>
        <button className="google-button" onClick={() => setOpen((v) => !v)}>
          Se connecter
        </button>
        {open && <LoginPanel onClose={() => setOpen(false)} />}
      </>
    );
  }

  const { user } = data;
  return (
    <div className="user-chip">
      {user.image && <img src={user.image} alt="" referrerPolicy="no-referrer" />}
      <span>{user.name || user.email}</span>
      <button className="link" onClick={() => authClient.signOut()}>
        Déconnexion
      </button>
    </div>
  );
}

function LoginPanel({ onClose }: { onClose: () => void }) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    api.config().then(setConfig).catch(() => setConfig({ auth: { google: true, magicLink: false } }));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState('sending');
    setMessage(null);
    const { error } = await sendMagicLink(email.trim());
    if (error) {
      setState('error');
      setMessage("L'email n'a pas pu partir. Vérifie l'adresse et réessaie.");
    } else {
      setState('sent');
    }
  }

  return (
    <div className="login-panel" role="dialog" aria-label="Connexion">
      <button className="link close" onClick={onClose} aria-label="Fermer">
        ✕
      </button>
      <p className="muted">Lire est libre. Un compte sert à poster, réagir et écrire dans le salon du match.</p>

      <button className="google-button wide" onClick={() => signInWithGoogle()}>
        Continuer avec Google
      </button>

      {config?.auth.magicLink && (
        <>
          <p className="separator">ou</p>
          {state === 'sent' ? (
            <p>
              Lien envoyé à <strong>{email}</strong>. Ouvre-le sur cet appareil dans les 10 minutes.
            </p>
          ) : (
            <form onSubmit={onSubmit}>
              <label htmlFor="email">Recevoir un lien par email</label>
              <input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                placeholder="ton@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button className="primary-button wide" type="submit" disabled={state === 'sending'}>
                {state === 'sending' ? 'Envoi…' : 'Envoyer le lien'}
              </button>
            </form>
          )}
          {message && <p className="error">{message}</p>}
        </>
      )}
    </div>
  );
}

function MatchCard({ match }: { match: NextMatch }) {
  const kickoff = new Date(match.kickoffAt).toLocaleString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
  const score = match.homeScore !== null ? `${match.homeScore} – ${match.awayScore}` : 'vs';

  return (
    <article className="match-card">
      <p className="muted">
        {match.competition.name}
        {match.round ? ` · ${match.round}` : ''}
      </p>
      <div className="teams">
        <span>{match.home.name}</span>
        <strong>{score}</strong>
        <span>{match.away.name}</span>
      </div>
      <p>{kickoff}</p>
      {match.stadium && (
        <p className="muted">
          {match.stadium.name}
          {match.stadium.city ? `, ${match.stadium.city}` : ''}
        </p>
      )}
    </article>
  );
}
