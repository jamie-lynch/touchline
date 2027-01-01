import { newVideo, type LiveMessage, type Contest } from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { MatchService } from '@touchline/service'
import type { Socket } from '../client.ts'
import { BrowserStore, memoryStorage, type KeyValue } from './store.ts'

/**
 * Stands in for the server in the public demo. Each tab runs its own copy of the match service on
 * the browser's shared storage, and tells the other tabs what changed.
 */
interface Demo {
  store: BrowserStore
  service: MatchService
  sockets: Map<string, Set<Socket>>
}
type News = { matchId: string; message: LiveMessage } | 'reset'

export function browserStorage(): KeyValue {
  try {
    localStorage.getItem('touchline:')
    return localStorage
  } catch {
    return (blocked ??= memoryStorage())
  }
}
let blocked: KeyValue | undefined

let running: Demo | undefined
function start(): Demo {
  if (running) return running
  const store = new BrowserStore(browserStorage())
  const sockets: Demo['sockets'] = new Map()
  const others = new BroadcastChannel('touchline:demo')
  const tell = (matchId: string, message: LiveMessage) => {
    const data = JSON.stringify(message)
    for (const s of sockets.get(matchId) ?? []) s.onmessage?.({ data })
  }
  others.onmessage = ({ data }: MessageEvent<News>) => {
    if (data === 'reset') location.reload()
    else tell(data.matchId, data.message)
  }
  const service = new MatchService(store, (matchId, message) => {
    tell(matchId, message)
    others.postMessage({ matchId, message } satisfies News)
  })
  running = { store, service, sockets }
  seed(store)
  return running
}

/** A finished match in every sport, each with the video already lined up at kick-off. */
function seed(store: BrowserStore) {
  for (const { setup, events } of Object.values(fixtures).reverse()) {
    // Someone who came before a sport was added still gets its match.
    if (store.setup(setup.id)) continue
    const marks = [{ eventId: events[0]!.id, timecode: '10:00:00:00', recording: 'Main camera' }]
    store.import(setup, events, { ...newVideo, marks })
  }
}

/** Puts back the starter matches and removes everything else, in every open tab. */
export function reset() {
  const { store } = start()
  store.clear()
  seed(store)
  const others = new BroadcastChannel('touchline:demo')
  others.postMessage('reset' satisfies News)
  others.close()
  location.hash = '/'
  location.reload()
}

/** One tab at a time, so two saves at the same moment can't lose one. */
const alone = async <T>(work: () => T): Promise<T> =>
  navigator.locks ? navigator.locks.request('touchline:demo', work) : work()

export async function send(path: string, init: RequestInit): Promise<Response> {
  const { service } = start()
  const body = init.body ? JSON.parse(init.body as string) : undefined
  try {
    const reply = await alone(() =>
      service.handle(init.method ?? 'GET', path.slice('/api'.length), body),
    )
    return Response.json(reply.body, { status: reply.status })
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'QuotaExceededError')) throw e
    const errors = ['This browser has no room left for the demo. Reset it to start again.']
    return Response.json({ errors }, { status: 507 })
  }
}

export function openSocket(path: string): Socket {
  const { service, sockets } = start()
  const matchId = path.split('/')[3]!
  const group = sockets.get(matchId) ?? new Set()
  sockets.set(matchId, group)
  let open = true
  const close = () => {
    open = false
    group.delete(socket)
  }
  const socket: Socket = { onmessage: null, onclose: null, close }
  // A real connection never answers before the caller has attached its handlers.
  queueMicrotask(() => {
    const hello = open && service.hello(matchId)
    if (!hello) return
    group.add(socket)
    socket.onmessage?.({ data: JSON.stringify(hello) })
  })
  return socket
}

export type SportId = Contest['sport']
