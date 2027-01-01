import {
  sportOf,
  type CardKind,
  type FoulKind,
  type EventBody,
  type MatchEvent,
  type MatchSetup,
  type Player,
  type Team,
  type TeamSheet,
} from '@touchline/core'

/** Reads "23:42" as milliseconds. */
export const mmss = (text: string): number => {
  const [m, s] = text.split(':').map(Number)
  return (m! * 60 + s!) * 1000
}

/** Writes a believable log: real time moves with the match clock, plus stoppages and breaks. */
export class MatchScript {
  readonly events: MatchEvent[] = []
  #setup: MatchSetup
  #wall: number
  #period: string | null = null
  #clock = 0

  constructor(setup: MatchSetup, kickOff: string) {
    this.#setup = setup
    this.#wall = Date.parse(kickOff)
  }

  /** Lets real time pass while the match clock stands still. */
  wait(seconds: number): this {
    this.#wall += seconds * 1000
    return this
  }

  start(period: string): this {
    this.#period = period
    this.#clock = sportOf(this.#setup).periods.find((p) => p.id === period)!.startMs
    this.#push({ type: 'period', action: 'start' })
    return this
  }

  end(clock: string): this {
    return this.at(clock, { type: 'period', action: 'end' })
  }

  at(clock: string, ...entries: EventBody[]): this {
    const next = mmss(clock)
    if (next < this.#clock) throw new Error(`Script goes backwards at ${clock}`)
    this.#wall += next - this.#clock
    this.#clock = next
    for (const entry of entries) this.#push(entry)
    return this
  }

  /** Clock stops, real time passes, clock restarts. */
  stoppage(clock: string, seconds: number, ...during: EventBody[]): this {
    this.at(clock, { type: 'clock', action: 'stop' }, ...during)
    return this.wait(seconds).at(clock, { type: 'clock', action: 'start' })
  }

  /** Voids the latest matching entry. */
  void(clock: string, match: (e: MatchEvent) => boolean): this {
    return this.at(clock, { type: 'void', target: this.#find(match) })
  }

  amend(
    clock: string,
    match: (e: MatchEvent) => boolean,
    changes: Extract<MatchEvent, { type: 'amend' }>['changes'],
  ): this {
    return this.at(clock, { type: 'amend', target: this.#find(match), changes })
  }

  #find(match: (e: MatchEvent) => boolean): string {
    const found = this.events.findLast(match)
    if (!found) throw new Error('Script corrects something that is not there')
    return found.id
  }

  #push(entry: EventBody) {
    const seq = this.events.length + 1
    this.events.push({
      ...entry,
      id: `${this.#setup.id}-${seq}`,
      matchId: this.#setup.id,
      seq,
      at: new Date(this.#wall).toISOString(),
      period: this.#period,
      clockMs: this.#clock,
    } as MatchEvent)
  }
}

export const score = (team: Team, kind: string, player?: number): EventBody => ({
  type: 'score',
  team,
  kind,
  ...(player === undefined ? {} : { player }),
})
export const card = (team: Team, kind: CardKind, player?: number): EventBody => ({
  type: 'card',
  team,
  kind,
  ...(player === undefined ? {} : { player }),
})
export const foul = (team: Team, kind: FoulKind, player?: number): EventBody => ({
  type: 'foul',
  team,
  kind,
  ...(player === undefined ? {} : { player }),
})
export const sub = (team: Team, off: number, on: number): EventBody => ({
  type: 'sub',
  team,
  off,
  on,
})
export const tally = (team: Team, stat: string): EventBody => ({ type: 'tally', team, stat })
export const ball = (team: Team | null): EventBody => ({ type: 'possession', team })
export const kick = (team: Team, player: number, scored: boolean): EventBody => ({
  type: 'shootout',
  team,
  player,
  scored,
})

export const sheet = (
  name: string,
  shortName: string,
  colour: string,
  starting: number,
  names: string[],
): TeamSheet => {
  const squad: Player[] = names.map((n, i) => ({ number: i + 1, name: n }))
  return { name, shortName, colour, squad, starters: squad.slice(0, starting).map((p) => p.number) }
}
