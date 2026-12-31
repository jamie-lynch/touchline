import { useEffect } from 'react'
import { LiveStage, Monitor } from './LiveStage.tsx'
import { useMatch } from './useMatch.ts'

/**
 * The page a video mixer loads: graphics on a transparent background, and nothing else. It never
 * shows a loading or error message, because that would go to air.
 */
export function Output({ id }: { id: string }) {
  const { client, match } = useMatch(id, true)
  const pitch = new URLSearchParams(location.search).get('background') === 'pitch'
  useEffect(() => {
    document.documentElement.classList.add('output')
    return () => document.documentElement.classList.remove('output')
  }, [])
  return <Monitor pitch={pitch}>{match && <LiveStage client={client} match={match} />}</Monitor>
}
