import {
  changeAir,
  derive,
  deriveMatch,
  offAir,
  type MatchEvent,
  type Sport,
} from '@touchline/core'
import { fixtures, timedFixtures } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import { captionContent, fullContent, textOn, timedBug as bugContent } from '../src/content.ts'
import { bugContent as anyBug, type Match } from '../src/content.ts'
import { advance, IN_MS, OUT_MS, reveal, settled, still, type Layer } from '../src/layer.ts'

const MIN = 60_000
/** The match as it stood after the last entry that passes the test, at a clock reading. */
function at(sport: Sport['id'], until: (e: MatchEvent) => boolean, clockMs?: number) {
  const { setup, events } = timedFixtures[sport]
  const sofar = events.slice(0, events.findIndex(until) + 1)
  const state = deriveMatch(setup, sofar)
  return {
    shape: 'timed' as const,
    setup,
    events: sofar,
    state,
    clockMs: clockMs ?? state.clock.readingMs,
  }
}
const is =
  (type: string, period: string, extra: object = {}) =>
  (e: MatchEvent) =>
    e.type === type &&
    e.period === period &&
    Object.entries(extra).every(([k, v]) => (e as Record<string, unknown>)[k] === v)

describe('score bug', () => {
  it('counts down the sin bin', () => {
    const m = at('rugby', is('card', 'first'), 39 * MIN)
    const bug = bugContent(m)
    expect(bug.teams.home.note).toBe('14 players 9:00')
    expect(bug.teams.away.note).toBe('')
    expect(bug).toMatchObject({ clock: '39:00', phase: '1st', added: '' })
  })

  it('runs past 40 in rugby but holds at 45 in football', () => {
    expect(bugContent(at('rugby', is('period', 'first'), 41 * MIN))).toMatchObject({
      clock: '41:00',
      added: '',
    })
    expect(bugContent(at('football', is('period', 'first'), 46.5 * MIN))).toMatchObject({
      clock: '45:00',
      added: '+1:30',
    })
  })

  it('names each stage of the match', () => {
    const stage = (until: (e: MatchEvent) => boolean) => bugContent(at('football', until)).phase
    expect(bugContent(at('football', () => false)).phase).toBe('')
    expect(stage(is('period', 'first', { action: 'end' }))).toBe('HT')
    expect(stage(is('period', 'second', { action: 'end' }))).toBe('FT')
    expect(stage(is('period', 'extraSecond', { action: 'end' }))).toBe('AET')
    expect(bugContent(at('football', is('fullTime', 'shootout')))).toMatchObject({
      phase: 'Pens',
      pens: '4–3',
      clock: '',
    })
    expect(bugContent(at('rugby', is('fullTime', 'second')))).toMatchObject({ phase: 'FT' })
  })
})

describe('captions', () => {
  const rugby = at('rugby', is('fullTime', 'second'))
  const find = (m: typeof rugby, n: number) => m.state.timeline[n]!.event.id

  it('shows the scorer, and the score at that moment', () => {
    expect(captionContent(rugby, { type: 'event', eventId: find(rugby, 0) })).toMatchObject({
      number: 14,
      title: 'Reid',
      detail: "Try, Harbour 10'",
      result: 'HAR 5–0 NOR',
    })
  })

  it('has nothing to show for a voided entry', () => {
    const voided = [...rugby.state.voided][0]!
    expect(captionContent(rugby, { type: 'event', eventId: voided })).toBeNull()
  })

  it('shows a second yellow as a sending off', () => {
    const cards = rugby.state.timeline.filter((t) => t.secondCard)
    expect(captionContent(rugby, { type: 'event', eventId: cards[0]!.event.id })).toMatchObject({
      card: 'red',
      detail: "Second yellow, sent off, Northgate 71'",
    })
  })
})

describe('full screen', () => {
  it('lists own goals under the team they counted for', () => {
    const m = at('football', is('fullTime', 'shootout'))
    const c = fullContent(m, { type: 'score' })
    if (c.kind !== 'score') throw new Error()
    expect(c.teams.home.scorers).toEqual([
      { label: 'Goals', names: "Bell 13', Teale 119'" },
      { label: 'Penalty', names: "Bell 64'" },
    ])
    expect(c.teams.away.scorers).toEqual([
      { label: 'Goals', names: "Kerr 34', 98'" },
      { label: 'Own goal', names: "Frost 45+2'" },
    ])
  })

  it('leaves out stats nobody logged', () => {
    const c = fullContent(at('football', is('fullTime', 'shootout')), { type: 'stats' })
    if (c.kind !== 'stats') throw new Error()
    expect(c.rows[0]).toMatchObject({ label: 'Possession', home: '59%', away: '41%' })
    expect(c.rows.map((r) => r.label)).toContain('Corners')
    const early = fullContent(at('football', is('period', 'first')), { type: 'stats' })
    expect(early.kind === 'stats' && early.rows).toEqual([])
  })
})

