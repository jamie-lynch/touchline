# Touchline

Live match data for rugby and football. One person logs the match as it happens, and every graphic, stat, highlight timecode and report is worked out from that one log.

**[Try the demo](https://touchline.jamielynch.co.uk)**. It runs entirely in your browser, with two finished matches and one that plays itself.

![The graphics control page, with a try lined up in the preview and the score bug on air](docs/graphics.png)

The full plan is in [docs/plan.html](docs/plan.html). Open it in a browser.

## Progress

1. **Rules and test matches: done.** Scoring, clock, cards, subs, possession and corrections for both sports.
2. **Server and operating screen: done.** Match setup, keyboard logging, corrections, offline queue, Docker.
3. **Live graphics: done.** Score bug, captions, full-screen graphics, a control page, and a transparent output for OBS.
4. **Review and clip list: done.** Sync marks, clip choices, late corrections, CSV and JSON export.
5. **Stills and video: done.** Transparent PNG, ProRes 4444 and WebM files of any graphic.
6. **Match report: done.** Written from the log, checked against it, and Claude can write a livelier one.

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
npm run e2e                  # run both scripted matches through the real screens, saving screenshots/
npm run e2e:report           # the match report, with a stand-in for Claude. Needs nothing running
npm run replay -- rugby      # print a scripted match and its final stats
npm run replay -- football --server http://localhost:8080 --speed 60   # play it in live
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
- `packages/fixtures`: two scripted matches, with made-up teams, used by tests, replays and the demo.
- `apps/server`: stores the log in SQLite and pushes changes to every open screen.
- `apps/renderer`: draws graphics in a browser, frame by frame, and turns them into files.
- `apps/web`: the screens, and the demo's stand-in for the server.
- `scripts`: command-line tools.

## How it works

The log of events is the only thing stored. `deriveMatch(setup, events)` rebuilds everything else from it: score, stats, players on the pitch, possession and timeline. Mistakes are fixed by adding an `amend` or `void` event, never by editing or deleting. Anything unusual, such as too many subs, gives a warning but still counts.

## Licence

[MIT](LICENSE). The Barlow fonts are under the SIL Open Font License.
