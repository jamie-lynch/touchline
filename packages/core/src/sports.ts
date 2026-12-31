const MIN = 60_000

export interface Period {
  id: string
  label: string
  /** For the score bug, during the period and in the break after it. */
  short: string
  breakShort: string
  /** For sentences: "in the first half", "at half-time". */
  phrase: string
  breakName: string
  /** Clock reading when the period kicks off. */
  startMs: number
  /** Scheduled length. Play past this is added time. */
  lengthMs: number
  /** Penalty shoot-outs have no running clock. */
  shootout?: boolean
}

export interface ScoreKind {
  label: string
  plural: string
  key: string
  points: number
  /** Points go to the other team, as with an own goal. */
  creditsOpponent?: boolean
  /** Awarded to the team, so no scorer is expected. */
  teamAward?: boolean
  /** Only makes sense after this kind of score, one for one, as a conversion follows a try. */
  follows?: string
  /** For sentences: a try is "converted". */
  pastVerb?: string
}

export interface Sport {
  id: 'rugby' | 'football'
  name: string
  periods: Period[]
  playersPerSide: number
  /** On screen, hold the clock at the end of a period and count added time separately. */
  separateAddedTime: boolean
  scores: Record<string, ScoreKind>
  /** One-key team counts. */
  tallies: Record<string, { label: string; key: string }>
  /** Stats for display. Each adds up score kinds and tallies. */
  stats: { id: string; label: string; counts: string[] }[]
  cardKeys: { yellow: string; red: string }
  subKey: string
  shootoutKeys?: { scored: string; missed: string }
  defaults: MatchSettings
}

/** Rules that vary between competitions, so can be changed for a match. */
export interface MatchSettings {
  maxSubs: number
  /** Playing time off the pitch for a yellow card, or null where there is no sin bin. */
  sinBinMs: number | null
}

/** Keys that mean the same in every sport. */
export const globalKeys = {
  F: 'home',
  J: 'away',
  H: 'highlight',
  ',': 'dead ball',
  '.': 'clock',
  ' ': 'switch possession',
} as const

const rugby: Sport = {
  id: 'rugby',
  name: 'Rugby union',
  periods: [
    {
      id: 'first',
      label: 'First half',
      short: '1st',
      breakShort: 'HT',
      phrase: 'the first half',
      breakName: 'half-time',
      startMs: 0,
      lengthMs: 40 * MIN,
    },
    {
      id: 'second',
      label: 'Second half',
      short: '2nd',
      breakShort: 'FT',
      phrase: 'the second half',
      breakName: 'full time',
      startMs: 40 * MIN,
      lengthMs: 40 * MIN,
    },
    {
      id: 'extraFirst',
      label: 'Extra time, first half',
      short: 'ET1',
      breakShort: 'ET HT',
      phrase: 'the first half of extra time',
      breakName: 'half-time in extra time',
      startMs: 80 * MIN,
      lengthMs: 10 * MIN,
    },
    {
      id: 'extraSecond',
      label: 'Extra time, second half',
      short: 'ET2',
      breakShort: 'AET',
      phrase: 'the second half of extra time',
      breakName: 'the end of extra time',
      startMs: 90 * MIN,
      lengthMs: 10 * MIN,
    },
  ],
  playersPerSide: 15,
  separateAddedTime: false,
  scores: {
    try: { label: 'Try', plural: 'Tries', key: 'T', points: 5 },
    penaltyTry: {
      label: 'Penalty try',
      plural: 'Penalty tries',
      key: 'E',
      points: 7,
      teamAward: true,
    },
    conversion: {
      label: 'Conversion',
      plural: 'Conversions',
      key: 'C',
      points: 2,
      follows: 'try',
      pastVerb: 'converted',
    },
    penaltyGoal: { label: 'Penalty', plural: 'Penalties', key: 'P', points: 3 },
    dropGoal: { label: 'Drop goal', plural: 'Drop goals', key: 'D', points: 3 },
  },
  tallies: {
    tackle: { label: 'Tackle', key: 'K' },
    lineoutWon: { label: 'Lineout won', key: 'L' },
    lineoutLost: { label: 'Lineout lost', key: 'O' },
    scrumWon: { label: 'Scrum won', key: 'M' },
    turnoverWon: { label: 'Turnover won', key: 'B' },
    penaltyConceded: { label: 'Penalty conceded', key: 'N' },
  },
  stats: [
    { id: 'tries', label: 'Tries', counts: ['try', 'penaltyTry'] },
    { id: 'conversions', label: 'Conversions', counts: ['conversion'] },
    { id: 'penalties', label: 'Penalties', counts: ['penaltyGoal'] },
    { id: 'dropGoals', label: 'Drop goals', counts: ['dropGoal'] },
    { id: 'tackles', label: 'Tackles', counts: ['tackle'] },
    { id: 'lineoutsWon', label: 'Lineouts won', counts: ['lineoutWon'] },
    { id: 'lineoutsLost', label: 'Lineouts lost', counts: ['lineoutLost'] },
    { id: 'scrumsWon', label: 'Scrums won', counts: ['scrumWon'] },
    { id: 'turnoversWon', label: 'Turnovers won', counts: ['turnoverWon'] },
    { id: 'penaltiesConceded', label: 'Penalties conceded', counts: ['penaltyConceded'] },
  ],
  cardKeys: { yellow: 'Y', red: 'R' },
  subKey: 'S',
  defaults: { maxSubs: 8, sinBinMs: 10 * MIN },
}

