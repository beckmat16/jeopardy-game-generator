// Turns state into HTML. Nothing here changes a game. Buttons name an action in app.js:
// <button data-do="swap-clue" data-arg="2-4">.
import {
  FINAL,
  VALUES,
  clueCount,
  isOver,
  leaders,
  maxWager,
  minWager,
  roundOf,
  scoreOf,
  stake,
  valueOf,
} from './engine.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = text => String(text).replace(/[&<>"']/g, c => ENTITIES[c]);
const join = (list, toHtml) => list.map(toHtml).join('');
const when = (condition, html) => (condition ? html : '');
const money = n => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString();

const button = (action, label, { arg, id, cls, disabled, attrs = '' } = {}) =>
  `<button data-do="${action}"${when(arg != null, ` data-arg="${esc(arg)}"`)}${when(id, ` id="${esc(id)}"`)}${when(cls, ` class="${cls}"`)} ${attrs}${when(disabled, ' disabled')}>${label}</button>`;

const heading = game => `<h1>${esc(game.title)}</h1><div class="msg" id="gamemsg" role="alert"></div>`;
const grid = (columns, cells) => `<div class="scroll"><div class="grid" style="--n:${columns}">${cells}</div></div>`;
const inRound = (game, round) => [...game.cats.entries()].filter(([, c]) => roundOf(c) === round);

// Everything about a clue key, whichever round it is in.
export function lookup(game, key) {
  if (key === FINAL) {
    return { clue: game.final, title: `Final Jeopardy: ${game.final.name}`, isFinal: true, isDaily: false };
  }
  const [column, row] = key.split('-').map(Number);
  const category = game.cats[column];
  return {
    clue: category.clues[row],
    category,
    title: `${category.name} for ${valueOf(game, key)}`,
    isFinal: false,
    isDaily: !!game.daily?.includes(key),
  };
}

/* ---------- Home ---------- */

export const slotTile = (name, i) =>
  button(
    'pick-slot',
    `<span>${name ? esc(name) : 'Random'}<small>Tap to ${name ? 'change' : 'choose'}</small></span>`,
    {
      arg: i,
      cls: name ? 'cat pick' : 'cat pick any',
    },
  );

export function gameRow([id, game], confirming) {
  const played = Object.keys(game.done).length;
  const ready = game.status === 'ready';
  const progress = isOver(game)
    ? 'Finished'
    : ready
      ? 'Not played yet'
      : `${played} of ${clueCount(game)} clues played`;
  const date = new Date(game.createdAt).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const buttons = confirming
    ? when(!game.hidden, button('hide', 'Hide, keep clues retired', { arg: id })) +
      button('wipe', 'Wipe, let clues come back', { arg: id }) +
      button('cancel-remove', 'Cancel', { cls: 'bare' })
    : button('open-game', ready ? 'Open' : isOver(game) ? 'View' : 'Resume', { arg: id }) +
      button('open-key', 'Answer key', { arg: id }) +
      button('ask-remove', game.hidden ? 'Wipe' : 'Remove', { arg: id, cls: 'bare' });
  return `<li>
    <div><b>${esc(game.title)}</b><small>${date}. ${progress}.<br>${esc(game.cats.map(c => c.name).join(', '))}</small></div>
    ${buttons}
  </li>`;
}

export const pickerResult = entry =>
  button('choose-category', `${esc(entry.name)}<span>aired ${entry.airings} times</span>`, { arg: entry.id });

/* ---------- Before the game ---------- */

export function readyScreen(game, { busy, showAnswers, sample }) {
  const tiles = round =>
    grid(
      inRound(game, round).length,
      join(inRound(game, round), ([i, c]) =>
        button('swap-category', `<span>${esc(c.name)}<small>Tap to swap</small></span>`, {
          arg: i,
          cls: 'cat pick',
          disabled: busy,
        }),
      ),
    );
  const later = game.final
    ? `<h2>Double Jeopardy</h2>${tiles(2)}
       <h2>Final Jeopardy</h2>
       <div class="grid single">${button('swap-final', `<span>${esc(game.final.name)}<small>Tap to swap</small></span>`, { cls: 'cat pick', disabled: busy })}</div>`
    : '';
  return `${heading(game)}
    <p>Here are your categories. The clues stay hidden so you can play too. Swapped clues won't come up again.</p>
    ${tiles(1)}${later}
    <div class="row">
      ${button('play', 'Start playing', { cls: 'go' })}
      ${button('toggle-answers', showAnswers ? 'Hide clues and answers' : 'Check clues and answers', { attrs: `aria-expanded="${!!showAnswers}"` })}
      ${addRoundsButton(game, busy)}
    </div>
    ${when(
      showAnswers,
      clueList(game, {
        source: clue =>
          (sample ? esc(clue.from) : `${esc(clue.from)}, aired ${clue.date.slice(0, 4)}`) + `, row ${clue.row}`,
        after: key => button('swap-clue', 'Swap', { arg: key, disabled: busy }),
      }),
    )}`;
}

