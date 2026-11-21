// Fil du club : liste des posts, bouton « Poster », réactions ⚽ et commentaires.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type FeedPost, type PostComment } from '../api';
import { describeError } from '../lib/errors';
import { useOnline } from '../lib/offline';
import { useI18n } from '../i18n';
import { prepareImage } from '../lib/image';
import { Avatar } from './Avatar';
import { ReportButton } from './ReportButton';

const POST_MAX = 500;
const COMMENT_MAX = 300;

interface Props {
  clubId: string;
  clubName: string;
  signedIn: boolean;
  // Change quand l'adhésion change (connexion, changement de club) : le fil se recharge.
  refreshKey: string;
  onRequestLogin: () => void;
}

export function Feed({ clubId, clubName, signedIn, refreshKey, onRequestLogin }: Props) {
  const { t } = useI18n();
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [isMember, setIsMember] = useState(false);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);

  const load = useCallback(() => {
    setError(false);
    api
      .feed(clubId)
      .then((page) => {
        setPosts(page.posts);
        setNextBefore(page.nextBefore);
        setIsMember(page.viewer.isMember);
      })
      .catch(() => setError(true));
  }, [clubId]);

  useEffect(() => {
    setPosts(null);
    load();
  }, [load, refreshKey]);

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    try {
      const page = await api.feed(clubId, nextBefore);
      setPosts((current) => [...(current ?? []), ...page.posts]);
      setNextBefore(page.nextBefore);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  function updatePost(id: string, change: Partial<FeedPost>) {
    setPosts((current) => current?.map((p) => (p.id === id ? { ...p, ...change } : p)) ?? null);
  }

  function onNewPost() {
    if (!signedIn) return onRequestLogin();
    setComposerOpen(true);
  }

  return (
    <section aria-labelledby="feed-title" className="flex flex-col gap-3">
      <h2 id="feed-title" className="text-sm font-semibold tracking-wide text-muted uppercase">
        {t('feed.title')}
      </h2>

      {!signedIn && (
        <button
          type="button"
          onClick={onRequestLogin}
          className="rounded-2xl border border-line p-4 text-start text-sm text-muted active:bg-night-2"
        >
          {t('feed.signinToPost')}
        </button>
      )}
      {signedIn && posts && !isMember && (
        <p className="rounded-2xl border border-line p-4 text-sm text-muted">{t('feed.notMember', { club: clubName })}</p>
      )}

      {error && (
        <div className="rounded-2xl bg-night-2 p-4 text-center">
          <p className="text-sm text-danger">{t('feed.error')}</p>
          <button type="button" onClick={load} className="mt-2 h-10 px-4 text-sky">
            {t('feed.retry')}
          </button>
        </div>
      )}

      {posts === null && !error && <PostSkeleton />}
      {posts?.length === 0 && <p className="py-8 text-center text-muted">{t('feed.empty')}</p>}

      {posts?.map((p) => (
        <PostCard
          key={p.id}
          post={p}
          canInteract={isMember}
          signedIn={signedIn}
          onRequestLogin={onRequestLogin}
          onChange={(change) => updatePost(p.id, change)}
          onDeleted={() => setPosts((current) => current?.filter((x) => x.id !== p.id) ?? null)}
        />
      ))}

      {nextBefore && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="h-12 rounded-full border border-line text-sm font-medium disabled:opacity-60"
        >
          {t('feed.loadMore')}
        </button>
      )}

      {(isMember || !signedIn) && (
        <button
          type="button"
          onClick={onNewPost}
          className="fixed end-[max(16px,calc(50vw-224px+16px))] bottom-[calc(env(safe-area-inset-bottom)+80px)] z-10 flex h-14 items-center gap-2 rounded-full bg-brand px-5 text-base font-semibold shadow-lg shadow-black/40 active:bg-brand-strong"
        >
          <span aria-hidden="true" className="text-xl leading-none">
            +
          </span>
          {t('feed.new')}
        </button>
      )}

      {composerOpen && (
        <Composer
          clubId={clubId}
          clubName={clubName}
          onClose={() => setComposerOpen(false)}
          onPosted={(created) => {
            setPosts((current) => [created, ...(current ?? [])]);
            setComposerOpen(false);
          }}
        />
      )}
    </section>
  );
}

// ---------- Un post ----------

interface PostCardProps {
  post: FeedPost;
  canInteract: boolean;
  signedIn: boolean;
  onRequestLogin: () => void;
  onChange: (change: Partial<FeedPost>) => void;
  onDeleted: () => void;
}

