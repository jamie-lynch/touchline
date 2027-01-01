import type { DressageSetup, Entry, Placing, RideFact } from './field.ts'
import { placed } from './field.ts'

export interface TestScore {
  /** Marks for each movement, in order. null where there are none yet. */
  rows: ((number | null)[] | null)[]
  /** Each judge's percentage of the marks given so far. */
  judges: (number | null)[]
  /** The average of the judges, or null before the first mark. */
  percent: number | null
  /** Collective marks from every judge, with coefficients. */
  collective: number
  errors: number
  /** What the errors have cost so far, in words. */
  cost: string
  /** Marks still to come. */
  missing: number
  eliminated: boolean
}

/**
 * What each error of course costs, one after another. They add up, and one more than are listed
 * is elimination. National tests lose marks, and the others lose percentage points.
 */
export const errorCosts = {
  senior: { label: '2%, then eliminated', unit: '%', each: [2] },
  young: { label: '0.5%, 1%, then eliminated', unit: '%', each: [0.5, 1] },
  national: { label: '2 marks, 4 marks, then eliminated', unit: ' marks', each: [2, 4] },
} as const

/** Percentages are worked out to three decimal places, for each judge and then for the average. */
const round = (n: number) => Math.round(n * 1000 + 1e-6) / 1000
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)

export function scoreTest(setup: DressageSetup, facts: readonly RideFact[]): TestScore {
  const rows: TestScore['rows'] = setup.movements.map(() => null)
  for (const f of facts) if (f.type === 'marks') rows[f.movement] = f.marks
  const errors = facts.filter((f) => f.type === 'error').length
  const { unit, each } = errorCosts[setup.errors]
  const lost = sum(each.slice(0, errors))

  const given = (j: number, only?: 'collective') =>
    setup.movements.flatMap((m, i) => {
      const mark = rows[i]?.[j] ?? null
      return mark === null || (only && !m.collective) ? [] : [{ mark, times: m.times }]
    })
  const judges = setup.judges.map((_, j) => {
    const marks = given(j)
    if (marks.length === 0) return null
    const got = sum(marks.map((m) => m.mark * m.times))
    const most = sum(marks.map((m) => 10 * m.times))
    return round(unit === '%' ? round((got / most) * 100) - lost : ((got - lost) / most) * 100)
  })
  const known = judges.filter((p) => p !== null)
  return {
    rows,
    judges,
    percent: known.length ? round(sum(known) / known.length) : null,
    collective: sum(
      setup.judges.flatMap((_, j) => given(j, 'collective').map((m) => m.mark * m.times)),
    ),
    errors,
    cost: lost ? `${lost}${unit}` : '',
    missing: rows.reduce(
      (n, r) => n + (r ? r.filter((m) => m === null).length : setup.judges.length),
      0,
    ),
    eliminated: errors > each.length,
  }
}

/** Highest percentage first. Collective marks settle a tie for the first three places. */
export function rankDressage(rides: Entry[]): Placing[] {
  const percent = (p: Entry) => p.ride.test!.percent ?? -1
  const ahead = (p: Entry) => rides.filter((q) => percent(q) > percent(p)).length
  return placed(
    rides,
    (a, b) =>
      percent(b) - percent(a) ||
      (ahead(a) < 3 ? b.ride.test!.collective - a.ride.test!.collective : 0),
  )
}
