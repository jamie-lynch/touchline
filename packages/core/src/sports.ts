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
  /** Only played if the scores are level. */
  extra?: boolean
  /** The match can finish after this one. */
  canEnd?: boolean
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
  /** Only makes sense after one of these kinds of score, one for one, as a conversion follows a try. */
  follows?: string[]
  /** For sentences: a try is "converted". */
  pastVerb?: string
  /** Too frequent for reports and timelines to give each one a line, as with a point in hurling. */
  minor?: boolean
  /** Taken from a free, which Gaelic games count separately in a player's total. */
  free?: boolean
  /** Starts left out of the clip list, as with free throws. */
  noClip?: boolean
}

export const foulKinds = [
  'personal',
  'disruptive',
  'technical',
  'minorTechnical',
  'flagrant',
  'disqualifying',
  'bench',
] as const
export type FoulKind = (typeof foulKinds)[number]

export interface Foul {
  label: string
  key: string
  /** Given to the bench, so there is no player and it isn't a team foul. */
  bench?: boolean
  /** Two fouls of these kinds put a player out of the game. */
  serious?: boolean
  /** Puts the player out of the game at once. */
  out?: boolean
}

export interface Fouls {
  kinds: Record<FoulKind, Foul>
  /** After this many in a period, the other side shoots free throws. */
  teamLimit: number
}

/** Mildest first. */
export const cardKinds = ['green', 'yellow', 'longYellow', 'black', 'red'] as const
export type CardKind = (typeof cardKinds)[number]

export interface Card {
  label: string
  plural: string
  key: string
  /** For sentences: "was sent to the sin bin". */
  phrase: string
  /** Playing time off the pitch. 'bin' is the length set for the match, 'match' the rest of it. */
  off?: number | 'bin' | 'match'
  /** The player is sent off if they already have one of these. */
  sendsOffAfter?: CardKind[]
  /** The card actually shown, for one that only differs in length. */
  countsAs?: CardKind
}

export interface Sport {
  id: 'rugby' | 'league' | 'football' | 'hockey' | 'gaelic' | 'hurling' | 'basketball'
  name: string
  periods: Period[]
  playersPerSide: number
  /** On screen, hold the clock at the end of a period and count added time separately. */
  separateAddedTime: boolean
  /** Show time left in the period instead of time played. The log always counts up. */
  countsDown?: boolean
  /** Scores are written as goals and points, such as 1-12, where a goal is worth this many. */
  goalPoints?: number
  scores: Record<string, ScoreKind>
  /** One-key team counts. */
  tallies: Record<string, { label: string; key: string; limits?: TallyLimit[] }>
  /**
   * Stats for display. Each adds up score kinds and tallies. With misses, it is the percentage
   * that went in instead.
   */
  stats: { id: string; label: string; counts: string[]; misses?: string[] }[]
  cards: Partial<Record<CardKind, Card>>
  /** A player's next card has to be a higher one than their last. */
  cardsMustRise?: boolean
  /** What the 'bin' length is called when setting up a match. */
  binName: string
  subKey: string
  /** One of them, and several. */
  subName: string
  subsName: string
  /** What a normal period is called when setting up a match. */
  periodName: string
  /** Further substitutions allowed once extra time starts. */
  extraSubs?: number
  shootoutKeys?: { scored: string; missed: string }
  /** Player and team fouls, for sports that count them. */
  fouls?: Fouls
  /** So many scores that players get totals, and only runs and period scores are told one by one. */
  highScoring?: boolean
  /** Players can wear 0 and 00. */
  zeroShirts?: boolean
  /** Play goes on until somebody wins. */
  noDraws?: boolean
  /** What extra time is called, and how a result after it is marked. */
  extraName?: string
  extraShort?: string
  /** What the playing area is called. */
  area?: string
  defaults: MatchSettings
}

/** The most of something a team can have across some periods, such as time-outs in a half. */
export interface TallyLimit {
  periods: string[]
  most: number
}

