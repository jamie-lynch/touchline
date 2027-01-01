import type { OnAir } from './graphics.ts'
import type { Contest, ContestEvent } from './shape.ts'
import type { Video } from './video.ts'

/** Messages the server pushes to connected screens. */
export type LiveMessage =
  /** now is the server's time, so every screen can agree on the clock. */
  | {
      type: 'sync'
      setup: Contest
      events: ContestEvent[]
      air: OnAir
      video: Video
      now: string
    }
  | { type: 'event'; event: ContestEvent }
  | { type: 'setup'; setup: Contest }
  | { type: 'air'; air: OnAir }
  | { type: 'video'; video: Video }
