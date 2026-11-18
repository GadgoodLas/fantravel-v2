// Tâches lancées sans faire attendre la réponse HTTP (ex. envoi de notifications).
// Les erreurs sont journalisées, jamais renvoyées au client. Les tests peuvent attendre leur fin.
const running = new Set<Promise<unknown>>();

export function inBackground(label: string, task: () => Promise<unknown>): void {
  const p = task()
    .catch((err) => console.error(`${label} :`, err))
    .finally(() => running.delete(p));
  running.add(p);
}

export async function flushBackground(): Promise<void> {
  while (running.size) await Promise.all([...running]);
}
