import { useEffect, useRef } from 'react'

// Only register the outside sheet. Native Manager views keep their own nested Back behavior.
export function useOverlayBack(active: boolean, dismiss: () => void) {
  const back = useRef(dismiss)
  back.current = dismiss
  useEffect(() => {
    if (!active) return
    if (!history.state?.studio) history.pushState({ studio: true }, '')
    let popped = false
    const onBack = () => {
      popped = true
      back.current()
    }
    window.addEventListener('popstate', onBack)
    return () => {
      window.removeEventListener('popstate', onBack)
      if (!popped && history.state?.studio) history.back()
    }
  }, [active])
}
