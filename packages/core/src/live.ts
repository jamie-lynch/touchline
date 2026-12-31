import type { MatchEvent } from './events.ts'
import type { OnAir } from './graphics.ts'
import type { MatchSetup } from './match.ts'

/** Messages the server pushes to connected screens. */
export type LiveMessage =
  /** now is the server's time, so every screen can agree on the clock. */
  | { type: 'sync'; setup: MatchSetup; events: MatchEvent[]; air: OnAir; now: string }
  | { type: 'event'; event: MatchEvent }
  | { type: 'setup'; setup: MatchSetup }
  | { type: 'air'; air: OnAir }
