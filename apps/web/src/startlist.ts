import type { DressageSetup, Entrant } from '@touchline/core'

type Movement = DressageSetup['movements'][number]
const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/**
 * Reads a pasted start list, one pair per line: "12 Imogen Vale, Harbour Light". A tab or " on "
 * also works between rider and horse. Pairs without a number take the next free one.
 */
export function parseEntrants(text: string): Entrant[] {
  const rows = lines(text).map((line) => {
    const [, number, rest] = /^#?(\d{1,3})[\s.,:)-]+(.+)$/.exec(line) ?? [
      undefined,
      undefined,
      line,
    ]
    const [rider = '', ...horse] = rest!.split(/\s*[,\t]\s*|\s+on\s+/)
    return { number: number ? Number(number) : undefined, rider, horse: horse.join(', ') }
  })
  const used = new Set(rows.map((r) => r.number))
  let next = 1
  return rows.map(({ number, ...pair }) => {
    if (number !== undefined) return { number, ...pair }
    while (used.has(next)) next++
    used.add(next)
    return { number: next, ...pair }
  })
}
export const entrantsText = (all: readonly Entrant[]) =>
  all.map((e) => `${e.number} ${e.rider}, ${e.horse}`).join('\n')

/** Reads "1-6 7A 7B 8-12". Anything that isn't a fence is kept, so that it can be explained. */
export const parseFences = (text: string): string[] =>
  text
    .toUpperCase()
    .replace(/\s*[-–]\s*/g, '-')
    .split(/[\s,]+/)
    .filter(Boolean)
    .flatMap((part) => {
      const range = /^(\d{1,2})-(\d{1,2})$/.exec(part)
      if (!range) return [part]
      const [from, to] = [Number(range[1]), Number(range[2])]
      return to < from ? [part] : Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
    })

/** Reads one movement per line, with its coefficient at the end: "Half-pass left x2". */
export const parseMovements = (text: string, collective = false): Movement[] =>
  lines(text).map((line) => {
    const m = /^(.+?)\s*[x×]\s*(\d)$/i.exec(line)
    return {
      name: m ? m[1]! : line,
      times: m ? Number(m[2]) : 1,
      ...(collective && { collective: true as const }),
    }
  })
export const movementsText = (all: readonly Movement[]) =>
  all.map((m) => `${m.name}${m.times > 1 ? ` x${m.times}` : ''}`).join('\n')
