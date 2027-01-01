import {
  cricketEventSchema,
  deriveCricket,
  newCricketSchema,
  cricketer,
  standingBalls,
  type BallEntry,
  type CricketEvent,
  type CricketFact,
  type CricketSetup,
  type CricketState,
} from './cricket.ts'
import {
  bowlerText,
  cricketExtras,
  cricketFacts,
  cricketHeadline,
  cricketKnown,
  cricketStats,
  cricketStory,
  describeCricket,
} from './cricket-report.ts'
import { opponent, type Team } from './events.ts'
import { zodMessages } from './messages.ts'
import type { ClipSource, Shape } from './shape.ts'

const columns = ['Innings', 'Over', 'Batter', 'Bowler', 'Runs', 'Action', 'Score'] as const

/** The side an entry belongs to. A wicket belongs to the side that took it. */
function sideOf(e: CricketFact, state?: CricketState): Team | undefined {
  if ('team' in e) return e.team
  const batting = state?.sides.get(e.id)
  if (!batting || e.type === 'highlight' || e.type === 'revise' || e.type === 'end')
    return undefined
  return e.type === 'bowler' || (e.type === 'ball' && e.wicket) ? opponent(batting) : batting
}
const boundary = ({ event: e }: BallEntry) => e.boundary === true && !e.off && e.delivery !== 'wide'
/** A wicket, or a batter or bowler reaching something. */
const big = (e: BallEntry) => e.out !== null || e.feats.length > 0 || e.won

/** Two sides taking turns to bat, with every ball logged. */
export const cricket: Shape<CricketSetup, CricketEvent, CricketState> & {
  sports: { id: 'cricket'; name: string }[]
} = {
  id: 'cricket',
  sports: [{ id: 'cricket', name: 'Cricket' }],
  schema: newCricketSchema,
  sportName: () => 'Cricket',
  title: ({ teams }) => `${teams.home.name} v ${teams.away.name}`,
  colours: ({ teams }) => [teams.home.colour, teams.away.colour],
  colour(setup, e, state) {
    const t = sideOf(e as CricketFact, state)
    return t && setup.teams[t].colour
  },
  people: 'teams',
  words: () => ({
    captions: 'Wickets, new batters, fifties and hundreds',
    all: 'Show every ball, and voided entries',
    missed: 'To add a missed ball, open the one before it.',
    sync: 'the first ball',
  }),
  read(_, body) {
    const parsed = cricketEventSchema.safeParse(body)
    return parsed.success ? { event: parsed.data } : { errors: zodMessages(parsed.error) }
  },
  fixed(current, next) {
    // Everything else is worked out again, but a player in the log has to keep their number.
    for (const t of ['home', 'away'] as const) {
      const gone = current.teams[t].squad.find(
        (p) => !next.teams[t].squad.some((n) => n.number === p.number),
      )
      if (gone) return `${gone.name} can’t be taken off once the match has entries`
    }
    return null
  },
  derive: deriveCricket,
  headline: cricketHeadline,
  standing: (_, events) => standingBalls(events).facts,
  describe: (setup, e, state) => describeCricket(setup, e as CricketFact, state),
  when: (_, state, e) => state.byId.get(e.id)?.over ?? '',
  captions: (setup, state) =>
    state.facts.flatMap((e) => {
      const entry = state.byId.get(e.id)
      if (e.type !== 'batter' && !(entry && (big(entry) || boundary(entry)))) return []
      const t = sideOf(e, state)
      return [
        {
          id: e.id,
          seq: e.seq,
          when: entry?.over ?? '',
          what: describeCricket(setup, e, state),
          colour: t ? setup.teams[t].colour : '#000000',
          // Fours and sixes come too often to line up by themselves.
          worth: !entry || big(entry),
        },
      ]
    }),
  fulls: ({ teams: { home, away } }) => [
    { key: 'S', label: 'Score', cue: { type: 'score' } },
    { key: 'F', label: `${home.name} batting`, cue: { type: 'batting', team: 'home' } },
    { key: 'J', label: `${away.name} batting`, cue: { type: 'batting', team: 'away' } },
    { key: 'G', label: `${home.name} bowling`, cue: { type: 'bowling', team: 'home' } },
    { key: 'K', label: `${away.name} bowling`, cue: { type: 'bowling', team: 'away' } },
    { key: 'D', label: 'Match stats', cue: { type: 'stats' } },
    { key: 'T', label: 'Partnerships', cue: { type: 'timeline' } },
    { key: 'L', label: `${home.name} line-up`, cue: { type: 'lineup', team: 'home' } },
    { key: 'P', label: `${away.name} line-up`, cue: { type: 'lineup', team: 'away' } },
  ],
  clips(setup, events) {
    const state = deriveCricket(setup, events)
    return state.facts.map((e): ClipSource => {
      const entry = state.byId.get(e.id)
      const i = entry && state.innings[entry.innings]!
      const t = sideOf(e, state)
      const what = describeCricket(setup, e, state)
      return {
        event: e,
        time: Date.parse(e.at),
        // Every ball can have a clip, but only boundaries and what mattered start with one.
        use: entry ? big(entry) || boundary(entry) : e.type === 'highlight' ? true : null,
        when: entry?.over ?? '',
        what,
        result: entry ? `${entry.runs}–${entry.wickets}` : '',
        ...(t && { colour: setup.teams[t].colour }),
        cells:
          entry && i
            ? {
                Innings: `${setup.teams[i.team].name}${i.super ? ', Super Over' : ''}`,
                Over: entry.over,
                Batter: entry.batter === null ? '' : cricketer(setup, i.team, entry.batter),
                Bowler:
                  entry.bowler === null ? '' : cricketer(setup, opponent(i.team), entry.bowler),
                Runs: entry.total,
                Action: what,
                Score: `${entry.runs}–${entry.wickets}`,
              }
            : { Action: e.type === 'highlight' ? 'Highlight' : what },
      }
    })
  },
  columns: () => columns,
  story: cricketStory,
  extras: cricketExtras,
  facts: cricketFacts,
  known: cricketKnown,
  result: (setup, state) => ({
    ...(state.result ?? { winner: null, by: null }),
    innings: state.innings.map((i) => ({
      team: i.team,
      superOver: i.super,
      runs: i.runs,
      wickets: i.wickets,
      balls: i.balls,
      extras: i.extras,
      batters: i.batters,
      bowlers: i.bowlers.map((b) => ({
        ...b,
        name: cricketer(setup, opponent(i.team), b.player),
        figures: bowlerText(b),
      })),
    })),
    stats: cricketStats(state),
  }),
}
