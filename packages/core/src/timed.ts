import { applyCorrections, eventErrors } from './corrections.ts'
import { describeEvent } from './describe.ts'
import { matchEventSchema, type FactEvent, type MatchEvent } from './events.ts'
import { formatMinute } from './format.ts'
import { newMatchSchema, settingsOf, sportOf, type MatchSetup } from './match.ts'
import { zodMessages } from './messages.ts'
import type { Shape } from './shape.ts'
import { sports, type Sport } from './sports.ts'
import { deriveMatch, type MatchState } from './state.ts'
import { headlineScore, tellStory, timedExtras, timedFacts, timedKnown } from './timed-report.ts'
import { timedClips, timedColumns } from './timed-video.ts'

/** Two teams and a match clock. */
export const timed: Shape<MatchSetup, MatchEvent, MatchState> & {
  sports: Pick<Sport, 'id' | 'name'>[]
} = {
  id: 'timed',
  sports: Object.values(sports).map(({ id, name }) => ({ id, name })),
  schema: newMatchSchema,
  sportName: (setup) => sportOf(setup).name,
  title: ({ teams }) => `${teams.home.name} v ${teams.away.name}`,
  colours: ({ teams }) => [teams.home.colour, teams.away.colour],
  people: 'teams',
  colour: ({ teams }, e) => ('team' in e && e.team ? teams[e.team].colour : undefined),
  words: (setup) => ({
    captions: sportOf(setup).fouls
      ? 'Scores, fouls and substitutions'
      : 'Scores, cards and substitutions',
    all: 'Show stats, clock and voided entries',
    sync: 'kick-off',
  }),
  read(setup, body) {
    const parsed = matchEventSchema.safeParse(body)
    if (!parsed.success) return { errors: zodMessages(parsed.error) }
    const errors = eventErrors(sportOf(setup), parsed.data)
    return errors.length ? { errors } : { event: parsed.data }
  },
  // Later periods start where earlier ones finish, so a new length would move their entries.
  fixed: (current, next) =>
    settingsOf(next).periodMs === settingsOf(current).periodMs
      ? null
      : 'The length of each period is fixed once a match has entries',
  derive: deriveMatch,
  headline: headlineScore,
  describe: (setup, e) => describeEvent(setup, e as FactEvent),
  standing: (setup, events) => applyCorrections(sportOf(setup), events).facts,
  when: (setup, _, entry) => {
    const e = entry as FactEvent
    return e.period ? formatMinute(sportOf(setup), e.period, e.clockMs) : ''
  },
  captions: (setup, state) =>
    state.timeline.map(({ event, fouledOut }) => ({
      id: event.id,
      seq: event.seq,
      when: formatMinute(sportOf(setup), event.period, event.clockMs),
      what: describeEvent(setup, event),
      colour: setup.teams[event.team].colour,
      // An ordinary foul isn't worth a caption unless it is asked for.
      worth: event.type !== 'foul' || fouledOut === true,
    })),
  fulls: ({ teams: { home, away } }) => [
    { key: 'S', label: 'Score and scorers', cue: { type: 'score' } },
    { key: 'D', label: 'Match stats', cue: { type: 'stats' } },
    { key: 'T', label: 'Timeline', cue: { type: 'timeline' } },
    { key: 'F', label: `${home.name} line-up`, cue: { type: 'lineup', team: 'home' } },
    { key: 'J', label: `${away.name} line-up`, cue: { type: 'lineup', team: 'away' } },
  ],
  clips: timedClips,
  columns: () => timedColumns,
  story: tellStory,
  extras: timedExtras,
  facts: timedFacts,
  known: timedKnown,
  result(setup, { score, goals, shootout, stats, cards, winner }) {
    const { goalPoints } = sportOf(setup)
    return { score, ...(goalPoints && { goals }), shootout, winner, stats, cards }
  },
}