describe('motion', () => {
  const show = (key: string, content = key) => ({ key, content })
  const none: Layer<string> = settled(null)

  it('swaps one graphic for another by way of an empty screen', () => {
    let l = advance(none, show('a'), 0)
    l = advance(l, show('b'), 5000)
    expect(l).toMatchObject({ shown: { key: 'a' }, outAt: 5000 })
    l = advance(l, show('b'), 5000 + OUT_MS - 1)
    expect(l.shown?.key).toBe('a')
    l = advance(l, show('b'), 5000 + OUT_MS)
    expect(l).toMatchObject({ shown: { key: 'b' }, inAt: 5000 + OUT_MS, outAt: null })
  })

  it('updates in place, but freezes on the way out', () => {
    let l = advance(none, show('a', 'Vale'), 0)
    l = advance(l, show('a', 'Sharp'), 1000)
    expect(l).toMatchObject({ shown: { content: 'Sharp' }, inAt: 0, outAt: null })
    l = advance(l, null, 2000)
    l = advance(l, show('a', 'Other'), 2100)
    expect(l.shown?.content).toBe('Sharp')
  })

  it('runs from hidden to shown to hidden', () => {
    expect(reveal({ t: 0, out: null })).toBe(0)
    expect(reveal({ t: IN_MS, out: null }, 300)).toBe(1)
    expect(reveal(still)).toBe(1)
    expect(reveal({ t: 9999, out: OUT_MS })).toBe(0)
    // Cleared before it finished arriving: no jump.
    expect(reveal({ t: 200, out: 0 })).toBe(reveal({ t: 200, out: null }))
  })
})

describe('on air', () => {
  const now = new Date('2027-01-16T15:00:00.000Z')
  const name = { type: 'name', name: 'Ann Ode', role: 'Commentator' } as const
  it('shows either a caption or a full screen, never both', () => {
    const caption = changeAir(offAir, { slot: 'caption', cue: name, holdMs: 8000 }, now)
    expect(caption.caption?.until).toBe('2027-01-16T15:00:08.000Z')
    const full = changeAir(caption, { slot: 'full', cue: { type: 'stats' } }, now)
    expect(full).toMatchObject({ caption: null, full: { cue: { type: 'stats' } } })
    expect(changeAir(full, { slot: 'caption', cue: name }, now).full).toBeNull()
    expect(changeAir(full, { slot: 'caption', cue: null }, now).full).not.toBeNull()
  })
})

it('puts readable text on any team colour', () => {
  expect(textOn('#ffffff')).toBe('#0b1420')
  expect(textOn('#ffd400')).toBe('#0b1420')
  expect(textOn('#1c4fa3')).toBe('#ffffff')
  expect(textOn('#000000')).toBe('#ffffff')
})

describe('timeline', () => {
  const rows = (sport: Sport['id'], period: string) => {
    const full = fullContent(at(sport, is('fullTime', period)), { type: 'timeline' })
    return full.kind === 'timeline' ? full.rows.map(({ id: _, ...r }) => r) : []
  }
  it('folds a conversion into its try', () => {
    const all = rows('rugby', 'second')
    expect(all[0]).toEqual({ team: 'home', minute: "10'", text: 'Try, Reid', score: '7–0' })
    expect(all.some((r) => r.text.startsWith('Conversion'))).toBe(false)
    expect(all.at(-1)).toMatchObject({ team: 'away', text: 'Try, Tanner', score: '24–19' })
  })
  it('puts an own goal under the team it counted for, and shows a second yellow as red', () => {
    const all = rows('football', 'shootout')
    expect(all).toContainEqual({
      team: 'away',
      minute: "45+2'",
      text: 'Own goal, Frost',
      score: '1–2',
    })
    expect(all.filter((r) => r.text === 'Moss').map((r) => r.card)).toEqual(['yellow', 'red'])
  })
})

