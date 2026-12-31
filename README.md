# Touchline

Live match data for rugby and football. One person logs the match as it happens, and every graphic, stat, highlight timecode and report is worked out from that one log.

The full plan is in [docs/plan.html](docs/plan.html). Open it in a browser.

## Progress

1. **Rules and test matches: done.** Scoring, clock, cards, subs, possession and corrections for both sports.
2. **Server and operating screen: done.** Match setup, keyboard logging, corrections, offline queue, Docker.
3. **Live graphics: done.** Score bug, captions, full-screen graphics, a control page, and a transparent output for OBS.
4. **Review and clip list: done.** Sync marks, clip choices, late corrections, CSV and JSON export.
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

## Graphics

Open a match's **Graphics** page to choose what goes on air. New scores, cards and substitutions line up in the preview by themselves, but only the score bug changes without someone pressing take.

`Enter` takes the preview on air, `Esc` clears it, and `B` switches the score bug.

In OBS, add a browser source at 1920 by 1080 with the output address shown on that page. Add `?background=pitch` to the address to see the graphics over a drawn pitch instead.

## After the match

Open the match's **Review** page. Find one moment in the video, such as kick-off, and enter its timecode. Every clip's in and out point follows from that. If the recording stopped, at half-time for example, add a second mark.

Clips start 15 seconds before the key was pressed and end 10 seconds after. Change that for all of them or one at a time, untick any you don't want, fix or add entries, then export. A highlight pressed during another clip marks that clip instead of making its own.

To try it with a finished match, use `npm run replay -- rugby --server http://localhost:8080 --finished`.

## Test it

```sh
npm test
npm run e2e                  # run both scripted matches through the real screens, saving screenshots/
npm run replay -- rugby      # print a scripted match and its final stats
npm run replay -- football --server http://localhost:8080 --speed 60   # play it in live
```

`npm run e2e` needs Touchline running, and Playwright. Cloud sessions have it. Elsewhere, run `npm install --no-save playwright` and `npx playwright install chromium` first.

## Layout

- `packages/core`: the rules. Sport settings, event types, and the function that turns a log into a match.
- `packages/graphics`: the broadcast graphics, drawn at 1920 by 1080.
- `packages/fixtures`: two scripted matches, with made-up teams, used by tests and replays.
- `apps/server`: stores the log in SQLite and pushes changes to every open screen.
- `apps/web`: the screens.
- `scripts`: command-line tools.

## How it works

The log of events is the only thing stored. `deriveMatch(setup, events)` rebuilds everything else from it: score, stats, players on the pitch, possession and timeline. Mistakes are fixed by adding an `amend` or `void` event, never by editing or deleting. Anything unusual, such as too many subs, gives a warning but still counts.
