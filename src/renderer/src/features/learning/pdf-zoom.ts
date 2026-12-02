import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

export type PdfZoom = number | 'width' | 'page'
export type PdfSize = { width: number; height: number }

export const pdfMinZoom = 0.25
export const pdfMaxZoom = 4

export function pdfDisplayScale(zoom: PdfZoom, viewport: PdfSize, page: PdfSize) {
  const fitWidth = viewport.width / page.width
  return Math.min(
    pdfMaxZoom,
    typeof zoom === 'number'
      ? zoom
      : zoom === 'width'
        ? fitWidth
        : Math.min(fitWidth, viewport.height / page.height),
  )
}

export function usePdfWheelZoom(
  stage: RefObject<HTMLDivElement | null>,
  scale: number,
  setScale: (scale: number) => void,
) {
  const anchor = useRef<{ sheet: Element; x: number; y: number; u: number; v: number }>(undefined)
  const zoomAtPointer = useEffectEvent((delta: number, x: number, y: number) => {
    const sheet = stage.current?.querySelector('.pdf-sheet')
    if (!sheet || !delta) return
    const bounds = sheet.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const minimum = Math.min(pdfMinZoom, scale)
    const next = Math.max(minimum, Math.min(pdfMaxZoom, scale * Math.exp(-delta * 0.003)))
    if (next === scale) return
    anchor.current = {
      sheet,
      x,
      y,
      u: (x - bounds.left) / bounds.width,
      v: (y - bounds.top) / bounds.height,
    }
    setScale(next)
  })

  useLayoutEffect(() => {
    const point = anchor.current
    anchor.current = undefined
    const node = stage.current
    if (!point || !node?.contains(point.sheet)) return
    const bounds = point.sheet.getBoundingClientRect()
    node.scrollBy(
      bounds.left + point.u * bounds.width - point.x,
      bounds.top + point.v * bounds.height - point.y,
    )
  }, [scale, stage])

  useEffect(() => {
    const node = stage.current
    if (!node) return
    let frame = 0
    let delta = 0
    let x = 0
    let y = 0
    function wheel(event: WheelEvent) {
      if ((!event.ctrlKey && !event.metaKey) || !event.deltaY) return
      event.preventDefault()
      const mode = event.deltaMode
      const unit =
        mode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : mode === WheelEvent.DOM_DELTA_PAGE
            ? (node?.clientHeight ?? 0)
            : 1
      delta += event.deltaY * unit
      x = event.clientX
      y = event.clientY
      if (!frame) {
        frame = requestAnimationFrame(() => {
          zoomAtPointer(delta, x, y)
          frame = 0
          delta = 0
        })
      }
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => {
      node.removeEventListener('wheel', wheel)
      cancelAnimationFrame(frame)
    }
  }, [stage])
}
