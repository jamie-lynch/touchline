import {
  checkReport,
  cricketStats,
  deriveCricket,
  describeCricket,
  newVideo,
  oversText,
  reportFacts,
  shapeOf,
  videoLog,
  writeReport,
  type CricketEvent,
  type CricketSetup,
} from '@touchline/core'
import { cricketEvents, CricketScript, cricketSetup } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'

const setup = (settings: Partial<CricketSetup['settings']> = {}): CricketSetup => ({
  ...cricketSetup,
  settings: { ...cricketSetup.settings, ...settings },
})
const play = (
  write: (s: CricketScript) => unknown,
  settings?: Partial<CricketSetup['settings']>,
) => {
  const script = new CricketScript('t', '2027-06-12T17:30:00.000Z')
  write(script)
  return deriveCricket(setup(settings), script.events)
}
const opening = (s: CricketScript) => s.innings('home', 1, 7)
const codes = (s: { warnings: { code: string }[] }) => s.warnings.map((w) => w.code)

/** Worked out by hand from the script, ball by ball. */
describe('the scripted match', () => {
  const state = deriveCricket(cricketSetup, cricketEvents)
  const [first, second] = state.innings as [(typeof state.innings)[0], (typeof state.innings)[0]]
  const card = (i: typeof first) =>
    i.batters.map((b) => [b.player, b.runs, b.balls, b.fours, b.sixes, b.out?.how ?? b.status])

  it('adds up both innings', () => {
    expect([first.runs, first.wickets, first.balls]).toEqual([129, 5, 60])
    expect([second.runs, second.wickets, second.balls]).toEqual([122, 7, 60])
    expect(first.extras).toEqual({ wides: 6, noBalls: 1, byes: 0, legByes: 1, penalties: 0 })
    expect(second.extras).toEqual({ wides: 1, noBalls: 0, byes: 2, legByes: 4, penalties: 0 })
    expect(state.result).toEqual({ winner: 'home', by: 'by 7 runs' })
    expect(state.warnings).toEqual([])
  })
  it('gives every batter their runs and balls', () => {
    expect(card(first)).toEqual([
      [1, 24, 18, 2, 1, 'runOut'],
      [7, 10, 7, 2, 0, 'caught'],
      [10, 22, 10, 3, 1, 'bowled'],
      [18, 51, 17, 2, 6, 'stumped'],
      [22, 0, 1, 0, 0, 'lbw'],
      [5, 13, 7, 2, 0, 'in'],
      [33, 1, 1, 0, 0, 'in'],
    ])
    expect(card(second)).toEqual([
      [3, 5, 6, 1, 0, 'bowled'],
      [9, 54, 21, 7, 3, 'caught'],
      [14, 2, 7, 0, 0, 'caught'],
      [21, 16, 11, 1, 1, 'runOut'],
      [6, 31, 11, 2, 3, 'caught'],
      [27, 7, 2, 0, 1, 'in'],
      [11, 0, 1, 0, 0, 'bowled'],
      [30, 0, 1, 0, 0, 'bowled'],
    ])
  })
  it('charges each bowler with what was theirs', () => {
    const figures = (i: typeof first) =>
      i.bowlers.map((b) => [b.player, b.balls, b.maidens, b.runs, b.wickets])
    expect(figures(first)).toEqual([
      [11, 12, 0, 18, 0],
      [30, 12, 0, 27, 0],
      [4, 12, 0, 16, 2],
      [77, 12, 0, 37, 0],
      [50, 12, 0, 30, 2],
    ])
    // Number 45's first over cost four leg byes, which still makes it a maiden.
    expect(figures(second)).toEqual([
      [8, 12, 0, 22, 0],
      [45, 12, 1, 7, 2],
      [66, 12, 0, 30, 0],
      [99, 12, 0, 33, 0],
      [33, 12, 0, 24, 4],
    ])
  })
  it('follows partnerships and the fall of wickets', () => {
    expect(first.stands.map((s) => s.runs)).toEqual([20, 27, 36, 0, 41, 5])
    expect(second.stands.map((s) => s.runs)).toEqual([9, 36, 25, 35, 17, 0, 0])
    expect(first.falls.map((f) => `${f.runs}-${f.wicket} ${oversText(f.balls)}`)).toEqual([
      '20-1 2.2',
      '47-2 4.3',
      '83-3 6.5',
      '83-4 7.1',
      '124-5 9.4',
    ])
  })
  it('notices fifties and the hat-trick', () => {
    expect(state.entries.flatMap((e) => e.feats.map((f) => [e.over, f.player, f.what]))).toEqual([
      ['9.3', 18, '50 from 16 balls'],
      ['5.2', 9, '50 from 18 balls'],
      ['9.6', 33, 'a hat-trick'],
    ])
  })
  it('compares the sides', () => {
    expect(Object.fromEntries(cricketStats(state).map((s) => [s.id, s.values]))).toMatchObject({
      fours: { home: 11, away: 11 },
      sixes: { home: 8, away: 8 },
      extras: { home: 8, away: 7 },
      rate: { home: 12.9, away: 12.2 },
      stand: { home: 41, away: 36 },
    })
  })
  it('writes a report with nothing in it that the log doesn’t have', () => {
    const report = writeReport(cricketSetup, cricketEvents)
    expect(report).toContain('# Harbour beat Northgate by 7 runs')
    expect(report).toContain('| Reyes | c Voss b Dunne | 10 | 7 | 2 | 0 |')
    expect(checkReport(cricketSetup, cricketEvents, report)).toEqual([])
    expect(reportFacts(cricketSetup, cricketEvents)).toContain('bowled by Osei | . W . . 4lb .')
    const wrong = 'Ito made 51 as Harbour reached 131-5. Smith took 2-16.'
    expect(checkReport(cricketSetup, cricketEvents, wrong).map((d) => d.text)).toEqual([
      '131-5',
      'Smith',
    ])
  })
  it('suggests clips of wickets, boundaries and highlights', () => {
    const used = videoLog(cricketSetup, cricketEvents, newVideo).filter((r) => r.clip?.use)
    // 12 wickets, 22 fours, 16 sixes and a highlight.
    expect(used.length).toBe(12 + 22 + 16 + 1)
  })
})

