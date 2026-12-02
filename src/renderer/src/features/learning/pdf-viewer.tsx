import { DocumentSkeleton } from '../../components/loading'
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Search,
  FileText,
  Maximize,
  Minimize,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  getDocument,
  PDFDataRangeTransport,
  PDFWorker,
  TextLayer,
  AnnotationMode,
} from 'pdfjs-dist'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'
import { notify } from '../../notifications'
import { Button } from '../../components/ui/button'
import type { OpenLearningFile } from '../../../../shared/learning'
import { fileChunk, learningData } from './files'
import { pdfDisplayScale, pdfMaxZoom, pdfMinZoom, usePdfWheelZoom } from './pdf-zoom'
import type { PdfZoom } from './pdf-zoom'

type Reading = { page: number; zoom: PdfZoom; opened: number; scroll?: { x: number; y: number } }
type Match = { page: number; start: number; end: number }
const noMatches: Match[] = []

function readPosition(key: string): Reading {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Reading> | null
    if (
      typeof saved?.page === 'number' &&
      Number.isInteger(saved.page) &&
      saved.page > 0 &&
      (saved.zoom === 'width' ||
        saved.zoom === 'page' ||
        (typeof saved.zoom === 'number' && saved.zoom > 0 && saved.zoom <= pdfMaxZoom))
    ) {
      return {
        page: saved.page,
        zoom: saved.zoom,
        opened: Date.now(),
        scroll:
          saved.scroll && Number.isFinite(saved.scroll.x) && Number.isFinite(saved.scroll.y)
            ? saved.scroll
            : undefined,
      }
    }
  } catch {
    // Reading preferences are optional.
  }
  return { page: 1, zoom: 'width', opened: Date.now() }
}

function pdfRanges(account: string, file: OpenLearningFile, onError: () => void) {
  const transport = new PDFDataRangeTransport(file.size, null, true)
  let active = true
  transport.abort = () => {
    active = false
  }
  transport.requestDataRange = (begin, end) => {
    void (async () => {
      const range = new Uint8Array(end - begin)
      for (let offset = begin; active && offset < end; offset += fileChunk) {
        const bytes = learningData(
          await window.moodlePilot.readLearningFile(
            account,
            file.ticket,
            offset,
            Math.min(fileChunk, end - offset),
          ),
        )
        range.set(bytes, offset - begin)
      }
      if (active) transport.onDataRange(begin, range)
    })().catch(() => {
      if (active) onError()
    })
  }
  return transport
}

function textRuns(items: readonly ({ str: string; hasEOL: boolean } | object)[]) {
  let text = ''
  const positions: { start: number; end: number }[] = []
  for (const item of items) {
    if (!('str' in item) || typeof item.str !== 'string') continue
    const start = text.length
    text += item.str
    positions.push({ start, end: text.length })
    if ('hasEOL' in item && item.hasEOL) text += '\n'
  }
  return { text, positions }
}

