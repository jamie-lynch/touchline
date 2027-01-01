import { fixtures, TennisScript } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import {
  checkReport,
  cueLabel,
  describeTennis,
  deriveTennis,
  newVideo,
  nextPenalty,
  reportFacts,
  setsText,
  shapeOf,
  toCsv,
  videoLog,
  writeReport,
  type TennisEvent,
  type TennisRules,
  type TennisSetup,
} from '../src/index.ts'

const { setup, events } = fixtures.tennis
const begin = () => new TennisScript('t', '2027-03-13T14:00:00.000Z')
const started = () => begin().add({ type: 'start', team: 'home' })
const withRules = (settings: Partial<TennisRules>): TennisSetup => ({ ...setup, settings })
/** Plays whole games to love, each won by the side named: h or a. */
const winGames = (script: TennisScript, winners: string) => {
  for (const w of winners)
    for (let i = 0; i < 4; i++) script.add({ type: 'point', team: w === 'h' ? 'home' : 'away' })
  return script
}
const winPoints = (script: TennisScript, winners: string) => {
  for (const w of winners) script.add({ type: 'point', team: w === 'h' ? 'home' : 'away' })
  return script
}

describe('tennis match, worked out by hand', () => {
  const state = deriveTennis(setup, events)
  const stat = (id: string) => {
    const s = state.stats.find((x) => x.id === id)!
    return s.text ?? s.values
  }

  it('finishes 6-4, 6-7(5), 6-4', () => {
    expect(setsText(state)).toBe('6–4, 6–7(5), 6–4')
    expect(state.winner).toBe('home')
    expect(state.warnings).toEqual([])
    // 189 points at 30 seconds, and a minute after each of the first 32 games: 126.5 minutes.
    expect(state.lengthMs).toBe(126.5 * 60_000)
  })

  it('breaks serve four times', () => {
    const breaks = state.entries.filter((e) => e.gain === 'break' || e.server.team !== e.winner)
    expect(breaks.filter((e) => e.gain === 'break').map((e) => [e.set, e.winner])).toEqual([
      [2, 'away'],
      [2, 'home'],
      [3, 'home'],
    ])
    // The other is the set point that ended the first set.
    expect(state.entries.filter((e) => e.gain === 'set').map((e) => e.winner)).toEqual([
      'home',
      'away',
    ])
  })

  /*
   * Vale served 6 games to 15, 3 to love, 2 to 30, 2 through deuce, 1 saving a break point, 1 that
   * was broken and the last. Lindqvist served 6, 2, 4, 1, 0 and 3. The tie-break was 5-7.
   * Points on serve: Vale 65 of 89, and 4 of 6 in the tie-break. Lindqvist 59 of 88, and 5 of 6.
   */
  it('counts points, and serves in and won', () => {
    expect(stat('points')).toEqual({ home: 65 + 29 + 5, away: 24 + 59 + 7 })
    // Second serves: 6 + 2×2 + 1 = 11 of 95, and 6 + 4×2 = 14 of 94.
    expect(stat('firstServes')).toEqual({ home: '88%', away: '85%' })
    // 62 of 84, and 58 of 80.
    expect(stat('firstWon')).toEqual({ home: '74%', away: '73%' })
    // 7 of 11, and 6 of 14.
    expect(stat('secondWon')).toEqual({ home: '64%', away: '43%' })
  })

  it('counts how points were won', () => {
    expect(stat('aces')).toEqual({ home: 3, away: 2 })
    expect(stat('doubleFaults')).toEqual({ home: 2, away: 4 })
    // Two break points in each broken game, and one that was saved.
    expect(stat('breaks')).toEqual({ home: '3 of 6', away: '1 of 3' })
    expect(stat('winners')).toEqual({ home: 12 + 6 + 3, away: 12 + 3 + 2 })
    expect(stat('unforced')).toEqual({ home: 6, away: 6 })
  })

  it('writes a report the fact check agrees with', () => {
    const report = writeReport(setup, events)
    expect(report).toContain('# Vale beat Lindqvist 6–4, 6–7(5), 6–4')
    expect(report).toContain('in 2 hours 6 minutes.')
    expect(checkReport(setup, events, report)).toEqual([])
    expect(checkReport(setup, events, 'Vale won 6–2 with 41 aces, said Brandt.')).toHaveLength(3)
    expect(reportFacts(setup, events)).toContain('Set 1 | Lindqvist serving | won by Vale')
  })

  it('picks clips for breaks, sets and the match', () => {
    const marks = [{ eventId: events[0]!.id, timecode: '10:00:00:00', recording: '' }]
    const rows = videoLog(setup, events, { ...newVideo, marks })
    const used = rows.filter((r) => r.clip?.use)
    // Three breaks, two sets and the match, and a highlight pressed a minute after the first set.
    expect(used.map((r) => r.result)).toEqual(['6–4', '', '1–2', '3–3', '6–7(5)', '2–1', '6–4'])
    expect(used[1]!.highlight).toBe('Long rally')
    expect(toCsv(setup, used).split('\r\n')[0]).toBe(
      '\uFEFFRecording,In,Out,Moment,Set,Games,Points,Server,Action,Point to,Won,Highlight,Note',
    )
  })

  it('names captions, and leaves out points that changed nothing', () => {
    const label = (id: string) => cueLabel(setup, events, { type: 'event', eventId: id })
    expect(label(state.entries.at(-1)!.event.id)).toBe('Set 3 Match, Vale')
    expect(label(state.entries[0]!.event.id)).toBe(null)
  })
})

