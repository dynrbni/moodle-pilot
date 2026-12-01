import { ArrowRight, CircleCheck, Clock3, Flag } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { maxUploadBytes } from '../../../../shared/learning'
import type { ActivityLocation, LearningFile } from '../../../../shared/learning'
import type {
  NativeAttempt,
  NativeQuestion,
  QuizCommand,
  QuizDetails,
  QuizPage,
  QuizResponses,
  QuizReview,
  QuizSummary,
} from '../../../../shared/quiz-workspace'
import { Button } from '../../components/ui/button'
import { dateTime } from '../academic/status'
import { DetailFacts } from './detail'
import { Progress } from '../academic/records'
import { TextResponse } from './text-response'
import { FileList } from './file-list'
import { EducationalContent, safeEducationalHtml } from './content'
import { fileSize, learningData } from './files'

type Answer = Extract<QuizCommand, { kind: 'save' }>['answers'][number]
type DraftAnswer = Omit<Answer, 'files'> & { files?: File[] }
type RunQuiz = <T extends QuizCommand>(command: T) => Promise<QuizResponses[T['kind']]>

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Moodle could not complete this operation.'
}

export default function QuizWorkspace({
  account,
  courseId,
  moduleId,
  openFile,
}: ActivityLocation & { account: string; openFile: (file: LearningFile) => void }) {
  const run: RunQuiz = useCallback(
    async (command) =>
      learningData(await window.moodlePilot.runQuiz(account, { courseId, moduleId }, command)),
    [account, courseId, moduleId],
  )
  const details = useQuery({
    queryKey: ['native-quiz', account, courseId, moduleId],
    queryFn: () => run({ kind: 'details' }),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const [attempt, setAttempt] = useState<NativeAttempt>()
  const [password, setPassword] = useState('')
  const [review, setReview] = useState<QuizReview>()
  const [submitted, setSubmitted] = useState<NativeAttempt>()
  const [busy, setBusy] = useState(false)
  const [confirmStart, setConfirmStart] = useState<number>()
  const [error, setError] = useState('')
  const actionInFlight = useRef(false)
  const perform = async (action: () => Promise<void>) => {
    if (actionInFlight.current) return
    actionInFlight.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      setError(message(error))
    } finally {
      actionInFlight.current = false
      setBusy(false)
    }
  }

  if (details.isPending) return <p role="status">Checking quiz access…</p>
  if (details.isError)
    return (
      <>
        <p className="notice error-notice" role="alert">
          {details.error.message}
        </p>
        <Button type="button" variant="outline" onClick={() => void details.refetch()}>
          Check access again
        </Button>
      </>
    )
  const info = details.data
  const unfinished = info.attempts.find(
    ({ state }) => state === 'inprogress' || state === 'overdue',
  )
  const preflight = info.password ? password : undefined
  function start(confirmedTimeLimit?: number) {
    void perform(async () => {
      setAttempt(await run({ kind: 'start', password: preflight, confirmedTimeLimit }))
      setConfirmStart(undefined)
    })
  }
  if (attempt)
    return (
      <AttemptWorkspace
        key={attempt.id}
        info={info}
        account={account}
        location={{ courseId, moduleId }}
        openFile={openFile}
        run={run}
        attempt={attempt}
        password={preflight}
        close={(final) => {
          setAttempt(undefined)
          setPassword('')
          if (final) setSubmitted(final)
          void details.refetch()
        }}
      />
    )
  if (review)
    return (
      <section className="quiz-review learning-reader">
        <div className="section-toolbar">
          <h2>Attempt {review.attempt.number} review</h2>
          <Button type="button" variant="outline" onClick={() => setReview(undefined)}>
            Back to quiz
          </Button>
        </div>
        <DetailFacts
          items={[
            ['Status', 'Submitted'],
            ['Started', dateTime(review.attempt.started)],
            ['Finished', dateTime(review.attempt.finished)],
            [
              'Released grade',
              review.grade &&
                `${review.grade}${info.maxGrade === undefined ? '' : ` / ${info.maxGrade}`}`,
            ],
          ]}
        />
        {review.feedback.map((item, index) => (
          <div key={index}>
            <h4>{item.title}</h4>
            <EducationalContent html={item.html} />
          </div>
        ))}
        {review.questions.map((question) => (
          <details className="learning-panel quiz-review-question" key={question.slot}>
            <summary>
              Question {question.number}
              {question.mark === undefined
                ? ''
                : ` · ${question.mark} / ${question.maximum ?? '—'}`}
            </summary>
            <EducationalContent
              html={question.html}
              account={account}
              location={{ courseId, moduleId }}
              files={question.files}
              openFile={(id) => {
                const file = question.files?.find((item) => item.id === id)
                if (file) openFile(file)
              }}
            />
          </details>
        ))}
      </section>
    )

  return (
    <section className="quiz-detail learning-reader">
      {submitted && (
        <p className="notice" role="status">
          Moodle confirmed submission of attempt {submitted.number}.
        </p>
      )}
      {info.html && (
        <section className="learning-panel">
          <EducationalContent html={info.html} />
        </section>
      )}
      <DetailFacts
        items={[
          ['Opens', dateTime(info.opens)],
          ['Closes', dateTime(info.closes)],
          [
            'Time limit',
            info.limit === undefined
              ? undefined
              : info.limit
                ? `${Math.ceil(info.limit / 60)} min`
                : 'None',
          ],
          ['Attempts allowed', info.attemptsAllowed === 0 ? 'Unlimited' : info.attemptsAllowed],
          ['Maximum grade', info.maxGrade],
          [
            'Navigation',
            info.navigation === 'seq'
              ? 'Sequential'
              : info.navigation === 'free'
                ? 'Free'
                : undefined,
          ],
        ]}
      />
      {info.attemptIssue && <p className="notice">{info.attemptIssue}</p>}
      {[...new Set([...info.accessReasons, ...(!unfinished ? info.startReasons : [])])].map(
        (reason) => (
          <p key={reason} className="notice">
            {reason}
          </p>
        ),
      )}
      {error && (
        <p role="alert" className="notice error-notice">
          {error}
        </p>
      )}
      <section className="quiz-attempts" aria-labelledby="quiz-attempts-title">
        <div className="group-heading">
          <h2 id="quiz-attempts-title">Your attempts</h2>
          <span className="group-count">{info.attempts.length}</span>
        </div>
        {info.attempts.length ? (
          <ul className="group-list">
            {info.attempts.map((item) => (
              <li className="quiz-attempt-overview" key={item.id}>
                <header>
                  <span className="attempt-number">{item.number}</span>
                  <div>
                    <strong>Attempt {item.number}</strong>
                    <span className="learning-status" data-success={item.state === 'finished'}>
                      {item.state === 'inprogress'
                        ? 'In progress'
                        : item.state === 'finished'
                          ? 'Submitted'
                          : item.state}
                    </span>
                  </div>
                </header>
                <DetailFacts
                  items={[
                    ['Started', dateTime(item.started)],
                    ['Finished', dateTime(item.finished)],
                    [
                      'Time taken',
                      item.started && item.finished && item.finished >= item.started
                        ? `${Math.floor((item.finished - item.started) / 60)}m ${(item.finished - item.started) % 60}s`
                        : undefined,
                    ],
                  ]}
                />
                {info.canReview && item.state === 'finished' && (
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void perform(async () => {
                        setReview(await run({ kind: 'review', attemptId: item.id }))
                      })
                    }
                  >
                    Review attempt {item.number}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="notice">No attempts yet.</p>
        )}
      </section>
      {(info.canStart || info.canResume) && (
        <div className="learning-toolbar">
          {info.password && (
            <label>
              Quiz password{' '}
              <input
                type="password"
                className="learning-field"
                value={password}
                autoComplete="off"
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
          )}
          {info.canStart && confirmStart === undefined && (
            <Button
              type="button"
              disabled={busy || (info.password && !password)}
              onClick={() =>
                info.confirmTimeLimit ? setConfirmStart(info.confirmTimeLimit) : start()
              }
            >
              {busy ? 'Starting…' : 'Start attempt'}
            </Button>
          )}
          {info.canResume && unfinished && (
            <Button
              type="button"
              disabled={busy || (info.password && !password)}
              onClick={() => setAttempt(unfinished)}
            >
              {unfinished.state === 'overdue' ? 'Open overdue attempt' : 'Resume attempt'}
            </Button>
          )}
        </div>
      )}
      {info.canStart && confirmStart !== undefined && (
        <section className="learning-reader" aria-labelledby="confirm-quiz-start">
          <h3 id="confirm-quiz-start">Start timed attempt?</h3>
          <p>Moodle will start the {Math.ceil(confirmStart / 60)} min timer when you confirm.</p>
          <div className="learning-toolbar">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmStart(undefined)}
              autoFocus
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={busy || (info.password && !password)}
              onClick={() => start(confirmStart)}
            >
              {busy ? 'Starting…' : 'Confirm start'}
            </Button>
          </div>
        </section>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setError('')
            setConfirmStart(undefined)
            void details.refetch()
          }}
        >
          Refresh quiz status
        </Button>
      </div>
    </section>
  )
}

function AttemptWorkspace({
  run,
  attempt,
  password,
  info,
  close,
  account,
  location,
  openFile,
}: {
  account: string
  location: ActivityLocation
  openFile: (file: LearningFile) => void
  run: RunQuiz
  attempt: NativeAttempt
  password?: string
  info: QuizDetails
  close: (submitted?: NativeAttempt) => void
}) {
  const credentials = { attemptId: attempt.id, password }
  const [page, setPage] = useState<QuizPage>()
  const [dirty, setDirty] = useState<Record<number, DraftAnswer>>({})
  const [save, setSave] = useState<'idle' | 'saving' | 'failed' | 'reconcile'>('idle')
  const [error, setError] = useState('')
  const [display, setDisplay] = useState<'questions' | 'summary'>('questions')
  const [summary, setSummary] = useState<QuizSummary>()
  const [confirm, setConfirm] = useState(false)
  const [summaryFilter, setSummaryFilter] = useState('All')
  const [busy, setBusy] = useState(true)
  const [seconds, setSeconds] = useState<number>()
  const [online, setOnline] = useState(navigator.onLine)
  const [summaryOnly, setSummaryOnly] = useState(attempt.state === 'overdue')
  const gate = useRef(false)
  const [focusSlot, setFocusSlot] = useState<number>()

  useEffect(() => {
    if (display !== 'questions' || focusSlot === undefined) return
    document.getElementById(`quiz-slot-${focusSlot}`)?.focus()
  }, [display, focusSlot])
  const expired = seconds === 0

  useEffect(() => {
    let cancelled = false
    const initial =
      attempt.state === 'overdue'
        ? run({ kind: 'summary', attemptId: attempt.id, password }).then((result) => {
            if (!cancelled) {
              setSummary(result)
              setDisplay('summary')
            }
          })
        : run({ kind: 'page', attemptId: attempt.id, password }).then((result) => {
            if (!cancelled) setPage(result)
          })
    void initial
      .catch((reason: unknown) => {
        if (!cancelled) setError(message(reason))
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [run, attempt.id, attempt.state, password])

  useEffect(() => {
    const time = page ?? summary
    if (!time?.end) return
    const observedAt = Date.now()
    const deadline = observedAt + (time.end - time.serverNow) * 1000
    const tick = () => setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    const timer = window.setInterval(tick, 250)
    window.addEventListener('focus', tick)
    tick()
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [page, summary])

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  }, [])

  async function flush() {
    const answers = Object.values(dirty)
    if (!answers.length) return true
    if (!page || expired || !online || gate.current || save === 'reconcile') return false
    gate.current = true
    setSave('saving')
    setError('')
    try {
      const next = await run({
        kind: 'save',
        attemptId: attempt.id,
        password,
        page: page.page,
        revision: page.revision,
        answers: await Promise.all(
          answers.map(async ({ files, ...answer }) => ({
            ...answer,
            files: files
              ? await Promise.all(
                  files.map(async (file) => ({
                    name: file.name,
                    mime: file.type,
                    data: new Uint8Array(await file.arrayBuffer()),
                  })),
                )
              : undefined,
          })),
        ),
      })
      setPage(next)
      setDirty((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([slot, answer]) => dirty[Number(slot)] !== answer),
        ),
      )
      setSave('idle')
      return true
    } catch (error) {
      setSave('failed')
      setError(message(error))
      return false
    } finally {
      gate.current = false
    }
  }

  const autosave = useEffectEvent(() => {
    void flush()
  })

  useEffect(() => {
    if (
      busy ||
      save !== 'idle' ||
      expired ||
      !online ||
      info.autosaveSeconds <= 0 ||
      !Object.keys(dirty).length
    )
      return
    const timer = window.setTimeout(
      () => {
        autosave()
      },
      Math.max(750, info.autosaveSeconds * 1000),
    )
    return () => window.clearTimeout(timer)
  }, [busy, dirty, expired, info.autosaveSeconds, online, save])

  async function interact(action: () => Promise<void>) {
    if (busy || gate.current || !online) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  function change(
    question: NativeQuestion,
    control: { name: string; value: string } | boolean | File[],
  ) {
    setDirty((current) => {
      const before = current[question.slot] ?? {
        slot: question.slot,
        flagged: question.flagged,
        values: question.values,
      }
      return {
        ...current,
        [question.slot]:
          typeof control === 'boolean'
            ? { ...before, flagged: control }
            : Array.isArray(control)
              ? { ...before, files: control }
              : { ...before, values: { ...before.values, [control.name]: control.value } },
      }
    })
  }

  function goTo(next: number, slot?: number) {
    void interact(async () => {
      if (!(await flush())) return
      setPage(await run({ kind: 'page', ...credentials, page: next }))
      setFocusSlot(slot)
      setDisplay('questions')
    })
  }

  function finish() {
    void interact(async () => {
      if (!expired && !(await flush())) return
      setSummary(await run({ kind: 'summary', ...credentials }))
      if (expired) setSummaryOnly(true)
      setDisplay('summary')
    })
  }

  const pending = Object.keys(dirty).length > 0
  const pageControlsDisabled =
    busy || save === 'reconcile' || save === 'saving' || expired || !online
  return (
    <section className="quiz-workspace learning-reader">
      <header className="learning-toolbar quiz-session-heading">
        <strong>{info.name}</strong>
        <span className="learning-status">Attempt {attempt.number}</span>
        <span className="learning-status" data-success={!summaryOnly}>
          {summaryOnly ? 'Overdue' : 'In progress'}
        </span>
        {seconds !== undefined && (
          <output className="quiz-timer" aria-label="Time remaining">
            <Clock3 size={14} aria-hidden /> {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, '0')}
          </output>
        )}
        <span className="quiz-save-status" role="status">
          {online && save === 'idle' && !pending && <CircleCheck size={14} aria-hidden />}
          {!online
            ? 'Connection lost'
            : save === 'saving'
              ? 'Saving changes…'
              : save === 'failed'
                ? 'Save failed'
                : pending
                  ? 'Unsaved changes'
                  : 'All changes saved'}
        </span>
      </header>
      {error && (
        <p className="notice error-notice" role="alert">
          {error}
        </p>
      )}
      {busy && <p role="status">Contacting Moodle…</p>}
      {expired && (
        <p className="notice">Time is up. Moodle will determine the final attempt status.</p>
      )}
      {display === 'questions' && page && (
        <div className="quiz-layout">
          <aside className="learning-panel quiz-position" aria-label="Attempt progress">
            <h2>Current page</h2>
            <div>
              <strong>{String(page.page + 1).padStart(2, '0')}</strong>{' '}
              <span>of {page.totalPages}</span>
            </div>
            <Progress value={((page.page + 1) / page.totalPages) * 100} label="Page progress" />
            <div className="quiz-position-meta">
              <span>
                {page.questions.filter(({ type }) => type !== 'description').length} on this page
              </span>
              {attempt.started && <span>Started {dateTime(attempt.started)}</span>}
            </div>
          </aside>
          <div className="quiz-main">
            {page.questions.map((question) => (
              <Question
                key={question.slot}
                question={question}
                answer={dirty[question.slot]}
                disabled={busy || expired || save === 'reconcile'}
                account={account}
                location={location}
                openFile={openFile}
                change={(value) => change(question, value)}
              />
            ))}
            <div className="learning-toolbar quiz-page-actions">
              {info.navigation === 'free' && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pageControlsDisabled || page.page === 0}
                  onClick={() => goTo(page.page - 1)}
                >
                  Previous page
                </Button>
              )}
              {pending && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pageControlsDisabled}
                  onClick={() => void flush()}
                >
                  Save answers
                </Button>
              )}
              {page.next >= 0 && (
                <Button
                  type="button"
                  disabled={pageControlsDisabled}
                  onClick={() => goTo(page.next)}
                >
                  Next page <ArrowRight size={14} aria-hidden />
                </Button>
              )}
            </div>
          </div>
          <aside className="quiz-side">
            {info.navigation === 'free' && (
              <nav className="learning-panel quiz-navigation" aria-label="Quiz pages">
                <h2>Quiz pages</h2>
                <div>
                  {Array.from({ length: page.totalPages }, (_, index) => (
                    <Button
                      key={index}
                      type="button"
                      variant="outline"
                      aria-current={index === page.page ? 'page' : undefined}
                      disabled={pageControlsDisabled || index === page.page}
                      onClick={() => goTo(index)}
                    >
                      {index + 1}
                    </Button>
                  ))}
                </div>
              </nav>
            )}
            {(info.navigation === 'free' || page.next < 0 || expired) && (
              <div className="learning-panel quiz-finish">
                <p>Review your responses before submitting.</p>
                <Button
                  type="button"
                  disabled={busy || save === 'saving' || !online}
                  onClick={finish}
                >
                  Finish attempt… <ArrowRight size={14} aria-hidden />
                </Button>
              </div>
            )}
          </aside>
        </div>
      )}
      {display === 'summary' && summary && (
        <section className="quiz-summary" aria-label="Submission summary">
          <header className="section-toolbar">
            <h2>Submission summary</h2>
            <span className="muted">
              {attempt.started && `Started ${dateTime(attempt.started)}`}
            </span>
          </header>
          {summary.questions.length > 0 && (
            <>
              <DetailFacts
                className="quiz-summary-metrics"
                items={[
                  ['Questions', summary.questions.length],
                  [
                    'Answered',
                    summary.unanswered === undefined
                      ? undefined
                      : summary.questions.length - summary.unanswered,
                  ],
                  ['Unanswered', summary.unanswered],
                  ['Flagged', summary.questions.filter(({ flagged }) => flagged).length],
                ]}
              />
              {summary.questions.some(({ answered }) => answered !== undefined) && (
                <div className="segmented" role="group" aria-label="Filter questions">
                  {['All', 'Answered', 'Unanswered', 'Flagged'].map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      aria-pressed={summaryFilter === filter}
                      onClick={() => setSummaryFilter(filter)}
                    >
                      {filter}
                    </button>
                  ))}
                </div>
              )}
              {(() => {
                const questions = summary.questions.filter(
                  (question) =>
                    summaryFilter === 'All' ||
                    (summaryFilter === 'Flagged' && question.flagged) ||
                    (summaryFilter === 'Answered' && question.answered === true) ||
                    (summaryFilter === 'Unanswered' && question.answered === false),
                )
                if (!questions.length)
                  return <p className="notice">No questions match this filter.</p>
                return (
                  <ul className="group-list quiz-summary-list">
                    {questions.map((question) => (
                      <li key={question.slot}>
                        <span className="attempt-number">{question.number}</span>
                        <div>
                          <strong>{question.prompt || `Question ${question.number}`}</strong>
                          <span className="muted">
                            Page {question.page + 1}
                            {question.flagged && ' · Flagged'}
                          </span>
                        </div>
                        {question.flagged && (
                          <Flag size={14} className="quiz-flag-icon" aria-hidden />
                        )}
                        <span className="learning-status" data-success={question.answered === true}>
                          {question.status}
                        </span>
                        {info.navigation === 'free' && !expired && (
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-label={`Go to question ${question.number}`}
                            disabled={pageControlsDisabled}
                            onClick={() => goTo(question.page, question.slot)}
                          >
                            <ArrowRight size={14} aria-hidden />
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )
              })()}
            </>
          )}
          {pending && (
            <p className="notice">
              Some changes were not acknowledged by Moodle before time expired.
            </p>
          )}
          {confirm ? (
            <div
              role="alertdialog"
              aria-labelledby="quiz-confirm-title"
              aria-describedby="quiz-confirm-description"
              className="learning-reader"
            >
              <h4 id="quiz-confirm-title">Submit this quiz attempt?</h4>
              <p id="quiz-confirm-description">
                Final submission is irreversible. Moodle will grade the responses it received.
              </p>
              <div className="learning-toolbar">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirm(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={busy || !online}
                  onClick={() =>
                    void interact(async () => {
                      const submitted = await run({ kind: 'submit', ...credentials })
                      close(submitted)
                    })
                  }
                >
                  {busy ? 'Submitting…' : 'Confirm quiz submission'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="learning-toolbar quiz-summary-actions">
              {page && !summaryOnly && (
                <Button type="button" variant="outline" onClick={() => setDisplay('questions')}>
                  Back to questions
                </Button>
              )}
              <Button type="button" disabled={busy || !online} onClick={() => setConfirm(true)}>
                Submit attempt…
              </Button>
            </div>
          )}
        </section>
      )}
      <div className="learning-toolbar">
        <Button
          type="button"
          variant="outline"
          disabled={busy || save === 'saving'}
          onClick={() => {
            if (!pending) close()
            else
              void interact(async () => {
                if (await flush()) close()
              })
          }}
        >
          Back to quiz
        </Button>
        {pending && save === 'failed' && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || !online}
            onClick={() =>
              void interact(async () => {
                setPage(await run({ kind: 'page', ...credentials, page: page?.page }))
                setSave('reconcile')
              })
            }
          >
            Refresh Moodle responses
          </Button>
        )}
      </div>
      {save === 'reconcile' && (
        <section className="notice" aria-label="Resolve changed responses">
          <p>Review the latest Moodle responses before replacing them with your unsaved answers.</p>
          {page?.questions
            .filter((question) => dirty[question.slot])
            .map((question) => (
              <details key={question.slot}>
                <summary>Question {question.number} · Moodle response</summary>
                <Question
                  question={question}
                  disabled
                  account={account}
                  location={location}
                  openFile={openFile}
                  change={() => {}}
                />
              </details>
            ))}
          <div className="learning-toolbar">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDirty({})
                setSave('idle')
              }}
            >
              Use Moodle responses
            </Button>
            <Button type="button" variant="outline" onClick={() => setSave('idle')}>
              Keep my unsaved responses
            </Button>
          </div>
        </section>
      )}
    </section>
  )
}

function Question({
  question,
  answer,
  disabled,
  change,
  account,
  location,
  openFile,
}: {
  account: string
  location: ActivityLocation
  openFile: (file: LearningFile) => void
  question: NativeQuestion
  answer?: DraftAnswer
  disabled: boolean
  change: (value: { name: string; value: string } | boolean | File[]) => void
}) {
  const values = answer?.values ?? question.values
  const typeLabel: Record<string, string> = {
    multichoice: 'Multiple choice',
    truefalse: 'True or false',
    shortanswer: 'Short answer',
    numerical: 'Numerical answer',
    essay: 'Essay',
    match: 'Matching',
    description: 'Information',
  }
  const [fileError, setFileError] = useState('')
  const fileLimits = question.attachments
  const attachments = answer?.files ?? []
  const openMedia = useCallback(
    (id: string) => {
      const file = question.files?.find((item) => item.id === id)
      if (file) openFile(file)
    },
    [openFile, question.files],
  )
  const educational = { account, location, files: question.files, openFile: openMedia }
  return (
    <fieldset
      id={`quiz-slot-${question.slot}`}
      tabIndex={-1}
      className="quiz-question"
      disabled={disabled}
    >
      <legend className="sr-only">
        {question.type === 'description' ? 'Information' : `Question ${question.number}`}
      </legend>
      <header className="quiz-question-heading">
        <strong>{typeLabel[question.type] ?? question.type}</strong>
        {question.type !== 'description' && (
          <span className="learning-status">Question {question.number}</span>
        )}
        {question.status && <small>{question.status}</small>}
      </header>
      <div className="quiz-question-body">
        <EducationalContent html={question.html} {...educational} />
        {question.unsupported && (
          <p className="notice">
            {question.type} · {question.unsupported} You can continue with other questions where
            Moodle allows it.
          </p>
        )}
        {question.controls.map((control, index) => {
          const update = (value: string) => change({ name: control.name, value })
          const current = values[control.name] ?? ''
          const label =
            control.label || (control.kind === 'select' ? `Choice ${index + 1}` : 'Answer')
          if (control.kind === 'radio') {
            const clear = control.clearChoice
            const hasSelection = control.options.some((option) => option.value === current)
            return (
              <div
                key={control.name}
                className="quiz-options"
                role="group"
                aria-label="Choose one answer"
              >
                {control.options.map((option) => (
                  <label key={option.value} className="quiz-choice">
                    <input
                      type="radio"
                      name={control.name}
                      checked={current === option.value}
                      onChange={() => update(option.value)}
                    />
                    <EducationalContent html={option.html} {...educational} />
                  </label>
                ))}
                {clear && (
                  <Button
                    className="quiz-clear-choice"
                    type="button"
                    variant="ghost"
                    disabled={!hasSelection}
                    onClick={() => update(clear.value)}
                  >
                    {clear.label}
                  </Button>
                )}
              </div>
            )
          }
          if (control.kind === 'checkbox')
            return (
              <label key={control.name} className="quiz-choice">
                <input
                  type="checkbox"
                  checked={current === control.value}
                  onChange={(event) =>
                    update(event.target.checked ? control.value : control.unchecked)
                  }
                />
                <EducationalContent html={control.label} {...educational} />
              </label>
            )
          if (control.kind === 'select')
            return (
              <label key={control.name} className="quiz-choice">
                {label}
                <select
                  className="learning-field"
                  value={current}
                  onChange={(event) => update(event.target.value)}
                >
                  {control.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.html}
                    </option>
                  ))}
                </select>
              </label>
            )
          if (control.kind === 'essay') {
            const text =
              control.format === '1'
                ? (new DOMParser().parseFromString(safeEducationalHtml(current), 'text/html').body
                    .textContent ?? '')
                : current
            return (
              <div key={control.name}>
                <TextResponse
                  value={current}
                  label={label}
                  html={control.format === '1'}
                  maxLength={150_000}
                  rows={7}
                  change={update}
                />
                <small>
                  {text.trim().split(/\s+/u).filter(Boolean).length} words · {text.length}{' '}
                  characters
                </small>
              </div>
            )
          }
          return (
            <label key={control.name} className="quiz-choice">
              {label}
              <input
                className="learning-field"
                type="text"
                value={current}
                onChange={(event) => update(event.target.value)}
              />
            </label>
          )
        })}
        {fileLimits && !question.unsupported && (
          <div className="learning-reader">
            <FileList title="Saved essay attachments" files={fileLimits.existing} open={openFile} />
            <label>
              Essay attachments{' '}
              <input
                type="file"
                multiple
                accept={fileLimits.types
                  .filter((type) => type.startsWith('.') || type.includes('/'))
                  .join(',')}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  event.target.value = ''
                  if (
                    files.length > fileLimits.max ||
                    files.some((file) => !file.size || file.size > fileLimits.bytes) ||
                    files.reduce((sum, file) => sum + file.size, 0) > maxUploadBytes
                  ) {
                    setFileError(
                      `Choose up to ${fileLimits.max} files, each up to ${fileSize(fileLimits.bytes)}.`,
                    )
                    return
                  }
                  setFileError('')
                  change(files)
                }}
              />
            </label>
            {attachments.length > 0 && (
              <p>
                {attachments.map((file) => file.name).join(', ')}
                {fileLimits.existing.length ? ' · Replaces saved files' : ''}{' '}
                <Button type="button" variant="ghost" onClick={() => change([])}>
                  Clear selection
                </Button>
              </p>
            )}
            {fileError && (
              <p role="alert" className="notice error-notice">
                {fileError}
              </p>
            )}
          </div>
        )}
        {question.flaggable && !question.unsupported && (
          <label className="quiz-flag-control">
            <input
              type="checkbox"
              checked={answer?.flagged ?? question.flagged}
              onChange={(event) => change(event.target.checked)}
            />
            Flag for review
          </label>
        )}
      </div>
    </fieldset>
  )
}