export default function PdfViewer({
  account,
  file,
  readingId,
}: {
  account: string
  file: OpenLearningFile
  readingId: string
}) {
  const storageKey = `moodlepilot:learning:${account}:pdf:${readingId}`
  const [reading, setReading] = useState(() => readPosition(storageKey))
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [source, setSource] = useState<PDFPageProxy>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<{ term: string; matches: Match[]; hasText: boolean }>()
  const [activeMatch, setActiveMatch] = useState(0)
  const [dim, setDim] = useState({ width: 780, height: 630 })
  const stage = useRef<HTMLDivElement>(null)
  const layout = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const pageList = useRef<HTMLDivElement>(null)
  const [previewReady, setPreviewReady] = useState(false)
  const enablePreviews = useCallback(() => setPreviewReady(true), [])
  const scroll = useRef<{ page: number; x: number; y: number } | undefined>(undefined)
  const restored = useRef(false)
  const total = pdf?.numPages ?? 0
  const page = Math.min(total || reading.page, reading.page)
  const currentPage = source?.pageNumber === page ? source : undefined
  const base = useMemo(() => currentPage?.getViewport({ scale: 1 }), [currentPage])
  const scale = base ? pdfDisplayScale(reading.zoom, dim, base) : 1
  const setPage = useCallback(
    (value: number) => {
      const next = Math.max(1, Math.min(total, value))
      if (next === page) return
      restored.current = true
      scroll.current = { page: next, x: 0, y: 0 }
      stage.current?.scrollTo(0, 0)
      setReading((previous) => ({ ...previous, page: next, scroll: undefined }))
    },
    [page, total],
  )
  useEffect(() => {
    const list = pageList.current
    const selected = list?.querySelector('[aria-current="page"]')
    if (!list || !selected) return
    const visible = list.getBoundingClientRect()
    const target = selected.getBoundingClientRect()
    if (target.top < visible.top) list.scrollTop += target.top - visible.top
    else if (target.bottom > visible.bottom) list.scrollTop += target.bottom - visible.bottom
    if (target.left < visible.left) list.scrollLeft += target.left - visible.left
    else if (target.right > visible.right) list.scrollLeft += target.right - visible.right
  }, [page, total])

  const setZoom = (zoom: PdfZoom) => setReading((previous) => ({ ...previous, zoom }))
  usePdfWheelZoom(stage, scale, setZoom)

  useLayoutEffect(() => {
    const node = stage.current
    if (!currentPage || !node || restored.current) return
    restored.current = true
    const position = reading.scroll
    if (position) node.scrollTo(position.x, position.y)
  }, [currentPage, reading.scroll])

  const persistPosition = useEffectEvent(() => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        ...reading,
        page,
        scroll: scroll.current?.page === page ? scroll.current : reading.scroll,
        opened: Date.now(),
      }),
    )
  })
  const rememberScroll = useEffectEvent((node: HTMLDivElement) => {
    if (restored.current) scroll.current = { page, x: node.scrollLeft, y: node.scrollTop }
  })

  useEffect(() => {
    const node = stage.current
    if (!pdf || !node) return
    let timer = 0
    const onScroll = () => {
      rememberScroll(node)
      window.clearTimeout(timer)
      timer = window.setTimeout(persistPosition, 140)
    }
    node.addEventListener('scroll', onScroll)
    return () => {
      node.removeEventListener('scroll', onScroll)
      window.clearTimeout(timer)
      persistPosition()
    }
  }, [pdf])

  useEffect(() => {
    if (!pdf) return
    const timer = window.setTimeout(persistPosition, 140)
    return () => window.clearTimeout(timer)
  }, [pdf, page, reading.zoom])

  useEffect(() => {
    const onFullscreenChange = () => setFullscreen(document.fullscreenElement === layout.current)
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  function toggleFullscreen() {
    const node = layout.current
    if (!node) return
    const change =
      document.fullscreenElement === node ? document.exitFullscreen() : node.requestFullscreen()
    void change.catch(() => notify('error', 'Could not change PDF fullscreen mode.'))
  }
  const term = query.trim()
  const currentSearch = search?.term === term ? search : undefined
  const matches = currentSearch?.matches ?? noMatches
  const currentMatch = matches[activeMatch]

  useEffect(() => {
    let stopped = false
    const port = new PdfWorker()
    const worker = PDFWorker.create({ port })
    let loading: PDFDocumentLoadingTask | undefined
    const fail = () => {
      if (!stopped)
        setError(
          'The PDF could not be opened. It may be damaged, protected by a password, or missing file data.',
        )
    }
    const range = pdfRanges(account, file, fail)
    try {
      loading = getDocument({
        range,
        worker,
        disableAutoFetch: true,
        disableStream: true,
        rangeChunkSize: 128 * 1024,
        useWasm: false,
        stopAtErrors: true,
      })
      loading.onPassword = fail
      void loading.promise.then((pdf) => {
        if (!stopped) setPdf(pdf)
      }, fail)
    } catch {
      fail()
    }
    return () => {
      stopped = true
      range.abort()
      void (loading?.destroy() ?? Promise.resolve())
        .catch(() => {})
        .finally(() => {
          worker.destroy()
          port.terminate()
        })
    }
  }, [account, file])

  useEffect(() => {
    const node = stage.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const width = Math.max(100, Math.floor(entry.contentRect.width))
      const height = Math.max(100, Math.floor(entry.contentRect.height))
      setDim((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      )
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!pdf) return
    let stopped = false
    void pdf.getPage(page).then(
      (result) => {
        if (!stopped) setSource(result)
      },
      () => {
        if (!stopped) setError('This PDF page could not be opened.')
      },
    )
    return () => {
      stopped = true
    }
  }, [pdf, page])

  useEffect(() => {
    if (!pdf || !term) return
    let stopped = false
    const timer = window.setTimeout(() => {
      void (async () => {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const pattern = new RegExp(escaped, 'giu')
        const matches: Match[] = []
        let hasText = false
        for (let number = 1; number <= pdf.numPages && !stopped; number++) {
          const source = await pdf.getPage(number)
          const { text } = textRuns((await source.getTextContent()).items)
          hasText ||= Boolean(text.trim())
          for (const result of text.matchAll(pattern))
            matches.push({
              page: number,
              start: result.index,
              end: result.index + result[0].length,
            })
          source.cleanup()
        }
        if (!stopped) {
          setSearch({ term, matches, hasText })
          setActiveMatch(0)
        }
      })().catch(() => {
        if (!stopped) setSearch({ term, matches: [], hasText: true })
      })
    }, 250)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [pdf, term])

  function goToMatch(direction: number) {
    if (!matches.length) return
    const index = (activeMatch + direction + matches.length) % matches.length
    const match = matches[index]
    if (!match) return
    setActiveMatch(index)
    setPage(match.page)
  }

  const rail = useMemo(
    () =>
      pdf &&
      !error && (
        <aside className="pdf-page-rail" aria-label="PDF pages">
          <div className="pdf-rail-heading">
            <span>Pages</span>
            <span>{total}</span>
          </div>
          <div className="pdf-pages" ref={pageList}>
            {Array.from({ length: total }, (_, index) => index + 1).map((number) => (
              <button
                key={number}
                type="button"
                aria-current={number === page ? 'page' : undefined}
                onClick={() => setPage(number)}
              >
                {previewReady ? (
                  <PdfThumbnail pdf={pdf} page={number} />
                ) : (
                  <FileText size={14} aria-hidden />
                )}
                Page {number}
              </button>
            ))}
          </div>
        </aside>
      ),
    [pdf, error, total, page, setPage, previewReady],
  )

  return (
    <div className="pdf-layout" ref={layout}>
      {rail}
      <div className="pdf-document">
        <div className="learning-toolbar pdf-controls" role="group" aria-label="PDF controls">
          <div className="pdf-control-group">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Previous page"
              title="Previous page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={15} aria-hidden />
            </Button>
            <input
              className="learning-field pdf-page-number"
              aria-label="Page"
              type="number"
              min={1}
              max={total || 1}
              value={page}
              disabled={!total}
              onChange={(event) => {
                if (event.target.valueAsNumber) setPage(event.target.valueAsNumber)
              }}
            />
            <span>of {total || '…'}</span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Next page"
              title="Next page"
              disabled={!total || page === total}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={15} aria-hidden />
            </Button>
          </div>
          <div className="pdf-control-group">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Zoom out"
              disabled={!base || scale <= pdfMinZoom}
              onClick={() => setZoom(Math.max(pdfMinZoom, scale / 1.25))}
            >
              <Minus size={14} aria-hidden />
            </Button>
            <output
              aria-label="PDF zoom"
              title="Pinch or hold Ctrl or Command while scrolling to zoom"
            >
              {Math.round(scale * 100)}%
            </output>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Zoom in"
              disabled={!base || scale >= pdfMaxZoom}
              onClick={() => setZoom(Math.min(pdfMaxZoom, Math.max(pdfMinZoom, scale * 1.25)))}
            >
              <Plus size={14} aria-hidden />
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            aria-pressed={reading.zoom === 'width'}
            onClick={() => setZoom('width')}
          >
            Fit width
          </Button>
          <Button
            type="button"
            variant="outline"
            aria-pressed={reading.zoom === 'page'}
            onClick={() => setZoom('page')}
          >
            Fit page
          </Button>
          <div className="pdf-view-options">
            <label className="pdf-search">
              <Search size={14} aria-hidden />
              <input
                type="search"
                value={query}
                maxLength={200}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search PDF"
                placeholder="Search PDF"
              />
            </label>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={fullscreen ? 'Exit PDF fullscreen' : 'Enter PDF fullscreen'}
              title={fullscreen ? 'Exit PDF fullscreen' : 'Enter PDF fullscreen'}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize size={15} aria-hidden /> : <Maximize size={15} aria-hidden />}
            </Button>
          </div>
          {term && (
            <div className="pdf-control-group pdf-matches">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Previous match"
                disabled={!matches.length}
                onClick={() => goToMatch(-1)}
              >
                <ChevronLeft size={15} aria-hidden />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Next match"
                disabled={!matches.length}
                onClick={() =>
                  goToMatch(currentMatch && currentMatch.page !== page && activeMatch === 0 ? 0 : 1)
                }
              >
                <ChevronRight size={15} aria-hidden />
              </Button>
              <span role="status">
                {!currentSearch
                  ? 'Searching…'
                  : !currentSearch.hasText
                    ? 'This PDF has no searchable text.'
                    : `${matches.length} matches`}
              </span>
            </div>
          )}
        </div>
        {error && (
          <p className="notice error-notice" role="alert">
            {error}
          </p>
        )}

        <div className="pdf-stage" ref={stage}>
          {!currentPage && !error && <DocumentSkeleton kind="pdf" />}
          {currentPage && base && !error && (
            <PdfPage
              key={page}
              source={currentPage}
              base={base}
              scale={scale}
              onReady={enablePreviews}
              matches={matches}
              activeMatch={currentMatch}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function PdfThumbnail({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let cancelled = false
    let rendering: RenderTask | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        observer.disconnect()
        void pdf
          .getPage(page)
          .then((source) => {
            if (cancelled) return
            const base = source.getViewport({ scale: 1 })
            const viewport = source.getViewport({
              scale: Math.min(40 / base.width, 52 / base.height),
            })
            canvas.width = Math.max(1, Math.ceil(viewport.width))
            canvas.height = Math.max(1, Math.ceil(viewport.height))
            rendering = source.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE })
            return rendering.promise
          })
          .catch(() => {})
      },
      { root: canvas.closest('.pdf-pages'), rootMargin: '24px' },
    )
    observer.observe(canvas)
    return () => {
      cancelled = true
      observer.disconnect()
      rendering?.cancel()
    }
  }, [pdf, page])
  return <canvas ref={ref} width={20} height={26} aria-hidden />
}

