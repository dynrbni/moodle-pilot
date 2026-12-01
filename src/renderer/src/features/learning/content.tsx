import DOMPurify from 'dompurify'
import { useEffect, useRef } from 'react'
import type { ActivityLocation, LearningFile } from '../../../../shared/learning'
import { fileKind, learningData, readLearningBlob } from './files'

const noFiles: LearningFile[] = []

export function safeEducationalHtml(html: string) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, mathMl: true },
    FORBID_TAGS: [
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'style',
      'link',
      'base',
      'meta',
      'svg',
      'iframe',
      'object',
      'embed',
    ],
    FORBID_ATTR: ['src', 'srcset', 'href', 'poster', 'style', 'id', 'name', 'target', 'autoplay'],
  })
}

export function EducationalContent({
  html,
  account,
  location,
  files = noFiles,
  openFile,
  openModule,
}: {
  html: string
  account?: string
  location?: ActivityLocation
  files?: LearningFile[]
  openFile?: (id: string) => void
  openModule?: (id: number) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const courseId = location?.courseId
  const moduleId = location?.moduleId

  useEffect(() => {
    const container = root.current
    if (!container) return
    const fragment = document.createRange().createContextualFragment(safeEducationalHtml(html))
    const knownFiles = new Map(files.map((file) => [file.id, file]))
    const controller = new AbortController()
    const urls: string[] = []
    const requests = new Set<string>()
    const inline: { file: LearningFile; media: HTMLImageElement | HTMLMediaElement }[] = []
    for (const node of fragment.querySelectorAll<HTMLElement>(
      '[data-learning-file], [data-learning-module]',
    )) {
      const id = node.dataset.learningFile
      const module = Number(node.dataset.learningModule)
      const file = id ? knownFiles.get(id) : undefined
      if (!(file && account) && !(module > 0 && openModule)) continue
      if (file && account && courseId && moduleId && inline.length < 12) {
        const kind = fileKind(file)
        const media =
          kind === 'image' && node.tagName === 'IMG'
            ? document.createElement('img')
            : kind === 'video' && node.matches('video, video > source')
              ? document.createElement('video')
              : kind === 'audio' && node.matches('audio, audio > source')
                ? document.createElement('audio')
                : undefined
        if (media) {
          if (media instanceof HTMLImageElement) media.alt = node.getAttribute('alt') ?? file.name
          else {
            media.controls = true
            media.preload = 'metadata'
            media.setAttribute('aria-label', file.name)
          }
          inline.push({ file, media })
          if (media instanceof HTMLImageElement && openFile) {
            const zoom = document.createElement('button')
            zoom.type = 'button'
            zoom.className = 'learning-content-link'
            zoom.setAttribute('aria-label', `Enlarge ${media.alt}`)
            zoom.append(media)
            zoom.onclick = () => openFile(file.id)
            node.replaceWith(zoom)
          } else (node.closest('video, audio') ?? node).replaceWith(media)
          continue
        }
      }
      if ((!file || !openFile) && !openModule) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'learning-content-link'
      button.textContent =
        node.textContent || node.getAttribute('alt') || (file ? file.name : 'Open activity')
      if (file && openFile) button.onclick = () => openFile(file.id)
      else if (openModule) button.onclick = () => openModule(module)
      node.replaceWith(button)
    }
    container.replaceChildren(fragment)
    if (container.textContent && /\\[([]|\$\$/.test(container.textContent)) {
      void import('./math')
        .then(({ renderLearningMath }) => {
          if (!controller.signal.aborted) renderLearningMath(container)
        })
        .catch(() => {})
    }
    if (account && courseId && moduleId) {
      void (async () => {
        for (const { file, media } of inline) {
          if (controller.signal.aborted) break
          const request = crypto.randomUUID()
          requests.add(request)
          try {
            const opened = learningData(
              await window.moodlePilot.prepareLearningFile(
                account,
                { courseId, moduleId },
                file.id,
                request,
              ),
            )
            try {
              if (opened.size > 24 * 1024 * 1024) continue
              const blob = await readLearningBlob(account, opened, controller.signal)
              const url = URL.createObjectURL(blob)
              urls.push(url)
              media.src = url
            } finally {
              await window.moodlePilot.releaseLearningFile(account, opened.ticket)
            }
          } catch {
            if (!controller.signal.aborted && media instanceof HTMLImageElement)
              media.alt += ' (unavailable)'
          } finally {
            requests.delete(request)
          }
        }
      })()
    }
    return () => {
      controller.abort()
      if (account)
        for (const id of requests)
          void window.moodlePilot.cancelLearningRequest(account, id).catch(() => {})
      for (const url of urls) URL.revokeObjectURL(url)
      container.replaceChildren()
    }
  }, [html, account, courseId, moduleId, files, openFile, openModule])

  return <div className="learning-content" ref={root} />
}