const addRoundsButton = (game, busy) =>
  when(!game.final, button('add-rounds', 'Add Double and Final Jeopardy', { disabled: busy }));

// Every clue with its answer, for checking a game or as the host's key.
function clueList(game, { source = () => '', after = () => '', dimPlayed = false }) {
  const gone = key => when(dimPlayed && game.done[key], 'gone');
  const body = (clue, key) => {
    const notes = [when(game.daily?.includes(key), 'Daily Double'), clue.row ? source(clue) : '', esc(clue.note || '')];
    return `<div>${esc(clue.clue)}<em>${esc(clue.answer)}</em><small>${notes.filter(Boolean).join('. ')}</small></div>`;
  };
  const section = ([column, c]) => `<section>
      <h3>${when(roundOf(c) === 2, 'Double Jeopardy: ')}${esc(c.name)}</h3>
      <ol>${join(c.clues, (clue, row) => {
        const key = `${column}-${row}`;
        return `<li class="${gone(key)}"><b>${valueOf(game, key)}</b>${body(clue, key)}${after(key)}</li>`;
      })}</ol>
    </section>`;
  const final = game.final
    ? `<section class="${gone(FINAL)}"><h3>Final Jeopardy: ${esc(game.final.name)}</h3>${body(game.final, FINAL)}</section>`
    : '';
  return `<div class="review">${join([...game.cats.entries()], section)}${final}</div>`;
}

/* ---------- The board ---------- */

export function boardScreen(game, { busy }) {
  const round = game.round || 1;
  const { best, names } = leaders(game);
  const result = names.length > 1 ? `A tie between ${names.join(' and ')}` : `${names[0]} wins`;
  const rounds = [
    [1, 'Jeopardy'],
    [2, 'Double Jeopardy'],
    [3, 'Final Jeopardy'],
  ];
  const tabs = join(rounds, ([r, label]) =>
    button('show-round', label, { arg: r, id: `round-${r}`, attrs: `aria-pressed="${r === round}"` }),
  );
  return `${heading(game)}
    ${when(isOver(game), `<p>${esc(result)} with ${money(best)}.</p>`)}
    ${when(game.final, `<div class="tabs">${tabs}</div>`)}
    ${round === 3 ? finalBoard(game) : clueBoard(game, round)}
    <div class="teams">${join(game.teams, team => teamCard(game, team))}</div>
    <div class="row">
      ${button('add-team', 'Add team', { disabled: game.teams.length >= 8 })}
      ${button('reopen-last', 'Reopen last clue', { disabled: !game.last })}
      ${button('explain-key', 'Host answer key')}
      ${addRoundsButton(game, busy)}
    </div>`;
}

function clueBoard(game, round) {
  const columns = inRound(game, round);
  const titles = join(columns, ([, c]) => `<div class="cat">${esc(c.name)}</div>`);
  const cells = join([...VALUES.keys()], row =>
    join(columns, ([column, c]) => {
      const key = `${column}-${row}`;
      const value = valueOf(game, key);
      const attrs = `aria-label="${esc(c.name)} for ${value}"`;
      return button('open-clue', value, { arg: key, cls: 'val', attrs, disabled: game.done[key] });
    }),
  );
  return grid(columns.length, titles + cells);
}

const finalBoard = game => `<div class="finalcat">
    <strong>${esc(game.final.name)}</strong>
    <p>Teams with money can bet any amount up to their score. Write your wager down before the clue is shown.</p>
    ${button('open-final', game.done[FINAL] ? 'Reopen the final clue' : 'Show the final clue', { cls: 'go' })}
  </div>`;

