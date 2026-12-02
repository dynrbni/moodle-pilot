import { DocumentSkeleton } from '../../components/loading'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { OpenLearningFile } from '../../../../shared/learning'
import { readLearningBlob } from './files'
import { maximumOfficePreview } from './office-archive'

const Word = lazy(() => import('./word-preview'))
const Spreadsheet = lazy(() => import('./spreadsheet-preview'))
const Presentation = lazy(() => import('./presentation-preview'))

export default function OfficeViewer({
  account,
  file,
  kind,
}: {
  account: string
  file: OpenLearningFile
  kind: 'docx' | 'xlsx' | 'pptx'
}) {
  const [data, setData] = useState<ArrayBuffer>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (file.size > maximumOfficePreview) return
    const controller = new AbortController()
    void readLearningBlob(account, file, controller.signal)
      .then((blob) => blob.arrayBuffer())
      .then((buffer) => {
        if (!controller.signal.aborted) setData(buffer)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('The Office file could not be read.')
      })
    return () => controller.abort()
  }, [account, file])
  if (error)
    return (
      <p role="alert" className="notice error-notice">
        {error}
      </p>
    )
  if (file.size > maximumOfficePreview)
    return (
      <p className="notice">This Office document is too large to preview. You can download it.</p>
    )
  const preview = (
    <DocumentSkeleton kind={kind === 'xlsx' ? 'sheet' : kind === 'pptx' ? 'slides' : 'document'} />
  )
  if (!data) return preview
  return (
    <Suspense fallback={preview}>
      {kind === 'docx' ? (
        <Word data={data} />
      ) : kind === 'xlsx' ? (
        <Spreadsheet data={data} />
      ) : (
        <Presentation data={data} />
      )}
    </Suspense>
  )
}
