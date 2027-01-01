# Touchline

Plan: `docs/plan.html`. Progress: `README.md`.

- `npm test`, `npm run typecheck`, `npm run format:check` must pass before committing.
- The event log is the only source of truth. Never store or send a derived total as if it were data.
- Corrections are `amend` and `void` events. Don't edit or delete logged events.
- `packages/core` stays pure: no I/O, and no reading the current time. Pass `now` in.
- Each sport has a shape, `timed`, `tennis`, `field` or `cricket`, described by the `Shape` interface in `packages/core/src/shape.ts`. Shared code goes through `shapeOf(setup)` and never assumes a clock, teams of numbered players, or a score that adds up. Only screens and graphics made for one shape may check `match.shape`.
- In tennis, log who won each point and nothing that follows from it. Games, sets, server and chances come from `deriveTennis`. A point logged late says which entry it goes `after`.
- In cricket, log each ball, who comes in and who bowls, and nothing that follows from them. Strike, overs, figures, targets and results come from `deriveCricket`. A ball doesn't say who faced or bowled it, so pass the state to `describe` and `colour` to get names.
- In field sports, every entry says which `entrant` and `round` it belongs to. Penalties, percentages, eliminations by rule and placings come from `deriveField`. Scoring is in `jumping.ts` and `dressage.ts`. Numbers, and the order of movements and judges, identify things in the log, so they can't change once it has started.
- Differences between timed sports belong in `packages/core/src/sports.ts`, not in `if (sport === ...)` checks. A new sport also needs a scripted match in `packages/fixtures`, with its results worked out by hand in `matches.test.ts`, and a place to play in `apps/web/src/Background.tsx`.
- Write scores with `resultText`, `sideScore` or `headlineScore`, and clocks with `showClock`. Gaelic scores are goals and points (1-12), and the hockey clock counts down. The log always counts up.
- `clockMs` is the displayed clock, so each period starts from its usual reading (40:00 or 45:00 after half-time) however long the last one ran. Use `playedMs` for durations that can cross a break.
- Write shirt numbers with `shirt` and read them with `parseShirt`. Basketball has both 0 and 00, and 0 is falsy, so compare with `undefined`.
- Warnings never block the operator. Only `eventErrors` can reject an event.
- TypeScript runs directly in Node, so no enums or parameter properties, and imports include `.ts`.
- `./scripts/up.sh` builds and starts it in Docker, including in a cloud session. Then `npm run e2e` checks every sport through the real screens. Run it after changing `apps/`.
- Keyboard logic is in `apps/web/src/entry.ts` and the other `-entry.ts` files, and saving is in `apps/web/src/client.ts`. All are free of React, so test them directly.
- Screens run by shortcut use `keepKeysFree` from `apps/web/src/keys.ts`. Nothing but a text field or dialog may keep focus, or the keys stop working.
- Graphics never animate by themselves: no CSS transitions, animations or timers in `packages/graphics`. Movement comes only from the `timing` prop, so video export can draw any frame.
- The output page goes to air. It must never show a loading or error message.
- What is on air, and the sync marks and clip choices, are stored separately from the event log, because they are choices and not match data.
- Clips are placed by an entry's real time (`at`), unless its match time was corrected. Then the clock history decides. See `packages/core/src/video.ts`. Its expected timecodes are worked out by hand, so don't regenerate them from output.
- API behaviour goes in `packages/service`, which runs both in Node and in the browser for the demo. `apps/server` only connects it to the network.
- Links and page addresses go through `href` and `currentPath` in `apps/web/src/router.ts`, because the demo keeps its paths after a `#`. After changing `apps/web`, run `npm run e2e:demo` as well.
- `apps/renderer` keeps nothing. It opens `/match/:id/render`, asks for one frame at a time through `window.touchline`, and sends back a file. The queue is in `apps/server/src/exports.ts`.
- Don't give a container the hostname `app`. Chromium forces HTTPS on it, because `.app` is an HTTPS-only domain.
- Report templates and the fact check are in `packages/core/src/report.ts`. The check compares a report with `reportFacts`, so anything Claude may use must be in there. It flags, and never blocks.
- Claude's reports come from `apps/server/src/writer.ts`. Tests use a stand-in for the API, so they never spend money.
