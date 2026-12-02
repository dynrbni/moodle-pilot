import { ErrorToast } from '../components/error-toast'
import { PageSkeleton } from '../components/loading'
import { ArrowLeft } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { ActivityLocation, LearningActivity } from '../../../shared/learning'
import { Button } from '../components/ui/button'
import { Page } from '../components/page'
import { useAcademic } from '../features/academic/hooks'
import { ActivityBreadcrumbs, activityType } from '../features/learning/detail'
import { fileKind, fileSize, learningData, useResourcePreview } from '../features/learning/files'
import { EducationalContent } from '../features/learning/content'
import { FileList } from '../features/learning/file-list'
import { BookReader } from '../features/learning/book-reader'
import { CacheSettings } from '../features/learning/cache-settings'
import { ResourceViewer } from '../features/learning/resource-viewer'
import '../styles/learning.css'

const AssignmentWorkspace = lazy(() => import('../features/learning/assignment-workspace'))
const QuizWorkspace = lazy(() => import('../features/learning/quiz-workspace'))

export default function Learning() {
  const { courseId: courseParam, moduleId: moduleParam } = useParams()
  const courseId = Number(courseParam)
  const moduleId = Number(moduleParam)
  const { account, data } = useAcademic()
  const course = data.data?.snapshot.courses.items.find(({ id }) => id === courseId)
  const module = course?.sections
    ?.flatMap(({ modules }) => modules)
    .find(({ id }) => id === moduleId)
  const type =
    module?.type ??
    (data.data?.snapshot.assignments.items.some(
      (item) => item.courseId === courseId && item.moduleId === moduleId,
    )
      ? 'assign'
      : undefined)
  const valid = [courseId, moduleId].every((id) => Number.isSafeInteger(id) && id > 0)
  const [quizHeader, setQuizHeader] = useState<HTMLDivElement | null>(null)
  const [quizBack, setQuizBack] = useState<HTMLDivElement | null>(null)
  return (
    <Page
      layout="learning"
      title={
        type === 'quiz' || type === 'assign'
          ? (module?.name ?? 'Course activities')
          : 'Course activities'
      }
      leading={
        <div className="learning-page-back">
          <Button variant="outline" size="icon" asChild>
            <Link to={valid ? `/courses/${courseId}` : '/courses'} aria-label="Back to course">
              <ArrowLeft size={15} aria-hidden />
            </Link>
          </Button>
          <div className="quiz-back-slot" ref={setQuizBack} />
        </div>
      }
      actions={<div className="quiz-header-slot" ref={setQuizHeader} />}
    >
      {account && valid ? (
        <ActivityWorkspace
          key={`${account.id}:${courseId}:${moduleId}`}
          account={account.id}
          location={{ courseId, moduleId }}
          knownType={type}
          courseName={course?.name}
          quizHeader={quizHeader}
          quizBack={quizBack}
        />
      ) : (
        <p className="notice">
          {valid ? 'Connect Moodle to view this activity.' : 'This activity is unavailable.'}
        </p>
      )}
    </Page>
  )
}

function ActivityWorkspace({
  account,
  location,
  knownType,
  courseName,
  quizHeader,
  quizBack,
}: {
  account: string
  location: ActivityLocation
  knownType?: string
  courseName?: string
  quizHeader: HTMLDivElement | null
  quizBack: HTMLDivElement | null
}) {
  const query = useQuery({
    queryKey: ['learning', account, location.courseId, location.moduleId],
    queryFn: async () =>
      learningData(await window.moodlePilot.getLearningActivity(account, location)),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
  })
  if (query.isPending)
    return (
      <PageSkeleton
        kind={knownType === 'assign' ? 'assignment' : knownType === 'quiz' ? 'quiz' : 'activity'}
      />
    )
  if (query.isError && !query.data && knownType === 'assign')
    return (
      <Suspense fallback={<PageSkeleton kind="assignment" />}>
        <AssignmentWorkspace account={account} {...location} openFile={() => {}} />
      </Suspense>
    )
  if (!query.data && query.isError)
    return (
      <div className="learning-toolbar">
        <ErrorToast message={query.error.message} />
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    )

  return (
    <ActivityContents
      account={account}
      activity={query.data}
      courseName={courseName}
      quizHeader={quizHeader}
      quizBack={quizBack}
    />
  )
}

