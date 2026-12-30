import { useEffect, useState, useSyncExternalStore } from 'react'
import { MatchClient, type Socket } from './client.ts'

const make = (matchId: string) =>
  new MatchClient({
    matchId,
    fetch: (url, init) => fetch(url, init),
    openSocket: (path) =>
      new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`) as unknown as Socket,
    storage: localStorage,
  })

export function useMatch(matchId: string) {
  const [client] = useState(() => make(matchId))
  useEffect(() => {
    client.open()
    return () => client.close()
  }, [client])
  return { client, match: useSyncExternalStore(client.subscribe, client.snapshot) }
}

/** The time, refreshed often enough for a clock that shows seconds. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 200)
    return () => clearInterval(t)
  }, [])
  return now
}

/** crypto.randomUUID needs HTTPS or localhost, and this may run over a plain local network. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
