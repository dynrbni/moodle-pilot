import { DocumentSkeleton, LoadingProgress, LoadingStatus } from '../../components/loading'
import { ArrowLeft, Download, PanelTop } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { notify } from '../../notifications'
import type { ActivityLocation, LearningFile, OpenLearningFile } from '../../../../shared/learning'
import { Button } from '../../components/ui/button'
import { fileKind, learningData, readLearningBlob, useLearningFile } from './files'

const OfficeViewer = lazy(() => import('./office-viewer'))
const MarkdownPreview = lazy(() => import('./markdown-preview'))
const PdfViewer = lazy(() => import('./pdf-viewer'))

export function ResourceViewer({
  account,
  location,
  file,
  closing,
  close,
  onExit,
}: {
  account: string
  location: ActivityLocation
  file: LearningFile
  closing: boolean
  close: () => void
  onExit: () => void
}) {
  const { state, retry } = useLearningFile(account, location, file.id)
  const kind = fileKind(state.status === 'ready' ? { ...file, mime: state.file.mime } : file)
  const pdf = kind === 'pdf' && state.status !== 'error'
  const skeleton = (
    <DocumentSkeleton
      kind={
        pdf
          ? 'pdf'
          : kind === 'image'
            ? 'image'
            : kind === 'xlsx'
              ? 'sheet'
              : kind === 'pptx'
                ? 'slides'
                : 'document'
      }
    />
  )
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused || closing) return
    const exit = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) setFocused(false)
    }
    document.addEventListener('keydown', exit)
    return () => document.removeEventListener('keydown', exit)
  }, [focused, closing])

  return (
    <section
      className="resource-viewer learning-reader"
      data-focused={focused}
      data-pdf={pdf}
      data-closing={closing}
      inert={closing}
      onAnimationEnd={(event) => {
        if (closing && event.target === event.currentTarget) onExit()
      }}
      aria-label={file.name}
    >
      <header className="viewer-heading">
        <Button
          type="button"
          size="icon"
          variant="outline"
          onClick={close}
          aria-label="Back to activity"
          title="Back to activity"
        >
          <ArrowLeft size={15} aria-hidden />
        </Button>
        <h2>{file.name}</h2>
        {state.status === 'ready' && (
          <>
            {state.file.cached && <span className="viewer-cached">Cached offline</span>}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void window.moodlePilot
                  .downloadLearningFile(account, state.file.ticket)
                  .then(learningData)
                  .catch((error: Error) => notify('error', error.message))
              }}
            >
              <Download size={14} aria-hidden /> Download
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-pressed={focused}
              onClick={() => setFocused(!focused)}
            >
              <PanelTop size={14} aria-hidden /> {focused ? 'Exit focus mode' : 'Focus mode'}
            </Button>
          </>
        )}
      </header>
      {state.status === 'loading' && (
        <div className="loading-download">
          <div className="learning-toolbar">
            <LoadingProgress label="File download" value={state.received} total={state.total} />
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
          {skeleton}
        </div>
      )}
      {state.status === 'error' && (
        <>
          <p role="alert" className="notice error-notice">
            {state.message}
          </p>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </>
      )}
      {state.status === 'ready' && (
        <Suspense fallback={skeleton}>
          {pdf ? (
            <PdfViewer
              account={account}
              file={state.file}
              readingId={`${location.courseId}:${location.moduleId}:${file.id}`}
            />
          ) : (
            <BlobPreview account={account} metadata={file} file={state.file} />
          )}
        </Suspense>
      )}
    </section>
  )
}

function BlobPreview({
  account,
  metadata,
  file,
}: {
  account: string
  metadata: LearningFile
  file: OpenLearningFile
}) {
  const kind = fileKind({ ...metadata, mime: file.mime })
  const [preview, setPreview] = useState<{ url: string; text?: string }>()
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    if (!['image', 'audio', 'video', 'text', 'markdown'].includes(kind)) return
    const controller = new AbortController()
    let url: string | undefined
    if ((kind === 'text' || kind === 'markdown') && file.size > 4 * 1024 * 1024) return
    void readLearningBlob(account, file, controller.signal)
      .then(async (blob) => {
        if (controller.signal.aborted) return
        if (kind === 'text' || kind === 'markdown') {
          const text = await blob.text()
          if (!controller.signal.aborted) setPreview({ url: '', text })
        } else {
          url = URL.createObjectURL(blob)
          setPreview({ url })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('The file could not be read.')
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [account, file, kind])

  if (kind === 'docx' || kind === 'xlsx' || kind === 'pptx') {
    return <OfficeViewer account={account} file={file} kind={kind} />
  }
  if (error)
    return (
      <p role="alert" className="notice error-notice">
        {error}
      </p>
    )
  if (!['image', 'audio', 'video', 'text', 'markdown'].includes(kind))
    return (
      <p className="notice">
        An in-app preview is unavailable for this format. You can download the file.
      </p>
    )
  if ((kind === 'text' || kind === 'markdown') && file.size > 4 * 1024 * 1024)
    return <p className="notice">This text file is too large to preview. You can download it.</p>
  if (!preview) return <DocumentSkeleton kind={kind === 'image' ? 'image' : 'document'} />
  const fail = () => setError('This file could not be decoded by MoodlePilot.')
  if (kind === 'audio' || kind === 'video')
    return <MediaPlayback url={preview.url} kind={kind} fail={fail} />
  if (kind === 'image')
    return (
      <>
        <div className="learning-toolbar">
          <Button
            type="button"
            variant="outline"
            onClick={() => setZoom(Math.max(0.25, zoom / 1.25))}
          >
            Zoom out
          </Button>
          <Button type="button" variant="outline" onClick={() => setZoom(Math.min(4, zoom * 1.25))}>
            Zoom in
          </Button>
          <Button type="button" variant="outline" onClick={() => setZoom(1)}>
            Fit image
          </Button>
        </div>
        <div className="learning-image-stage">
          <img
            src={preview.url}
            alt={metadata.name}
            style={{ maxWidth: `${zoom * 100}%` }}
            onError={fail}
          />
        </div>
      </>
    )
  if (kind === 'markdown') return <MarkdownPreview text={preview.text ?? ''} />
  return <pre className="learning-plain-text">{preview.text}</pre>
}

function MediaPlayback({
  url,
  kind,
  fail,
}: {
  url: string
  kind: 'audio' | 'video'
  fail: () => void
}) {
  const element = useRef<HTMLMediaElement | null>(null)
  const [loading, setLoading] = useState(true)
  const media = {
    src: url,
    controls: true,
    preload: 'metadata' as const,
    onError: fail,
    onWaiting: () => setLoading(true),
    onCanPlay: () => setLoading(false),
  }
  return (
    <>
      <div className="learning-toolbar">
        <label>
          Playback speed{' '}
          <select
            className="learning-field"
            defaultValue="1"
            onChange={(event) => {
              if (element.current) element.current.playbackRate = Number(event.target.value)
            }}
          >
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
              <option key={rate} value={rate}>
                {rate}×
              </option>
            ))}
          </select>
        </label>
        {loading && <LoadingStatus>Buffering…</LoadingStatus>}
      </div>
      {kind === 'audio' ? (
        <audio
          {...media}
          ref={(node) => {
            element.current = node
          }}
        />
      ) : (
        <video
          {...media}
          className="learning-media"
          ref={(node) => {
            element.current = node
          }}
        />
      )}
    </>
  )
}
