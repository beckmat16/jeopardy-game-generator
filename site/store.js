// Where games are saved. Both stores have the same four methods:
//   list()               every saved game, read fresh, as [id, game] pairs
//   watch(next, failed)  calls next(pairs, confirmed) now and after every change, in any window
//   save(id, game), remove(id)

const KEY = 'jeopardy-generator.games';

// In this browser. The storage event keeps a second window, such as the host's answer key, in step.
function browserStore() {
  const read = () => JSON.parse(localStorage.getItem(KEY) || '{}');
  const listeners = new Set();
  const notify = () => listeners.forEach(next => next(Object.entries(read()), true));
  const write = games => {
    localStorage.setItem(KEY, JSON.stringify(games));
    notify();
  };
  addEventListener('storage', e => e.key === KEY && notify());
  return {
    shared: false,
    list: async () => Object.entries(read()),
    watch(next) {
      listeners.add(next);
      next(Object.entries(read()), true);
    },
    save: async (id, game) => write({ ...read(), [id]: game }),
    remove: async id => {
      const { [id]: gone, ...rest } = read();
      write(rest);
    },
  };
}

// The database claude.ai gives a hosted page, which follows the player across devices.
function claudeStore(db) {
  const games = db.collection('games').limit(1000);
  const pairs = snap => snap.docs.map(doc => [doc.id, doc.data()]);
  return {
    shared: true,
    async list() {
      const snap = await games.get();
      if (snap.metadata.fromCache) {
        throw new Error("Your saved games can't be checked right now, so a clue might repeat. Try again in a moment.");
      }
      return pairs(snap);
    },
    watch: (next, failed) => games.onSnapshot(snap => next(pairs(snap), !snap.metadata.fromCache), failed),
    save: (id, game) => db.doc(`games/${id}`).set(game),
    remove: id => db.doc(`games/${id}`).delete(),
  };
}

export async function openStore() {
  if (!self.claude?.use) return browserStore();
  const db = await self.claude.use('db');
  if (!db) throw new Error("Saved games aren't available here. Open this page on claude.ai while signed in.");
  return claudeStore(db);
}
