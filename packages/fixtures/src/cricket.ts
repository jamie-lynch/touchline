import type {
  Ball,
  CricketBody,
  CricketEvent,
  CricketSetup,
  Dismissal,
  Team,
  Wicket,
} from '@touchline/core'

const side = (names: string) =>
  names.split(', ').map((p) => {
    const [number, name] = p.split(' ')
    return { number: Number(number), name: name! }
  })
const home = side(
  '1 Vale, 7 Reyes, 10 Okafor, 18 Ito, 22 Price, 5 Doyle, 33 Hart, 8 Brandt, 45 Osei, 66 Tully, 99 Kone, 12 Farrow',
)
const away = side(
  '3 Archer, 9 Novak, 14 Voss, 21 Tanner, 6 Lind, 27 Marsh, 11 Quill, 30 Sato, 4 Dunne, 77 Frost, 50 Bell, 13 Hale',
)
const starters = (squad: typeof home) => squad.slice(0, 11).map((p) => p.number)

export const cricketSetup: CricketSetup = {
  id: 'har-nor-cricket',
  sport: 'cricket',
  teams: {
    home: {
      name: 'Harbour',
      shortName: 'HAR',
      colour: '#b3122b',
      squad: home,
      starters: starters(home),
    },
    away: {
      name: 'Northgate',
      shortName: 'NOR',
      colour: '#1c4fa3',
      squad: away,
      starters: starters(away),
    },
  },
  settings: { overs: 10, superOver: true },
}

const hows: Record<string, Dismissal> = {
  b: 'bowled',
  c: 'caught',
  lbw: 'lbw',
  ro: 'runOut',
  st: 'stumped',
  hw: 'hitWicket',
}

/** Writes a cricket log in real time: 40 seconds to a ball, and a minute more between overs. */
export class CricketScript {
  readonly events: CricketEvent[] = []
  #id: string
  #wall: number

  constructor(id: string, start: string) {
    this.#id = id
    this.#wall = Date.parse(start)
  }

  add(entry: CricketBody): this {
    const seq = this.events.length + 1
    const at = new Date(this.#wall).toISOString()
    this.events.push({
      ...entry,
      id: `${this.#id}-${seq}`,
      matchId: this.#id,
      seq,
      at,
    } as CricketEvent)
    return this
  }
  wait(seconds: number): this {
    this.#wall += seconds * 1000
    return this
  }
  innings(team: Team, first: number, second: number): this {
    return this.add({ type: 'innings', team })
      .add({ type: 'batter', player: first })
      .add({ type: 'batter', player: second })
  }

  /**
   * One over, a word for each ball. Runs are written as they come: . 1 4 6, 5wd, nb, nb4, 1lb, 2b.
   * 4 and 6 are boundaries. A wicket follows a colon, W:c14 being caught by number 14, and
   * +3 after it brings in the next batter: W:lbw+5, or 1:ro21~1+22 for number 1 run out.
   */
  over(bowler: number, balls: string): this {
    this.add({ type: 'bowler', player: bowler })
    for (const word of balls.split(' ')) {
      const m = /^(W|\.|nb\d?|\d?(?:wd|lb|b)?)(?::([a-z]+)(\d+)?(?:~(\d+))?)?(?:\+(\d+))?$/.exec(
        word,
      )!
      const [, what, how, fielder, out, next] = m as unknown as string[]
      const digits = Number(/\d/.exec(what!)?.[0] ?? 0)
      const wide = what!.endsWith('wd')
      const runs = wide && digits ? digits - 1 : digits
      const ball: Omit<Ball, 'id' | 'matchId' | 'seq' | 'at'> = {
        type: 'ball',
        runs,
        ...(wide && { delivery: 'wide' as const }),
        ...(what!.startsWith('nb') && { delivery: 'noBall' as const }),
        ...(what!.endsWith('lb') && { off: 'legBye' as const }),
        ...(/^\db$/.test(what!) && { off: 'bye' as const }),
        ...((runs === 4 || runs === 6) && { boundary: true as const }),
        ...(how && {
          wicket: {
            how: hows[how]!,
            ...(out && { out: Number(out) }),
            ...(fielder && { fielder: Number(fielder) }),
          } satisfies Wicket,
        }),
      }
      this.wait(40).add(ball)
      if (next) this.wait(50).add({ type: 'batter', player: Number(next) })
    }
    return this.wait(60)
  }
}

const script = new CricketScript(cricketSetup.id, '2027-06-12T17:30:00.000Z')

/** Harbour 129-5. */
script
  .innings('home', 1, 7)
  .over(11, '. . 1 4 . 1')
  .over(30, '4 wd 1 . 6 1 .')
  .over(4, '1 W:c14+10 . 4 1 2')
  .over(77, 'nb4 6 1 . 1lb 4 1')
  .over(50, '1 1 W:b+18 . 4 6')
  .over(11, '4 4 . 1 1 2')
  .over(30, '6 1 . 5wd 1 1:ro21~1+22 .')
  .over(4, 'W:lbw+5 2 1 4 1 .')
  .over(77, '6 6 1 4 1 2')
  .over(50, '1 6 6 W:st6+33 1 4')
  .wait(600)
/** Northgate 122-7, so Harbour win by 7 runs. */
script
  .innings('away', 3, 9)
  .over(8, '. 4 . 1 4 .')
  .over(45, '. W:b+14 . . 4lb .')
  .over(66, '6 4 1 1 . 4')
  .over(99, '1 wd 6 4 . 2 1')
  .over(33, '1 W:c33+21 1 4 4 1')
  .over(8, '4 6 1 . 2 .')
  .over(45, '1 1 W:c18+6 4 1 .')
  .over(66, '6 2 1 4 1 2b')
script.add({ type: 'highlight', note: 'Diving stop on the rope' })
script.over(99, '6 1 6 1 W:ro5+27 4').over(33, '6 1 6 W:c10+11 W:b+30 W:b')

export const cricketEvents = script.events
