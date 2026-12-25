// The rules, checked over many random games. Uses the full clue bank when it has been built.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openBank } from '../site/bank.js';
import * as engine from '../site/engine.js';

const folder = name => new URL(`../site/${name}/`, import.meta.url);
const loadFrom = name => async file => JSON.parse(await readFile(new URL(file, folder(name)), 'utf8'));
const full = existsSync(new URL('meta.json', folder('bank')));
const sample = await openBank(loadFrom('sample'));
const bank = full ? await openBank(loadFrom('bank')) : sample;

const RANDOM = { first: Array(6).fill(null), second: Array(3).fill(null) };
const cluesOf = game => [...game.cats.flatMap(c => c.clues), game.final];

async function makeGames(source, count, era) {
  const games = [];
  for (let i = 0; i < count; i++) {
    games.push(await engine.buildGame({ bank: source, games, title: `Game ${i}`, era, ...RANDOM }));
  }
  return games;
}

for (const era of Object.keys(engine.ERAS)) {
  test(`every rule holds across a run of games (${engine.ERAS[era].label})`, async () => {
    const seen = new Set();
    for (const game of await makeGames(bank, full ? 40 : 2, era)) {
      assert.deepEqual(game.cats.map(engine.roundOf), [1, 1, 1, 1, 1, 1, 2, 2, 2]);
      assert.equal(new Set(game.cats.map(c => c.gid)).size, 9, 'no category twice in a game');
      for (const category of game.cats) {
        assert.deepEqual(
          category.clues.map(c => c.row),
          [1, 1, 1, 2, 3],
        );
        assert.equal(new Set(category.clues.slice(0, 3).map(c => c.date)).size, 3, 'three different airings');
        assert.equal(new Set(category.clues.map(c => c.answer.toLowerCase())).size, 5, 'no answer twice');
        assert.ok(bank.find(category.gid).airings >= 3);
      }
      for (const clue of cluesOf(game)) {
        assert.ok(!seen.has(clue.id), `clue repeated: ${clue.clue}`);
        seen.add(clue.id);
        assert.ok(clue.date >= engine.ERAS[era].since);
      }
      assert.equal(new Set(game.daily.map(key => key[0])).size, 2, 'Daily Doubles in two columns');
      assert.ok(
        game.daily.every(key => /^[678]-[1-4]$/.test(key)),
        'on the second board, never the top row',
      );
    }
  });
}

test('chosen categories are used, and only once', async () => {
  const [a, b] = sample.index;
  const first = [a.id, ...Array(5).fill(null)];
  const game = await engine.buildGame({ bank: sample, games: [], title: '', first, second: [null, b.id, null] });
  assert.equal(game.cats[0].gid, a.id);
  assert.equal(game.cats[7].gid, b.id);
  assert.equal(game.cats.filter(c => c.gid === b.id).length, 1);
});

test('running out of clues is explained, and wiping a game frees its clues', async () => {
  const games = [];
  await assert.rejects(async () => {
    for (let i = 0; i < 5; i++) {
      games.push(await engine.buildGame({ bank: sample, games, title: '', ...RANDOM }));
    }
  }, /not enough unused categories/);
  assert.ok(games.length >= 1);
  await engine.buildGame({ bank: sample, games: games.slice(1), title: '', ...RANDOM });
});

test('swapping a clue keeps its row and avoids used clues', async () => {
  const [game] = await makeGames(sample, 1);
  const [category] = game.cats;
  const used = engine.usedClues([game]);
  const next = engine.replaceClue(category, 0, await sample.clues(category.gid), used, '');
  assert.equal(next.row, 1);
  assert.ok(!used.has(next.id));
});

test('scores follow marks, doubled values and wagers', () => {
  const game = {
    cats: [{}, { round: 2 }],
    teams: [
      { id: 't1', name: 'A' },
      { id: 't2', name: 'B' },
    ],
    marks: { '0-4': { t1: 1, t2: -1 }, '1-0': { t2: 1 }, '1-3': { t1: -1 }, f: { t1: 1 } },
    wagers: { '1-3': { t1: 300 }, f: { t1: 200 } },
    done: {},
  };
  assert.equal(engine.scoreOf(game, 't1'), 500 - 300 + 200);
  assert.equal(engine.scoreOf(game, 't2'), -500 + 200);
  assert.equal(engine.maxWager(game, 'f', 't1'), 200, 'a final stops at the score before it');
  assert.equal(engine.maxWager(game, 'f', 't2'), 0, 'a team in the red sits out');
  assert.equal(engine.maxWager(game, '1-3', 't2'), 1000, 'a Daily Double allows the top clue');
  assert.deepEqual(engine.leaders(game), { best: 400, names: ['A'] });
});
