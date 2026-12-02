import { useCallback, useEffect, useState } from 'react'
import type {
  ActivityLocation,
  LearningFile,
  LearningResult,
  OpenLearningFile,
} from '../../../../shared/learning'
import { moodleMessages } from '../accounts/accounts'

export const fileChunk = 1024 * 1024

export function learningData<T>(result: LearningResult<T>): T {
  if (!result.ok) throw new Error(moodleMessages[result.error])
  return result.data
}

export function useResourcePreview() {
  const [preview, setPreview] = useState<{ file: LearningFile; closing: boolean }>()
  const open = useCallback((file: LearningFile) => setPreview({ file, closing: false }), [])
  return {
    preview,
    open,
    close: () => setPreview((current) => current && { ...current, closing: true }),
    onExit: () => setPreview((current) => (current === preview ? undefined : current)),
  }
}

type FileLoad =
  | { status: 'loading'; received: number; total?: number }
  | { status: 'ready'; file: OpenLearningFile }
  | { status: 'error'; message: string }

export function useLearningFile(
  account: string,
  { courseId, moduleId }: ActivityLocation,
  fileId: string,
) {
  const [state, setState] = useState<FileLoad>({ status: 'loading', received: 0 })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let cancelled = false
    let ticket: string | undefined
    const request = crypto.randomUUID()
    const stop = window.moodlePilot.onLearningProgress((id, received, total) => {
      if (!cancelled && id === request) setState({ status: 'loading', received, total })
    })
    void window.moodlePilot
      .prepareLearningFile(account, { courseId, moduleId }, fileId, request)
      .then(learningData)
      .then((file) => {
        ticket = file.ticket
        if (cancelled) return window.moodlePilot.releaseLearningFile(account, file.ticket)
        setState({ status: 'ready', file })
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'Could not open this file.',
          })
      })
    return () => {
      cancelled = true
      stop()
      void window.moodlePilot.cancelLearningRequest(account, request).catch(() => {})
      if (ticket) void window.moodlePilot.releaseLearningFile(account, ticket).catch(() => {})
    }
  }, [account, courseId, moduleId, fileId, retry])

  return {
    state,
    retry: () => {
      setState({ status: 'loading', received: 0 })
      setRetry((value) => value + 1)
    },
  }
}

export async function readLearningBlob(
  account: string,
  file: OpenLearningFile,
  signal: AbortSignal,
) {
  const chunks: ArrayBuffer[] = []
  for (let offset = 0; offset < file.size; offset += fileChunk) {
    signal.throwIfAborted()
    const bytes = learningData(
      await window.moodlePilot.readLearningFile(
        account,
        file.ticket,
        offset,
        Math.min(fileChunk, file.size - offset),
      ),
    )
    chunks.push(Uint8Array.from(bytes).buffer)
  }
  signal.throwIfAborted()
  return new Blob(chunks, { type: file.mime })
}

export function fileKind(file: Pick<LearningFile, 'name' | 'mime'>) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (file.mime === 'application/pdf' || extension === 'pdf') return 'pdf'
  if (
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico'].includes(extension ?? '') ||
    /^(image\/(png|jpeg|gif|webp|avif|bmp|x-icon))$/.test(file.mime ?? '')
  )
    return 'image'
  if (
    file.mime?.startsWith('audio/') ||
    ['mp3', 'wav', 'oga', 'm4a', 'flac'].includes(extension ?? '')
  )
    return 'audio'
  if (
    file.mime?.startsWith('video/') ||
    ['mp4', 'webm', 'ogv', 'mov', 'm4v'].includes(extension ?? '')
  )
    return 'video'
  if (extension === 'md' || file.mime === 'text/markdown') return 'markdown'
  if (extension === 'pptx' || extension === 'docx' || extension === 'xlsx') return extension
  if (extension === 'txt' || file.mime === 'text/plain') return 'text'
  return 'unsupported'
}

export function fileSize(bytes: number) {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < fileChunk
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : `${(bytes / fileChunk).toFixed(1)} MiB`
}
