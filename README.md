# Touchline

Live match data for rugby and football. One person logs the match as it happens, and every graphic, stat, highlight timecode and report is worked out from that one log.

The full plan is in [docs/plan.html](docs/plan.html). Open it in a browser.

## Progress

1. **Rules and test matches: done.** Scoring, clock, cards, subs, possession and corrections for both sports.
2. **Server and operating screen: done.** Match setup, keyboard logging, corrections, offline queue, Docker.
3. Live graphics
4. Review and clip list
5. Stills and video
6. Match report

## Run it

With Docker, on your own machine or in a Claude cloud session:

```sh
./scripts/up.sh              # then open http://localhost:8080
docker compose down          # stop, keeping matches
```

There is no login, so it only answers the computer it runs on.

Without Docker, using Node 22.18 or later:

```sh
npm install
npm run build && npm start
```

To work on the screens, keep `npm start` running and use `npm run dev` alongside it.

## Logging a match

Press a team (`F` home, `J` away), then an action, then a shirt number and `Enter`. The score counts as soon as the action is pressed. Every key is shown on screen, and everything can be clicked too.

`Ctrl Z` undoes the last entry, `Ctrl Shift Z` brings it back, and `Ctrl Enter` starts or ends a period. Select any entry in the log to correct it.

If the connection drops, keep going. Entries wait in the browser and are sent when it returns.

## Test it

```sh
npm test
npm run e2e                  # log both scripted matches by keyboard, saving screenshots/
npm run replay -- rugby      # print a scripted match and its final stats
npm run replay -- football --server http://localhost:8080 --speed 60   # play it in live
```

`npm run e2e` needs Touchline running, and Playwright. Cloud sessions have it. Elsewhere, run `npm install --no-save playwright` and `npx playwright install chromium` first.

## Layout

- `packages/core`: the rules. Sport settings, event types, and the function that turns a log into a match.
- `packages/fixtures`: two scripted matches, with made-up teams, used by tests and replays.
- `apps/server`: stores the log in SQLite and pushes changes to every open screen.
- `apps/web`: the screens.
- `scripts`: command-line tools.

## How it works

The log of events is the only thing stored. `deriveMatch(setup, events)` rebuilds everything else from it: score, stats, players on the pitch, possession and timeline. Mistakes are fixed by adding an `amend` or `void` event, never by editing or deleting. Anything unusual, such as too many subs, gives a warning but still counts.
