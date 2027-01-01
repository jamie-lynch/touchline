import type { Course, Entrant, Entry, JumpingSetup, Placing, RideFact } from './field.ts'
import { courseOf, placed } from './field.ts'

/** Table A. Every figure here follows from the faults and the time. */
export interface JumpScore {
  /** What each fault cost, by the id of its entry. */
  costs: Map<string, number>
  faults: number
  timeFaults: number
  total: number
  refusals: number
  timeMs: number | null
  /** Out under the rules, without anyone having to say so. */
  eliminated: boolean
}

/** One penalty for each second started beyond the time allowed. */
export const timeFaults = (timeMs: number, { allowedMs }: Course) =>
  Math.max(0, Math.ceil((timeMs - allowedMs) / 1000))

export function scoreJumping(
  setup: JumpingSetup,
  round: 1 | 2,
  facts: readonly RideFact[],
): JumpScore {
  const course = courseOf(setup, round)
  const costs = new Map<string, number>()
  let refusals = 0
  for (const f of facts) {
    if (f.type !== 'fault') continue
    if (f.kind === 'refusal') refusals++
    // Where a third refusal is what eliminates, the second costs double.
    const cost = f.kind !== 'refusal' || refusals === 1 ? 4 : refusals < setup.refusals ? 8 : 0
    costs.set(f.id, cost)
  }
  const finish = facts.findLast((f) => f.type === 'finish')
  const timeMs = finish?.timeMs ?? null
  const faults = [...costs.values()].reduce((a, b) => a + b, 0)
  const late = timeMs === null ? 0 : timeFaults(timeMs, course)
  return {
    costs,
    faults,
    timeFaults: late,
    total: faults + late,
    refusals,
    timeMs,
    eliminated: refusals >= setup.refusals || (timeMs ?? 0) > course.allowedMs * 2,
  }
}

/** Fewest penalties first. Pairs in the jump-off are placed by that, ahead of everyone else. */
export const rankJumping =
  (setup: JumpingSetup, jumpingOff: readonly Entrant[]) =>
  (rides: Entry[]): Placing[] => {
    const keys = (p: Entry): number[] => {
      const { ride, jumpOff } = p
      const first = ride.jump!
      if (jumpOff?.status === 'done')
        return [first.total, 0, jumpOff.jump!.total, jumpOff.jump!.timeMs!]
      // Still to jump off, then out of the jump-off, each sharing a place.
      if (jumpOff?.status === 'out') return [first.total, 2, 0, 0]
      if (jumpOff || jumpingOff.includes(p.entrant)) return [first.total, 1, 0, 0]
      return [first.total, 3, 0, setup.againstClock ? first.timeMs! : 0]
    }
    return placed(rides, (a, b) => {
      const [x, y] = [keys(a), keys(b)]
      return x.map((v, i) => v - y[i]!).find((d) => d !== 0) ?? 0
    })
  }
