// Plays the real page in a browser, using the sample clues.
import assert from 'node:assert/strict';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import { chromium } from 'playwright';
import { serve } from '../serve.mjs';

let server, browser, context, page, home, errors;

before(async () => {
  server = await serve(0, { ignoreBuiltBank: true });
  home = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
});
after(async () => {
  await browser?.close();
  server?.close();
});
beforeEach(async () => {
  errors = [];
  context = await browser.newContext({ viewport: { width: 1100, height: 850 } });
  context.setDefaultTimeout(5000);
  page = await newPage();
  await page.goto(home);
  await page.waitForSelector('#make:enabled');
});
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
});

async function newPage() {
  const opened = await context.newPage();
  opened.on('pageerror', error => errors.push(error.message));
  return opened;
}
const act = (action, arg) => `[data-do="${action}"]${arg === undefined ? '' : `[data-arg="${arg}"]`}`;
const click = (action, arg) => page.click(act(action, arg));
const saved = () => page.evaluate(() => Object.values(JSON.parse(localStorage['jeopardy-generator.games'] || '{}')));
const scores = () => page.$$eval('.team strong', list => list.map(el => el.textContent));
const text = selector => page.textContent(selector);
const visibleText = target => target.evaluate(() => document.body.innerText);

async function makeGame(rounds = 'full') {
  await page.selectOption('#rounds', rounds);
  await click('make-game');
  await page.waitForSelector(act('play'));
  return (await saved()).at(-1);
}
async function playClue(key, marks) {
  await click('open-clue', key);
  await click('show-answer');
  for (const [action, team] of marks) await click(action, team);
  await click('close-clue');
}

test('a chosen category is used, and swaps bring in new clues', async () => {
  await click('pick-slot', 0);
  await page.fill('#find', 'planets');
  await click('choose-category');
  const before = await makeGame();
  assert.equal(before.cats[0].name, 'PLANETS');

  await click('toggle-answers');
  await click('swap-clue', '0-0');
  await page.waitForSelector(`${act('swap-clue', '0-0')}:enabled`);
  await click('swap-category', 7);
  await page.waitForSelector(`${act('swap-category', 7)}:enabled`);
  await click('swap-final');
  await page.waitForSelector(`${act('swap-final')}:enabled`);

  const [after] = await saved();
  assert.notEqual(after.cats[0].clues[0].id, before.cats[0].clues[0].id);
  assert.notEqual(after.cats[7].gid, before.cats[7].gid);
  assert.equal(after.cats[7].round, 2);
  assert.notEqual(after.final.id, before.final.id);
  assert.equal(after.skipped.length, 1 + 5 + 1, 'everything swapped out stays retired');
});

test('scoring can be corrected and survives a reload', async () => {
  await makeGame('one');
  await click('play');
  await page.fill('[data-team="t1"]', 'Kids <b>');
  await page.press('[data-team="t1"]', 'Tab');
  await playClue('0-3', [
    ['mark-right', 't1'],
    ['mark-wrong', 't2'],
  ]);
  assert.deepEqual(await scores(), ['$400', '−$400']);

  await click('reopen-last');
  await click('mark-wrong', 't2');
  await page.keyboard.press('Escape');
  assert.deepEqual(await scores(), ['$400', '$0']);

  await page.reload();
  await page.waitForSelector('.team');
  assert.deepEqual(await scores(), ['$400', '$0']);
  assert.equal(await page.inputValue('[data-team="t1"]'), 'Kids <b>');
  assert.ok(await page.isDisabled(act('open-clue', '0-3')));
});

test('Daily Doubles and the final use wagers', async () => {
  const game = await makeGame();
  const [first, second] = game.daily;
  const clueAt = key => game.cats[key[0]].clues[key[2]];
  await click('play');
  await playClue('0-4', [['mark-right', 't1']]);
  await click('show-round', 2);
  await playClue('6-0', [['mark-right', 't2']]);
  assert.deepEqual(await scores(), ['$500', '$200']);

  await click('open-clue', first);
  assert.equal(await text('#question'), 'Daily Double');
  assert.ok(!(await visibleText(page)).includes(clueAt(first).clue), 'the clue waits for the wager');
  await click('pick-bettor', 't1');
  await page.fill('.wager', '1001');
  await click('place-bet');
  assert.match(await text('#cluemsg'), /from 5 to 1,000/);
  await page.fill('.wager', '800');
  await page.press('.wager', 'Enter');
  assert.equal(await text('#question'), clueAt(first).clue);
  assert.equal(await page.locator('.mark').count(), 1, 'only the team that bet can score');
  await click('show-answer');
  await click('mark-right', 't1');
  await click('close-clue');
  assert.deepEqual(await scores(), ['$1,300', '$200']);

  await click('open-clue', second);
  await page.keyboard.press('Escape');
  assert.ok(await page.isEnabled(act('open-clue', second)), 'backing out leaves it unplayed');

  await click('add-team');
  await click('show-round', 3);
  await click('open-final');
  assert.ok(!(await visibleText(page)).includes(game.final.answer));
  await click('show-answer');
  assert.match(await text('#controls'), /sits out/);
  await click('mark-right', 't1');
  assert.match(await text('#cluemsg'), /from 0 to 1,300/);
  await page.fill('#bet-t1', '1300');
  await click('mark-wrong', 't1');
  await page.fill('#bet-t2', '150');
  await click('mark-right', 't2');
  await click('close-clue');
  assert.deepEqual(await scores(), ['$0', '$350', '$0']);
  assert.match(await text('#game'), /Team 2 wins with \$350/);
});

test("the host's key follows the main screen without giving answers away", async () => {
  const game = await makeGame();
  await click('play');
  const host = await newPage();
  await host.goto(home);
  await host.click(act('open-key'));
  const { answer } = game.cats[2].clues[4];
  assert.ok(!(await visibleText(host)).includes(answer), 'answers wait for a tap');
  await host.click(act('reveal-key'));
  await click('open-clue', '2-4');
  await host.waitForFunction(a => document.querySelector('.live strong')?.textContent === a, answer);
  assert.equal(await text('#answer'), '');
  await click('close-clue');
  await host.waitForFunction(() => !document.querySelector('.live strong'));
  assert.equal(await host.locator('.gone').count(), 1);
});

test('a one-round game can gain the later rounds', async () => {
  await makeGame('one');
  await click('play');
  await playClue('1-1', [['mark-right', 't1']]);
  await click('add-rounds');
  await page.waitForSelector(act('show-round', 2));
  const [game] = await saved();
  assert.equal(game.cats.length, 9);
  assert.ok(game.final && game.done['1-1']);
  assert.deepEqual(await scores(), ['$200', '$0']);
});

test('hiding keeps clues retired and wiping frees them', async () => {
  await makeGame();
  await page.click('header a');
  await click('ask-remove');
  await click('hide');
  assert.match(await text('#count'), /46 clues/);
  await click('toggle-hidden');
  await click('ask-remove');
  await click('wipe');
  await page.waitForFunction(() => !document.querySelector('#count').textContent);
  assert.deepEqual(await saved(), []);
});

test('fits a phone in every round', async () => {
  await makeGame();
  await page.setViewportSize({ width: 380, height: 760 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  assert.ok(await fits());
  await click('play');
  for (const round of [1, 2, 3]) {
    await click('show-round', round);
    assert.ok(await fits(), `round ${round}`);
  }
});
