import { DocumentSkeleton } from '../../components/loading'
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { Button } from '../../components/ui/button'
import { EducationalContent } from './content'
import { FileList } from './file-list'
import { fileKind, learningData, useResourcePreview } from './files'

const Viewer = lazy(async () => ({ default: (await import('./resource-viewer')).ResourceViewer }))

export function CourseExtras({ account, course }: { account: string; course: number }) {
  const location = { courseId: course, moduleId: 0 }
  const { data } = useQuery({
    queryKey: ['course-overview-files', account, course],
    queryFn: async () =>
      learningData(await window.moodlePilot.getLearningActivity(account, location)),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  })
  const { preview, open, close, onExit } = useResourcePreview()
  if (!data?.files.length) return null
  const thumbnail = data.files.find((item) => fileKind(item) === 'image')
  return (
    <>
      {preview ? (
        <Suspense
          fallback={
            <DocumentSkeleton kind={fileKind(preview.file) === 'pdf' ? 'pdf' : 'document'} />
          }
        >
          <Viewer
            account={account}
            location={location}
            file={preview.file}
            closing={preview.closing}
            close={close}
            onExit={onExit}
          />
        </Suspense>
      ) : (
        <>
          {thumbnail && (
            <div className="course-thumbnail">
              <EducationalContent
                html={`<img data-learning-file="${thumbnail.id}" alt="Course thumbnail">`}
                account={account}
                location={location}
                files={data.files}
                openFile={() => open(thumbnail)}
              />
            </div>
          )}
          <FileList
            title="Course attachments"
            files={data.files.filter((item) => item !== thumbnail)}
            open={open}
          />
        </>
      )}
    </>
  )
}

export function CompletionButton({
  account,
  course,
  module,
  completed,
}: {
  account: string
  course: number
  module: number
  completed: boolean
}) {
  const [state, setState] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = state ?? completed
  async function toggle() {
    setBusy(true)
    setError('')
    try {
      setState(
        learningData(
          await window.moodlePilot.setLearningCompletion(
            account,
            { courseId: course, moduleId: module },
            !current,
          ),
        ),
      )
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Moodle did not update completion.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        aria-pressed={current}
        onClick={() => void toggle()}
      >
        {current ? 'Mark incomplete' : 'Mark complete'}
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
