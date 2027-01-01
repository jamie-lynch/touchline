import type { z } from 'zod'
import type { Issue } from './corrections.ts'
import type {
  CricketEvent,
  CricketFact,
  CricketSetup,
  CricketState,
  NewCricket,
} from './cricket.ts'
import type { FactEvent, MatchEvent, PerTeam } from './events.ts'
import type {
  FieldEvent,
  FieldFact,
  FieldSetup,
  FieldState,
  NewDressage,
  NewJumping,
} from './field.ts'
import type { Cue } from './graphics.ts'
import type { MatchSetup, NewMatch } from './match.ts'
import type { MatchState } from './state.ts'
import type { NewTennis, TennisEvent, TennisFact, TennisSetup, TennisState } from './tennis.ts'

/** Anything Touchline can follow. Each kind has its own setup, entries and way of adding them up. */
export type Contest = MatchSetup | TennisSetup | FieldSetup | CricketSetup
export type NewContest = NewMatch | NewTennis | NewJumping | NewDressage | NewCricket
export type ContestEvent = MatchEvent | TennisEvent | FieldEvent | CricketEvent
/** Entries that record something, as opposed to correcting an earlier one. */
export type ContestFact = FactEvent | TennisFact | FieldFact | CricketFact

/** A contest and everything worked out from its log. */
export type Derived =
  | { shape: 'timed'; setup: MatchSetup; events: MatchEvent[]; state: MatchState }
  | { shape: 'tennis'; setup: TennisSetup; events: TennisEvent[]; state: TennisState }
  | { shape: 'field'; setup: FieldSetup; events: FieldEvent[]; state: FieldState }
  | { shape: 'cricket'; setup: CricketSetup; events: CricketEvent[]; state: CricketState }
export type ContestState = Derived['state']
export type ShapeId = Derived['shape']
export type DerivedOf<T extends ShapeId> = Extract<Derived, { shape: T }>

/** The prose of a report, whoever wrote it. Lists and tables are always added from the log. */
export interface Story {
  headline: string
  paragraphs: string[]
}
export interface Report {
  lists?: { title: string; items: { name: string; text: string }[] }
  /** The first row of head labels the columns. */
  tables: { title: string; head: string[]; rows: string[][] }[]
}
/** What a report may say: scores as "24-19", minutes as "45+2", and figures beyond the facts. */
export interface Known {
  scores: Set<string>
  minutes: Set<string>
  figures: string[]
}

/** One entry, ready to be given a place in the video. */
export interface ClipSource {
  event: ContestFact
  /** Real time it happened, in milliseconds. */
  time: number
  /** Whether it gets a clip unless someone says otherwise. null if it can't have one. */
  use: boolean | null
  /** Where it was in the contest, such as 23' or Set 2. */
  when: string
  what: string
  /** Score after it. */
  result: string
  colour?: string
  score?: PerTeam<number> | null
  /** Its own columns in the spreadsheet. */
  cells: Record<string, string | number>
  note?: string
}

/** An entry that can be put on screen as a caption. */
export interface CaptionChoice {
  id: string
  seq: number
  when: string
  what: string
  colour: string
  /** Worth lining up by itself as soon as it happens. */
  worth: boolean
}
export interface FullChoice {
  key: string
  label: string
  cue: Cue
}

/**
 * What the shared parts of Touchline need from a kind of contest. The API, on-air state, clips,
 * files and reports use only this, so they never need to know what is being played.
 */
export interface Shape<S extends Contest, E extends ContestEvent, D> {
  id: ShapeId
  schema: z.ZodType<Omit<S, 'id'>>
  sportName(setup: S): string
  title(setup: S): string
  /** One for each side, or one for the whole competition. */
  colours(setup: S): string[]
  /** The colour of whoever an entry belongs to, if it belongs to someone. */
  colour(setup: S, entry: ContestFact, state?: D): string | undefined
  /** What the setup page mostly changes, as in "Edit teams". */
  people: string
  /** What the screens call things. */
  words(setup: S): {
    /** What lines up as captions by itself: "Scores, cards and substitutions". */
    captions: string
    /** What the clip list leaves out until asked: "Show every point, and voided entries". */
    all: string
    /** How to add something that was missed, unless there is a button for it. */
    missed?: string
    /** The kind of moment to sync video from: "kick-off". */
    sync: string
  }
  /** Checks an entry on its way in. */
  read(setup: S, body: unknown): { event: E } | { errors: string[] }
  /** Why a change to the setup can't be made once there are entries, or null if it can. */
  fixed(current: S, next: S): string | null
  derive(setup: S, events: readonly E[]): D
  headline(setup: S, state: D): string
  /** Entries that still stand, in order. */
  standing(setup: S, events: readonly E[]): ContestFact[]
  /** In words. The state fills in who was involved, where the entry itself doesn't say. */
  describe(setup: S, entry: ContestFact, state?: D): string
  /** Where an entry was in the contest, such as 23' or Set 2. */
  when(setup: S, state: D, entry: ContestFact): string
  captions(setup: S, state: D): CaptionChoice[]
  fulls(setup: S): FullChoice[]
  clips(setup: S, events: readonly E[]): ClipSource[]
  /** Headings of its own columns in the spreadsheet, in order. */
  columns(setup: S): readonly string[]
  story(setup: S, events: readonly E[]): Story | null
  extras(setup: S, state: D): Report
  /** The log in words, for Claude. */
  facts(setup: S, events: readonly E[]): string[]
  known(setup: S, events: readonly E[]): Known
  /** The outcome, for the JSON file. */
  result(setup: S, state: D): object
}

/** Used when the kind isn't known. The setup decides the shape, so the other parts always fit it. */
export type AnyShape = Shape<Contest, ContestEvent, ContestState>
export type { Issue }
