// Écran provisoire (étapes 1 et 2) : recherche de club, prochain match, connexion.
// Il sera remplacé à l'étape 3 par l'onboarding et les 3 onglets.
// La lecture reste libre ; la connexion ne sera exigée que pour agir (poster, écrire…).
import { useEffect, useState } from 'react';
import { api, type ClubSummary, type NextMatch } from './api';
import { authClient, signInWithGoogle } from './authClient';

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
  const [busy, setBusy] = useState(false);

  if (isPending) return null;

  if (!data) {
    return (
      <button
        className="google-button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          signInWithGoogle().finally(() => setBusy(false));
        }}
      >
        Se connecter avec Google
      </button>
    );
  }

  const { user } = data;
  return (
    <div className="user-chip">
      {user.image && <img src={user.image} alt="" referrerPolicy="no-referrer" />}
      <span>{user.name}</span>
      <button className="link" onClick={() => authClient.signOut()}>
        Déconnexion
      </button>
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
