import { ApiError, NetworkError } from '../api';

// Texte à montrer pour une erreur d'appel : le message du serveur, « pas de réseau », ou une erreur générique.
export function describeError(err: unknown, t: (key: 'common.offline' | 'common.error') => string): string {
  if (err instanceof NetworkError) return t('common.offline');
  if (err instanceof ApiError) return err.message;
  return t('common.error');
}
