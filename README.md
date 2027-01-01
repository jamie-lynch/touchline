# Touchline

Live match data for rugby union, rugby league, football, hockey, Gaelic football, hurling, basketball, cricket, tennis, show jumping and dressage. One person logs the match as it happens, and every graphic, stat, highlight timecode and report is worked out from that one log.

**[Try the demo](https://touchline.jamielynch.co.uk)**. It runs entirely in your browser, with a finished match in every sport and one that plays itself.

![The graphics control page, with a try lined up in the preview and the score bug on air](docs/graphics.png)

The full plan is in [docs/plan.html](docs/plan.html). Open it in a browser.

## Progress

1. **Rules and test matches: done.** Scoring, clock, cards, subs, possession and corrections for each sport.
2. **Server and operating screen: done.** Match setup, keyboard logging, corrections, offline queue, Docker.
3. **Live graphics: done.** Score bug, captions, full-screen graphics, a control page, and a transparent output for OBS.
4. **Review and clip list: done.** Sync marks, clip choices, late corrections, CSV and JSON export.
5. **Stills and video: done.** Transparent PNG, ProRes 4444 and WebM files of any graphic.
6. **Match report: done.** Written from the log, checked against it, and Claude can write a livelier one.

## Sports

|                 | Periods                              | Scores                                                     | Off the pitch                   |
| --------------- | ------------------------------------ | ---------------------------------------------------------- | ------------------------------- |
| Rugby union     | 2 × 40, extra time                   | Try 5, penalty try 7, conversion 2, penalty 3, drop goal 3 | Yellow 10 minutes               |
| Rugby league    | 2 × 40, golden point                 | Try 4, conversion 2, penalty 2, drop goal 1 or 2           | Sin bin 10 minutes              |
| Football        | 2 × 45, extra time, penalties        | Goal 1                                                     | Red only                        |
| Hockey          | 4 × 15, shoot-out, clock counts down | Goal 1                                                     | Green 2 minutes, yellow 5 or 10 |
| Gaelic football | 2 × 35, extra time, penalties        | Goal 3, point 1, two-pointer 2                             | Black 10 minutes                |
| Hurling         | 2 × 35, extra time, penalties        | Goal 3, point 1                                            | Black 10 minutes                |
| Basketball      | 4 × 10, overtime, clock counts down  | Three-pointer 3, two-pointer 2, free throw 1               | Five fouls                      |

Period length, substitutions, the longer suspension and the foul limit can be changed when setting up a match, because competitions differ. The rest is in `packages/core/src/sports.ts`. Basketball follows the FIBA rules of October 2026.

Cricket is limited overs, from 1 to 50 a side. Every ball is logged, and the score, strike, overs, partnerships, bowling figures, free hits, target and result are worked out. It warns when a bowler has had a fifth of the overs, or when nobody could be out that way off a no-ball, wide or free hit. A tie can go to Super Overs. If it rains, you enter the overs and target the umpires give, because Touchline doesn't work out DLS targets. The rules follow the ICC's T20 playing conditions of 2026. First-class and other matches with two innings a side aren't covered.

Tennis has no clock. It can be singles or doubles, one, three or five sets, with any of the usual endings to the last set, and with or without advantage at deuce.

Show jumping and dressage have a start list, one pair in the arena at a time, and a table of placings.

- **Show jumping** uses Table A: 4 penalties for a knock-down, a foot in the water or a first refusal, and 1 for each second started over the time allowed. You choose the fences, the time allowed, whether the second or third refusal eliminates, and whether ties for first go to a jump-off. Twice the time allowed also eliminates.
- **Dressage** takes every judge's mark for every movement, with coefficients and collective marks. You enter the test, because published tests are copyright. Percentages go to three decimal places, and collective marks settle ties for the first three places. Errors of course can cost what they do in senior, young rider or national tests.

The rules are the 2026 ones published by Equestrian Australia, which include the FEI's. Two-phase classes, speed classes scored under Table C, and freestyle dressage aren't covered.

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

In tennis, `F` or `J` says who won the point, and that is enough. To say more, press `W` for a winner, `E` for a forced error or `U` for an unforced one straight after. `A` is an ace, `D` a fault and `D` again a double fault. `V` then a side is a code penalty. If a point was given to the wrong side or missed, open it in the log, or the one before it, and every game and set after it is worked out again.

In cricket, type a shirt number and `Enter` for each batter and bowler as Touchline asks. After that, a number from `0` to `6` logs a ball. Press `W` for a wide, `N` for a no-ball, `B` for byes or `L` for leg byes first, and `Enter` if nothing was run. A 4 or 6 counts as a boundary unless you press `R` first. `O` is out, then how. `S` swaps the strike if it has gone wrong. Retirements, rain and ending early are under one button.

In show jumping, `N` brings in the next pair, `G` starts the clock and `F` stops it. Type the official time and `Enter` if it differs. For a fault, type the fence, then `D` for down, `R` for a refusal or `W` for water.

In dressage, `N` brings in the next pair. Type one mark for each judge, with `.` after a mark to add a half and `T` for ten, then `Enter`. `E` is an error of course and `F` the final salute. Collective marks can be added after that.

In both, `X` is for a pair that can't go on. Someone riding out of order can be called in from the list.

If the connection drops, keep going. Entries wait in the browser and are sent when it returns.

## Graphics

Open a match's **Graphics** page to choose what goes on air. New scores, cards and substitutions line up in the preview by themselves, but only the score bug changes without someone pressing take.

`Enter` takes the preview on air, `Esc` clears it, and `B` switches the score bug.

In OBS, add a browser source at 1920 by 1080 with the output address shown on that page. Add `?background=pitch` to the address to see the graphics over a drawing of the sport's pitch, court or arena instead.

## After the match

Open the match's **Review** page. Find one moment in the video, such as kick-off, and enter its timecode. Every clip's in and out point follows from that. If the recording stopped, at half-time for example, add a second mark.

Clips start 15 seconds before the key was pressed and end 10 seconds after. Change that for all of them or one at a time, untick any you don't want, fix or add entries, then export. A highlight pressed during another clip marks that clip instead of making its own.

To try it with a finished match, use `npm run replay -- rugby --server http://localhost:8080 --finished`.

## Graphics as files

At the bottom of the **Review** page, choose graphics and make them into files for the edit. All are 1920 by 1080 with a transparent background:

- **Still:** PNG.
- **Video for editing:** ProRes 4444, which editing programs open directly. A five-second graphic takes roughly 20 seconds to make.
- **Video for the web:** WebM.

Captions can be made for every clip you've chosen at once. If you correct the log afterwards, files made before that are marked so you can make them again.

A second container, the renderer, does this work. To run it without Docker you need ffmpeg and Chromium:

```sh
CHROMIUM=/path/to/chromium npm run renderer
RENDERER_URL=http://127.0.0.1:8081 npm start
```

## Match report

The **Review** page also writes a match report from the log, as Markdown you can edit, copy or download. Until you change it, it keeps up with the log. After that it's yours, and you're told if the log changes.

Beside it is a list of any scores, minutes, figures and names that aren't in the log. It can't tell whether a sentence is true, so read the report before using it.

To let Claude write a livelier version, set an API key from the [Claude Console](https://platform.claude.com) before starting Touchline:

```sh
ANTHROPIC_API_KEY=... ./scripts/up.sh
```

Nothing is sent until you press **Write with Claude**. That sends the team names, the players in the log, what happened and any highlight notes to Anthropic, and is billed to your key.

## Test it

```sh
npm test
npm run e2e                  # run every scripted match through the real screens, saving screenshots/
npm run e2e:report           # the match report, with a stand-in for Claude. Needs nothing running
npm run replay -- rugby      # print a scripted match and its final stats
npm run replay -- hockey --server http://localhost:8080 --speed 60   # play it in live
```

`npm run e2e` needs Touchline running, and Playwright. Cloud sessions have it. Elsewhere, run `npm install --no-save playwright` and `npx playwright install chromium` first.

## The demo

The demo is the same app with the server's job done inside the page. Matches are kept in the browser's local storage, and open tabs keep each other up to date. OBS can't use it, because it has its own separate storage.

```sh
npm run build:demo           # writes apps/web/dist-demo, which any static host can serve
npm run e2e:demo             # builds it and tests it as a visitor would use it
```

`.github/workflows/demo.yml` publishes it to GitHub Pages whenever `main` changes. It does nothing until Pages is turned on, under **Settings → Pages → Source → GitHub Actions**. The address is also set there, under **Custom domain**.

## Layout

- `packages/core`: the rules. Sport settings, event types, and the function that turns a log into a match.
- `packages/graphics`: the broadcast graphics, drawn at 1920 by 1080.
- `packages/service`: the API, used by the server and by the demo.
- `packages/fixtures`: a scripted match for each sport, with made-up teams, used by tests, replays and the demo.
- `apps/server`: stores the log in SQLite and pushes changes to every open screen.
- `apps/renderer`: draws graphics in a browser, frame by frame, and turns them into files.
- `apps/web`: the screens, and the demo's stand-in for the server.
- `scripts`: command-line tools.

## How it works

Sports come in shapes. Seven sports are _timed_: two teams, a clock and a score that adds up. Tennis is its own shape, where the log says who won each point. Show jumping and dressage are _field_ sports: a start list, one ride at a time, and placings. A shape is one object in `packages/core` that says how to read, derive, describe, caption, clip and report its matches. The server, the video tools and the report checker only use that object, so they don't know which sport they have.

The log of events is the only thing stored. `derive(setup, events)` rebuilds everything else from it: score, stats, players on the pitch, possession, timeline, games and sets, penalties, percentages and placings. Mistakes are fixed by adding an `amend` or `void` event, never by editing or deleting. Anything unusual, such as too many subs, gives a warning but still counts.

## Licence

[MIT](LICENSE). The Barlow fonts are under the SIL Open Font License.
