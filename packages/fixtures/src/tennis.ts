import type { PointWay, Team, TennisBody, TennisEvent, TennisSetup } from '@touchline/core'

export const tennisSetup: TennisSetup = {
  id: 'val-lin-tennis',
  sport: 'tennis',
  teams: {
    home: { name: 'Vale', colour: '#0f766e', players: ['Imogen Vale'] },
    away: { name: 'Lindqvist', colour: '#b45309', players: ['Rosa Lindqvist'] },
  },
}

/** Writes a tennis log in real time: 30 seconds to a point, and a minute more between games. */
export class TennisScript {
  readonly events: TennisEvent[] = []
  #id: string
  #wall: number

  constructor(id: string, start: string) {
    this.#id = id
    this.#wall = Date.parse(start)
  }

  add(entry: TennisBody): this {
    const seq = this.events.length + 1
    const at = new Date(this.#wall).toISOString()
    this.events.push({
      ...entry,
      id: `${this.#id}-${seq}`,
      matchId: this.#id,
      seq,
      at,
    } as TennisEvent)
    return this
  }
  wait(seconds: number): this {
    this.#wall += seconds * 1000
    return this
  }

  /**
   * Plays points for a side that is serving, one letter each.
   * Won by the server: s plain, a ace, w winner. Won by the receiver: r plain, v winner,
   * u the server's unforced error, d double fault. A 2 before it means a second serve.
   */
  play(server: Team, points: string): this {
    const other: Team = server === 'home' ? 'away' : 'home'
    for (const [, second, letter] of points.matchAll(/(2?)([sawrvud])/g)) {
      const how = ways[letter!]
      this.wait(30).add({
        type: 'point',
        team: 'saw'.includes(letter!) ? server : other,
        ...(how && { how }),
        ...((second || how === 'doubleFault') && { serve: 2 }),
      })
    }
    return this
  }
}
const ways: Record<string, PointWay | undefined> = {
  a: 'ace',
  w: 'winner',
  v: 'winner',
  u: 'unforced',
  d: 'doubleFault',
}

/** Games that are used again and again, so that the totals can be worked out by counting them. */
const games = {
  love: 'asws',
  fifteen: 'su2ssw',
  thirty: 'sdw2rss',
  deuce: 'srsrsrss',
  saved: 'rrssrsss',
  broken: 'rvsrsv',
  last: 'ssv2sw',
}
type Game = keyof typeof games

const script = new TennisScript(tennisSetup.id, '2027-03-13T14:00:00.000Z')
script.add({ type: 'start', team: 'home' })

/** Sides take turns to serve, a minute apart. */
function set(first: Team, ...played: Game[]) {
  let server = first
  for (const game of played) {
    script.play(server, games[game]).wait(60)
    server = server === 'home' ? 'away' : 'home'
  }
}

/** Vale 6-4, 6-7(5), 6-4 Lindqvist. */
set(
  'home',
  ...(['fifteen', 'love', 'thirty', 'fifteen', 'love'] as const),
  ...(['deuce', 'fifteen', 'thirty', 'fifteen', 'broken'] as const),
)
script.add({ type: 'highlight', note: 'Long rally' })
set(
  'home',
  ...(['saved', 'fifteen', 'broken', 'thirty', 'fifteen', 'broken'] as const),
  ...(['love', 'fifteen', 'deuce', 'love', 'fifteen', 'fifteen'] as const),
)
// The tie-break. Vale serves the first point, then each serves two.
script.play('home', 's').play('away', 'ss').play('home', 'rs').play('away', 'rs')
script.play('home', 'ss').play('away', 'ss').play('home', 'r').wait(60)
set(
  'away',
  ...(['fifteen', 'fifteen', 'broken', 'deuce', 'thirty'] as const),
  ...(['love', 'fifteen', 'thirty', 'thirty', 'last'] as const),
)

export const tennisEvents = script.events
