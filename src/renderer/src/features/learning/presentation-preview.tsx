import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/button'
import { nodes, officeArchive, relationshipId, relationships, xmlPart } from './office-archive'

function openPresentation(data: ArrayBuffer) {
  const archive = officeArchive(data, (name) =>
    /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:_rels\/)?[^/]+\.(?:xml|rels)|media\/[^/]+\.(?:png|jpe?g|gif|webp))$/i.test(
      name,
    ),
  )
  const file = 'ppt/presentation.xml'
  const presentation = xmlPart(archive, file)
  const rels = relationships(archive, file)
  return {
    archive,
    slides: nodes(presentation, 'sldId').flatMap((entry) => {
      const id = relationshipId(entry)
      const path = id ? rels.get(id) : undefined
      return path ? [path] : []
    }),
  }
}

export default function PresentationPreview({ data }: { data: ArrayBuffer }) {
  const [deck, setDeck] = useState<ReturnType<typeof openPresentation>>()
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let stopped = false
    void Promise.resolve()
      .then(() => openPresentation(data))
      .then((value) => {
        if (!stopped) setDeck(value)
      })
      .catch(() => {
        if (!stopped) setError('The presentation could not be opened.')
      })
    return () => {
      stopped = true
    }
  }, [data])
  if (error)
    return (
      <p role="alert" className="notice error-notice">
        {error}
      </p>
    )
  if (!deck) return <p role="status">Opening presentation…</p>
  const path = deck.slides[index]
  if (!path) return <p className="notice">No readable slides were found.</p>
  return (
    <>
      <div className="learning-toolbar">
        <Button
          type="button"
          variant="outline"
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
        >
          Previous slide
        </Button>
        <span>
          Slide {index + 1} of {deck.slides.length}
        </span>
        <Button
          type="button"
          variant="outline"
          disabled={index === deck.slides.length - 1}
          onClick={() => setIndex(index + 1)}
        >
          Next slide
        </Button>
      </div>
      <p className="notice">
        Slide outline shows available text and images. Download the presentation for its original
        layout and formatting.
      </p>
      <Slide key={path} deck={deck} path={path} />
    </>
  )
}

function Slide({ deck, path }: { deck: ReturnType<typeof openPresentation>; path: string }) {
  const [slide, setSlide] = useState<{ lines: string[]; images: string[] }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let stopped = false
    const urls: string[] = []
    void Promise.resolve()
      .then(() => {
        if (stopped) return
        const xml = xmlPart(deck.archive, path)
        if (!xml) throw new Error('Missing slide')
        const rels = relationships(deck.archive, path)
        const lines = nodes(xml, 'p')
          .map((part) =>
            nodes(part, 't')
              .map((item) => item.textContent)
              .join(''),
          )
          .filter(Boolean)
        for (const image of nodes(xml, 'blip').slice(0, 24)) {
          const id = image.getAttribute('r:embed')
          const media = id ? rels.get(id) : undefined
          if (!media) continue
          const bytes = deck.archive[media]
          if (!bytes || !/^ppt\/media\/.+\.(png|jpe?g|gif|webp)$/i.test(media)) continue
          const format = media.toLowerCase().split('.').pop()
          urls.push(
            URL.createObjectURL(
              new Blob([Uint8Array.from(bytes)], {
                type: `image/${format === 'jpg' ? 'jpeg' : format}`,
              }),
            ),
          )
        }
        setSlide({ lines, images: urls })
      })
      .catch(() => {
        if (!stopped) setError('This slide could not be read.')
      })
    return () => {
      stopped = true
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [deck, path])
  if (error)
    return (
      <p role="alert" className="notice error-notice">
        {error}
      </p>
    )
  if (!slide) return <p role="status">Reading slide…</p>
  return (
    <article className="connection-panel learning-content">
      {!slide.lines.length && !slide.images.length && (
        <p>No previewable text or images on this slide.</p>
      )}
      {slide.lines.map((line, index) => (
        <p key={index}>{line}</p>
      ))}
      {slide.images.map((source, index) => (
        <img key={source} alt={`Slide image ${index + 1}`} src={source} />
      ))}
    </article>
  )
}
