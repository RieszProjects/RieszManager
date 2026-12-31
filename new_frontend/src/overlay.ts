import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export type Panel = 'atlas' | 'journal' | 'person' | 'badge' | 'edit' | 'files' | 'desk'

// One entry protects the entire visit. A Back triggered by our own cleanup
// can arrive after the next sheet has already opened.
function useVisitHistory(active: boolean, dismiss: () => void) {
  const visit = useRef({ active, dismiss })
  const returning = useRef(false)
  useLayoutEffect(() => {
    visit.current = { active, dismiss }
  })
  useLayoutEffect(() => {
    function back() {
      const cleanup = returning.current
      returning.current = false
      if (!visit.current.active) return
      if (!history.state?.studio) history.pushState({ studio: true }, '')
      if (!cleanup) visit.current.dismiss()
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  useLayoutEffect(() => {
    if (returning.current) return
    if (active) {
      if (!history.state?.studio) history.pushState({ studio: true }, '')
    } else if (history.state?.studio) {
      returning.current = true
      history.back()
    }
  }, [active])
}

export async function fold(layer: HTMLElement | null) {
  if (!layer || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const motion = layer.animate(
    [
      { opacity: 1 },
      {
        opacity: 0,
        transform: layer.classList.contains('atlas-sheet')
          ? 'scale(.91)'
          : matchMedia('(max-width:759px)').matches
            ? 'translateY(36px) scale(.98)'
            : 'translateX(52px) scale(.96)',
      },
    ],
    { duration: 160, easing: 'ease-in', fill: 'forwards' },
  )
  try {
    await motion.finished
  } catch {
    /* The layer was detached. */
  }
  return motion
}

export function usePanels() {
  const [stack, setStack] = useState<Panel[]>([])
  const layer = useRef<HTMLDivElement>(null)
  const inner = useRef<(() => void) | null>(null)
  const folding = useRef(false)
  const origins = useRef<Element[]>([])
  const panel = stack.at(-1) ?? ''
  // Phone keyboards can shrink the visual viewport without resizing the page.
  // Fit the open sheet without rescaling the underlying world.
  useLayoutEffect(() => {
    const sheet = layer.current
    const view = window.visualViewport
    if ((panel !== 'person' && panel !== 'atlas') || !view || !sheet) return
    const fit = () => {
      if (view.scale !== 1) return
      sheet.style.setProperty('--sheet-height', view.height + 'px')
      sheet.style.setProperty('--sheet-top', view.offsetTop + 'px')
    }
    fit()
    view.addEventListener('resize', fit)
    view.addEventListener('scroll', fit)
    return () => {
      view.removeEventListener('resize', fit)
      view.removeEventListener('scroll', fit)
    }
  }, [panel])
  const show = useCallback((next: Panel) => {
    if (folding.current) return
    origins.current.push(document.activeElement ?? document.body)
    setStack((old) => [...old, next])
  }, [])
  const pop = useCallback(() => {
    const source = origins.current.pop()
    setStack((old) => old.slice(0, -1))
    requestAnimationFrame(() => {
      if (source instanceof HTMLElement && source.isConnected) source.focus({ preventScroll: true })
    })
  }, [])
  const close = useCallback(async () => {
    if (folding.current) return false
    folding.current = true
    const sheet = layer.current
    const animation = await fold(sheet)
    const sameSheet = layer.current === sheet
    if (sameSheet) pop()
    animation?.cancel()
    folding.current = false
    return sameSheet
  }, [pop])

  useEffect(() => {
    if (!panel || panel === 'desk' || panel === 'files') return
    const escape = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat || e.defaultPrevented || e.keyCode === 229) return
      if (e.key === 'Escape' && inner.current) return inner.current()
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') e.target.blur()
        return
      }
      if (
        e.key === 'Escape' ||
        (panel === 'atlas' && e.key.toLowerCase() === 'g') ||
        (panel === 'journal' && e.key.toLowerCase() === 'm')
      )
        close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [panel, close])
  useVisitHistory(!!panel, () => (inner.current ? inner.current() : void close()))
  return { panel, stack, show, pop, close, layer, inner }
}
