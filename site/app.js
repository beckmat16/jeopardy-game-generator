// Page state, saving and user actions. The rules live in engine.js and the HTML in views.js.
import * as engine from './engine.js';
import { openBank } from './bank.js';
import { openStore } from './store.js';
import * as views from './views.js';

const { FINAL } = engine;
const FIRST_COLUMNS = 6;
const SECOND_COLUMNS = 3;
const emptySlots = () => Array(FIRST_COLUMNS + SECOND_COLUMNS).fill(null);
const $ = id => document.getElementById(id);

let store = null;
let bank = null;
const games = new Map();
const state = {
  loaded: false, // the saved games have been read and confirmed
  offline: '', // why they can't be read, if they can't
  busy: false, // a game or a swap is being worked out
  sample: false,
  slots: emptySlots(), // chosen category ids, null for random
  slot: 0, // the column the picker is open for
  open: null, // the clue on screen: { key, shown, betting, team, bets }
  showAnswers: false,
  keyShown: false,
  removing: null,
  showHidden: false,
};

/* ---------- Routes and saving ---------- */

// #game-<id> is the board and #key-<id> is the host's answer key. Anything else is home.
function route() {
  const [, view, id] = location.hash.match(/^#(game|key)-(.+)$/) || [];
  return { view: view || 'home', id, game: games.get(id) };
}
const currentGame = () => route().game;

// One write at a time per game. Edits made during a write go out together after it.
const writes = new Map();
function save(id) {
  const running = writes.get(id);
  if (running) {
    running.again = true;
    return running.done;
  }
  const job = { again: true };
  writes.set(id, job);
  job.done = (async () => {
    try {
      while (job.again) {
        job.again = false;
        await store.save(id, structuredClone(games.get(id)));
      }
    } catch (error) {
      say('That change was not saved. Check your connection, then try again.');
      throw error;
    } finally {
      writes.delete(id);
    }
  })();
  return job.done;
}
const saveQuietly = id => save(id).catch(() => {}); // save() has already told the player

function change(edit) {
  const { id, game } = route();
  if (!game) return;
  edit(game);
  render();
  saveQuietly(id);
}

function say(text) {
  $('msg').textContent = text;
  if ($('gamemsg')) $('gamemsg').textContent = text;
}

/* ---------- Drawing ---------- */

function render() {
  const { view, game } = route();
  const showing = view === 'home' || (state.loaded && !game) ? 'home' : view;
  for (const id of ['home', 'game', 'key']) $(id).hidden = id !== showing;

  const focused = document.activeElement?.id;
  if (showing === 'home') renderHome();
  else if (!game) $(showing).innerHTML = `<p>${views.esc(state.offline || 'Loading your game…')}</p>`;
  else if (showing === 'key') $('key').innerHTML = views.keyScreen(game, state);
  else $('game').innerHTML = (game.status === 'ready' ? views.readyScreen : views.boardScreen)(game, state);
  renderClue();
  // Redrawing replaces the focused control, so keyboard users are put back where they were.
  if (focused && document.activeElement?.id !== focused) $(focused)?.focus();
}

function renderHome() {
  const tiles = state.slots.map((id, i) => views.slotTile(id && bank?.find(id)?.name, i));
  $('slots').innerHTML = tiles.slice(0, FIRST_COLUMNS).join('');
  $('slots2').innerHTML = tiles.slice(FIRST_COLUMNS).join('');
  $('second').hidden = $('rounds').value !== 'full';
  $('sample').hidden = !state.sample;

  const used = engine.usedClues(games.values()).size;
  $('count').textContent = used ? `${used.toLocaleString()} clues are set aside so they never repeat.` : '';

  const listed = [...games]
    .filter(([, game]) => state.showHidden || !game.hidden)
    .sort(([, a], [, b]) => b.createdAt - a.createdAt);
  const empty = state.offline || (state.loaded ? 'No games yet. Make your first one above.' : 'Loading saved games…');
  $('games').innerHTML =
    listed.map(pair => views.gameRow(pair, state.removing === pair[0])).join('') ||
    `<li><small>${views.esc(empty)}</small></li>`;

  const hidden = [...games.values()].filter(game => game.hidden).length;
  $('hidden').hidden = !hidden;
  $('hidden').textContent = state.showHidden ? 'Stop showing hidden games' : `Show hidden games (${hidden})`;

  $('make').disabled = !state.loaded || !bank || state.busy;
  $('make').textContent = state.busy
    ? 'Making your game…'
    : state.loaded
      ? 'Make game'
      : state.offline
        ? 'Unavailable'
        : 'Loading saved games…';
}

function renderPicker() {
  const search = $('find').value.trim().toUpperCase();
  const era = $('era').value;
  const matches = entry => [entry.name, ...entry.aliases].some(name => name.toUpperCase().includes(search));
  const elsewhere = new Set(state.slots.filter((_, i) => i !== state.slot));
  const found = (bank?.index || [])
    .filter(entry => engine.isPlayable(entry, era) && !elsewhere.has(entry.id) && matches(entry))
    .slice(0, 80);
  $('found').innerHTML =
    found.map(views.pickerResult).join('') ||
    '<p>No category matches. Try a shorter word or a wider range of years.</p>';
}

function renderClue() {
  const { view, game } = route();
  const { open } = state;
  const dialog = $('clue');
  if (!open || !game || view !== 'game') {
    if (dialog.open) dialog.close();
    return;
  }
  const { clue, category, title, isFinal } = views.lookup(game, open.key);
  $('where').textContent = title;
  $('cluemsg').textContent = '';
  $('question').classList.toggle('daily', open.betting);
  if (open.betting) {
    $('note').textContent = 'Which team picked this clue, and how much will they bet?';
    $('question').textContent = 'Daily Double';
    $('answer').textContent = '';
    $('controls').innerHTML = views.wagerControls(game, open);
  } else {
    // A lookalike category's own title, or the host's note, can be needed to make sense of the clue.
    const renamed = !isFinal && clue.from.toUpperCase() !== category.name.toUpperCase();
    $('note').textContent = [renamed && `Category: ${clue.from}`, clue.note].filter(Boolean).join('. ');
    $('question').textContent = clue.clue;
    $('answer').textContent = open.shown ? clue.answer : '';
    $('controls').innerHTML = views.clueControls(game, open, state);
  }
  if (!dialog.open) {
    dialog.showModal();
    ($('show-answer') || $('close-clue')).focus();
  }
}

/* ---------- Making and changing games ---------- */

// Runs slow work with the controls disabled, then shows its error message if it failed.
async function working(task) {
  if (state.busy) return;
  state.busy = true;
  say('');
  render();
  let problem = '';
  try {
    await task();
  } catch (error) {
    problem = error.message;
  }
  state.busy = false;
  render();
  say(problem);
}

const makeGame = () =>
  working(async () => {
    // Read the saved games again, so a game made on another device can't cause a repeat.
    const saved = (await store.list()).map(([, game]) => game);
    const full = $('rounds').value === 'full';
    const game = await engine.buildGame({
      bank,
      games: saved,
      title: $('title').value.trim() || `Game ${saved.length + 1}`,
      era: $('era').value,
      first: state.slots.slice(0, FIRST_COLUMNS),
      second: full ? state.slots.slice(FIRST_COLUMNS) : null,
    });
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    games.set(id, game);
    try {
      await save(id);
    } catch {
      games.delete(id);
      throw new Error('The game could not be saved. Check your connection and try again.');
    }
    state.slots = emptySlots();
    state.showAnswers = false;
    $('title').value = '';
    location.hash = `#game-${id}`;
  });

// Works out a replacement for part of the current game, then saves it.
const rework = edit =>
  working(async () => {
    const { id, game } = route();
    await edit(game, [...games.values()]);
    await save(id);
  });

// Clues the player has looked at stay retired after a swap. Unseen ones go back in the pool.
const retireIfSeen = (game, clues) => {
  if (game.seen) game.skipped = [...game.skipped, ...clues.map(c => c.id)];
};

const swapClue = key =>
  rework(async (game, all) => {
    const { category, clue } = views.lookup(game, key);
    const row = Number(key.split('-')[1]);
    const pool = await bank.clues(category.gid);
    const next = engine.replaceClue(category, row, pool, engine.usedClues(all), engine.ERAS[game.era].since);
    if (!next) {
      const value = engine.valueOf(game, key);
      throw new Error(`${category.name} has no other unused clue for ${value}. Swap the whole category instead.`);
    }
    retireIfSeen(game, [clue]);
    category.clues[row] = next;
  });

const swapCategory = column =>
  rework(async (game, all) => {
    const old = game.cats[column];
    const [next] = await engine.buildCategories({ bank, games: all, slots: [null], era: game.era, avoid: game.cats });
    retireIfSeen(game, old.clues);
    game.cats[column] = { ...next, round: engine.roundOf(old) };
  });

const swapFinal = () =>
  rework(async (game, all) => {
    const next = await engine.buildFinal({ bank, games: all, era: game.era, cats: game.cats });
    retireIfSeen(game, [game.final]);
    game.final = next;
  });

// Gives a one-round game its second board and final, keeping everything already played.
const addRounds = () =>
  rework(async (game, all) => {
    const firstRoundDone = engine.isOver(game);
    Object.assign(game, await engine.buildLaterRounds({ bank, games: all, cats: game.cats, era: game.era }));
    if (firstRoundDone) game.round = 2;
  });

// Hiding keeps a game's clues retired. Wiping deletes it, so its clues can be picked again.
function hideGame(id) {
  state.removing = null;
  games.get(id).hidden = true;
  render();
  saveQuietly(id);
}
async function wipeGame(id) {
  const game = games.get(id);
  state.removing = null;
  say('');
  games.delete(id);
  render();
  try {
    await writes.get(id)?.done;
    await store.remove(id);
  } catch {
    games.set(id, game);
    render();
    say('That game could not be wiped. Check your connection and try again.');
  }
}

/* ---------- Playing a clue ---------- */

function openClue(key, shown = false) {
  const game = currentGame();
  const wagers = game.wagers?.[key];
  const onlyTeam = game.teams.length === 1 ? game.teams[0].id : '';
  state.open = {
    key,
    shown,
    betting: views.lookup(game, key).isDaily && !wagers,
    team: Object.keys(wagers || {})[0] || onlyTeam,
    bets: {}, // what has been typed but not yet placed
  };
  change(g => (g.live = key)); // the host's key follows this
}

function closeClue() {
  if (!state.open) return;
  const { key, betting } = state.open;
  // Backing out before the wager leaves a Daily Double unplayed.
  const played = !betting || currentGame().wagers?.[key];
  state.open = null;
  change(game => {
    game.live = null;
    if (!played) return;
    game.done[key] = 1;
    game.last = key;
  });
}

// The wager typed for a team, or null if it isn't a whole number within the limits.
function readWager(game, team) {
  const { key, bets } = state.open;
  const typed = bets[team] ?? game.wagers?.[key]?.[team] ?? '';
  const n = typed === '' ? NaN : Number(typed);
  return Number.isInteger(n) && n >= engine.minWager(key) && n <= engine.maxWager(game, key, team) ? n : null;
}

function askForWager(game, team) {
  const { key } = state.open;
  const most = engine.maxWager(game, key, team).toLocaleString();
  $('cluemsg').textContent = `Enter a whole number from ${engine.minWager(key)} to ${most}.`;
  $(`bet-${team}`).focus();
}

function placeBet() {
  const { key, team } = state.open;
  const wager = readWager(currentGame(), team);
  if (wager === null) return askForWager(currentGame(), team);
  state.open.betting = false;
  change(game => {
    game.wagers = { ...game.wagers, [key]: { [team]: wager } };
    // If a different team had been marked, that mark no longer counts.
    const mark = game.marks[key]?.[team];
    game.marks[key] = mark ? { [team]: mark } : {};
  });
  ($('show-answer') || $('close-clue')).focus();
}

const setFinalWager = (game, team, wager) => {
  game.wagers = { ...game.wagers, [FINAL]: { ...game.wagers?.[FINAL], [team]: wager } };
};

// Marks a team right (1) or wrong (-1). The same mark again takes it back.
function mark(team, result) {
  const { key } = state.open;
  const wager = key === FINAL ? readWager(currentGame(), team) : 0;
  if (wager === null) return askForWager(currentGame(), team);
  change(game => {
    if (key === FINAL) setFinalWager(game, team, wager);
    const { [team]: before, ...others } = game.marks[key] || {};
    game.marks[key] = before === result ? others : { ...others, [team]: result };
  });
}

function showAnswer() {
  state.open.shown = true;
  renderClue();
}

/* ---------- Host's answer key ---------- */

function explainKey() {
  const page = document.querySelector('meta[name="page-url"]')?.content || location.href.split('#')[0];
  $('keylink').href = `${page}#key-${route().id}`;
  $('key-shared').hidden = !store.shared;
  $('explain').showModal();
}

function revealKey() {
  const { id, game } = route();
  state.keyShown = true;
  if (game.status === 'ready' && !game.seen) {
    game.seen = true;
    saveQuietly(id);
  }
  render();
}

/* ---------- Events ---------- */

function setSlot(id) {
  state.slots[state.slot] = id;
  $('picker').close();
  render();
}

function addTeam() {
  change(game => {
    const n = Math.max(0, ...game.teams.map(t => Number(t.id.slice(1)))) + 1;
    game.teams.push({ id: `t${n}`, name: `Team ${n}` });
  });
}

function dropTeam(team) {
  change(game => {
    game.teams = game.teams.filter(t => t.id !== team);
    for (const marks of Object.values(game.marks)) delete marks[team];
  });
}

function toggleAnswers() {
  state.showAnswers = !state.showAnswers;
  if (state.showAnswers && !currentGame().seen) change(game => (game.seen = true));
  else render();
}

function toggleFullScreen() {
  const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  request.catch(() => say('Full screen is not available here.'));
}

const update = changes => {
  Object.assign(state, changes);
  render();
};

// What each data-do button runs, given its data-arg.
const actions = {
  'pick-slot': i => {
    state.slot = Number(i);
    $('find').value = '';
    renderPicker();
    $('picker').showModal();
  },
  'choose-category': setSlot,
  'random-category': () => setSlot(null),
  'make-game': makeGame,
  'open-game': id => {
    state.showAnswers = false;
    location.hash = `#game-${id}`;
  },
  'open-key': id => (location.hash = `#key-${id}`),
  'ask-remove': id => update({ removing: id }),
  'cancel-remove': () => update({ removing: null }),
  hide: hideGame,
  wipe: wipeGame,
  'toggle-hidden': () => update({ showHidden: !state.showHidden }),
  play: () => change(game => (game.status = 'playing')),
  'toggle-answers': toggleAnswers,
  'swap-clue': swapClue,
  'swap-category': i => swapCategory(Number(i)),
  'swap-final': swapFinal,
  'add-rounds': addRounds,
  'show-round': round => change(game => (game.round = Number(round))),
  'open-clue': key => openClue(key),
  'open-final': () => openClue(FINAL, !!currentGame().done[FINAL]),
  'reopen-last': () => openClue(currentGame().last, true),
  'pick-bettor': team => {
    state.open.team = team;
    renderClue();
    $(`bet-${team}`).focus();
  },
  'place-bet': placeBet,
  'change-bet': () => {
    state.open.betting = true;
    renderClue();
  },
  'show-answer': showAnswer,
  'close-clue': closeClue,
  'mark-right': team => mark(team, 1),
  'mark-wrong': team => mark(team, -1),
  'add-team': addTeam,
  'drop-team': dropTeam,
  'explain-key': explainKey,
  'close-explain': () => $('explain').close(),
  'reveal-key': revealKey,
  'full-screen': toggleFullScreen,
};

document.addEventListener('click', event => {
  const target = event.target.closest('[data-do]');
  if (target) actions[target.dataset.do](target.dataset.arg);
});

document.addEventListener('input', event => {
  const team = event.target.dataset.bet;
  if (team && state.open) state.open.bets[team] = event.target.value;
});

document.addEventListener('change', event => {
  const { bet, team } = event.target.dataset;
  if (team) {
    const name = event.target.value.trim();
    change(game => {
      const renamed = game.teams.find(t => t.id === team);
      renamed.name = name || renamed.name;
    });
  } else if (bet && state.open?.key === FINAL) {
    // Correcting a wager that is already marked updates the score. It saves without redrawing,
    // because a redraw here could replace a button in the middle of a tap.
    const { id, game } = route();
    const wager = readWager(game, bet);
    if (wager === null || !game.marks[FINAL]?.[bet]) return;
    setFinalWager(game, bet, wager);
    saveQuietly(id);
  }
});

document.addEventListener('keydown', event => {
  const { open } = state;
  if (!open) return;
  if (open.betting && event.key === 'Enter' && event.target.dataset.bet) {
    event.preventDefault();
    placeBet();
  } else if (
    !open.betting &&
    !open.shown &&
    [' ', 'Enter'].includes(event.key) &&
    !event.target.closest('button, input')
  ) {
    event.preventDefault();
    showAnswer();
  }
});

$('era').addEventListener('change', () => {
  const era = $('era').value;
  update({ slots: state.slots.map(id => (id && engine.isPlayable(bank.find(id), era) ? id : null)) });
});
$('rounds').addEventListener('change', render);
$('find').addEventListener('input', renderPicker);
$('clue').addEventListener('cancel', event => {
  event.preventDefault();
  closeClue();
});
addEventListener('hashchange', () => {
  state.open = null;
  state.keyShown = false;
  say('');
  render();
});

/* ---------- Start ---------- */

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('The clues did not load. Check your connection and try again.');
  return response.json();
}

