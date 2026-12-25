// Picks clues and keeps score. No DOM and no network, so the page and the tests share the same rules.
//
// A category must have aired on three or more dates. Within it, clues come from these board rows:
//   100, 200, 300  top row, from three different airings
//   400            second row
//   500            third row
// Double Jeopardy uses the same rows for twice the money. No clue is ever reused.
//
// A game's clue keys are "column-row", for example "2-4". Final Jeopardy is "f".

export const VALUES = [100, 200, 300, 400, 500];
export const ROW_FOR = [1, 1, 1, 2, 3];
export const FINAL = 'f';

// since: earliest air date. count: which index field holds the number of top-row airings in that range.
export const ERAS = {
  all: { label: 'Any year', since: '1984-01-01', count: 'airings' },
  2001: { label: '2001 onward', since: '2001-11-26', count: 'since2001' },
  2015: { label: '2015 onward', since: '2015-01-01', count: 'since2015' },
};
export const DEFAULT_ERA = '2001';
export const isPlayable = (entry, era) => entry[ERAS[era].count] >= 3;

/* ---------- Scoring ---------- */

export const roundOf = category => category.round || 1;

export function valueOf(game, key) {
  const [column, row] = key.split('-').map(Number);
  return VALUES[row] * roundOf(game.cats[column]);
}

// What a right or wrong answer is worth: the wager if there is one, otherwise the clue's value.
export const stake = (game, key, team) => game.wagers?.[key]?.[team] ?? (key === FINAL ? 0 : valueOf(game, key));

// Scores are always worked out from the marks, so correcting a mark can never leave a stale total.
export function scoreOf(game, team, exceptKey) {
  let score = 0;
  for (const [key, marks] of Object.entries(game.marks)) {
    if (key !== exceptKey) score += (marks[team] || 0) * stake(game, key, team);
  }
  return score;
}

// Classic limits: a final wager stops at the team's score. A Daily Double can also go up to the
// biggest clue on the board, so a team that is behind still has something to play for.
export function maxWager(game, key, team) {
  if (key === FINAL) return Math.max(0, scoreOf(game, team, key));
  const topClue = VALUES.at(-1) * roundOf(game.cats[Number(key.split('-')[0])]);
  return Math.max(topClue, scoreOf(game, team, key));
}
export const minWager = key => (key === FINAL ? 0 : 5);

export const clueCount = game => game.cats.length * VALUES.length + (game.final ? 1 : 0);
export const isOver = game => !!game.done[FINAL] || Object.keys(game.done).length >= clueCount(game);

export function leaders(game) {
  const best = Math.max(...game.teams.map(t => scoreOf(game, t.id)));
  return { best, names: game.teams.filter(t => scoreOf(game, t.id) === best).map(t => t.name) };
}

/* ---------- Picking clues ---------- */

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const normalAnswer = s =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/^(the|a|an) /, '')
    .replace(/[^a-z0-9]/g, '');

const FILLER = new Set(['the', 'and', 'for', 'its', 'all']);
const titleWords = title =>
  title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(w => w.length > 2 && !FILLER.has(w))
    .map(w => w.replace(/s$/, ''));

// Every clue a saved game has shown or set aside.
export function usedClues(games) {
  const used = new Set();
  for (const game of games) {
    for (const category of game.cats) for (const clue of category.clues) used.add(clue.id);
    for (const id of game.skipped || []) used.add(id);
    if (game.final) used.add(game.final.id);
  }
  return used;
}

// One unused clue from a row. It never repeats an answer already in the category.
function pickClue(pool, row, chosen, used, since) {
  const options = shuffle(
    pool.filter(
      c =>
        c.row === row &&
        c.date >= since &&
        !used.has(c.id) &&
        !chosen.some(x => x.id === c.id || normalAnswer(x.answer) === normalAnswer(c.answer)),
    ),
  );
  const airings = new Set(chosen.map(c => c.date));
  const fresh = options.find(c => !airings.has(c.date));
  if (row !== 1) return fresh || options[0] || null;
  // Top-row clues must each come from a different airing. The other rows only prefer it.
  const topAirings = new Set(chosen.filter(c => c.row === 1).map(c => c.date));
  return fresh || options.find(c => !topAirings.has(c.date)) || null;
}

export function buildCategory(entry, pool, used, since) {
  // An early pick can use up an answer that a later row needs, so small categories get several tries.
  for (let attempt = 0; attempt < 25; attempt++) {
    const clues = [];
    for (const row of ROW_FOR) {
      const clue = pickClue(pool, row, clues, used, since);
      if (!clue) break;
      clues.push(clue);
    }
    if (clues.length === ROW_FOR.length) return { gid: entry.id, name: entry.name, clues };
  }
  return null;
}

