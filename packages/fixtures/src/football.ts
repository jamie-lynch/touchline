import type { MatchSetup } from '@touchline/core'
import { ball, card, kick, MatchScript, score, sheet, sub, tally } from './script.ts'

export const footballSetup: MatchSetup = {
  id: 'har-nor-football',
  sport: 'football',
  teams: {
    home: sheet(
      'Harbour',
      'HAR',
      '#b3122b',
      11,
      // prettier-ignore
      ['Lund', 'Pike', 'Asante', 'Frost', 'Moss', 'Hyde', 'Amadi', 'Grange', 'Bell', 'Costa', 'Drew', 'Noble', 'Farr', 'Teale', 'Usman', 'Beck'],
    ),
    away: sheet(
      'Northgate',
      'NOR',
      '#1c4fa3',
      11,
      // prettier-ignore
      ['Orr', 'Stone', 'Lyle', 'Hobbs', 'Nash', 'Rigby', 'Cho', 'Wade', 'Parr', 'Kerr', 'Silva', 'Ashby', 'Dodd', 'Flynn', 'Gill', 'Marr'],
    ),
  },
}

/** 3-3 after extra time, Harbour win 4-3 on penalties. Covers an own goal, VAR and a second yellow. */
export const footballEvents = new MatchScript(footballSetup, '2027-01-17T14:00:05.000Z')
  .start('first')
  .at('0:00', ball('home'))
  .at('8:30', tally('home', 'shotOffTarget'), ball('away'))
  .at('12:14', score('home', 'goal', 9), { type: 'highlight' })
  .at('13:00', ball('away'))
  .at('18:25', tally('away', 'corner'))
  .at('18:31', tally('away', 'shotOnTarget'), tally('home', 'save'))
  .at('19:00', ball('home'))
  .at('33:06', score('away', 'goal', 10))
  .at('37:10', tally('home', 'foul'), card('home', 'yellow', 5))
  .at('46:30', score('home', 'ownGoal', 4))
  .end('47:30')
  .wait(15 * 60)
  .start('second')
  .at('45:00', ball('away'))
  .at('58:00', sub('home', 11, 14), ball('home'))
  .at('63:20', score('home', 'penaltyGoal', 9))
  // Goal ruled out for offside after a video check.
  .at('70:00', score('away', 'goal', 11))
  .void('71:30', (e) => e.type === 'score')
  .at('71:35', tally('away', 'offside'))
  .at('78:00', card('home', 'yellow', 5), ball('away'))
  .at('80:00', sub('away', 7, 12))
  .end('93:40')
  .wait(5 * 60)
  .start('extraFirst')
  .at('97:00', score('away', 'goal', 10))
  .end('105:30')
  .wait(60)
  .start('extraSecond')
  .at('118:00', score('home', 'goal', 14), { type: 'highlight', note: 'Late equaliser' })
  .end('121:00')
  .wait(5 * 60)
  .start('shootout')
  .at('120:00', kick('home', 9, true))
  .wait(40)
  .at('120:00', kick('away', 10, true))
  .wait(40)
  .at('120:00', kick('home', 14, false))
  .wait(40)
  .at('120:00', kick('away', 11, true))
  .wait(40)
  .at('120:00', kick('home', 8, true))
  .wait(40)
  .at('120:00', kick('away', 9, false))
  .wait(40)
  .at('120:00', kick('home', 10, true))
  .wait(40)
  .at('120:00', kick('away', 12, true))
  .wait(40)
  .at('120:00', kick('home', 6, true))
  .wait(40)
  .at('120:00', kick('away', 5, false))
  .at('120:00', { type: 'fullTime' }).events
