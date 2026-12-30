# Touchline

Live match data for rugby and football. One person logs the match as it happens, and every graphic, stat, highlight timecode and report is worked out from that one log.

The full plan is in [docs/plan.html](docs/plan.html). Open it in a browser.

## Progress

1. **Rules and test matches: done.** Scoring, clock, cards, subs, possession and corrections for both sports.
2. Server and operating screen
3. Live graphics
4. Review and clip list
5. Stills and video
6. Match report

## Try it

Needs Node 22.18 or later.

```sh
npm install
npm test
npm run replay -- rugby      # print a scripted match and its final stats
npm run replay -- football
```

## Layout

- `packages/core`: the rules. Sport settings, event types, and the function that turns a log into a match.
- `packages/fixtures`: two scripted matches, with made-up teams, used by tests and replays.
- `scripts`: command-line tools.

## How it works

The log of events is the only thing stored. `deriveMatch(setup, events)` rebuilds everything else from it: score, stats, players on the pitch, possession and timeline. Mistakes are fixed by adding an `amend` or `void` event, never by editing or deleting. Anything unusual, such as too many subs, gives a warning but still counts.
