import { useEffect } from 'react'
import type { Season, WeatherMode } from './seasons'

// The first render can be a different season and weather than the admin preview.
// Wait for the images selected by the settled scene, not the whole catalog.
export function useIntro(ready: boolean, season: Season, mode?: WeatherMode) {
  useEffect(() => {
    const intro = document.getElementById('guide-intro')
    if (!ready || !intro) return
    let cancelled = false
    let frame = 0
    const images = document.querySelectorAll<HTMLImageElement>('.hero-toratau, .hero-spruces')
    const decoded = Array.from(images, image => image.decode?.())
    Promise.allSettled(decoded).then(() => {
      if (cancelled) return
      // Give CSS and the precipitation canvas one painted frame before revealing the scene.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          intro.dataset.sceneReady = 'true'
          intro.dispatchEvent(new Event('scene-ready'))
        })
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [ready, season, mode])
}
