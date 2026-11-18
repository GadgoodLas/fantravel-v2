// Fin de saison : le 31 juillet qui suit (les coupes continentales se terminent avant).
// Une vérification de modérateur est valable jusqu'à cette date, puis doit être renouvelée.
export function endOfSeason(now = new Date()): Date {
  const year = now.getUTCMonth() >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  return new Date(Date.UTC(year, 6, 31, 23, 59, 59));
}
