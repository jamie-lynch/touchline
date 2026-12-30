# Touchline

Plan: `docs/plan.html`. Progress: `README.md`.

- `npm test`, `npm run typecheck`, `npm run format:check` must pass before committing.
- The event log is the only source of truth. Never store or send a derived total as if it were data.
- Corrections are `amend` and `void` events. Don't edit or delete logged events.
- `packages/core` stays pure: no I/O, and no reading the current time. Pass `now` in.
- Sport differences belong in `packages/core/src/sports.ts`, not in `if (sport === ...)` checks.
- `clockMs` is the displayed clock, so it restarts at 40:00 or 45:00 after half-time. Use `playedMs` for durations that can cross a break.
- Warnings never block the operator. Only `eventErrors` can reject an event.
- TypeScript runs directly in Node, so no enums or parameter properties, and imports include `.ts`.