function ActivityContents({
  account,
  activity,
  courseName,
  quizHeader,
  quizBack,
}: {
  account: string
  activity: LearningActivity
  courseName?: string
  quizHeader: HTMLDivElement | null
  quizBack: HTMLDivElement | null
}) {
  const navigate = useNavigate()
  const { preview, open: setSelected, close, onExit } = useResourcePreview()
  const showingFile = preview !== undefined && !preview.closing
  const openFile = useCallback(
    (id: string) => {
      const selected = activity.files.find((item) => item.id === id)
      if (selected) setSelected(selected)
    },
    [activity.files, setSelected],
  )
  const openModule = useCallback(
    (id: number) => {
      void navigate(`/courses/${activity.courseId}/activity/${id}`)
    },
    [activity.courseId, navigate],
  )
  const chapterIds = new Set(activity.chapters?.map(({ fileId }) => fileId))
  const files = activity.files.filter((item) => !chapterIds.has(item.id))
  const primaryFile = activity.type === 'resource' ? files[0] : undefined
  const { icon: Icon, label } = activityType(activity.type)
  return (
    <>
      {!showingFile && (
        <>
          <ActivityBreadcrumbs
            courseId={activity.courseId}
            course={courseName}
            section={activity.section}
            type={activity.type}
          />
          {activity.offline && (
            <p className="notice" role="status">
              Offline · Showing cached learning material
            </p>
          )}
        </>
      )}
      {preview && (
        <ResourceViewer
          key={preview.file.id}
          account={account}
          location={activity}
          file={preview.file}
          closing={preview.closing}
          close={close}
          onExit={onExit}
        />
      )}
      <div hidden={showingFile} className="learning-reader activity-reader">
        {activity.type === 'quiz' ? (
          <Suspense fallback={<PageSkeleton kind="quiz" />}>
            <QuizWorkspace
              account={account}
              courseId={activity.courseId}
              moduleId={activity.moduleId}
              openFile={setSelected}
              headerActions={showingFile ? null : quizHeader}
              headerBack={showingFile ? null : quizBack}
            />
          </Suspense>
        ) : activity.type === 'assign' ? (
          <Suspense fallback={<PageSkeleton kind="assignment" />}>
            <AssignmentWorkspace
              account={account}
              courseId={activity.courseId}
              moduleId={activity.moduleId}
              openFile={setSelected}
            />
          </Suspense>
        ) : (
          <>
            <header className="activity-hero group-list" data-openable={Boolean(primaryFile)}>
              <span className="activity-icon">
                <Icon size={22} aria-hidden />
              </span>
              <div>
                <h2>
                  {primaryFile ? (
                    <button
                      type="button"
                      className="learning-card-trigger"
                      onClick={() => setSelected(primaryFile)}
                    >
                      {activity.name}
                    </button>
                  ) : (
                    activity.name
                  )}
                </h2>
                <p>
                  {[
                    primaryFile ? fileKind(primaryFile).toUpperCase() : label,
                    primaryFile?.size === undefined ? undefined : fileSize(primaryFile.size),
                    primaryFile?.cached ? 'Cached offline' : undefined,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </header>
            {activity.html && (
              <EducationalContent
                html={activity.html}
                account={account}
                location={activity}
                files={activity.files}
                openFile={openFile}
                openModule={openModule}
              />
            )}
            {(activity.type === 'book' || Boolean(activity.chapters?.length)) && (
              <BookReader
                account={account}
                activity={activity}
                openFile={openFile}
                openModule={openModule}
              />
            )}
            <FileList title="Files" files={files} open={setSelected} />
            {!activity.html &&
              !files.length &&
              activity.type !== 'book' &&
              !activity.chapters?.length && (
                <p className="notice">Native content is unavailable for this activity.</p>
              )}
            {(files.length > 0 || chapterIds.size > 0) && <CacheSettings account={account} />}
          </>
        )}
      </div>
    </>
  )
}
