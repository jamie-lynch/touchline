import { isCricket } from './cricket.ts'
import { cricket } from './cricket-shape.ts'
import { isField } from './field.ts'
import { field } from './field-shape.ts'
import type { AnyShape, Contest, ContestEvent, Derived, NewContest } from './shape.ts'
import { isTennis, tennis } from './tennis.ts'
import { timed } from './timed.ts'

export const shapeOf = (setup: Pick<Contest, 'sport'>): AnyShape =>
  (isTennis(setup)
    ? tennis
    : isField(setup)
      ? field
      : isCricket(setup)
        ? cricket
        : timed) as AnyShape

export function derive(setup: Contest, events: readonly ContestEvent[]): Derived {
  const shape = shapeOf(setup)
  return { shape: shape.id, setup, events, state: shape.derive(setup, events) } as Derived
}

/** Every sport, in the order they are offered. */
export const sportNames: { id: Contest['sport']; name: string }[] = [
  ...timed.sports,
  ...cricket.sports,
  ...tennis.sports,
  ...field.sports,
]

/** Checks what someone has set up, whichever sport it says it is. */
export function readContest(body: unknown) {
  const sport = (body as { sport?: Contest['sport'] } | null)?.sport
  const known = sportNames.find((s) => s.id === sport)
  return shapeOf({ sport: known?.id ?? 'rugby' }).schema.safeParse(body) as ReturnType<
    AnyShape['schema']['safeParse']
  > & { data?: NewContest }
}