describe('strike', () => {
  const facing = (balls: string) => play((s) => opening(s).over(11, balls)).current!.ends[0]
  it('changes with odd runs, and not for a boundary', () => {
    expect([facing('1'), facing('2'), facing('4'), facing('3')]).toEqual([7, 1, 1, 7])
  })
  it('changes with runs taken off a wide or a no-ball, but not for the extra run itself', () => {
    expect([facing('wd'), facing('2wd'), facing('nb'), facing('nb1')]).toEqual([1, 7, 1, 7])
  })
  it('changes at the end of an over, which wides and no-balls don’t count towards', () => {
    expect(facing('. . . . wd nb .')).toBe(1)
    expect(facing('. . . . wd nb . .')).toBe(7)
    expect(facing('. . . . . 1')).toBe(1)
  })
  it('goes to the new batter, unless the over has just finished', () => {
    expect(facing('. W:c3+10')).toBe(10)
    expect(facing('. . . . . W:b+10')).toBe(7)
  })
  it('depends on the end where a run out happened', () => {
    // After one run number 1 is at the bowler's end, so is out heading back to the striker's.
    expect(facing('1:ro3~1+10')).toBe(10)
    // Number 7 is out at the bowler's end, which leaves number 1 facing.
    expect(facing('1:ro3~7+10')).toBe(1)
    const back = play((s) => {
      opening(s).add({ type: 'bowler', player: 11 })
      s.add({ type: 'ball', runs: 0, wicket: { how: 'runOut', end: 'striker' } })
      s.add({ type: 'batter', player: 10 })
    })
    expect(back.current!.ends).toEqual([10, 7])
  })
  it('can be put right by hand', () => {
    const s = play((s) => opening(s).over(11, '1').add({ type: 'facing', player: 1 }))
    expect(s.current!.ends).toEqual([1, 7])
  })
})