function PdfPage({
  source,
  base,
  scale,
  onReady,
  matches,
  activeMatch,
}: {
  source: PDFPageProxy
  base: ReturnType<PDFPageProxy['getViewport']>
  scale: number
  onReady: () => void
  matches: Match[]
  activeMatch?: Match
}) {
  const page = source.pageNumber
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const raster = useRef(0)
  const [ready, setReady] = useState(false)
  const [layer, setLayer] = useState<TextLayer>()
  const [error, setError] = useState('')

  useEffect(() => {
    const container = text.current
    if (!container) return
    container.replaceChildren()
    container.style.setProperty('--total-scale-factor', String(source.userUnit))
    container.style.setProperty('--scale-round-x', '1px')
    container.style.setProperty('--scale-round-y', '1px')
    const textLayer = new TextLayer({
      container,
      viewport: base,
      textContentSource: source.streamTextContent(),
    })
    let stopped = false
    void textLayer.render().then(
      () => {
        if (!stopped) setLayer(textLayer)
      },
      () => {},
    )
    return () => {
      stopped = true
      textLayer.cancel()
      source.cleanup()
    }
  }, [source, base])

  useEffect(() => {
    const visible = canvas.current
    if (!visible) return
    let stopped = false
    let task: RenderTask | undefined
    const timer = window.setTimeout(
      () => {
        const viewport = source.getViewport({ scale })
        const density = Math.min(
          devicePixelRatio || 1,
          Math.sqrt(12_000_000 / (viewport.width * viewport.height)),
          6000 / Math.max(viewport.width, viewport.height),
        )
        const buffer = document.createElement('canvas')
        buffer.width = Math.max(1, Math.floor(viewport.width * density))
        buffer.height = Math.max(1, Math.floor(viewport.height * density))
        task = source.render({
          canvas: buffer,
          viewport,
          annotationMode: AnnotationMode.DISABLE,
          transform: [density, 0, 0, density, 0, 0],
        })
        void task.promise.then(
          () => {
            if (stopped) return
            visible.width = buffer.width
            visible.height = buffer.height
            visible.getContext('2d')?.drawImage(buffer, 0, 0)
            raster.current = scale
            setReady(true)
            setError('')
            onReady()
          },
          () => {
            if (!stopped) setError('This PDF page could not be rendered.')
          },
        )
      },
      raster.current ? 140 : 0,
    )
    return () => {
      stopped = true
      window.clearTimeout(timer)
      task?.cancel()
    }
  }, [source, scale, onReady])

  useEffect(() => {
    if (!layer) return
    const found = matches.filter((match) => match.page === page)
    const patternText = layer.textContentItemsStr
    let cursor = 0
    layer.textDivs.forEach((span, index) => {
      const value = patternText[index] ?? ''
      const start = cursor
      cursor += value.length
      span.classList.toggle(
        'pdf-match',
        found.some((match) => match.start < cursor && match.end > start),
      )
      const active =
        activeMatch?.page === page && activeMatch.start < cursor && activeMatch.end > start
      span.classList.toggle('pdf-match-active', active)
      if (active) span.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (span.nextElementSibling?.tagName === 'BR') cursor++
    })
  }, [layer, page, matches, activeMatch])

  return (
    <div className="pdf-sheet" style={{ width: base.width * scale, height: base.height * scale }}>
      {error && (
        <p role="alert" className="notice error-notice">
          {error}
        </p>
      )}
      {!ready && !error && <DocumentSkeleton kind="pdf" />}
      <canvas ref={canvas} aria-label={`PDF page ${page}`} />
      <div className="pdf-text" ref={text} style={{ scale }} />
    </div>
  )
}
