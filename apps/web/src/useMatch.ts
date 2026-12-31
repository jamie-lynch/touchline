import { useEffect, useState, useSyncExternalStore } from 'react'
import { MatchClient, type Socket } from './client.ts'

const make = (matchId: string, watching: boolean) =>
  new MatchClient({
    matchId,
    fetch: (url, init) => fetch(url, init),
    openSocket: (path) =>
      new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`) as unknown as Socket,
    storage: watching ? undefined : localStorage,
  })

/** Screens that never log anything pass watching, which keeps them out of the unsent queue. */
export function useMatch(matchId: string, watching = false) {
  const [client] = useState(() => make(matchId, watching))
  useEffect(() => {
    client.open()
    return () => client.close()
  }, [client])
  return { client, match: useSyncExternalStore(client.subscribe, client.snapshot) }
}

/** The time, refreshed often enough for a clock that shows seconds. */
export function useNow(client: MatchClient): Date {
  const [now, setNow] = useState(client.now)
  useEffect(() => {
    const t = setInterval(() => setNow(client.now()), 200)
    return () => clearInterval(t)
  }, [client])
  return now
}

/** crypto.randomUUID needs HTTPS or localhost, and this may run over a plain local network. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
