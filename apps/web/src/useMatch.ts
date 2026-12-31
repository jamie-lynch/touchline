import { useEffect, useState, useSyncExternalStore } from 'react'
import { isDemo, openSocket, send } from './backend.ts'
import { MatchClient } from './client.ts'
import { browserStorage } from './demo/server.ts'

const make = (matchId: string, watching: boolean) =>
  new MatchClient({
    matchId,
    fetch: send,
    openSocket,
    storage: watching ? undefined : isDemo ? browserStorage() : localStorage,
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
