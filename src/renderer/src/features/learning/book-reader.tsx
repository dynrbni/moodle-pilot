import { DocumentSkeleton } from '../../components/loading'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { LearningActivity } from '../../../../shared/learning'
import { Button } from '../../components/ui/button'
import { EducationalContent } from './content'
import { learningData } from './files'

export function BookReader({
  account,
  activity,
  openFile,
  openModule,
}: {
  account: string
  activity: LearningActivity
  openFile: (id: string) => void
  openModule: (id: number) => void
}) {
  const { courseId, moduleId } = activity
  const chapters = activity.chapters ?? []
  const key = `moodlepilot:learning:${account}:book:${courseId}:${moduleId}`
  const [chapterId, setChapter] = useState(() => localStorage.getItem(key) ?? chapters[0]?.fileId)
  const [search, setSearch] = useState('')
  const index = Math.max(
    0,
    chapters.findIndex((chapter) => chapter.fileId === chapterId),
  )
  const chapter = chapters[index]
  const html = useQuery({
    queryKey: ['native-book', account, courseId, moduleId, chapter?.fileId],
    queryFn: async () =>
      learningData(
        await window.moodlePilot.getLearningChapter(
          account,
          { courseId, moduleId },
          chapter?.fileId ?? '',
        ),
      ),
    enabled: Boolean(chapter),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
  })
  useEffect(() => {
    if (chapter && html.isSuccess) localStorage.setItem(key, chapter.fileId)
  }, [chapter, html.isSuccess, key])
  if (!chapter) return <p className="notice">Moodle returned no readable chapters for this book.</p>

  return (
    <section className="connection-panel learning-reader">
      <div className="learning-toolbar">
        <Button
          type="button"
          variant="outline"
          disabled={index === 0}
          onClick={() => setChapter(chapters[index - 1]?.fileId)}
        >
          Previous chapter
        </Button>
        <span>
          {index + 1} of {chapters.length} chapters
        </span>
        <Button
          type="button"
          variant="outline"
          disabled={index === chapters.length - 1}
          onClick={() => setChapter(chapters[index + 1]?.fileId)}
        >
          Next chapter
        </Button>
        <input
          className="learning-field"
          type="search"
          aria-label="Find chapter"
          placeholder="Find chapter"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <nav aria-label="Book chapters" className="learning-chapters">
        {chapters
          .filter((item) =>
            item.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
          )
          .map((item) => (
            <Button
              type="button"
              key={item.fileId}
              className={item.depth ? 'ml-4' : undefined}
              variant="ghost"
              aria-current={item.fileId === chapter.fileId ? 'location' : undefined}
              onClick={() => setChapter(item.fileId)}
            >
              {item.title}
            </Button>
          ))}
      </nav>
      <article>
        <h3>{chapter.title}</h3>
        {html.isPending && <DocumentSkeleton />}
        {html.isError && (
          <p className="notice error-notice" role="alert">
            {html.error.message}
          </p>
        )}
        {html.isSuccess && (
          <EducationalContent
            html={html.data}
            account={account}
            location={activity}
            files={activity.files}
            openFile={openFile}
            openModule={openModule}
          />
        )}
      </article>
    </section>
  )
}