const football: Sport = {
  id: 'football',
  name: 'Football',
  periods: [
    {
      id: 'first',
      label: 'First half',
      short: '1st',
      breakShort: 'HT',
      phrase: 'the first half',
      breakName: 'half-time',
      startMs: 0,
      lengthMs: 45 * MIN,
    },
    {
      id: 'second',
      label: 'Second half',
      short: '2nd',
      breakShort: 'FT',
      phrase: 'the second half',
      breakName: 'full time',
      startMs: 45 * MIN,
      lengthMs: 45 * MIN,
    },
    {
      id: 'extraFirst',
      label: 'Extra time, first half',
      short: 'ET1',
      breakShort: 'ET HT',
      phrase: 'the first half of extra time',
      breakName: 'half-time in extra time',
      startMs: 90 * MIN,
      lengthMs: 15 * MIN,
    },
    {
      id: 'extraSecond',
      label: 'Extra time, second half',
      short: 'ET2',
      breakShort: 'AET',
      phrase: 'the second half of extra time',
      breakName: 'the end of extra time',
      startMs: 105 * MIN,
      lengthMs: 15 * MIN,
    },
    {
      id: 'shootout',
      label: 'Penalty shoot-out',
      short: 'Pens',
      breakShort: 'Pens',
      phrase: 'the penalty shoot-out',
      breakName: 'the end of the shoot-out',
      startMs: 120 * MIN,
      lengthMs: 0,
      shootout: true,
    },
  ],
  playersPerSide: 11,
  separateAddedTime: true,
  scores: {
    goal: { label: 'Goal', plural: 'Goals', key: 'G', points: 1 },
    penaltyGoal: { label: 'Penalty', plural: 'Penalties', key: 'P', points: 1 },
    ownGoal: { label: 'Own goal', plural: 'Own goals', key: 'O', points: 1, creditsOpponent: true },
  },
  tallies: {
    shotOnTarget: { label: 'Shot on target', key: 'T' },
    shotOffTarget: { label: 'Shot off target', key: 'W' },
    corner: { label: 'Corner', key: 'K' },
    foul: { label: 'Foul', key: 'U' },
    offside: { label: 'Offside', key: 'I' },
    save: { label: 'Save', key: 'V' },
  },
  stats: [
    {
      id: 'shots',
      label: 'Shots',
      counts: ['shotOnTarget', 'shotOffTarget', 'goal', 'penaltyGoal'],
    },
    {
      id: 'shotsOnTarget',
      label: 'Shots on target',
      counts: ['shotOnTarget', 'goal', 'penaltyGoal'],
    },
    { id: 'corners', label: 'Corners', counts: ['corner'] },
    { id: 'fouls', label: 'Fouls', counts: ['foul'] },
    { id: 'offsides', label: 'Offsides', counts: ['offside'] },
    { id: 'saves', label: 'Saves', counts: ['save'] },
  ],
  cardKeys: { yellow: 'Y', red: 'R' },
  subKey: 'S',
  shootoutKeys: { scored: 'G', missed: 'X' },
  defaults: { maxSubs: 5, sinBinMs: null },
}

export const sports: Record<Sport['id'], Sport> = { rugby, football }