// Use the full clue bank if it has been built, otherwise the sample that ships with the code.
async function findBank() {
  const built = await fetch('bank/meta.json').catch(() => null);
  const folder = built?.ok ? 'bank' : 'sample';
  return openBank(file => loadJson(`${folder}/${file}`));
}

function receive(pairs, confirmed) {
  const ids = new Set(pairs.map(([id]) => id));
  // A game with a write under way is newer here than in the store.
  for (const id of games.keys()) if (!ids.has(id) && !writes.has(id)) games.delete(id);
  for (const [id, game] of pairs) if (!writes.has(id)) games.set(id, structuredClone(game));
  if (confirmed) {
    clearTimeout(slow);
    state.loaded = true;
    state.offline = '';
  }
  // Don't redraw a field while someone is typing in it.
  const typing = document.activeElement?.matches('[data-team], .wager');
  if (!typing && !state.busy) render();
}

function goOffline(reason) {
  clearTimeout(slow);
  update({ offline: reason });
}

const eras = Object.entries(engine.ERAS).map(
  ([id, era]) => new Option(era.label, id, false, id === engine.DEFAULT_ERA),
);
$('era').append(...eras);

// claude.ai can reload the page for an update. This carries over anything not saved yet.
const hot = self.claude?.hot;
const fields = ['title', 'era', 'rounds'];
hot?.snapshot?.(() => ({
  state: { slots: state.slots, open: state.open, showAnswers: state.showAnswers, keyShown: state.keyShown },
  fields: fields.map(id => $(id).value),
}));
const resume = kept => {
  kept?.fields?.forEach((value, i) => ($(fields[i]).value = value));
  update(kept?.state || {});
};
if (hot?.ready) hot.ready(resume);
else resume();

const slow = setTimeout(() => goOffline("Your saved games can't be reached yet. Still trying."), 10_000);

findBank().then(
  found => {
    bank = found;
    update({ sample: bank.sample });
  },
  error => say(error.message),
);

openStore()
  .then(opened => {
    store = opened;
    store.watch(receive, () => goOffline('The connection to your saved games ended. Reload the page to reconnect.'));
  })
  .catch(error => goOffline(error.message));