/** Rules that vary between competitions, so can be changed for a match. */
export interface MatchSettings {
  /** null where players come and go freely. */
  maxSubs: number | null
  /** Playing time off the pitch for a 'bin' card, or null where there is no such thing. */
  sinBinMs: number | null
  /** Length of each normal period, such as a half. */
  periodMs: number
  /** Fouls that put a player out of the game, where they are counted. */
  foulLimit?: number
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

/** Two halves, then two shorter ones if the scores are level. */
const halves = (minutes: number, extra: number): Period[] => [
  {
    id: 'first',
    label: 'First half',
    short: '1st',
    breakShort: 'HT',
    phrase: 'the first half',
    breakName: 'half-time',
    startMs: 0,
    lengthMs: minutes * MIN,
  },
  {
    id: 'second',
    label: 'Second half',
    short: '2nd',
    breakShort: 'FT',
    phrase: 'the second half',
    breakName: 'full time',
    startMs: minutes * MIN,
    lengthMs: minutes * MIN,
    canEnd: true,
  },
  {
    id: 'extraFirst',
    label: 'Extra time, first half',
    short: 'ET1',
    breakShort: 'ET HT',
    phrase: 'the first half of extra time',
    breakName: 'half-time in extra time',
    startMs: 2 * minutes * MIN,
    lengthMs: extra * MIN,
    extra: true,
  },
  {
    id: 'extraSecond',
    label: 'Extra time, second half',
    short: 'ET2',
    breakShort: 'AET',
    phrase: 'the second half of extra time',
    breakName: 'the end of extra time',
    startMs: (2 * minutes + extra) * MIN,
    lengthMs: extra * MIN,
    extra: true,
    canEnd: true,
  },
]
const shootoutAt = (minutes: number, label = 'Penalty shoot-out', short = 'Pens'): Period => ({
  id: 'shootout',
  label,
  short,
  breakShort: short,
  phrase: `the ${label.toLowerCase()}`,
  breakName: 'the end of the shoot-out',
  startMs: minutes * MIN,
  lengthMs: 0,
  shootout: true,
  canEnd: true,
})

const quarter = (n: 1 | 2 | 3 | 4, minutes: number): Period => {
  const word = ['first', 'second', 'third', 'fourth'][n - 1]!
  return {
    id: `q${n}`,
    label: `${word[0]!.toUpperCase()}${word.slice(1)} quarter`,
    short: `Q${n}`,
    breakShort: ['End Q1', 'HT', 'End Q3', 'FT'][n - 1]!,
    phrase: `the ${word} quarter`,
    breakName:
      ['the end of the first quarter', 'half-time', 'the end of the third quarter'][n - 1] ??
      'full time',
    startMs: (n - 1) * minutes * MIN,
    lengthMs: minutes * MIN,
    ...(n === 4 && { canEnd: true }),
  }
}

const red: Card = {
  label: 'Red card',
  plural: 'Red cards',
  key: 'R',
  phrase: 'sent off',
  off: 'match',
}
const yellow = {
  label: 'Yellow card',
  plural: 'Yellow cards',
  key: 'Y',
}
const binned = { phrase: 'sent to the sin bin', off: 'bin' } as const

const rugby: Sport = {
  id: 'rugby',
  name: 'Rugby union',
  periods: halves(40, 10),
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
      follows: ['try'],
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
  cards: { yellow: { ...yellow, ...binned, sendsOffAfter: ['yellow'] }, red },
  binName: 'Sin bin',
  subKey: 'S',
  subName: 'Substitution',
  subsName: 'Substitutions',
  periodName: 'half',
  defaults: { maxSubs: 8, sinBinMs: 10 * MIN, periodMs: 40 * MIN },
}

const football: Sport = {
  id: 'football',
  name: 'Football',
  periods: [...halves(45, 15), shootoutAt(120)],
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
  cards: { yellow: { ...yellow, phrase: 'booked', sendsOffAfter: ['yellow'] }, red },
  binName: 'Sin bin',
  subKey: 'S',
  subName: 'Substitution',
  subsName: 'Substitutions',
  periodName: 'half',
  shootoutKeys: { scored: 'G', missed: 'X' },
  defaults: { maxSubs: 5, sinBinMs: null, periodMs: 45 * MIN },
}

const [firstHalf, secondHalf, ...golden] = halves(40, 5)
const league: Sport = {
  id: 'league',
  name: 'Rugby league',
  // Golden point: the next score wins, so it can finish at any time.
  periods: [
    firstHalf!,
    secondHalf!,
    ...golden.map((p) => ({
      ...p,
      label: p.label.replace('Extra time', 'Golden point'),
      short: 'GP',
      canEnd: true,
    })),
  ],
  playersPerSide: 13,
  separateAddedTime: false,
  scores: {
    try: { label: 'Try', plural: 'Tries', key: 'T', points: 4 },
    penaltyTry: {
      label: 'Penalty try',
      plural: 'Penalty tries',
      key: 'E',
      points: 4,
      teamAward: true,
    },
    conversion: {
      label: 'Conversion',
      plural: 'Conversions',
      key: 'C',
      points: 2,
      follows: ['try', 'penaltyTry'],
      pastVerb: 'converted',
    },
    penaltyGoal: { label: 'Penalty', plural: 'Penalties', key: 'P', points: 2 },
    dropGoal: { label: 'Drop goal', plural: 'Drop goals', key: 'D', points: 1 },
    longDropGoal: {
      label: 'Two-point drop goal',
      plural: 'Two-point drop goals',
      key: 'G',
      points: 2,
    },
  },
  tallies: {
    tackle: { label: 'Tackle', key: 'K' },
    lineBreak: { label: 'Line break', key: 'B' },
    offload: { label: 'Offload', key: 'O' },
    setCompleted: { label: 'Set completed', key: 'M' },
    error: { label: 'Handling error', key: 'X' },
    setRestart: { label: 'Set restart won', key: 'A' },
    penaltyConceded: { label: 'Penalty conceded', key: 'N' },
  },
  stats: [
    { id: 'tries', label: 'Tries', counts: ['try', 'penaltyTry'] },
    { id: 'conversions', label: 'Conversions', counts: ['conversion'] },
    { id: 'penalties', label: 'Penalties', counts: ['penaltyGoal'] },
    { id: 'dropGoals', label: 'Drop goals', counts: ['dropGoal', 'longDropGoal'] },
    { id: 'tackles', label: 'Tackles', counts: ['tackle'] },
    { id: 'lineBreaks', label: 'Line breaks', counts: ['lineBreak'] },
    { id: 'offloads', label: 'Offloads', counts: ['offload'] },
    { id: 'setsCompleted', label: 'Sets completed', counts: ['setCompleted'] },
    { id: 'errors', label: 'Handling errors', counts: ['error'] },
    { id: 'setRestarts', label: 'Set restarts won', counts: ['setRestart'] },
    { id: 'penaltiesConceded', label: 'Penalties conceded', counts: ['penaltyConceded'] },
  ],
  // Not every competition shows a card for the sin bin, so it goes by its own name.
  cards: { yellow: { label: 'Sin bin', plural: 'Sin bins', key: 'Y', ...binned }, red },
  binName: 'Sin bin',
  subKey: 'S',
  subName: 'Interchange',
  subsName: 'Interchanges',
  periodName: 'half',
  extraSubs: 2,
  defaults: { maxSubs: 8, sinBinMs: 10 * MIN, periodMs: 40 * MIN },
}

const hockey: Sport = {
  id: 'hockey',
  name: 'Hockey',
  periods: [
    quarter(1, 15),
    quarter(2, 15),
    quarter(3, 15),
    quarter(4, 15),
    shootoutAt(60, 'Shoot-out', 'SO'),
  ],
  playersPerSide: 11,
  separateAddedTime: false,
  countsDown: true,
  scores: {
    goal: { label: 'Goal', plural: 'Goals', key: 'G', points: 1 },
    cornerGoal: {
      label: 'Penalty corner goal',
      plural: 'Penalty corner goals',
      key: 'C',
      points: 1,
    },
    strokeGoal: { label: 'Penalty stroke', plural: 'Penalty strokes', key: 'P', points: 1 },
  },
  tallies: {
    shotOnTarget: { label: 'Shot on target', key: 'T' },
    shotOffTarget: { label: 'Shot off target', key: 'W' },
    corner: { label: 'Penalty corner', key: 'K' },
    circleEntry: { label: 'Circle entry', key: 'I' },
    save: { label: 'Save', key: 'V' },
  },
  stats: [
    {
      id: 'shots',
      label: 'Shots',
      counts: ['shotOnTarget', 'shotOffTarget', 'goal', 'cornerGoal', 'strokeGoal'],
    },
    {
      id: 'shotsOnTarget',
      label: 'Shots on target',
      counts: ['shotOnTarget', 'goal', 'cornerGoal', 'strokeGoal'],
    },
    { id: 'corners', label: 'Penalty corners', counts: ['corner'] },
    { id: 'circleEntries', label: 'Circle entries', counts: ['circleEntry'] },
    { id: 'saves', label: 'Saves', counts: ['save'] },
  ],
  cards: {
    green: {
      label: 'Green card',
      plural: 'Green cards',
      key: 'E',
      phrase: 'shown a green card',
      off: 2 * MIN,
    },
    yellow: { ...yellow, phrase: 'shown a yellow card', off: 'bin' },
    // The umpire chooses five or ten minutes each time.
    longYellow: {
      label: '10-minute yellow card',
      plural: '10-minute yellow cards',
      key: 'L',
      phrase: 'shown a 10-minute yellow card',
      off: 10 * MIN,
      countsAs: 'yellow',
    },
    red,
  },
  cardsMustRise: true,
  binName: 'Yellow card',
  subKey: 'S',
  subName: 'Substitution',
  subsName: 'Substitutions',
  periodName: 'quarter',
  shootoutKeys: { scored: 'G', missed: 'X' },
  // For the shorter yellow. Competitions can agree their own.
  defaults: { maxSubs: null, sinBinMs: 5 * MIN, periodMs: 15 * MIN },
}

/** Any two yellow or black cards add up to a red. */
const gaelicCards: Sport['cards'] = {
  yellow: { ...yellow, phrase: 'booked', sendsOffAfter: ['yellow', 'black'] },
  black: {
    label: 'Black card',
    plural: 'Black cards',
    key: 'B',
    ...binned,
    sendsOffAfter: ['yellow', 'black'],
  },
  red,
}
const goalsAndPoints: Sport['scores'] = {
  goal: { label: 'Goal', plural: 'Goals', key: 'G', points: 3 },
  point: { label: 'Point', plural: 'Points', key: 'P', points: 1, minor: true },
  free: {
    label: 'Point from a free',
    plural: 'Points from frees',
    key: 'E',
    points: 1,
    minor: true,
    free: true,
  },
  penaltyGoal: { label: 'Penalty', plural: 'Penalties', key: 'D', points: 3 },
  ownGoal: {
    label: 'Own goal',
    plural: 'Own goals',
    key: 'O',
    points: 3,
    creditsOpponent: true,
  },
}
const gaelicGame = {
  periods: [...halves(35, 10), shootoutAt(90)],
  playersPerSide: 15,
  separateAddedTime: false,
  goalPoints: 3,
  cards: gaelicCards,
  binName: 'Black card',
  subKey: 'S',
  subName: 'Substitution',
  subsName: 'Substitutions',
  periodName: 'half',
  extraSubs: 3,
  shootoutKeys: { scored: 'G', missed: 'X' },
  // Senior inter-county length. Club matches are usually 30 minutes a half.
  defaults: { maxSubs: 5, sinBinMs: 10 * MIN, periodMs: 35 * MIN },
}

const gaelic: Sport = {
  id: 'gaelic',
  name: 'Gaelic football',
  ...gaelicGame,
  scores: {
    ...goalsAndPoints,
    twoPointer: { label: 'Two-pointer', plural: 'Two-pointers', key: 'T', points: 2, minor: true },
  },
  tallies: {
    wide: { label: 'Wide', key: 'W' },
    fortyFive: { label: '45 won', key: 'A' },
    kickoutWon: { label: 'Kick-out won', key: 'K' },
    turnoverWon: { label: 'Turnover won', key: 'U' },
    freeConceded: { label: 'Free conceded', key: 'N' },
  },
  stats: [
    { id: 'goals', label: 'Goals', counts: ['goal', 'penaltyGoal'] },
    { id: 'points', label: 'Points from play', counts: ['point'] },
    { id: 'frees', label: 'Points from frees', counts: ['free'] },
    { id: 'twoPointers', label: 'Two-pointers', counts: ['twoPointer'] },
    { id: 'wides', label: 'Wides', counts: ['wide'] },
    { id: 'fortyFives', label: '45s won', counts: ['fortyFive'] },
    { id: 'kickoutsWon', label: 'Kick-outs won', counts: ['kickoutWon'] },
    { id: 'turnoversWon', label: 'Turnovers won', counts: ['turnoverWon'] },
    { id: 'freesConceded', label: 'Frees conceded', counts: ['freeConceded'] },
  ],
}

const hurling: Sport = {
  id: 'hurling',
  name: 'Hurling',
  ...gaelicGame,
  scores: goalsAndPoints,
  tallies: {
    wide: { label: 'Wide', key: 'W' },
    sixtyFive: { label: '65 won', key: 'A' },
    puckoutWon: { label: 'Puck-out won', key: 'K' },
    turnoverWon: { label: 'Turnover won', key: 'U' },
    freeConceded: { label: 'Free conceded', key: 'N' },
  },
  stats: [
    { id: 'goals', label: 'Goals', counts: ['goal', 'penaltyGoal'] },
    { id: 'points', label: 'Points from play', counts: ['point'] },
    { id: 'frees', label: 'Points from frees', counts: ['free'] },
    { id: 'wides', label: 'Wides', counts: ['wide'] },
    { id: 'sixtyFives', label: '65s won', counts: ['sixtyFive'] },
    { id: 'puckoutsWon', label: 'Puck-outs won', counts: ['puckoutWon'] },
    { id: 'turnoversWon', label: 'Turnovers won', counts: ['turnoverWon'] },
    { id: 'freesConceded', label: 'Frees conceded', counts: ['freeConceded'] },
  ],
}

/** More than any game has needed. The longest in the NBA had six. */
const OVERTIMES = 12
const overtime = (n: number, quarterMinutes: number): Period => {
  const name = n === 1 ? 'overtime' : `overtime ${n}`
  return {
    id: `ot${n}`,
    label: `O${name.slice(1)}`,
    short: n === 1 ? 'OT' : `OT${n}`,
    breakShort: n === 1 ? 'End OT' : `End OT${n}`,
    phrase: name,
    breakName: `the end of ${name}`,
    startMs: (4 * quarterMinutes + (n - 1) * 5) * MIN,
    lengthMs: 5 * MIN,
    extra: true,
    canEnd: true,
  }
}

/** FIBA rules, as changed in October 2026. */
const basketball: Sport = {
  id: 'basketball',
  name: 'Basketball',
  periods: [
    quarter(1, 10),
    quarter(2, 10),
    quarter(3, 10),
    quarter(4, 10),
    ...Array.from({ length: OVERTIMES }, (_, i) => overtime(i + 1, 10)),
  ],
  playersPerSide: 5,
  separateAddedTime: false,
  countsDown: true,
  highScoring: true,
  zeroShirts: true,
  noDraws: true,
  extraName: 'overtime',
  extraShort: 'FT OT',
  area: 'court',
  scores: {
    freeThrow: {
      label: 'Free throw',
      plural: 'Free throws',
      key: '1',
      points: 1,
      minor: true,
      noClip: true,
    },
    twoPointer: {
      label: 'Two-pointer',
      plural: 'Two-pointers',
      key: '2',
      points: 2,
      minor: true,
    },
    threePointer: {
      label: 'Three-pointer',
      plural: 'Three-pointers',
      key: '3',
      points: 3,
      minor: true,
    },
  },
  tallies: {
    missedFreeThrow: { label: 'Missed free throw', key: 'Z' },
    missedTwo: { label: 'Missed two', key: 'X' },
    missedThree: { label: 'Missed three', key: 'C' },
    offensiveRebound: { label: 'Offensive rebound', key: 'E' },
    defensiveRebound: { label: 'Defensive rebound', key: 'R' },
    assist: { label: 'Assist', key: 'A' },
    turnover: { label: 'Turnover', key: 'T' },
    steal: { label: 'Steal', key: 'V' },
    block: { label: 'Block', key: 'B' },
    timeout: {
      label: 'Time-out',
      key: 'O',
      limits: [
        { periods: ['q1', 'q2'], most: 2 },
        { periods: ['q3', 'q4'], most: 3 },
        ...Array.from({ length: OVERTIMES }, (_, i) => ({ periods: [`ot${i + 1}`], most: 1 })),
      ],
    },
  },
  stats: [
    {
      id: 'fieldGoals',
      label: 'Field goals',
      counts: ['twoPointer', 'threePointer'],
      misses: ['missedTwo', 'missedThree'],
    },
    { id: 'threePointers', label: 'Three-pointers made', counts: ['threePointer'] },
    {
      id: 'threePointShare',
      label: 'Three-point shooting',
      counts: ['threePointer'],
      misses: ['missedThree'],
    },
    { id: 'freeThrows', label: 'Free throws made', counts: ['freeThrow'] },
    {
      id: 'freeThrowShare',
      label: 'Free-throw shooting',
      counts: ['freeThrow'],
      misses: ['missedFreeThrow'],
    },
    { id: 'rebounds', label: 'Rebounds', counts: ['offensiveRebound', 'defensiveRebound'] },
    { id: 'assists', label: 'Assists', counts: ['assist'] },
    { id: 'turnovers', label: 'Turnovers', counts: ['turnover'] },
    { id: 'steals', label: 'Steals', counts: ['steal'] },
    { id: 'blocks', label: 'Blocks', counts: ['block'] },
    { id: 'fouls', label: 'Fouls', counts: [...foulKinds] },
  ],
  cards: {},
  fouls: {
    teamLimit: 4,
    kinds: {
      personal: { label: 'Personal foul', key: 'P' },
      disruptive: { label: 'Disruptive foul', key: 'U' },
      technical: { label: 'Technical foul', key: 'K', serious: true },
      // Delaying the game and the like. It never leads to a disqualification.
      minorTechnical: { label: 'Technical foul, category 2', key: 'L' },
      flagrant: { label: 'Flagrant foul', key: 'G', serious: true },
      disqualifying: { label: 'Disqualifying foul', key: 'D', out: true },
      bench: { label: 'Technical foul, bench', key: 'N', bench: true },
    },
  },
  binName: '',
  subKey: 'S',
  subName: 'Substitution',
  subsName: 'Substitutions',
  periodName: 'quarter',
  defaults: { maxSubs: null, sinBinMs: null, periodMs: 10 * MIN, foulLimit: 5 },
}

export const sports: Record<Sport['id'], Sport> = {
  rugby,
  league,
  football,
  hockey,
  gaelic,
  hurling,
  basketball,
}

/** The sport with its normal periods a different length, and everything after them moved. */
export function withPeriodLength(sport: Sport, periodMs: number): Sport {
  let startMs = 0
  const periods = sport.periods.map((p) => {
    const lengthMs = p.extra || p.shootout ? p.lengthMs : periodMs
    const moved = { ...p, startMs, lengthMs }
    startMs += lengthMs
    return moved
  })
  return { ...sport, periods }
}
