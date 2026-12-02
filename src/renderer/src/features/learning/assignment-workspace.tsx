import { notify } from '../../notifications'
import { PageSkeleton, LoadingProgress, LoadingStatus } from '../../components/loading'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ActivityLocation, LearningFile } from '../../../../shared/learning'
import { maxUploadBytes } from '../../../../shared/learning'
import type {
  AssignmentCommand,
  AssignmentDraft,
  AssignmentResponses,
  AssignmentWorkspace as Detail,
} from '../../../../shared/assignment-workspace'
import { DetailFacts } from './detail'
import { Button } from '../../components/ui/button'
import { dateTime } from '../academic/status'
import { EducationalContent, safeEducationalHtml } from './content'
import { TextResponse } from './text-response'
import { FileList } from './file-list'
import { fileSize, learningData } from './files'

type RunAssignment = <T extends AssignmentCommand>(
  command: T,
) => Promise<AssignmentResponses[T['kind']]>
type FilePicker = { count: number; bytes: number; types: string[] }
type Confirm = 'save' | 'submit'

function statusLabel(status: string) {
  return (
    (
      {
        new: 'Not submitted',
        draft: 'Draft in Moodle',
        submitted: 'Submitted',
        reopened: 'Reopened',
        graded: 'Graded',
      } as Record<string, string>
    )[status] ?? status
  )
}

