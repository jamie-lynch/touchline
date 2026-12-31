import '@fontsource/barlow/400.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@touchline/graphics/graphics.css'
import './style.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Graphics } from './Graphics.tsx'
import { Home } from './Home.tsx'
import { Operate } from './Operate.tsx'
import { Output } from './Output.tsx'
import { Render } from './Render.tsx'
import { Review } from './Review.tsx'
import { currentPath, go } from './router.ts'
import { Setup } from './Setup.tsx'

function App() {
  const [path, setPath] = useState(currentPath().pathname)
  useEffect(() => {
    const update = () => setPath(currentPath().pathname)
    addEventListener('popstate', update)
    return () => removeEventListener('popstate', update)
  }, [])
  const [, area, id, page] = path.split('/')
  if (area === '') return <Home />
  if (area === 'new') return <Setup key="new" />
  if (area === 'match' && id && page === 'setup') return <Setup key={id} id={id} />
  if (area === 'match' && id && page === 'operate') return <Operate key={id} id={id} />
  if (area === 'match' && id && page === 'graphics') return <Graphics key={id} id={id} />
  if (area === 'match' && id && page === 'review') return <Review key={id} id={id} />
  if (area === 'match' && id && page === 'render') return <Render key={id} id={id} />
  if (area === 'match' && id && page === 'output') return <Output key={id} id={id} />
  return (
    <main className="page">
      <h1>Page not found</h1>
      <button onClick={() => go('/')}>All matches</button>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
