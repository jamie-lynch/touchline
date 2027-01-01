import { DOUBLE_ZERO, shirt, type Player } from '@touchline/core'

const read = (text: string) => (text === '00' ? DOUBLE_ZERO : Number(text))

/**
 * Reads a pasted squad, one player per line: "14 Reid", "14. Reid", "Reid 14" or just "Reid".
 * Players without a number take the next free one.
 */
export function parseSquad(text: string): Player[] {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const before = /^#?(\d{1,2})[\s.,:)-]+(.+)$/.exec(line)
      if (before) return { number: read(before[1]!), name: before[2]!.trim() }
      const after = /^(.+?)[\s,(#-]+(\d{1,2})\)?$/.exec(line)
      if (after) return { number: read(after[2]!), name: after[1]!.trim() }
      return { number: undefined, name: line }
    })
  const used = new Set(lines.map((l) => l.number))
  let next = 1
  return lines.map(({ number, name }) => {
    if (number !== undefined) return { number, name }
    while (used.has(next)) next++
    used.add(next)
    return { number: next, name }
  })
}

export const squadText = (squad: Player[]): string =>
  squad.map((p) => `${shirt(p.number)} ${p.name}`).join('\n')