export function replaceClue(category, position, pool, used, since) {
  const others = category.clues.filter((_, i) => i !== position);
  return pickClue(pool, ROW_FOR[position], others, used, since);
}

// slots: one entry per column, holding a category id or null for a random one.
// avoid: categories already on the board. Their clues and title words are left alone.
export async function buildCategories({ bank, games, slots, era = DEFAULT_ERA, avoid = [] }) {
  const { since, label, count } = ERAS[era];
  const used = usedClues([...games, { cats: avoid }]);
  const columns = slots.map(() => null);

  for (const [i, id] of slots.entries()) {
    if (!id) continue;
    const entry = bank.find(id);
    columns[i] = entry && buildCategory(entry, await bank.clues(id), used, since);
    if (!columns[i]) {
      const name = entry ? entry.name : 'That category';
      throw new Error(`${name} doesn't have enough unused clues left for ${label.toLowerCase()}. Pick another one.`);
    }
  }

  const onBoard = new Set([...avoid.map(c => c.gid), ...slots.filter(Boolean)]);
  const newest = [...games].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
  const recent = new Set(newest.flatMap(g => g.cats.map(c => c.gid)));
  const taken = new Set([...avoid, ...columns.filter(Boolean)].flatMap(c => titleWords(c.name)));

  // A weighted shuffle: frequent categories come up more, rare ones still appear, and categories
  // from the last few games go to the back.
  const queue = bank.index
    .filter(entry => isPlayable(entry, era) && !onBoard.has(entry.id))
    .map(entry => ({
      entry,
      recent: recent.has(entry.id),
      weight: Math.random() ** (1 / Math.sqrt(Math.min(entry[count], 36))),
    }))
    .sort((a, b) => a.recent - b.recent || b.weight - a.weight);

  for (let i = 0; i < columns.length; i++) {
    while (!columns[i]) {
      const next = queue.findIndex(({ entry }) => !titleWords(entry.name).some(w => taken.has(w)));
      if (next < 0) {
        throw new Error('There are not enough unused categories left. Wipe an old game or try a wider range of years.');
      }
      const [{ entry }] = queue.splice(next, 1);
      columns[i] = buildCategory(entry, await bank.clues(entry.id), used, since);
      if (columns[i]) titleWords(entry.name).forEach(w => taken.add(w));
    }
  }
  return columns;
}

export async function buildFinal({ bank, games, era = DEFAULT_ERA, cats = [] }) {
  const used = usedClues([...games, { cats }]);
  const names = new Set(cats.map(c => c.name));
  for (const part of shuffle([...Array(bank.finalParts).keys()])) {
    const options = (await bank.finals(part)).filter(
      f => f.date >= ERAS[era].since && !used.has(f.id) && !names.has(f.name),
    );
    if (options.length) return shuffle(options)[0];
  }
  throw new Error('There are no unused Final Jeopardy clues left. Wipe an old game or try a wider range of years.');
}

// Two Daily Doubles in different columns, more often on the bigger clues and never on the smallest.
function placeDailyDoubles(cats) {
  const columns = [...cats.keys()].filter(i => roundOf(cats[i]) === 2);
  return shuffle(columns)
    .slice(0, 2)
    .map(column => {
      const r = Math.random();
      const row = r < 0.12 ? 1 : r < 0.4 ? 2 : r < 0.75 ? 3 : 4;
      return `${column}-${row}`;
    });
}

// The second board and the final, for a new game or for one that only had a first round.
export async function buildLaterRounds({ bank, games, cats, slots = [null, null, null], era }) {
  const second = await buildCategories({ bank, games, slots, era, avoid: cats });
  const all = [...cats, ...second.map(c => ({ ...c, round: 2 }))];
  return { cats: all, daily: placeDailyDoubles(all), final: await buildFinal({ bank, games, era, cats: all }) };
}

export async function buildGame({ bank, games, title, era = DEFAULT_ERA, first, second }) {
  // Categories chosen for the second board are held back from the first.
  const held = (second || []).filter(Boolean).map(id => ({ gid: id, name: bank.find(id).name, clues: [] }));
  const cats = await buildCategories({ bank, games, slots: first, era, avoid: held });
  const later = second ? await buildLaterRounds({ bank, games, cats, slots: second, era }) : {};
  return {
    title,
    era,
    createdAt: Date.now(),
    status: 'ready',
    cats,
    skipped: [],
    teams: [
      { id: 't1', name: 'Team 1' },
      { id: 't2', name: 'Team 2' },
    ],
    marks: {},
    done: {},
    ...later,
  };
}
