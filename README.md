# Jeopardy Generator

A web app that makes and runs Jeopardy-style games for family game night. It builds a fresh game in one click, never repeats a clue, and gives the host a private answer key on a second screen.

![A Double Jeopardy board in play, with two teams' scores](docs/board.png)

|                 A clue with its answer shown                  |                 The host's key on a phone                 |
| :-----------------------------------------------------------: | :-------------------------------------------------------: |
| <img src="docs/clue.png" alt="A clue and answer" width="480"> | <img src="docs/key.png" alt="The host's key" width="220"> |

## Why it exists

I used to put these games together by hand: find a category the show had used several times, copy the easiest clues, and try to remember which ones my family had already seen. This app does all three.

## What it does

- **Builds a full game**: six categories, a three-category Double Jeopardy board with two hidden Daily Doubles, and a Final Jeopardy. Columns can be random or chosen.
- **Keeps clues at a family-friendly level.** The 100, 200 and 300 clues are all top-row clues, taken from three different airings of the category. The 400 comes from the second row and the 500 from the third.
- **Never repeats a clue.** Every clue in a saved game is retired. Wiping a game puts its clues back.
- **Runs the game**: team scores, wagers, corrections, and a separate answer key that follows the clue on the main screen.

## Run it

You need [Node.js](https://nodejs.org) 20 or later. The app itself has no dependencies and no build step.

```sh
npm start
```

Then open http://localhost:8000. Games are saved in your browser.

It starts with 126 sample clues written for this repository, enough for about two games.

## How it works

| File                               | Role                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------ |
| [`build_bank.py`](build_bank.py)   | Turns a clue dataset into small JSON files, grouping matching categories |
| [`site/engine.js`](site/engine.js) | The rules: picking clues, wagers and scoring. No DOM or network          |
| [`site/bank.js`](site/bank.js)     | Downloads only the clue files a game needs                               |
| [`site/store.js`](site/store.js)   | Saves games, in the browser or in a hosted database                      |
| [`site/views.js`](site/views.js)   | Turns state into HTML                                                    |
| [`site/app.js`](site/app.js)       | Page state and user actions                                              |

Some decisions worth a look:

- **Matching categories that aren't written the same way.** "U.S. Cities" and "American Cities" should count as one category, but `"B" Movies` and "Movies" should not. `category_key` in `build_bank.py` normalises word order, plurals and synonyms, and leaves wordplay titles alone.
- **Difficulty by row, not dollar value.** The show doubled its clue values in November 2001, so a $200 clue means different things in different years. The build step converts every value to a board row.
- **Scores are derived, never stored.** A game records who was right or wrong on each clue, and scores are worked out from that. Correcting a mistake can't leave a total out of date.
- **Clue ids come from the clue's wording**, so the record of used clues still holds after the clue files are rebuilt.
- **A large bank stays quick to use.** A full dataset gives about 70,000 clues in 2,700 categories. They are split into 16 files, and a game loads only the ones it needs.

## Tests

```sh
npm install
npx playwright install chromium
npm test
```

The engine tests generate a run of games and check every rule on each one. The browser tests play the real page, including wagers and the second-screen key. The Python tests cover the category matching.

## Using your own clues

`build_bank.py` accepts any TSV with the columns described at the top of the file:

```sh
python3 build_bank.py your-clues.tsv site/bank
```

The page uses `site/bank` when it exists. That folder is ignored by git on purpose: clues from the show belong to its owners, so none are included here.

## Credits

Built with [Claude Code](https://claude.com/claude-code). I set the rules and features, tested it at family game night, and directed the changes.

This is a personal, non-commercial project. It is not affiliated with or endorsed by Jeopardy Productions, Inc. "Jeopardy!" is their trademark.
