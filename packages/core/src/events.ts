import { z } from 'zod'
import { cardKinds, foulKinds } from './sports.ts'

/** Fields every event carries, whatever it records. */
const envelope = {
  /** Made by the client, so a resend after a dropped connection is recognised. */
  id: z.string().min(1),
  matchId: z.string().min(1),
  /** Order of arrival, assigned by the server. */
  seq: z.int().nonnegative(),
  /** Real-world time. Video timecodes are worked out from this. */
  at: z.iso.datetime(),
  /** Period id from the sport's settings, or null before kick-off. */
  period: z.string().nullable(),
  /** The match clock as displayed: a football second half starts at 45:00. */
  clockMs: z.int().nonnegative(),
}

const team = z.enum(['home', 'away'])
/** A shirt number. 00 is kept as DOUBLE_ZERO. */
const player = z.int().nonnegative()

export const amendChanges = z
  .strictObject({
    team: team.nullable(),
    /** null removes a player that was entered by mistake. */
    player: player.nullable(),
    kind: z.string(),
    stat: z.string(),
    off: player,
    on: player,
    scored: z.boolean(),
    note: z.string(),
    period: z.string().nullable(),
    clockMs: z.int().nonnegative(),
  })
  .partial()

export type AmendChanges = z.infer<typeof amendChanges>

export const matchEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...envelope, type: z.literal('period'), action: z.enum(['start', 'end']) }),
  z.strictObject({ ...envelope, type: z.literal('clock'), action: z.enum(['start', 'stop']) }),
  /** clockMs is the reading before the correction, toMs the reading after. */
  z.strictObject({ ...envelope, type: z.literal('clockSet'), toMs: z.int().nonnegative() }),
  z.strictObject({ ...envelope, type: z.literal('fullTime') }),
  /** team is null when the ball is dead or contested. */
  z.strictObject({ ...envelope, type: z.literal('possession'), team: team.nullable() }),
  /** team is the side that performed the action, so an own goal names the team that conceded. */
  z.strictObject({
    ...envelope,
    type: z.literal('score'),
    kind: z.string(),
    team,
    player: player.optional(),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal('card'),
    kind: z.enum(cardKinds),
    team,
    player: player.optional(),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal('foul'),
    kind: z.enum(foulKinds),
    team,
    player: player.optional(),
  }),
  z.strictObject({ ...envelope, type: z.literal('sub'), team, off: player, on: player }),
  z.strictObject({ ...envelope, type: z.literal('tally'), stat: z.string(), team }),
  z.strictObject({
    ...envelope,
    type: z.literal('shootout'),
    team,
    scored: z.boolean(),
    player: player.optional(),
  }),
  z.strictObject({ ...envelope, type: z.literal('highlight'), note: z.string().optional() }),
  z.strictObject({
    ...envelope,
    type: z.literal('amend'),
    target: z.string().min(1),
    changes: amendChanges,
  }),
  z.strictObject({ ...envelope, type: z.literal('void'), target: z.string().min(1) }),
])

export type MatchEvent = z.infer<typeof matchEventSchema>
export type EventType = MatchEvent['type']
export type EventOf<T extends EventType> = Extract<MatchEvent, { type: T }>
/** Events that record something, as opposed to correcting an earlier one. */
export type FactEvent = Exclude<MatchEvent, { type: 'amend' | 'void' }>
export type Team = z.infer<typeof team>
export type PerTeam<T> = Record<Team, T>

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type Stamp = 'id' | 'matchId' | 'seq' | 'at' | 'period' | 'clockMs'
/** An entry without what every entry has, for contests with no match clock. */
export type BodyOf<E> = DistributiveOmit<E, 'id' | 'matchId' | 'seq' | 'at'>
/** What happened, before it is stamped with when. */
export type EventBody = DistributiveOmit<MatchEvent, Stamp>
/** An event on its way to the server, which assigns seq. */
export type Unsaved<E> = DistributiveOmit<E, 'seq'>
export type UnsavedEvent = Unsaved<MatchEvent>

export const opponent = (t: Team): Team => (t === 'home' ? 'away' : 'home')