describe('tennis scoring', () => {
  const play = (winners: string, s = setup) => deriveTennis(s, winPoints(started(), winners).events)

  it('calls points as an umpire would', () => {
    expect(play('h').points).toEqual({ home: '15', away: '0' })
    expect(play('hhhaaa').points).toEqual({ home: '40', away: '40' })
    expect(play('hhhaaaa').points).toEqual({ home: '40', away: 'Ad' })
    expect(play('hhhaaaah').points).toEqual({ home: '40', away: '40' })
    expect(play('hhhaaahh').score.games).toEqual({ home: 1, away: 0 })
  })

  it('can settle deuce with one point', () => {
    expect(play('hhhaaah', withRules({ noAd: true })).score.games).toEqual({ home: 1, away: 0 })
  })

  it('counts break, set and match points', () => {
    expect(play('aaa').chance).toEqual({ kind: 'break', team: 'away', count: 3 })
    expect(play('hhh').chance).toBe(null)
    expect(play('hhhaaaa').chance).toEqual({ kind: 'break', team: 'away', count: 1 })
    const serving = winGames(started(), 'hahahahah')
    expect(deriveTennis(setup, serving.events).chance).toBe(null)
    // 5-4, and receiving at 0-40: a break point too, but the set matters more.
    winPoints(serving, 'hhh')
    expect(deriveTennis(setup, serving.events).chance).toEqual({
      kind: 'set',
      team: 'home',
      count: 3,
    })
  })

  const level = 'hahahahahaha'
  const sixAll = () => winGames(started(), level)

  it('changes server in a tie-break after one point, then every two', () => {
    const script = sixAll()
    const servers = ['home']
    expect(deriveTennis(setup, script.events).server.team).toBe('home')
    for (const w of 'hahahahahah') {
      winPoints(script, w)
      servers.push(deriveTennis(setup, script.events).server.team)
    }
    expect(servers.map((s) => s[0]).join('')).toBe('haahhaahhaah')
  })

  it('wins a tie-break by two, and the other side then starts the next set', () => {
    const script = winPoints(sixAll(), 'hahahahahahah')
    expect(deriveTennis(setup, script.events).score.points).toEqual({ home: 7, away: 6 })
    winPoints(script, 'h')
    const state = deriveTennis(setup, script.events)
    expect(setsText(state)).toBe('7–6(6)')
    expect(state.server.team).toBe('away')
  })

  it.each([
    ['tiebreak', 'hhhhhhh', '7–6(0)'],
    ['tiebreak10', 'hhhhhhhhhh', '7–6(0)'],
    ['advantage', 'hhhhhhhh', '8–6'],
  ] as const)('final set by %s at six all', (finalSet, points, last) => {
    const script = winGames(started(), 'hhhhhh' + 'aaaaaa' + level)
    const rules = withRules({ finalSet })
    winPoints(script, points.slice(1))
    expect(deriveTennis(rules, script.events).winner).toBe(null)
    winPoints(script, 'h')
    expect(setsText(deriveTennis(rules, script.events))).toBe(`6–0, 0–6, ${last}`)
  })

  it('can play a tie-break to ten instead of the last set', () => {
    const script = winGames(started(), 'hhhhhhaaaaaa')
    winPoints(script, 'hhhhhhhhhaaaaaaaah')
    const state = deriveTennis(withRules({ finalSet: 'match10' }), script.events)
    expect(setsText(state)).toBe('6–0, 0–6, 10–8')
    expect(state.winner).toBe('home')
  })

  it('needs three sets in a best of five', () => {
    const script = winGames(started(), 'hhhhhhhhhhhh')
    expect(deriveTennis(withRules({ bestOf: 5 }), script.events).winner).toBe(null)
    expect(deriveTennis(setup, script.events).winner).toBe('home')
  })
})