describe('sports with their own ways of showing things', () => {
  it('counts the hockey clock down', () => {
    const bug = bugContent(at('hockey', is('card', 'q4'), 52 * MIN))
    expect(bug).toMatchObject({ clock: '8:00', added: '', phase: 'Q4' })
    expect(bug.teams.away.note).toBe('10 players 8:00')
    expect(bugContent(at('hockey', is('period', 'q2', { action: 'end' }))).phase).toBe('HT')
  })
  it('writes Gaelic scores as goals and points', () => {
    const m = at('gaelic', is('fullTime', 'second'))
    expect(bugContent(m).teams).toMatchObject({ home: { score: '2-8' }, away: { score: '1-10' } })
    const last = m.state.timeline.findLast((t) => t.event.type === 'score')!
    expect(captionContent(m, { type: 'event', eventId: last.event.id })).toMatchObject({
      result: 'HAR 2-8 NOR 1-10',
    })
  })
  it('shows points scored in a row together, until there are too many to read', () => {
    const rows = (type: string, period: string, extra = {}) => {
      const full = fullContent(at('gaelic', is(type, period, extra)), { type: 'timeline' })
      return full.kind === 'timeline' ? full.rows.map(({ id: _, ...r }) => r) : []
    }
    const half = rows('period', 'first', { action: 'end' })
    expect(half).toHaveLength(9)
    expect(half[0]).toEqual({
      team: 'home',
      minute: "3'",
      text: 'Point, Ronan',
      score: '0-1 to 0-0',
    })
    expect(half[5]).toEqual({ team: 'away', minute: "25'", text: '3 points', score: '1-3 to 0-5' })
    expect(rows('fullTime', 'second').map((r) => r.text)).toEqual([
      'Goal, Shiel',
      'Keogh',
      'Dolan',
      'Penalty, Shiel',
      'Goal, Lavin',
      'Keogh',
    ])
  })
  it('says a match won by golden point went to extra time', () => {
    expect(bugContent(at('league', is('fullTime', 'extraFirst'))).phase).toBe('AET')
  })
})

describe('basketball', () => {
  it('counts team fouls on the bug, and says when they give free throws', () => {
    const m = at('basketball', is('foul', 'q4', { player: 33 }))
    const { teams } = bugContent(m)
    expect(teams.home.note).toBe('Fouls 1')
    expect(teams.away.note).toBe('Fouls 4, bonus to HAR')
  })
  it('tells a game of many scores by its runs, foul-outs and quarters', () => {
    const full = fullContent(at('basketball', is('fullTime', 'ot1')), { type: 'timeline' })
    expect(
      full.kind === 'timeline' && full.rows.map((r) => `${r.minute} ${r.team} ${r.text}`),
    ).toEqual([
      'Q1 home Won by Harbour',
      "15' away 10 in a row",
      'Q2 away Won by Northgate',
      'Q3 home Won by Harbour',
      "36' home 8 in a row",
      "37' away Quill out on fouls",
      'Q4 home Won by Harbour',
      'OT home Won by Harbour',
    ])
  })
})

describe('field sports', () => {
  const at = (sport: 'jumping' | 'dressage', count: number, clockMs = 0) => {
    const { setup, events } = fixtures[sport]
    return { ...derive(setup, events.slice(0, count)), clockMs } as Match
  }
  it('shows the pair in the arena, and what they have to beat', () => {
    // Reyes, with a fence down.
    expect(anyBug(at('jumping', 6, 45_678))).toMatchObject({
      number: '27',
      name: 'Tomas Reyes',
      score: '4',
      clock: '45.6',
      notes: ['Copper Kettle', 'To beat: Imogen Vale 0 / 74.31'],
    })
    expect(anyBug(at('dressage', 3))).toMatchObject({ name: 'Clara Voss', score: '69.167%' })
    expect(anyBug(at('jumping', 0))).toMatchObject({ name: 'Harbour Grand Prix', notes: [] })
  })
  it('captions a pair coming in, and how they did', () => {
    const { events } = fixtures.jumping
    const caption = (type: string, n: number, upTo = events.length) =>
      captionContent(at('jumping', upTo), {
        type: 'event',
        eventId: events.filter((e) => e.type === type)[n]!.id,
      })
    expect(caption('enter', 0)).toMatchObject({
      number: 12,
      title: 'Imogen Vale',
      detail: 'Harbour Light',
    })
    expect(caption('finish', 0, 3)).toMatchObject({
      detail: 'Harbour Light, now 1st',
      result: '0 / 74.31',
    })
    expect(caption('out', 0)).toMatchObject({ title: 'Jonah Price', result: 'Retired' })
    // A second refusal ends the ride without anything else being logged.
    expect(caption('fault', 3)).toMatchObject({ title: 'Hana Ito', result: 'Eliminated' })
    expect(caption('fault', 0)).toBe(null)
  })
  it('lists placings and who is next', () => {
    expect(fullContent(at('jumping', 7), { type: 'startlist' })).toMatchObject({
      rows: [{ name: 'Rosa Lindqvist' }, {}, {}, {}, {}, {}],
    })
    expect(
      fullContent(at('jumping', fixtures.jumping.events.length), { type: 'score' }),
    ).toMatchObject({
      phase: 'Final',
      heads: ['First round', 'Jump-off'],
      rows: [{ mark: '1st', values: ['0', '0 / 39.86'] }, {}, {}, {}, {}, {}],
    })
  })
})