describe('extras and dismissals', () => {
  it('charges wides and no-balls to the bowler, and byes to nobody', () => {
    const { current: i } = play((s) => opening(s).over(11, '5wd nb4 2b 3lb nb'))
    expect(i!.runs).toBe(5 + 5 + 2 + 3 + 1)
    expect(i!.bowlers[0]).toMatchObject({ runs: 11, balls: 2 })
    // A wide isn't a ball faced, but a no-ball is.
    expect(i!.batters[0]).toMatchObject({ runs: 4, balls: 3, fours: 1 })
  })
  it('keeps a free hit until a fair ball has been bowled', () => {
    const free = (balls: string) => play((s) => opening(s).over(11, balls)).current!.freeHit
    expect([free('nb'), free('nb wd'), free('nb wd 1'), free('wd')]).toEqual([
      true,
      true,
      false,
      false,
    ])
  })
  it('warns when nobody could have been out that way, but still believes the operator', () => {
    const bowled = play((s) => opening(s).over(11, 'nb W:b+10'))
    expect(codes(bowled)).toEqual(['not-out'])
    expect(bowled.warnings[0]!.message).toBe('Nobody can be out bowled off a free hit')
    expect(bowled.current!.wickets).toBe(1)
    expect(codes(play((s) => opening(s).over(11, 'nb 1:ro3+10')))).toEqual([])
    expect(codes(play((s) => opening(s).over(11, 'wd:st6+10')))).toEqual([])
    expect(codes(play((s) => opening(s).over(11, 'wd:c6+10')))).toEqual(['not-out'])
  })
  it('doesn’t credit the bowler with a run out', () => {
    const { current } = play((s) => opening(s).over(11, 'W:ro3+10 W:hw+5'))
    expect(current!.bowlers[0]!.wickets).toBe(1)
    expect(current!.wickets).toBe(2)
  })
  it('lets a batter who retired hurt come back, but counts one who chose to go', () => {
    const s = play((s) =>
      opening(s)
        .over(11, '4')
        .add({ type: 'leave', player: 1, how: 'hurt' })
        .add({ type: 'batter', player: 10 })
        .add({ type: 'leave', player: 7, how: 'out' })
        .add({ type: 'batter', player: 1 }),
    )
    expect(codes(s)).toEqual([])
    expect(s.current).toMatchObject({ wickets: 1, ends: [10, 1] })
    expect(s.current!.batters[0]).toMatchObject({ player: 1, runs: 4, status: 'in' })
  })
})

describe('bowling', () => {
  it('asks for a bowler each over, and says when one can’t bowl', () => {
    const s = play((s) => opening(s).over(11, '. . . . . .'))
    expect(s.need).toBe('bowler')
    const again = play((s) => opening(s).over(11, '. . . . . .').over(11, '.'))
    expect(codes(again)).toEqual(['twice'])
    // Ten overs allow two each.
    const many = play((s) => {
      opening(s)
      for (const b of [11, 30, 11, 30, 11]) s.over(b, '. . . . . .')
    })
    expect(codes(many)).toEqual(['most-overs'])
  })
  it('gives nobody a maiden for an over that two shared', () => {
    const s = play((s) => opening(s).over(11, '. . .').over(30, '. . .'))
    expect(s.current!.bowlers.map((b) => [b.balls, b.maidens])).toEqual([
      [3, 0],
      [3, 0],
    ])
    expect(s.need).toBe('bowler')
  })
})

describe('results', () => {
  const short = { overs: 1 }
  const first = (s: CricketScript, balls: string) => opening(s).over(11, balls)
  const chase = (s: CricketScript, balls: string) => s.innings('away', 3, 9).over(8, balls)

  it('ends the match as soon as the target is passed', () => {
    const s = play((s) => chase(first(s, '1 1 1 1 1 .'), '. 6 4'), short)
    expect(s.result).toEqual({ winner: 'away', by: 'by 10 wickets with 4 balls left' })
    expect(codes(s)).toEqual(['closed'])
    expect(s.current!.runs).toBe(6)
  })
  it('ends an innings when the side is all out', () => {
    const s = play(
      (s) =>
        opening(s)
          .over(11, '4 W:b+10 W:b+18 W:b+22 W:b+5 W:b+33')
          .over(30, 'W:b+8 W:b+45 W:b+66 W:b+99 W:b'),
      { overs: 5 },
    )
    expect(s.current).toMatchObject({ runs: 4, wickets: 10, closed: 'all out' })
    expect([s.need, s.next]).toEqual(['innings', 'away'])
  })
  it('settles a tie with Super Overs, in the right order and with two wickets each', () => {
    const tied = (s: CricketScript) => chase(first(s, '1 . . . . .'), '1 . . . . .')
    const level = play(tied, short)
    expect([level.result, level.need, level.next]).toEqual([null, 'innings', 'away'])
    expect(play(tied, { ...short, superOver: false }).result).toEqual({ winner: null, by: '' })

    const again = (s: CricketScript) =>
      tied(s)
        .innings('away', 3, 9)
        .over(8, '4 W:b+14 W:b')
        .innings('home', 1, 7)
        .over(11, '4 . . . . .')
    const twice = play(again, short)
    expect([twice.result, twice.next]).toEqual([null, 'home'])
    const s = play(
      (s) =>
        again(s).innings('home', 1, 7).over(11, '6 . . . . .').innings('away', 3, 9).over(8, '1'),
      short,
    )
    // Both bowled in the Super Over before, and number 9 is unbeaten but 3 was out in it.
    expect(codes(s)).toEqual(['super-bowler', 'super-out', 'super-bowler'])
    const won = play(
      (s) =>
        again(s).innings('home', 1, 7).over(30, '1 . . . . .').innings('away', 9, 21).over(33, '6'),
      short,
    )
    expect(codes(won)).toEqual([])
    expect(won.result).toEqual({ winner: 'away', by: 'in the Super Over' })
  })
  it('uses a target the umpires set, and says so', () => {
    const s = play(
      (s) =>
        first(s, '6 6 6 6 6 6')
          .over(30, '6')
          .add({ type: 'end', what: 'innings' })
          .innings('away', 3, 9)
          .add({ type: 'revise', overs: 1, target: 12 })
          .over(8, '4 . . . . .'),
      { overs: 2 },
    )
    expect(s.result).toEqual({ winner: 'home', by: 'by 7 runs, with a revised target' })
  })
  it('has no result when it is abandoned', () => {
    const s = play((s) => first(s, '1').add({ type: 'end', what: 'match' }), short)
    expect([s.result, s.finished]).toEqual([{ winner: null, by: 'No result' }, true])
  })
  it('gives penalty runs to either side, even one that hasn’t batted', () => {
    const s = play(
      (s) =>
        first(s.add({ type: 'penalty', team: 'home' }), '1')
          .add({ type: 'penalty', team: 'away' })
          .add({ type: 'end', what: 'innings' })
          .innings('away', 3, 9),
      short,
    )
    expect(s.innings.map((i) => [i.runs, i.extras.penalties])).toEqual([
      [6, 5],
      [5, 5],
    ])
    expect(s.current!.target).toBe(7)
  })
})