export default function AssignmentWorkspace({
  account,
  courseId,
  moduleId,
  openFile,
}: ActivityLocation & {
  account: string
  openFile: (file: LearningFile) => void
}) {
  const run: RunAssignment = useCallback(
    async (command) =>
      learningData(
        await window.moodlePilot.runAssignment(account, { courseId, moduleId }, command),
      ),
    [account, courseId, moduleId],
  )
  const details = useQuery({
    queryKey: ['native-assignment', account, courseId, moduleId],
    queryFn: () => run({ kind: 'details' }),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const local = useQuery({
    queryKey: ['native-assignment-draft', account, courseId, moduleId],
    queryFn: () => run({ kind: 'read-draft' }),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  if (details.isPending || local.isPending)
    return <PageSkeleton kind="assignment" label="Loading assignment…" />
  return (
    <>
      {details.isError && (
        <p className="notice error-notice" role="alert">
          {details.error.message}
        </p>
      )}
      {local.isError && (
        <p className="notice error-notice" role="alert">
          {local.error.message}
        </p>
      )}
      <AssignmentForm
        key={details.data?.revision ?? 'local'}
        account={account}
        location={{ courseId, moduleId }}
        run={run}
        detail={details.data}
        saved={local.data ?? null}
        openFile={openFile}
        refresh={async () => {
          await Promise.all([details.refetch(), local.refetch()])
        }}
      />
    </>
  )
}

function AssignmentForm({
  account,
  location,
  run,
  detail,
  saved,
  refresh,
  openFile,
}: {
  account: string
  location: ActivityLocation
  run: RunAssignment
  detail?: Detail
  saved: AssignmentDraft | null
  refresh: () => Promise<void>
  openFile: (file: LearningFile) => void
}) {
  const [draft, setDraft] = useState<AssignmentDraft | null>(
    () =>
      saved ??
      (detail
        ? {
            text: detail.submission?.text ?? '',
            format: detail.submission?.format ?? 2,
            revision: detail.revision,
          }
        : null),
  )
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<Confirm>()
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savingLocal, setSavingLocal] = useState(false)
  const [uploading, setUploading] = useState<{ received: number; total?: number }>()
  const request = useRef<string | undefined>(undefined)
  const pending = useRef(false)
  const mounted = useRef(false)
  const cancel = useRef<AbortController | undefined>(undefined)
  const conflict = Boolean(detail && draft && draft.revision !== detail.revision)
  const plain =
    draft?.format === 1
      ? (new DOMParser().parseFromString(safeEducationalHtml(draft.text), 'text/html').body
          .textContent ?? '')
      : (draft?.text ?? '')
  const words = plain.trim().split(/\s+/u).filter(Boolean).length
  const canEdit = Boolean(draft && ((detail?.canSave && detail.onlineText) || (!detail && saved)))

  useEffect(() => {
    mounted.current = true
    const dispose = window.moodlePilot.onLearningProgress((id, received, total) => {
      if (id === request.current) setUploading({ received, total })
    })
    return () => {
      mounted.current = false
      dispose()
      cancel.current?.abort()
      if (request.current)
        void window.moodlePilot.cancelLearningRequest(account, request.current).catch(() => {})
    }
  }, [account])

  function replaceDraft(next: AssignmentDraft) {
    setDraft(next)
    void run({ kind: 'write-draft', draft: next }).catch((error: unknown) => {
      if (mounted.current)
        setError(error instanceof Error ? error.message : 'Could not save the local draft.')
    })
  }

  function appendFiles(incoming: File[], limits: FilePicker) {
    const next = files.concat(incoming)
    const names = new Set(next.map((file) => file.name))
    if (next.length > limits.count || names.size !== next.length) {
      setError(`Choose up to ${limits.count} files with distinct names.`)
      return
    }
    for (const file of incoming) {
      if (
        !file.size ||
        file.size > limits.bytes ||
        next.reduce((sum, item) => sum + item.size, 0) > maxUploadBytes
      ) {
        setError(
          `Each file must be nonempty and at most ${fileSize(limits.bytes)}. The total limit is ${fileSize(maxUploadBytes)}.`,
        )
        return
      }
      const types = limits.types
      if (
        types.length &&
        !types.includes('*') &&
        !types.some((type) => {
          if (type.startsWith('.')) return file.name.toLowerCase().endsWith(type)
          if (type.endsWith('/*')) return file.type.startsWith(type.slice(0, -1))
          if (type.includes('/')) return file.type === type
          return /^[a-z][a-z0-9_]+$/.test(type)
        })
      ) {
        setError(`Moodle did not allow the type of ${file.name}.`)
        return
      }
    }
    setError('')
    setFiles(next)
  }

  async function send(kind: Confirm) {
    if (!detail || pending.current) return
    pending.current = true
    setError('')
    setBusy(true)
    const controller = new AbortController()
    cancel.current = controller
    try {
      if (kind === 'submit') {
        await run({ kind, accepted, revision: detail.revision })
      } else {
        const requestId = crypto.randomUUID()
        request.current = requestId
        const payload = []
        for (const file of files) {
          controller.signal.throwIfAborted()
          payload.push({
            name: file.name,
            mime: file.type,
            data: new Uint8Array(await file.arrayBuffer()),
          })
        }
        controller.signal.throwIfAborted()
        await run({
          kind,
          accepted,
          revision: detail.revision,
          requestId,
          draft: detail.onlineText ? (draft ?? undefined) : undefined,
          files: payload,
        })
      }
      if (mounted.current) {
        notify(
          'success',
          kind === 'submit' || !detail.draftWorkflow
            ? 'Assignment submitted to Moodle.'
            : 'Assignment draft saved to Moodle.',
        )
      }
      setFiles([])
      setConfirm(undefined)
      setAccepted(false)
      await refresh()
    } catch (error) {
      if (mounted.current)
        setError(
          controller.signal.aborted
            ? 'Upload cancelled. Check Moodle’s status before retrying.'
            : error instanceof Error
              ? error.message
              : 'Moodle rejected the submission.',
        )
    } finally {
      pending.current = false
      request.current = undefined
      cancel.current = undefined
      if (mounted.current) {
        setUploading(undefined)
        setBusy(false)
      }
    }
  }

  const allFiles = detail
    ? [...detail.teacherFiles, ...detail.submissionFiles, ...detail.feedbackFiles]
    : []
  const open = (id: string) => {
    const file = allFiles.find((file) => file.id === id)
    if (file) openFile(file)
  }
  const requiresAcceptance = Boolean(
    detail?.statementRequired && (confirm === 'submit' || !detail.draftWorkflow),
  )
  const invalidDraft = detail?.wordLimit !== undefined && words > detail.wordLimit
  return (
    <section className="assignment-detail learning-reader">
      {detail && (
        <>
          <DetailFacts
            items={[
              ['Opens', dateTime(detail.opens)],
              ['Due', dateTime(detail.extension ?? detail.due)],
              ['Cut-off', dateTime(detail.cutoff)],
              ['Submission', statusLabel(detail.status)],
              ...(detail.grading ? [['Grading', detail.grading] as [string, string]] : []),
              ...(detail.grade ? [['Released grade', detail.grade] as [string, string]] : []),
            ]}
          />
          {detail.html && (
            <section className="learning-panel">
              <h2>Instructions</h2>
              <EducationalContent
                html={detail.html}
                account={account}
                location={location}
                files={allFiles}
                openFile={open}
              />
            </section>
          )}
          <FileList title="Teacher attachments" files={detail.teacherFiles} open={openFile} />
          <FileList title="Submitted files" files={detail.submissionFiles} open={openFile} />
          {detail.feedback.length > 0 && (
            <section>
              <h3>Released feedback</h3>
              {detail.feedback.map((html, index) => (
                <EducationalContent
                  key={index}
                  html={html}
                  account={account}
                  location={location}
                  files={allFiles}
                  openFile={open}
                />
              ))}
            </section>
          )}
          <FileList title="Feedback attachments" files={detail.feedbackFiles} open={openFile} />
          {detail.restriction && <p className="notice">{detail.restriction}</p>}
          {!detail.canSave && detail.submission && (
            <section>
              <h3>Submitted text</h3>
              {detail.submission.format === 1 ? (
                <EducationalContent html={detail.submission.text} />
              ) : (
                <pre className="learning-plain-text">{detail.submission.text}</pre>
              )}
            </section>
          )}
        </>
      )}
      {draft && canEdit && (
        <>
          {!detail && (
            <p className="notice">Local draft · Connect to Moodle to save or submit it.</p>
          )}
          {conflict && (
            <div className="notice">
              Moodle changed this submission since the local draft was created.
              <div className="learning-toolbar">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (detail) replaceDraft({ ...draft, revision: detail.revision })
                  }}
                >
                  Keep my draft
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (detail)
                      replaceDraft({
                        text: detail.submission?.text ?? '',
                        format: detail.submission?.format ?? 2,
                        revision: detail.revision,
                      })
                  }}
                >
                  Load Moodle response
                </Button>
              </div>
            </div>
          )}
          <TextResponse
            label="Online text"
            value={draft.text}
            html={draft.format === 1}
            maxLength={200_000}
            rows={8}
            disabled={busy}
            change={(text) => replaceDraft({ ...draft, text })}
          />
          <div className="learning-toolbar">
            <label>
              Format{' '}
              <select
                className="learning-field"
                disabled={busy}
                value={draft.format}
                onChange={(event) => {
                  const format = Number(event.target.value)
                  if (format === 0 || format === 1 || format === 2 || format === 4)
                    replaceDraft({ ...draft, format })
                }}
              >
                <option value={2}>Plain text</option>
                <option value={1}>HTML</option>
                <option value={4}>Markdown</option>
                {draft.format === 0 && <option value={0}>Moodle format</option>}
              </select>
            </label>
            <span>
              {words}
              {detail?.wordLimit ? ` / ${detail.wordLimit}` : ''} words · {plain.length} characters
            </span>
          </div>
        </>
      )}
      {detail?.canSave && detail.upload && (
        <div
          className="connection-panel learning-reader"
          onDragOver={(event) => {
            if (!busy) event.preventDefault()
          }}
          onDrop={(event) => {
            event.preventDefault()
            if (!busy && detail.upload)
              appendFiles(Array.from(event.dataTransfer.files), detail.upload)
          }}
        >
          <label>
            Choose submission files or drop them here{' '}
            <input
              type="file"
              multiple
              disabled={busy}
              accept={detail.upload.types
                .filter((type) => type.startsWith('.') || type.includes('/'))
                .join(',')}
              onChange={(event) => {
                if (detail.upload) appendFiles(Array.from(event.target.files ?? []), detail.upload)
                event.target.value = ''
              }}
            />
          </label>
          <p>
            Up to {detail.upload.count} files · {fileSize(detail.upload.bytes)} per file
            {detail.upload.types.length > 0 ? ` · ${detail.upload.types.join(', ')}` : ''}
          </p>
          {files.length > 0 && (
            <ul className="record-list">
              {files.map((file) => (
                <li key={file.name}>
                  <span>
                    {file.name} · {fileSize(file.size)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setFiles(files.filter((item) => item !== file))}
                    aria-label={`Remove ${file.name}`}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {uploading && (
        <div className="learning-toolbar">
          <LoadingProgress
            label="Uploading assignment files"
            value={uploading.received}
            total={uploading.total}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              cancel.current?.abort()
              if (request.current)
                void window.moodlePilot.cancelLearningRequest(account, request.current)
            }}
          >
            Cancel upload
          </Button>
        </div>
      )}
      {busy && !uploading && <LoadingStatus>Preparing assignment submission…</LoadingStatus>}
      {error && (
        <p className="notice error-notice" role="alert">
          {error}
        </p>
      )}
      {confirm ? (
        <div
          role="alertdialog"
          aria-labelledby="assignment-confirm-title"
          className="learning-reader"
        >
          <h3 id="assignment-confirm-title">
            {confirm === 'submit' || !detail?.draftWorkflow
              ? 'Submit assignment?'
              : 'Save this draft in Moodle?'}
          </h3>
          {confirm === 'submit' && <p>Moodle will receive the saved draft for grading.</p>}
          {confirm === 'save' && files.length > 0 && Boolean(detail?.submissionFiles.length) && (
            <p>The selected files will replace the submission’s existing files.</p>
          )}
          {requiresAcceptance && detail?.statement && (
            <>
              <EducationalContent html={detail.statement} />
              <label className="quiz-choice">
                <input
                  type="checkbox"
                  checked={accepted}
                  disabled={busy}
                  onChange={(event) => setAccepted(event.target.checked)}
                />{' '}
                I accept Moodle’s submission statement.
              </label>
            </>
          )}
          <div className="learning-toolbar">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setConfirm(undefined)
                setAccepted(false)
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              loading={busy}
              disabled={requiresAcceptance && !accepted}
              onClick={() => void send(confirm)}
            >
              {confirm === 'submit' || !detail?.draftWorkflow
                ? 'Confirm assignment submission'
                : 'Confirm save to Moodle'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="learning-toolbar">
          {draft && canEdit && (
            <Button
              type="button"
              variant="outline"
              loading={savingLocal}
              onClick={() => {
                setSavingLocal(true)
                void run({ kind: 'write-draft', draft })
                  .then(() => notify('success', 'Draft saved on this device.'))
                  .catch((error: Error) => setError(error.message))
                  .finally(() => setSavingLocal(false))
              }}
            >
              Save local draft
            </Button>
          )}
          {detail?.canSave && (
            <Button
              type="button"
              disabled={busy || conflict || invalidDraft || (!plain.trim() && !files.length)}
              onClick={() => setConfirm('save')}
            >
              {detail.draftWorkflow ? 'Save draft to Moodle…' : 'Submit to Moodle…'}
            </Button>
          )}
          {detail?.canSubmit && (
            <Button
              type="button"
              disabled={
                busy ||
                Boolean(files.length) ||
                Boolean(
                  draft &&
                  (draft.text !== (detail.submission?.text ?? '') ||
                    draft.format !== (detail.submission?.format ?? 2)),
                )
              }
              onClick={() => setConfirm('submit')}
            >
              Submit saved draft…
            </Button>
          )}
          <Button type="button" variant="outline" disabled={busy} onClick={() => void refresh()}>
            Refresh Moodle status
          </Button>
        </div>
      )}
    </section>
  )
}