function PostCard({ post, canInteract, signedIn, onRequestLogin, onChange, onDeleted }: PostCardProps) {
  const { t, relativeTime } = useI18n();
  const [commentsOpen, setCommentsOpen] = useState(false);

  async function toggleReaction() {
    if (!signedIn) return onRequestLogin();
    if (!canInteract) return;
    const on = !post.reactedByMe;
    // Affichage immédiat, annulé si le serveur refuse.
    onChange({ reactedByMe: on, reactionCount: post.reactionCount + (on ? 1 : -1) });
    try {
      await api.setReaction(post.id, on);
    } catch {
      onChange({ reactedByMe: !on, reactionCount: post.reactionCount });
    }
  }

  async function remove() {
    if (!window.confirm(t('feed.deleteConfirm'))) return;
    try {
      await api.deletePost(post.id);
      onDeleted();
    } catch (err) {
      window.alert(describeError(err, t));
    }
  }

  const commentsLabel =
    post.commentCount === 0
      ? t('feed.comments.zero')
      : post.commentCount === 1
        ? t('feed.comments.one')
        : t('feed.comments.many', { n: post.commentCount });

  return (
    <article className="rounded-2xl bg-night-2 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <Avatar name={post.author.name} image={post.author.image} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{post.author.name || '—'}</p>
          <time dateTime={post.createdAt} className="text-xs text-muted">
            {relativeTime(post.createdAt)}
          </time>
        </div>
        {post.canDelete ? (
          <button type="button" onClick={remove} className="h-9 px-2 text-xs text-muted active:text-danger">
            {t('feed.delete')}
          </button>
        ) : (
          canInteract && <ReportButton type="post" id={post.id} className="h-9 px-2" />
        )}
      </header>

      {post.body && <p dir="auto" className="mt-3 text-base break-words whitespace-pre-wrap">{post.body}</p>}
      {post.imageUrl && (
        <img
          src={post.imageUrl}
          alt={t('feed.photo.alt', { name: post.author.name || '—' })}
          loading="lazy"
          decoding="async"
          className="mt-3 max-h-[70vh] w-full rounded-xl bg-night-3 object-cover"
        />
      )}

      <footer className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleReaction}
          aria-pressed={post.reactedByMe}
          aria-label={t('feed.react')}
          className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium ${
            post.reactedByMe ? 'bg-brand/25 text-white' : 'bg-night-3 text-muted'
          }`}
        >
          <span aria-hidden="true">⚽</span>
          <span className="tabular-nums">{post.reactionCount}</span>
        </button>
        <button
          type="button"
          onClick={() => setCommentsOpen((v) => !v)}
          aria-expanded={commentsOpen}
          className="h-10 rounded-full bg-night-3 px-3 text-sm text-muted"
        >
          {commentsLabel}
        </button>
      </footer>

      {commentsOpen && (
        <Comments
          postId={post.id}
          canInteract={canInteract}
          signedIn={signedIn}
          onRequestLogin={onRequestLogin}
          onCountChange={(delta) => onChange({ commentCount: post.commentCount + delta })}
        />
      )}
    </article>
  );
}

// ---------- Commentaires ----------

interface CommentsProps {
  postId: string;
  canInteract: boolean;
  signedIn: boolean;
  onRequestLogin: () => void;
  onCountChange: (delta: number) => void;
}

function Comments({ postId, canInteract, signedIn, onRequestLogin, onCountChange }: CommentsProps) {
  const { t, relativeTime } = useI18n();
  const [comments, setComments] = useState<PostComment[] | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .comments(postId)
      .then(setComments)
      .catch(() => setComments([]));
  }, [postId]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      const created = await api.addComment(postId, body);
      setComments((current) => [...(current ?? []), created]);
      setText('');
      onCountChange(1);
    } catch (err) {
      setError(describeError(err, t));
    } finally {
      setSending(false);
    }
  }

  async function remove(commentId: string) {
    if (!window.confirm(t('comment.deleteConfirm'))) return;
    try {
      await api.deleteComment(postId, commentId);
      setComments((current) => current?.filter((c) => c.id !== commentId) ?? null);
      onCountChange(-1);
    } catch (err) {
      window.alert(describeError(err, t));
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
      {comments === null && <div className="h-10 animate-pulse rounded-xl bg-night-3" aria-hidden="true" />}
      {comments?.map((c) => (
        <div key={c.id} className="flex gap-2">
          <Avatar name={c.author.name} image={c.author.image} size={28} />
          <div className="min-w-0 flex-1 rounded-xl bg-night-3 px-3 py-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="truncate text-xs font-semibold">{c.author.name || '—'}</span>
              <time dateTime={c.createdAt} className="shrink-0 text-xs text-muted">
                {relativeTime(c.createdAt)}
              </time>
              {c.canDelete ? (
                <button type="button" onClick={() => remove(c.id)} className="ms-auto text-xs text-muted active:text-danger">
                  {t('feed.delete')}
                </button>
              ) : (
                canInteract && <ReportButton type="comment" id={c.id} className="ms-auto" />
              )}
            </div>
            <p dir="auto" className="mt-0.5 text-sm break-words whitespace-pre-wrap">{c.body}</p>
          </div>
        </div>
      ))}

      {!signedIn ? (
        <button type="button" onClick={onRequestLogin} className="text-start text-sm text-sky">
          {t('feed.signinToPost')}
        </button>
      ) : (
        canInteract && (
          <form onSubmit={send} className="flex items-end gap-2">
            <label htmlFor={`comment-${postId}`} className="sr-only">
              {t('comment.placeholder')}
            </label>
            <textarea
              id={`comment-${postId}`}
              rows={1}
              maxLength={COMMENT_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('comment.placeholder')}
              className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-line bg-night px-3 py-2.5 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="h-11 rounded-full bg-brand px-4 text-sm font-semibold disabled:opacity-50"
            >
              {t('comment.send')}
            </button>
          </form>
        )
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}

// ---------- Rédaction d'un post ----------

interface ComposerProps {
  clubId: string;
  clubName: string;
  onClose: () => void;
  onPosted: (post: FeedPost) => void;
}

function Composer({ clubId, clubName, onClose, onPosted }: ComposerProps) {
  const { t } = useI18n();
  const online = useOnline();
  // Brouillon gardé sur l'appareil : fermer ou perdre le réseau ne fait pas perdre le texte.
  const draftKey = `ft.draft.${clubId}`;
  const [text, setText] = useState(() => {
    try {
      return window.localStorage.getItem(draftKey) ?? '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      if (text) window.localStorage.setItem(draftKey, text);
      else window.localStorage.removeItem(draftKey);
    } catch {
      // stockage indisponible : le brouillon reste en mémoire
    }
  }, [text, draftKey]);
  const [photosEnabled, setPhotosEnabled] = useState(false);
  const [image, setImage] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    area.current?.focus();
    api
      .config()
      .then((c) => setPhotosEnabled(c.uploads.images))
      .catch(() => setPhotosEnabled(false));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Libère l'aperçu quand il change ou à la fermeture.
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPreparing(true);
    try {
      const prepared = await prepareImage(file);
      setImage(prepared);
      setPreview(URL.createObjectURL(prepared));
    } catch {
      setError(t('feed.photo.error'));
    } finally {
      setPreparing(false);
    }
  }

  function removePhoto() {
    setImage(null);
    setPreview(null);
  }

  const canPublish = online && !sending && !preparing && (text.trim().length > 0 || image !== null);

  async function publish(e: FormEvent) {
    e.preventDefault();
    if (!canPublish) return;
    setSending(true);
    setError(null);
    try {
      const uploaded = image ? await api.uploadPostImage(clubId, image) : null;
      const created = await api.createPost(clubId, text.trim(), uploaded?.path);
      try {
        window.localStorage.removeItem(draftKey);
      } catch {
        // ignoré
      }
      onPosted(created);
    } catch (err) {
      setError(describeError(err, t));
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/60" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t('feed.composer.title')}
        onSubmit={publish}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[95dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-night px-5 pt-3 pb-[max(env(safe-area-inset-bottom),20px)]"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{t('feed.composer.title')}</h2>
          <button type="button" onClick={onClose} className="h-10 px-2 text-sky">
            {t('common.close')}
          </button>
        </div>
        <textarea
          ref={area}
          rows={preview ? 3 : 5}
          maxLength={POST_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('feed.composer.placeholder', { club: clubName })}
          className="w-full resize-none rounded-xl border border-line bg-night-2 p-4 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
        />
        <div className="mt-1 flex justify-end text-xs text-muted tabular-nums">
          {text.length}/{POST_MAX}
        </div>

        {preview && (
          <div className="relative mt-2">
            <img src={preview} alt="" className="max-h-64 w-full rounded-xl object-cover" />
            <button
              type="button"
              onClick={removePhoto}
              aria-label={t('feed.photo.remove')}
              className="absolute top-2 end-2 grid size-9 place-items-center rounded-full bg-black/70 text-white"
            >
              ✕
            </button>
          </div>
        )}

        {photosEnabled && !preview && (
          <label className="mt-2 flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full border border-line text-sm font-medium active:bg-night-2">
            <span aria-hidden="true">📷</span>
            {preparing ? t('feed.photo.preparing') : t('feed.photo.add')}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={preparing}
              onChange={(e) => {
                void pickPhoto(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        )}

        {!online && <p className="mt-2 rounded-xl bg-night-2 p-3 text-sm text-muted">{t('feed.composer.offline')}</p>}
        {error && online && <p className="mt-2 text-sm text-danger">{error}</p>}
        <button
          type="submit"
          disabled={!canPublish}
          className="mt-3 h-13 w-full rounded-full bg-brand text-base font-semibold active:bg-brand-strong disabled:opacity-50"
        >
          {sending ? t('feed.composer.publishing') : t('feed.composer.publish')}
        </button>
      </form>
    </div>
  );
}

function PostSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      {[0, 1].map((i) => (
        <div key={i} className="h-32 animate-pulse rounded-2xl bg-night-2" />
      ))}
    </div>
  );
}
