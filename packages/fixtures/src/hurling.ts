import type { MatchSetup } from '@touchline/core'
import { ball, card, MatchScript, score, sheet, sub, tally } from './script.ts'

export const hurlingSetup: MatchSetup = {
  id: 'har-nor-hurling',
  sport: 'hurling',
  teams: {
    home: sheet(
      'Harbour',
      'HAR',
      '#b3122b',
      15,
      // prettier-ignore
      ['Aldous', 'Brogue', 'Carney', 'Doran', 'Earley', 'Flood', 'Gannon', 'Healion', 'Ennis', 'Jacob', 'Kirwan', 'Leavy', 'Madigan', 'Neary', 'Ormond', 'Prior', 'Ruane', 'Scully', 'Tobin', 'Vesey'],
    ),
    away: sheet(
      'Northgate',
      'NOR',
      '#1c4fa3',
      15,
      // prettier-ignore
      ['Whelan', 'Archer', 'Burke', 'Clancy', 'Deasy', 'Eustace', 'Foley', 'Guiney', 'Hogan', 'Ivers', 'Jordan', 'Kinnane', 'Lawlor', 'Minogue', 'Noonan', 'Orr', 'Power', 'Regan', 'Slattery', 'Tuohy'],
    ),
  },
}

/** Harbour 2-10 to 1-10 after extra time. Covers an own goal and a second yellow in extra time. */
export const hurlingEvents = new MatchScript(hurlingSetup, '2027-05-23T15:00:00.000Z')
  .start('first')
  .at('0:00', ball('home'))
  .at('1:20', score('away', 'point', 10))
  .at('3:00', score('home', 'point', 11))
  .at('5:10', score('home', 'free', 10))
  .at('6:45', score('away', 'point', 13))
  .at('9:00', score('away', 'goal', 14), { type: 'highlight' })
  .at('12:30', score('home', 'point', 12))
  .at('15:00', ball('away'), tally('home', 'sixtyFive'))
  .at('15:20', score('home', 'free', 10))
  .at('19:00', score('home', 'point', 15))
  .at('23:40', score('away', 'free', 11))
  .at('27:00', tally('home', 'wide'))
  .at('30:15', score('home', 'point', 8))
  .at('34:00', score('away', 'point', 10))
  .end('36:40')
  .wait(12 * 60)
  .start('second')
  .at('35:00', ball('home'))
  .at('40:00', score('away', 'ownGoal', 3))
  .at('44:00', score('away', 'free', 11))
  .at('47:30', score('home', 'point', 13))
  .at('52:00', score('away', 'point', 13))
  .at('55:00', card('away', 'yellow', 4))
  .at('56:00', sub('home', 9, 16))
  .at('58:20', score('away', 'point', 12))
  .at('63:00', score('away', 'free', 11))
  .at('68:00', tally('home', 'turnoverWon'))
  .at('69:30', score('home', 'free', 10))
  .end('71:30')
  .wait(10 * 60)
  .start('extraFirst')
  .at('70:00', ball('away'))
  .at('73:00', score('home', 'point', 11))
  .at('77:00', score('away', 'free', 11))
  .at('79:00', sub('home', 12, 17))
  .end('80:30')
  .wait(3 * 60)
  .start('extraSecond')
  .at('80:00', ball('home'))
  .at('84:10', score('home', 'goal', 14), { type: 'highlight' })
  .at('87:00', card('away', 'yellow', 4))
  .at('88:00', score('home', 'free', 10))
  .at('89:30', score('away', 'point', 10))
  .end('91:00')
  .at('91:00', { type: 'fullTime' }).events
