/** Drawn places to play, standing in for the camera so graphics can be judged against something. */
import type { ReactNode } from 'react'
import type { Contest } from '@touchline/core'

type Spot = readonly [x: number, away: number]

/** Places spots on the ground, in metres from a camera at a height, in a 1600 by 900 picture. */
function camera(height: number, zoom: number, horizon: number) {
  const at = ([x, away]: Spot, up = 0) =>
    `${Math.round(800 + (zoom * x) / away)} ${Math.round(horizon + (zoom * (height - up)) / away)}`
  const path = (spots: readonly Spot[]) => `M${spots.map((s) => at(s)).join('L')}`
  return {
    at,
    path,
    shape: (...spots: Spot[]) => `${path(spots)}Z`,
    /** A line on the ground, with its real width. */
    line: (a: Spot, b: Spot, wide = 0.05) => {
      const long = Math.hypot(b[0] - a[0], b[1] - a[1])
      const [x, y] = [((b[1] - a[1]) / long) * (wide / 2), ((a[0] - b[0]) / long) * (wide / 2)]
      return `${path([
        [a[0] + x, a[1] + y],
        [b[0] + x, b[1] + y],
        [b[0] - x, b[1] - y],
        [a[0] - x, a[1] - y],
      ])}Z`
    },
    /** A standing post or panel between two spots. */
    wall: (a: Spot, b: Spot, top: number, bottom = 0) =>
      `M${at(a, bottom)}L${at(b, bottom)}L${at(b, top)}L${at(a, top)}Z`,
    arc: (x: number, away: number, r: number, from = 0, to = 360) =>
      path(
        Array.from({ length: 41 }, (_, i) => {
          const a = ((from + ((to - from) * i) / 40) * Math.PI) / 180
          return [x + r * Math.cos(a), away + r * Math.sin(a)] as const
        }),
      ),
  }
}

const Sky = ({ stand = '#41596b' }: { stand?: string }) => (
  <>
    <rect width="1600" height="420" fill="#8fc3de" />
    <path d="M0 230Q400 170 800 190T1600 215V400H0Z" fill={stand} />
  </>
)
const Trees = () => (
  <>
    <rect width="1600" height="420" fill="#a9cfe2" />
    <path
      d="M0 262Q55 212 110 250Q185 222 260 250Q305 188 350 250Q425 212 500 250Q555 212 610 256Q665 188 720 256Q775 188 830 262Q895 212 960 250Q1015 212 1070 256Q1135 188 1200 262Q1265 222 1330 262Q1385 200 1440 250Q1515 212 1590 250Q1655 188 1720 256V400H0Z"
      fill="#3f6348"
    />
  </>
)

function Grass() {
  return (
    <>
      <Sky />
      <rect y="352" width="1600" height="40" fill="#0b2a18" />
      <rect y="390" width="1600" height="510" fill="#1e7a3c" />
      <g fill="#2a8c49">
        <path d="M360 390H460L-240 900H-540Z" />
        <path d="M560 390H660L330 900H40Z" />
        <path d="M760 390H860L920 900H630Z" />
        <path d="M960 390H1060L1510 900H1210Z" />
        <path d="M1160 390H1260L2100 900H1800Z" />
      </g>
      <path d="M0 470H1600" stroke="#fff" strokeWidth="5" />
      <path d="M0 760L1600 706" stroke="#fff" strokeWidth="16" />
    </>
  )
}

/** A blue water-based pitch, with the shooting circle at the right. */
function Turf() {
  const c = camera(13, 1500, 130)
  return (
    <>
      <Sky />
      <rect y="352" width="1600" height="40" fill="#14202e" />
      <rect y="390" width="1600" height="510" fill="#2c7d57" />
      <path d={c.shape([-60, 23], [60, 23], [60, 66], [-60, 66])} fill="#2665a0" />
      <g fill="#fff">
        <path d={c.line([-60, 66], [60, 66], 0.25)} />
        <path d={c.line([-60, 23], [60, 23], 0.1)} />
        <path d={c.line([-8, 23], [-8, 66], 0.12)} />
      </g>
      <path d={c.arc(28, 44, 14.6, 90, 270)} fill="none" stroke="#fff" strokeWidth="6" />
    </>
  )
}

