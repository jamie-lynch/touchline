import type { MatchEvent } from './events.ts'
import type { MatchSetup } from './match.ts'

/** Messages the server pushes to connected screens. */
export type LiveMessage =
  | { type: 'sync'; setup: MatchSetup; events: MatchEvent[] }
  | { type: 'event'; event: MatchEvent }
  | { type: 'setup'; setup: MatchSetup }