describe('correcting a tennis match', () => {
  const seqOf = (script: TennisScript) => script.events.at(-1)!.seq
  const point = (script: TennisScript, n: number) =>
    script.events.filter((e) => e.type === 'point')[n]!.id

  it('moves everything after a point given to the wrong side', () => {
    // Given as hhhh, so home won the game. The first was really away's.
    const script = winPoints(started(), 'hhhhaa')
    script.add({ type: 'amend', target: point(script, 0), changes: { team: 'away' } })
    const state = deriveTennis(setup, script.events)
    // a h h h a a: 40-40 in the first game.
    expect(state.score.games).toEqual({ home: 0, away: 0 })
    expect(state.points).toEqual({ home: '40', away: '40' })
    expect(state.server.team).toBe('home')
    expect(seqOf(script)).toBe(8)
  })

  it('puts a missed point where it was played', () => {
    const script = winPoints(started(), 'hhha')
    const after = point(script, 2)
    script.add({ type: 'point', team: 'away', after })
    script.add({ type: 'point', team: 'home', how: 'ace', after })
    const { entries, score } = deriveTennis(setup, script.events)
    // h h h, then away, then the ace, which wins the game before the last point.
    expect(entries.map((e) => e.winner[0]).join('')).toBe('hhhaha')
    expect(score.games).toEqual({ home: 1, away: 0 })
    expect(score.points).toEqual({ home: 0, away: 1 })
  })

  it('undoes a void, and forgets how a point was won', () => {
    const script = started().add({ type: 'point', team: 'home', how: 'ace' })
    const id = point(script, 0)
    script.add({ type: 'void', target: id })
    expect(deriveTennis(setup, script.events).entries).toEqual([])
    script.add({ type: 'void', target: script.events.at(-1)!.id })
    script.add({ type: 'amend', target: id, changes: { how: null } })
    const { event } = deriveTennis(setup, script.events).entries[0]!
    expect(describeTennis(setup, event)).toBe('Point to Vale')
  })

  it('ignores arrival order and resends', () => {
    const shuffled = events.map((_, i) => events[(i * 7) % events.length]!)
    expect(new Set(shuffled).size).toBe(events.length)
    expect(deriveTennis(setup, [...shuffled, ...events.slice(0, 9)])).toEqual(
      deriveTennis(setup, events),
    )
  })
})

describe('doubles', () => {
  const side = (name: string, players: string[]) => ({ name, colour: '#123456', players })
  const doubles: TennisSetup = {
    ...setup,
    teams: {
      home: side('Vale / Ito', ['Vale', 'Ito']),
      away: side('Kerr / Oyelaran', ['Kerr', 'Oyelaran']),
    },
  }
  const servers = (script: TennisScript, games: string) => {
    const seen: string[] = []
    for (const g of games) {
      const { server } = deriveTennis(doubles, script.events)
      seen.push(doubles.teams[server.team].players[server.player - 1]!)
      winGames(script, g)
    }
    return seen
  }

  it('takes the four players in turn', () => {
    const script = begin().add({ type: 'start', team: 'home', player: 2 })
    expect(servers(script, 'hahah')).toEqual(['Ito', 'Kerr', 'Vale', 'Oyelaran', 'Ito'])
  })

  it('lets a pair change its order for a new set, but warns in the middle of one', () => {
    const script = winGames(started(), 'hhhhhh')
    script.add({ type: 'order', team: 'home', player: 2 })
    expect(deriveTennis(doubles, script.events).warnings).toEqual([])
    expect(servers(script, 'haha')).toEqual(['Ito', 'Kerr', 'Vale', 'Oyelaran'])
    script.add({ type: 'order', team: 'home', player: 1 })
    expect(deriveTennis(doubles, script.events).warnings.map((w) => w.code)).toEqual(['late'])
  })
})

describe('tennis warnings and endings', () => {
  it('moves from a warning to a point, then to a game', () => {
    const script = started()
    const next = () => nextPenalty(deriveTennis(setup, script.events), 'home')
    for (const kind of ['warning', 'point', 'game', 'game'] as const) {
      expect(next()).toBe(kind)
      script.add({ type: 'penalty', team: 'home', kind })
    }
    // The point makes it 0-15, and that game is then lost, and the next.
    expect(deriveTennis(setup, script.events).score.games).toEqual({ home: 0, away: 2 })
  })

  it('ends early, keeping the score as it was', () => {
    const script = winGames(started(), 'hhh').add({ type: 'end', team: 'home', reason: 'retired' })
    const state = deriveTennis(setup, script.events)
    expect([state.winner, state.finished]).toEqual(['away', true])
    const report = writeReport(setup, script.events)
    expect(report).toContain('Lindqvist beat Vale 0–3')
    expect(report).toContain('when Vale retired.')
  })

  it('warns, but never blocks', () => {
    const codes = (list: TennisEvent[]) => deriveTennis(setup, list).warnings.map((w) => w.code)
    expect(codes(winPoints(begin(), 'hh').events)).toEqual(['no-start'])
    const ace = { type: 'point', team: 'away', how: 'ace' } as const
    expect(codes(started().add(ace).events)).toEqual(['not-server'])
    expect(codes(winPoints(winGames(started(), 'h'.repeat(12)), 'a').events)).toEqual(['over'])
  })

  it('refuses entries that make no sense', () => {
    const read = (body: object) =>
      shapeOf(setup).read(setup, { id: 'x', matchId: 't', seq: 0, at: events[0]!.at, ...body })
    expect(read({ type: 'point', team: 'home' })).toHaveProperty('event')
    expect(read({ type: 'point', team: 'nobody' })).toHaveProperty('errors')
    expect(read({ type: 'score', team: 'home', kind: 'try' })).toHaveProperty('errors')
  })
})