/** A wooden floor indoors, looking across it. */
function Boards() {
  const c = camera(7, 1150, 60)
  const planks = Array.from({ length: 24 }, (_, i) => -36 + i * 3)
  return (
    <>
      <rect width="1600" height="420" fill="#1b2130" />
      <path d="M0 70H1600V300H0Z" fill="#2b3448" />
      <path d="M0 130H1600M0 190H1600M0 250H1600" stroke="#1b2130" strokeWidth="10" />
      <rect y="300" width="1600" height="60" fill="#10151f" />
      <rect y="356" width="1600" height="544" fill="#1f4a73" />
      <path d={c.shape([-36, 9.5], [36, 9.5], [36, 24.5], [-36, 24.5])} fill="#c99558" />
      <g fill="#c18c4f">
        {planks.map((x) => (
          <path key={x} d={c.shape([x, 9.5], [x + 1.5, 9.5], [x + 1.5, 24.5], [x, 24.5])} />
        ))}
      </g>
      <path d={c.shape([8.2, 14.55], [14, 14.55], [14, 19.45], [8.2, 19.45])} fill="#1f4a73" />
      <g fill="#fff">
        <path d={c.line([-36, 24.5], [14, 24.5], 0.12)} />
        <path d={c.line([-36, 9.5], [14, 9.5], 0.07)} />
        <path d={c.line([14, 9.5], [14, 24.5], 0.07)} />
        <path d={c.line([0, 9.5], [0, 24.5], 0.07)} />
      </g>
      <g fill="none" stroke="#fff" strokeWidth="5">
        <path d={c.arc(0, 17, 1.8)} />
        <path d={c.arc(8.2, 17, 1.8, 90, 270)} />
        <path
          d={`${c.arc(12.4, 17, 6.75, 102, 258)}L${c.at([14, 10.4])}M${c.at([11, 23.6])}L${c.at([14, 23.6])}`}
        />
        <path d={`${c.shape([8.2, 14.55], [14, 14.55], [14, 19.45], [8.2, 19.45])}`} />
      </g>
      <path d={c.shape([14.1, 9.5], [36, 9.5], [36, 24.5], [14.1, 24.5])} fill="#1f4a73" />
    </>
  )
}

/** A hard court, from behind one end. */
function Court() {
  const c = camera(8, 1500, 130)
  const [near, far, net] = [16.5, 40.3, 28.4]
  return (
    <>
      <Sky stand="#3a4a63" />
      <rect y="300" width="1600" height="62" fill="#123524" />
      <rect y="360" width="1600" height="540" fill="#2f7355" />
      <path d={c.shape([-5.5, near], [5.5, near], [5.5, far], [-5.5, far])} fill="#2d5f9e" />
      <g fill="#fff">
        {[-5.5, -4.1, 4.1, 5.5].map((x) => (
          <path key={x} d={c.line([x, near], [x, far], 0.06)} />
        ))}
        <path d={c.line([-5.5, near], [5.5, near], 0.1)} />
        <path d={c.line([-5.5, far], [5.5, far], 0.16)} />
        <path d={c.line([-4.1, net - 6.4], [4.1, net - 6.4], 0.09)} />
        <path d={c.line([-4.1, net + 6.4], [4.1, net + 6.4], 0.13)} />
        <path d={c.line([0, net - 6.4], [0, net + 6.4], 0.06)} />
      </g>
      <path d={c.wall([-6.4, net], [6.4, net], 0.95)} fill="#101820" opacity="0.55" />
      <path d={c.wall([-6.4, net], [6.4, net], 1, 0.9)} fill="#fff" />
    </>
  )
}

/** An oval, from behind the bowler. */
function Oval() {
  const c = camera(13, 2600, 120)
  const [near, far] = [60, 80.1]
  const stumps = (away: number) =>
    [-0.1, 0, 0.1].map((x) => (
      <path key={`${away}${x}`} d={c.wall([x - 0.03, away], [x + 0.03, away], 0.71)} />
    ))
  return (
    <>
      <Sky />
      <rect y="300" width="1600" height="40" fill="#10263c" />
      <rect y="338" width="1600" height="562" fill="#3c8a3f" />
      <g fill="#469749">
        {[46, 60, 78, 102, 140].map((d, i) => (
          <path key={d} d={c.shape([-90, d], [90, d], [90, d + 7 + i * 3], [-90, d + 7 + i * 3])} />
        ))}
      </g>
      <path d="M0 352Q800 330 1600 352" stroke="#fff" strokeWidth="5" fill="none" />
      <path
        d={c.shape([-1.53, near - 1.5], [1.53, near - 1.5], [1.53, far + 1.5], [-1.53, far + 1.5])}
        fill="#cdb98a"
      />
      <g fill="#fff">
        {([near, far] as const).map((away, i) => {
          const into = i ? -1.22 : 1.22
          return (
            <g key={away}>
              <path d={c.line([-1.32, away], [1.32, away], 0.16)} />
              <path d={c.line([-1.83, away + into], [1.83, away + into], 0.16)} />
              <path d={c.line([-1.32, away + into], [-1.32, away - into], 0.06)} />
              <path d={c.line([1.32, away + into], [1.32, away - into], 0.06)} />
            </g>
          )
        })}
      </g>
      <g fill="#e8c65a">
        {stumps(far)}
        {stumps(near)}
      </g>
    </>
  )
}

