// Loads the clue files made by build_bank.py. Clues are split into parts so a game only downloads
// the few it needs. `load` returns parsed JSON for a file name, so tests can read from disk instead.

const toEntry = ([id, name, airings, newest, aliases, since2001, since2015]) => ({
  id,
  name,
  airings,
  newest,
  aliases,
  since2001,
  since2015,
});
const toClue =
  titles =>
  ([id, row, date, clue, answer, title, note = '']) => ({
    id,
    row,
    date,
    clue,
    answer,
    from: titles[title],
    note,
  });
const toFinal = ([id, date, name, clue, answer]) => ({ id, date, name, clue, answer });

export async function openBank(load) {
  const [meta, rows] = await Promise.all([load('meta.json'), load('index.json')]);
  const index = rows.map(toEntry);
  const byId = new Map(index.map(entry => [entry.id, entry]));
  const parts = new Map();

  function part(n) {
    if (!parts.has(n)) {
      const loading = load(`s${n}.json`).then(
        groups => new Map(groups.map(([id, titles, clues]) => [id, clues.map(toClue(titles))])),
      );
      // Forget a failed download so the next attempt can try again.
      loading.catch(() => parts.delete(n));
      parts.set(n, loading);
    }
    return parts.get(n);
  }

  return {
    index,
    sample: !!meta.sample,
    finalParts: meta.finalParts,
    find: id => byId.get(id),
    clues: async id => (await part(parseInt(id, 16) % meta.parts)).get(id),
    finals: async n => (await load(`f${n}.json`)).map(toFinal),
  };
}
