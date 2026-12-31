import type { MatchSetup } from '@touchline/core'
import { ball, card, MatchScript, score, sheet, sub, tally } from './script.ts'

export const gaelicSetup: MatchSetup = {
  id: 'har-nor-gaelic',
  sport: 'gaelic',
  teams: {
    home: sheet(
      'Harbour',
      'HAR',
      '#b3122b',
      15,
      // prettier-ignore
      ['Farrow', 'Glenn', 'Hanley', 'Irvine', 'Joyner', 'Keogh', 'Larkin', 'Merrow', 'Nestor', 'Olden', 'Pollock', 'Quirke', 'Ronan', 'Shiel', 'Tarpey', 'Unwin', 'Varley', 'Walsh', 'Yeats', 'Ashe'],
    ),
    away: sheet(
      'Northgate',
      'NOR',
      '#1c4fa3',
      15,
      // prettier-ignore
      ['Brody', 'Carrick', 'Dolan', 'Egan', 'Finch', 'Garvey', 'Hurst', 'Ivory', 'Jarlath', 'Kerwin', 'Lavin', 'Moran', 'Nolan', 'Orwell', 'Phelan', 'Quill', 'Rowe', 'Strand', 'Tynan', 'Usher'],
    ),
  },
}

/** Harbour 2-8 to 1-10. Covers two-pointers, a black card, a yellow then a black, and a point taken back. */
export const gaelicEvents = new MatchScript(gaelicSetup, '2027-04-11T14:00:00.000Z')
  .start('first')
  .at('0:00', ball('home'))
  .at('2:10', score('home', 'point', 13))
  .at('4:30', score('away', 'free', 14))
  .at('7:00', score('home', 'twoPointer', 8))
  .at('9:20', tally('away', 'wide'))
  .at('11:00', score('away', 'point', 11))
  .at('14:45', score('home', 'goal', 14), { type: 'highlight' })
  .at('18:00', tally('away', 'fortyFive'), ball('away'))
  .at('18:20', score('away', 'free', 14))
  .at('22:00', score('away', 'point', 10))
  .at('24:10', score('away', 'point', 15))
  .at('28:00', tally('home', 'freeConceded'), card('home', 'yellow', 6))
  .at('28:30', score('away', 'twoPointer', 14))
  .at('33:00', score('home', 'point', 13))
  .end('36:20')
  .wait(12 * 60)
  .start('second')
  .at('35:00', ball('away'))
  .at('38:00', card('away', 'black', 3))
  .at('38:40', score('home', 'penaltyGoal', 14))
  .at('43:00', score('away', 'free', 14))
  .at('46:00', sub('home', 9, 17))
  .at('50:00', score('home', 'point', 13), ball('home'))
  .at('55:30', score('away', 'goal', 11), { type: 'highlight' })
  // Any two yellow or black cards make a red.
  .at('58:00', card('home', 'black', 6))
  .at('60:00', score('away', 'free', 14))
  .at('62:15', score('away', 'point', 10))
  // The umpires' flag was wrong.
  .at('64:00', score('away', 'point', 12))
  .void('64:40', (e) => e.type === 'score')
  .at('64:45', tally('away', 'wide'))
  .at('66:00', sub('away', 12, 18))
  .at('69:00', score('home', 'twoPointer', 8))
  .at('71:00', score('home', 'free', 13), { type: 'highlight', note: 'Winning free' })
  .end('72:10')
  .at('72:10', { type: 'fullTime' }).events