/** A sand arena with fences up. */
function Jumps() {
  const c = camera(6, 1300, 190)
  const fence = (x: number, away: number, colour: string, bars: number) => (
    <g key={`${x}${away}`}>
      {Array.from({ length: bars }, (_, i) => (
        <path
          key={i}
          d={c.wall([x, away], [x + 4, away], 0.35 + i * 0.35, 0.22 + i * 0.35)}
          fill={i % 2 ? '#fff' : colour}
        />
      ))}
      <path d={c.wall([x - 0.6, away], [x, away], 1.7)} fill="#f4f4f0" />
      <path d={c.wall([x + 4, away], [x + 4.6, away], 1.7)} fill="#f4f4f0" />
      <path d={c.wall([x - 0.6, away], [x, away], 0.5)} fill={colour} />
      <path d={c.wall([x + 4, away], [x + 4.6, away], 0.5)} fill={colour} />
    </g>
  )
  return (
    <>
      <Trees />
      <rect y="330" width="1600" height="20" fill="#2c4a33" />
      <rect y="348" width="1600" height="552" fill="#d3bd93" />
      <path d={c.shape([-60, 11.5], [60, 11.5], [60, 15], [-60, 15])} fill="#c9b286" />
      <path d={c.shape([-60, 20], [60, 20], [60, 27], [-60, 27])} fill="#c9b286" />
      <path d={c.wall([-60, 44], [60, 44], 0.9, 0.6)} fill="#fff" />
      {fence(-17, 38, '#c8352b', 4)}
      {fence(12, 34, '#1e5aa8', 4)}
      {fence(-3, 25, '#1f8a4c', 4)}
      {fence(6, 17, '#c8352b', 4)}
    </>
  )
}

/** A long arena with low white boards, from the judge's end. */
function Arena() {
  const c = camera(7, 1300, 150)
  const [near, far] = [12, 72]
  const letters: [string, number, number][] = [
    ['H', 10.7, near + 6],
    ['S', 10.7, near + 18],
    ['E', 10.7, near + 30],
    ['V', 10.7, near + 42],
    ['K', 10.7, near + 54],
    ['M', -10.7, near + 6],
    ['R', -10.7, near + 18],
    ['B', -10.7, near + 30],
    ['P', -10.7, near + 42],
    ['F', -10.7, near + 54],
    ['A', 0, far + 4],
  ]
  return (
    <>
      <Trees />
      <rect y="262" width="1600" height="638" fill="#5d8f55" />
      <path d={c.shape([-10, near], [10, near], [10, far], [-10, far])} fill="#dccdae" />
      <g fill="#d2c19e">
        {[-7.5, -2.5, 2.5, 7.5].map((x) => (
          <path
            key={x}
            d={c.shape([x - 1.2, near], [x + 1.2, near], [x + 1.2, far], [x - 1.2, far])}
          />
        ))}
      </g>
      <g fill="#fff">
        <path d={c.wall([-10, far], [-1.5, far], 0.5)} />
        <path d={c.wall([1.5, far], [10, far], 0.5)} />
        <path d={c.wall([-10, near], [-10, far], 0.35)} />
        <path d={c.wall([10, near], [10, far], 0.35)} />
        <path d={c.wall([-10, near], [10, near], 0.35)} />
      </g>
      {letters.map(([name, x, away]) => {
        const size = 1300 / away
        const [left, foot] = c.at([x, away]).split(' ').map(Number) as [number, number]
        return (
          <g key={name}>
            <rect
              x={left - size * 0.35}
              y={foot - size * 0.85}
              width={size * 0.7}
              height={size * 0.85}
              fill="#fff"
            />
            <text
              x={left}
              y={foot - size * 0.2}
              textAnchor="middle"
              fontFamily="Arial, sans-serif"
              fontWeight="700"
              fontSize={size * 0.65}
              fill="#16202c"
            >
              {name}
            </text>
          </g>
        )
      })}
    </>
  )
}

const places: Record<Contest['sport'], () => ReactNode> = {
  rugby: Grass,
  league: Grass,
  football: Grass,
  gaelic: Grass,
  hurling: Grass,
  hockey: Turf,
  basketball: Boards,
  tennis: Court,
  cricket: Oval,
  jumping: Jumps,
  dressage: Arena,
}

export function Background({ sport }: { sport: Contest['sport'] }) {
  const Place = places[sport]
  return (
    <svg viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true" data-place={sport}>
      <Place />
    </svg>
  )
}