describe('cricket', () => {
  const { setup, events } = fixtures.cricket
  const full = derive(setup, events)
  const entries = full.shape === 'cricket' ? full.state.entries : []
  const at = (count = events.length) =>
    ({ ...derive(setup, events.slice(0, count)), clockMs: 0 }) as Match
  /** Just after a ball, counted from the start of an innings. */
  const after = (innings: number, over: string) => {
    const e = entries.findLast((x) => x.innings === innings && x.over === over)!.event
    return { id: e.id, match: at(events.findIndex((x) => x.id === e.id) + 1) }
  }
  it('shows both batters, the bowler and the over so far', () => {
    expect(anyBug(after(0, '1.4').match)).toMatchObject({
      shortName: 'HAR',
      score: '18–0',
      overs: '1.4',
      batters: [
        { name: 'Vale', runs: '7', balls: '5', facing: true },
        { name: 'Reyes', runs: '10', balls: '5', facing: false },
      ],
      bowler: { name: 'Sato', figures: '0–12' },
      balls: ['4', 'wd', '1', '.', '6'],
      notes: ['Run rate 10.80'],
    })
  })
  it('clears the over once the next bowler is on, and says what is needed', () => {
    const { match } = after(1, '8.6')
    expect(anyBug(match)).toMatchObject({ balls: ['6', '1', '6', '1', 'W', '4'] })
    const next = at(events.indexOf(match.events.at(-1) as never) + 2)
    expect(anyBug(next)).toMatchObject({
      balls: [],
      bowler: { name: 'Hart', figures: '1–11' },
      notes: ['Need 21 from 6 balls'],
    })
  })
  it('announces a free hit, the target and the result', () => {
    expect(anyBug(after(0, '3.1').match)).toMatchObject({ notes: ['Run rate 12.00'] })
    const noBall = entries.find((e) => e.event.delivery === 'noBall')!.event
    const free = at(events.findIndex((e) => e.id === noBall.id) + 1)
    expect(anyBug(free)).toMatchObject({ notes: ['Free hit', 'Run rate 10.67'] })
    expect(anyBug(after(0, '9.6').match)).toMatchObject({ batters: [], notes: ['Target 130'] })
    expect(anyBug(at())).toMatchObject({ notes: ['Harbour beat Northgate by 7 runs'] })
    expect(anyBug(at(0))).toMatchObject({ score: '', notes: [] })
  })
  it('captions wickets, fifties, hat-tricks and new batters', () => {
    const caption = (innings: number, over: string) => {
      const { id, match } = after(innings, over)
      return captionContent(match, { type: 'event', eventId: id })
    }
    expect(caption(0, '2.2')).toMatchObject({
      title: 'Reyes',
      number: 7,
      detail: 'c Voss b Dunne',
      result: '10 from 7',
    })
    expect(caption(0, '9.3')).toMatchObject({
      title: 'Ito',
      detail: '50 from 16 balls',
      result: 'HAR 124–4',
    })
    expect(caption(1, '9.6')).toMatchObject({ title: 'Hart', detail: 'A hat-trick' })
    expect(caption(0, '0.4')).toMatchObject({ title: 'Reyes', detail: 'Four' })
    expect(caption(0, '0.1')).toBeNull()
    const batter = events.find((e) => e.type === 'batter')!
    expect(captionContent(at(), { type: 'event', eventId: batter.id })).toMatchObject({
      title: 'Vale',
      detail: 'In to bat for Harbour',
    })
  })
  it('shows scorecards, and something sensible before anyone has played', () => {
    expect(fullContent(at(), { type: 'batting', team: 'away' })).toMatchObject({
      title: 'Northgate',
      phase: '122–7 (10 overs)',
      rows: { length: 8 },
    })
    expect(fullContent(at(), { type: 'bowling', team: 'home' })).toMatchObject({
      rows: [
        { name: 'Brandt', values: ['2', '0', '22', '0'] },
        { name: 'Osei', values: ['2', '1', '7', '2'] },
        { name: 'Tully', values: ['2', '0', '30', '0'] },
        { name: 'Kone', values: ['2', '0', '33', '0'] },
        { name: 'Hart', values: ['2', '0', '24', '4'] },
      ],
    })
    expect(fullContent(at(0), { type: 'batting', team: 'home' })).toMatchObject({
      rows: [],
      empty: 'Yet to bat',
    })
    expect(fullContent(at(0), { type: 'score' })).toMatchObject({ rows: { length: 2 } })
  })
})