describe('corrections', () => {
  const script = () =>
    opening(new CricketScript('t', '2027-06-12T17:30:00.000Z')).over(11, '1 4 . 1')
  const fix = (e: object): CricketEvent[] => {
    const { events } = script()
    return [
      ...events,
      { matchId: 't', seq: 99, at: events[0]!.at, id: 'fix', ...e } as CricketEvent,
    ]
  }
  const runs = (events: CricketEvent[]) =>
    deriveCricket(setup(), events).current!.batters.map((b) => b.runs)
  const ball = script().events.find((e) => e.type === 'ball')!

  it('move every later run to whoever was really facing', () => {
    expect(runs(script().events)).toEqual([1, 5])
    expect(runs(fix({ type: 'amend', target: ball.id, changes: { runs: 2 } }))).toEqual([7, 0])
  })
  it('put a missed ball where it was bowled', () => {
    const events = fix({ type: 'ball', runs: 1, after: ball.id })
    const state = deriveCricket(setup(), events)
    // Number 7 takes the missed single, so number 1 faces the four and the last run.
    expect(runs(events)).toEqual([6, 1])
    expect(state.entries.map((e) => e.event.id).indexOf('fix')).toBe(1)
  })
  it('can take a wicket away', () => {
    const wicket = { how: 'bowled' }
    const out = fix({ type: 'amend', target: ball.id, changes: { wicket } })
    expect(deriveCricket(setup(), out).current!.wickets).toBe(1)
    const back = [...out, { ...out.at(-1)!, id: 'x', seq: 100, changes: { wicket: null } }]
    expect(deriveCricket(setup(), back as CricketEvent[]).current!.wickets).toBe(0)
  })
  it('can’t take a player who is in the log off the team', () => {
    const shape = shapeOf(cricketSetup)
    const { home } = cricketSetup.teams
    const without = { ...home, squad: home.squad.slice(0, -1) }
    const next = { ...cricketSetup, teams: { ...cricketSetup.teams, home: without } }
    expect(shape.fixed(cricketSetup, next)).toBe(
      'Farrow can’t be taken off once the match has entries',
    )
    expect(shape.fixed(next, cricketSetup)).toBeNull()
  })
})

it('describes entries by name when the state is known', () => {
  const state = deriveCricket(cricketSetup, cricketEvents)
  const say = (over: string, innings: number) =>
    state.entries
      .filter((e) => e.over === over && e.innings === innings)
      .map((e) => describeCricket(cricketSetup, e.event, state))
  expect(say('0.3', 0)).toEqual(['1 run, Vale'])
  expect(say('1.2', 0)).toEqual(['Wide', '1 run, Reyes'])
  expect(say('6.5', 0)).toEqual(['1 run, Vale run out (Tanner), 24'])
  expect(say('9.3', 0)).toEqual(['Six, Ito, reaching 50 from 16 balls'])
  expect(say('9.6', 1)).toEqual(['Wicket, Sato b Hart, 0, a hat-trick for Hart'])
})