function teamCard(game, team) {
  const score = scoreOf(game, team.id);
  const id = esc(team.id);
  return `<div class="team">
    <input id="name-${id}" data-team="${id}" aria-label="Team name" maxlength="24" value="${esc(team.name)}">
    <strong class="${when(score < 0, 'neg')}">${money(score)}</strong>
    ${when(game.teams.length > 1, button('drop-team', '✕', { arg: team.id, attrs: `aria-label="Remove ${esc(team.name)}"` }))}
  </div>`;
}

/* ---------- An open clue ---------- */

function wagerInput(game, open, team) {
  const typed = open.bets[team.id] ?? game.wagers?.[open.key]?.[team.id] ?? '';
  const id = esc(team.id);
  return `<input class="wager" id="bet-${id}" data-bet="${id}" type="number" inputmode="numeric"
    min="${minWager(open.key)}" max="${maxWager(game, open.key, team.id)}" value="${esc(typed)}"
    placeholder="Wager" aria-label="${esc(team.name)} wager">`;
}

export function wagerControls(game, open) {
  const chosen = game.teams.find(t => t.id === open.team);
  const teams = join(game.teams, t =>
    button('pick-bettor', esc(t.name), {
      arg: t.id,
      id: `pick-${t.id}`,
      cls: t === chosen ? 'go' : '',
      attrs: `aria-pressed="${t === chosen}"`,
    }),
  );
  if (!chosen) return teams;
  const limit = `${minWager(open.key)} to ${maxWager(game, open.key, chosen.id).toLocaleString()}`;
  return `${teams}${wagerInput(game, open, chosen)}<span class="soft">${limit}</span>${button('place-bet', 'Show clue', { id: 'place-bet', cls: 'go' })}`;
}

export function clueControls(game, open, { sample }) {
  const { clue, isFinal, isDaily } = lookup(game, open.key);
  const marks = game.marks[open.key] || {};

  const markButtons = team => {
    if (isFinal && maxWager(game, FINAL, team.id) === 0) {
      return `<div class="mark">${esc(team.name)}<span class="soft">sits out</span></div>`;
    }
    const amount = stake(game, open.key, team.id).toLocaleString();
    const mark = (result, label, name, cls) =>
      button(result > 0 ? 'mark-right' : 'mark-wrong', label, {
        arg: team.id,
        id: `${name}-${team.id}`,
        cls,
        attrs: `aria-pressed="${marks[team.id] === result}" aria-label="${esc(team.name)} ${name}"`,
      });
    return `<div class="mark">${esc(team.name)}${when(isFinal, wagerInput(game, open, team))}
      ${mark(1, isFinal ? 'Right' : `+${amount}`, 'right')}${mark(-1, isFinal ? 'Wrong' : `−${amount}`, 'wrong', 'no')}
    </div>`;
  };

  // Only the team that bet can score a Daily Double. Final wagers are entered after the answer.
  const playing = isDaily ? game.teams.filter(t => game.wagers?.[open.key]?.[t.id] != null) : game.teams;
  return [
    when(!open.shown, button('show-answer', 'Show answer', { id: 'show-answer', cls: 'go' })),
    when(!isFinal || open.shown, join(playing, markButtons)),
    when(isDaily, button('change-bet', 'Change wager')),
    when(!sample, `<span class="soft">Aired ${clue.date.slice(0, 4)}</span>`),
  ].join('');
}

/* ---------- Host's answer key ---------- */

export function keyScreen(game, { keyShown }) {
  if (!keyShown) {
    return `${heading(game)}
      <p>This is the host's answer key. Make sure the players can't see this screen.</p>
      ${button('reveal-key', 'Show the answers here', { cls: 'go' })}`;
  }
  const live = game.live && lookup(game, game.live);
  const now = live
    ? `<small>${esc(live.title)}${when(live.isDaily, ', Daily Double')}</small>
       <p>${esc(live.clue.clue)}</p><strong>${esc(live.clue.answer)}</strong>`
    : '<small>When a clue opens on the main screen, its answer shows here.</small>';
  return `${heading(game)}<div class="live">${now}</div>${clueList(game, { dimPlayed: true })}`;
}
