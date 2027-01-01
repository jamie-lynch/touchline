import { useEffect } from 'react'
import { LiveStage, Monitor } from './LiveStage.tsx'
import { currentPath } from './router.ts'
import { useMatch } from './useMatch.ts'

/**
 * The page a video mixer loads: graphics on a transparent background, and nothing else. It never
 * shows a loading or error message, because that would go to air.
 */
export function Output({ id }: { id: string }) {
  const { client, match } = useMatch(id, true)
  const pitch = currentPath().searchParams.get('background') === 'pitch'
  useEffect(() => {
    const { classList } = document.documentElement
    classList.add('output')
    classList.toggle('testing', pitch)
    return () => classList.remove('output', 'testing')
  }, [pitch])
  return (
    <Monitor behind={pitch ? match?.setup.sport : undefined}>
      {match && <LiveStage client={client} match={match} />}
    </Monitor>
  )
}
