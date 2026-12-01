import { useEffect, useState } from 'react'
import createDOMPurify from 'dompurify'
import mammoth from 'mammoth'
import { officeArchive } from './office-archive'

function safeWordHtml(html: string) {
  const purifier = createDOMPurify(window)
  purifier.addHook('uponSanitizeAttribute', (node, event) => {
    if (event.attrName !== 'src') return
    event.keepAttr =
      node.nodeName === 'IMG' &&
      /^data:image\/(png|jpeg|gif|webp|bmp);base64,[a-z0-9+/=]+$/i.test(event.attrValue)
  })
  return purifier.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'form',
      'button',
      'input',
      'iframe',
      'object',
      'embed',
      'video',
      'audio',
      'svg',
      'base',
      'link',
    ],
    FORBID_ATTR: ['style', 'srcset', 'href', 'id', 'name', 'target'],
  })
}

export default function WordPreview({ data }: { data: ArrayBuffer }) {
  const [result, setResult] = useState<{ html: string; warnings: boolean }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let stopped = false
    void Promise.resolve()
      .then(async () => {
        officeArchive(data, () => false)
        const document = await mammoth.convertToHtml(
          { arrayBuffer: data },
          {
            externalFileAccess: false,
            includeEmbeddedStyleMap: false,
            convertImage: mammoth.images.imgElement(async (image) => {
              if (!/^image\/(png|jpeg|gif|webp|bmp)$/.test(image.contentType)) return { src: '' }
              const contents = await image.readAsBase64String()
              return {
                src:
                  contents.length <= 8_000_000
                    ? `data:${image.contentType};base64,${contents}`
                    : '',
              }
            }),
          },
        )
        if (!stopped)
          setResult({ html: safeWordHtml(document.value), warnings: document.messages.length > 0 })
      })
      .catch(() => {
        if (!stopped) setError('The Word document could not be converted for preview.')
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
  if (!result) return <p role="status">Converting Word document…</p>
  return (
    <>
      <p className="notice">
        {result.warnings
          ? 'Some Word elements could not be displayed.'
          : 'Word preview may differ from the original page layout.'}
      </p>
      <article className="learning-content" dangerouslySetInnerHTML={{ __html: result.html }} />
    </>
  )
}
