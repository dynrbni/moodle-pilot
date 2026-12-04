import { useAiConfiguration, useAiPreferences } from '../ai/configuration'
import { cloudStatus, useCloudCatalog } from '../ai/cloud'
import { managedQuizHasImage, supportsManagedQuizQuestion } from '../../../../shared/managed-quiz'
import { usePlatform } from '../platform/context'
import { AiAnswerButton, PracticeProgressPanel, usePracticeAi } from '../ai/practice'
import { ErrorToast } from '../../components/error-toast'
import { notify } from '../../notifications'
import { PageSkeleton, QuizQuestionSkeleton, Spinner } from '../../components/loading'
import { ArrowLeft, ArrowRight, CircleCheck, Clock3, Flag, Sparkles } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import type { MoodleErrorCode } from '../../../../shared/accounts'
import { isAiConfigured } from '../../../../shared/ai'
import { moodleMessages } from '../accounts/accounts'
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
  QuizReviewStatus,
  QuizSummary,
} from '../../../../shared/quiz-workspace'
import { Button } from '../../components/ui/button'
import { dateTime } from '../academic/status'
import { DetailFacts } from './detail'
import { EssayResponse } from './essay-response'
import { FileList } from './file-list'
import { EducationalContent } from './content'
import { fileSize } from './files'

function ReviewExplanationButton({
  account,
  location,
  attemptId,
  slot,
}: {
  account: string
  location: ActivityLocation
  attemptId: number
  slot: number
}) {
  const [state, setState] = useState<{ busy?: boolean; explanation?: string; error?: string }>({})
  async function explain() {
    setState({ busy: true })
    try {
      const result = await window.moodlePilot.explainQuizQuestion(
        account,
        location,
        attemptId,
        slot,
      )
      setState(result.ok ? { explanation: result.data } : { error: result.message })
    } catch {
      setState({ error: 'Could not get an AI explanation.' })
    }
  }
  return (
    <div className="quiz-review-ai">
      <Button type="button" variant="outline" loading={state.busy} onClick={() => void explain()}>
        <Sparkles size={16} aria-hidden /> Explain with AI
      </Button>
      {state.error && (
        <p className="muted" role="status">
          {state.error}
        </p>
      )}
      {state.explanation && (
        <p className="quiz-review-explanation" role="status">
          {state.explanation}
        </p>
      )}
    </div>
  )
}

type Answer = Extract<QuizCommand, { kind: 'save' }>['answers'][number]
type DraftAnswer = Omit<Answer, 'files'> & { files?: File[]; page?: number }
const aiQuestionTypes = new Set([
  'multichoice',
  'truefalse',
  'shortanswer',
  'essay',
  'numerical',
  'match',
  'gapselect',
])
const emptyDraft: Record<number, DraftAnswer> = {}
type RunQuiz = <T extends QuizCommand>(command: T) => Promise<QuizResponses[T['kind']]>

class QuizRequestError extends Error {
  constructor(readonly code: MoodleErrorCode) {
    super(moodleMessages[code])
  }
}

const transientSaveErrors = new Set(['network', 'timeout', 'server', 'rate_limit'])

function answered(question: NativeQuestion, answer?: DraftAnswer) {
  if (!answer && question.answered !== undefined) return question.answered
  if (answer?.files?.length || question.attachments?.existing.length) return true
  const values = { ...question.values, ...answer?.values }
  return question.controls.some((control) => {
    const value = values[control.name]
    if (control.kind === 'checkbox') return value === control.value
    if (control.kind === 'radio') return control.options.some((option) => option.value === value)
    if (control.kind === 'select') return Boolean(value && value !== '0')
    if (control.kind === 'essay' && control.format === '1')
      return Boolean(
        new DOMParser().parseFromString(value ?? '', 'text/html').body.textContent?.trim(),
      )
    return Boolean(value?.trim())
  })
}

function jumpToQuestion(slot: number) {
  const question = document.getElementById(`quiz-slot-${slot}`)
  const pane = question?.closest('.quiz-screen:fullscreen, .page-view')
  if (!question || !pane) return
  question.focus({ preventScroll: true })
  const header = pane.querySelector('.quiz-fullscreen-heading')
  const inset = header?.getBoundingClientRect().height ?? 0
  pane.scrollTop +=
    question.getBoundingClientRect().top - pane.getBoundingClientRect().top - inset - 12
}

function choiceLetter(index: number): string {
  return (
    (index < 26 ? '' : choiceLetter(Math.floor(index / 26) - 1)) +
    String.fromCharCode(65 + (index % 26))
  )
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Moodle could not complete this operation.'
}

type QuizWorkspaceProps = ActivityLocation & {
  account: string
  openFile: (file: LearningFile) => void
  headerActions: HTMLElement | null
  headerBack: HTMLElement | null
}

function QuizBackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label="Back to quiz"
      disabled={disabled}
      onClick={onClick}
    >
      <ArrowLeft size={15} aria-hidden />
    </Button>
  )
}

export default function QuizWorkspace(props: QuizWorkspaceProps) {
  return (
    <div className="quiz-screen" data-course={props.courseId} data-module={props.moduleId}>
      <QuizWorkspaceContent {...props} />
    </div>
  )
}

function QuizWorkspaceContent({
  account,
  courseId,
  moduleId,
  openFile,
  headerActions,
  headerBack,
}: QuizWorkspaceProps) {
  const run: RunQuiz = useCallback(
    async (command) => {
      const result = await window.moodlePilot.runQuiz(account, { courseId, moduleId }, command)
      if (!result.ok) throw new QuizRequestError(result.error)
      return result.data
    },
    [account, courseId, moduleId],
  )
  const queryClient = useQueryClient()
  const detailsKey = ['native-quiz', account, courseId, moduleId] as const
  const platform = usePlatform()
  const details = useQuery({
    queryKey: detailsKey,
    queryFn: () => run({ kind: 'details' }),
    retry: false,
    networkMode: 'always',
    gcTime: 60_000,
    staleTime: 10_000,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
  })
  const security = details.data?.security.browser
  const securityIssue =
    security === 'seb' || security === 'unsupported' ? details.data?.attemptIssue : undefined
  useEffect(() => {
    if (securityIssue) notify('warning', securityIssue)
  }, [securityIssue])
  const [attempt, setAttempt] = useState<NativeAttempt>()
  const [password, setPassword] = useState('')
  const [review, setReview] = useState<QuizReview>()
  const [action, setAction] = useState<'start' | 'review'>()
  const busy = action !== undefined
  const [confirmStart, setConfirmStart] = useState<number>()
  const actionInFlight = useRef(false)
  const [search] = useSearchParams()
  const [deadlineResumeDismissed, setDeadlineResumeDismissed] = useState(false)
  const reviewIds = details.data?.attempts
    .filter(({ reviewStatus }) => reviewStatus === 'pending')
    .map(({ id }) => id)
  const reviewKey = [...detailsKey, 'review-access', reviewIds] as const
  const reviewAccess = useQuery({
    queryKey: reviewKey,
    queryFn: () => run({ kind: 'review-access' }),
    enabled: !attempt && !review && Boolean(reviewIds?.length),
    gcTime: 60_000,
    staleTime: 10_000,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    retry: false,
  })
  const [quizClock, setQuizClock] = useState(Date.now)
  const resumeUntil = details.data?.resumeUntil
  const serverNow = details.data?.serverNow
  const resumeDeadline =
    resumeUntil && serverNow !== undefined
      ? details.dataUpdatedAt + (resumeUntil - serverNow) * 1000
      : undefined
  useEffect(() => {
    if (attempt || review || resumeDeadline === undefined) return
    const delay = Math.max(0, resumeDeadline - Date.now())
    const timer = window.setTimeout(() => {
      setQuizClock(Date.now())
      void queryClient.invalidateQueries({ queryKey: ['native-quiz', account, courseId, moduleId] })
    }, delay)
    return () => window.clearTimeout(timer)
  }, [account, attempt, courseId, moduleId, queryClient, resumeDeadline, review])
  const perform = async (kind: 'start' | 'review', action: () => Promise<void>) => {
    if (actionInFlight.current) return
    actionInFlight.current = true
    setAction(kind)
    try {
      await action()
    } catch (error) {
      if (error instanceof QuizRequestError && error.code === 'quiz_ended') void details.refetch()
      notify('error', message(error))
    } finally {
      actionInFlight.current = false
      setAction(undefined)
    }
  }

  if (details.isPending) return <PageSkeleton kind="quiz" label="Checking quiz access…" />
  if (!details.data && details.isError)
    return (
      <>
        <ErrorToast message={details.error.message} />
        <Button type="button" variant="outline" onClick={() => void details.refetch()}>
          Check access again
        </Button>
      </>
    )
  const info = details.data
  const unfinished = info.attempts.find(
    ({ state }) => state === 'inprogress' || state === 'overdue',
  )
  const canResume =
    info.canResume &&
    !details.isFetching &&
    !details.isError &&
    (resumeDeadline === undefined || quizClock < resumeDeadline)
  const needsPassword = info.security.passwordRequired
  const preflight = needsPassword ? password : undefined
  function start(confirmedTimeLimit?: number) {
    void perform('start', async () => {
      setAttempt(await run({ kind: 'start', password: preflight, confirmedTimeLimit }))
      setConfirmStart(undefined)
    })
  }
  const currentAttempt =
    attempt ??
    (search.get('resume') === '1' && !deadlineResumeDismissed && canResume && !needsPassword
      ? unfinished
      : undefined)
  if (currentAttempt) {
    return (
      <>
        <AttemptWorkspace
          key={currentAttempt.id}
          info={info}
          account={account}
          location={{ courseId, moduleId }}
          openFile={openFile}
          headerActions={headerActions}
          headerBack={headerBack}
          fullscreen={false}
          run={run}
          attempt={currentAttempt}
          password={preflight}
          paused={false}
          close={(final) => {
            setDeadlineResumeDismissed(true)
            setAttempt(undefined)
            setPassword('')
            if (final) {
              queryClient.setQueryData<QuizDetails>(
                detailsKey,
                (previous) =>
                  previous && {
                    ...previous,
                    canStart: false,
                    canResume: false,
                    attempts: [
                      ...previous.attempts.filter(({ id }) => id !== final.id),
                      {
                        ...final,
                        reviewStatus: 'pending',
                      },
                    ],
                  },
              )
              notify('success', `Moodle confirmed submission of attempt ${final.number}.`)
            }
            void details.refetch()
          }}
        />
      </>
    )
  }
  if (review)
    return (
      <section className="quiz-review learning-reader">
        {headerBack &&
          createPortal(<QuizBackButton onClick={() => setReview(undefined)} />, headerBack)}
        <div className="section-toolbar">
          <h2>Attempt {review.attempt.number} review</h2>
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
            {(platform.cloudAi || platform.personalAi) && (
              <ReviewExplanationButton
                account={account}
                location={{ courseId, moduleId }}
                attemptId={review.attempt.id}
                slot={question.slot}
              />
            )}
          </details>
        ))}
      </section>
    )

  return (
    <section className="quiz-detail learning-reader">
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
      {(info.attemptIssue ||
        info.accessReasons.length > 0 ||
        (!unfinished && info.startReasons.length > 0)) && (
        <p className="muted">
          {[
            ...new Set([
              info.attemptIssue,
              ...info.accessReasons,
              ...(!unfinished ? info.startReasons : []),
            ]),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <section className="quiz-attempts" aria-labelledby="quiz-attempts-title">
        <div className="group-heading">
          <h2 id="quiz-attempts-title">Your attempts</h2>
          <span className="group-count">{info.attempts.length}</span>
        </div>
        {info.attempts.length ? (
          <ul className="group-list">
            {info.attempts.map((item) => {
              const reviewStatus =
                item.reviewStatus === 'pending'
                  ? (reviewAccess.data?.[item.id] ??
                    (reviewAccess.isFetching || reviewAccess.isPending ? 'pending' : 'unavailable'))
                  : item.reviewStatus
              return (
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
                            : item.state === 'expired'
                              ? 'Time ended'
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
                      [
                        'Grade',
                        item.grade === undefined
                          ? '—'
                          : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(item.grade)} / ${info.maxGrade}`,
                      ],
                    ]}
                  />
                  {item.state === 'finished' && (
                    <div className="learning-toolbar">
                      {reviewStatus === 'allowed' ? (
                        <Button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void perform('review', async () => {
                              try {
                                setReview(await run({ kind: 'review', attemptId: item.id }))
                              } catch (error) {
                                if (
                                  error instanceof QuizRequestError &&
                                  ['denied', 'unsupported'].includes(error.code)
                                ) {
                                  queryClient.setQueryData<Record<number, QuizReviewStatus>>(
                                    reviewKey,
                                    (previous) => ({ ...previous, [item.id]: 'denied' }),
                                  )
                                  notify(
                                    'warning',
                                    'Moodle does not currently allow review of this attempt.',
                                  )
                                } else throw error
                              }
                            })
                          }
                        >
                          Review attempt {item.number}
                        </Button>
                      ) : (
                        <small className="muted">
                          {reviewStatus === 'denied'
                            ? 'Review is not permitted.'
                            : reviewStatus === 'pending'
                              ? 'Checking review access…'
                              : 'Review access is currently unavailable.'}
                        </small>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="muted">No attempts yet.</p>
        )}
      </section>
      {platform.cloudAi &&
        info.attempts.some(({ state }) =>
          ['finished', 'expired', 'abandoned', 'overdue'].includes(state),
        ) && (
          <div className="learning-toolbar">
            <Button variant="outline" asChild>
              <Link to="/ai/practice">Open managed practice</Link>
            </Button>
          </div>
        )}
      {(info.canStart || canResume) && (
        <div className="learning-toolbar">
          {needsPassword && (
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
              loading={action === 'start'}
              disabled={busy || (needsPassword && !password)}
              onClick={() =>
                info.confirmTimeLimit ? setConfirmStart(info.confirmTimeLimit) : start()
              }
            >
              Start attempt
            </Button>
          )}
          {canResume && unfinished && (
            <Button
              type="button"
              disabled={busy || (needsPassword && !password)}
              onClick={() =>
                void perform('start', async () => {
                  const latest = await details.refetch()
                  const active = latest.data?.attempts.find(
                    ({ id, state }) => id === unfinished.id && state === 'inprogress',
                  )
                  if (!latest.isError && latest.data?.canResume && active) setAttempt(active)
                  else notify('info', 'Moodle updated this attempt. Check its status above.')
                })
              }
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
              loading={action === 'start'}
              disabled={busy || (needsPassword && !password)}
              onClick={() => start(confirmStart)}
            >
              Confirm start
            </Button>
          </div>
        </section>
      )}
      {details.isRefetchError && <ErrorToast message={details.error.message} />}
      {!info.canStart && !info.canResume && info.attemptIssue && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void window.moodlePilot
              .openQuizInBrowser(account, moduleId)
              .catch(() => notify('error', 'Could not open the quiz in Moodle.'))
          }}
        >
          Open in Moodle
        </Button>
      )}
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
  paused,
  headerActions,
  headerBack,
  fullscreen,
}: {
  account: string
  location: ActivityLocation
  openFile?: (file: LearningFile) => void
  run: RunQuiz
  attempt: NativeAttempt
  password?: string
  info: QuizDetails
  close: (submitted?: NativeAttempt) => void
  paused: boolean
  headerActions: HTMLElement | null
  headerBack: HTMLElement | null
  fullscreen: boolean
}) {
  const credentials = { attemptId: attempt.id, password }
  const [page, setPage] = useState<QuizPage>()
  const queryClient = useQueryClient()
  const draftKey = ['native-quiz-draft', account, location.courseId, location.moduleId, attempt.id]
  useQuery({
    queryKey: draftKey,
    queryFn: () => emptyDraft,
    initialData: emptyDraft,
    enabled: false,
    structuralSharing: false,
    gcTime: 30 * 60_000,
    notifyOnChangeProps: [],
  })
  const subscribeDraft = useCallback(
    (notify: () => void) => queryClient.getQueryCache().subscribe(notify),
    [queryClient],
  )
  const dirty = useSyncExternalStore(subscribeDraft, currentEdits)
  const [save, setSave] = useState<'idle' | 'saving' | 'retrying' | 'blocked' | 'reconcile'>('idle')
  const [error, setError] = useState('')
  const [display, setDisplay] = useState<'questions' | 'summary'>('questions')
  const [summary, setSummary] = useState<QuizSummary>()
  const [confirm, setConfirm] = useState<'leave' | 'submit'>()
  const [summaryFilter, setSummaryFilter] = useState('All')
  const [busy, setBusy] = useState(true)
  const [initialRequest, setInitialRequest] = useState(0)
  const [pendingAction, setPendingAction] = useState<
    'finish' | 'submit' | 'leave' | 'next' | 'previous'
  >()
  const [seconds, setSeconds] = useState<number>()
  const [timing, setTiming] = useState<{ end: number; deadline: number }>()
  const [online, setOnline] = useState(navigator.onLine)
  const [summaryOnly, setSummaryOnly] = useState(attempt.state === 'overdue')
  const saving = useRef<Promise<boolean> | undefined>(undefined)
  const retryable = useRef(false)
  const navigation = useRef(false)
  const workspace = useRef<HTMLElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [focusSlot, setFocusSlot] = useState<number>()
  const [questionIndex, setQuestionIndex] = useState<QuizSummary['questions']>([])
  const pageNumber = page?.page

  useEffect(() => {
    if (display === 'questions' && focusSlot !== undefined) jumpToQuestion(focusSlot)
    else if (display === 'summary' || pageNumber !== undefined) {
      const pane = workspace.current?.closest('.quiz-screen:fullscreen, .page-view')
      if (pane) pane.scrollTop = 0
    }
  }, [display, focusSlot, pageNumber, paused])

  useEffect(() => {
    const modal = dialog.current
    const open = confirm === 'leave' || (confirm === 'submit' && !paused)
    if (open && !modal?.open) modal?.showModal()
    else if (!open && modal?.open) modal.close()
  }, [confirm, paused])
  const expired = seconds === 0

  function observeTiming({ end, serverNow }: Pick<QuizPage, 'end' | 'serverNow'>) {
    if (end === undefined) return
    const deadline = performance.now() + (end - serverNow) * 1000
    setTiming((previous) => {
      if (previous?.end === end && previous.deadline <= deadline) return previous
      return { end, deadline }
    })
  }

  useEffect(() => {
    let cancelled = false
    const initial =
      attempt.state === 'overdue'
        ? run({ kind: 'summary', attemptId: attempt.id, password }).then((result) => {
            if (!cancelled) {
              observeTiming(result)
              setSummary(result)
              setDisplay('summary')
            }
          })
        : run({ kind: 'page', attemptId: attempt.id, password }).then(async (result) => {
            if (cancelled) return
            observeTiming(result)
            setPage(result)
            if (info.navigation === 'free' && result.totalPages > 1) {
              const index = await run({ kind: 'summary', attemptId: attempt.id, password }).catch(
                () => undefined,
              )
              if (!cancelled && index) setQuestionIndex(index.questions)
            }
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
  }, [run, attempt.id, attempt.state, password, info.navigation, initialRequest])

  useEffect(() => {
    if (!timing) return
    const tick = () =>
      setSeconds(Math.max(0, Math.ceil((timing.deadline - performance.now()) / 1000)))
    const timer = window.setInterval(tick, 250)
    window.addEventListener('focus', tick)
    tick()
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [timing])

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    const offline = () => {
      sync()
      notify(
        'warning',
        'Connection lost. Unsaved quiz answers will be retried when Moodle is reachable.',
      )
    }
    window.addEventListener('online', sync)
    window.addEventListener('offline', offline)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', offline)
    }
  }, [])

  function currentEdits() {
    return queryClient.getQueryData<Record<number, DraftAnswer>>(draftKey) ?? emptyDraft
  }

  function replaceEdits(next: Record<number, DraftAnswer>) {
    queryClient.setQueryData(draftKey, next)
  }

  const configuration = useAiConfiguration()
  const preferences = useAiPreferences()
  const { personalAi, cloudAi } = usePlatform()
  const selectedProvider = preferences.data?.provider
  const usesCloud = selectedProvider === 'moodlepilot'
  const showAiControls = !paused && !summaryOnly && !expired
  const catalog = useCloudCatalog(showAiControls && usesCloud && cloudAi)
  function selectedProviderIssue() {
    if (preferences.isError) return 'Could not read your AI provider preference.'
    if (!selectedProvider) return 'Checking your AI provider…'
    if (usesCloud) {
      if (!cloudAi) return cloudStatus('AI_DISABLED')
      if (catalog.isPending) return 'Checking MoodlePilot AI…'
      if (catalog.data?.status !== 'AVAILABLE') return cloudStatus(catalog.data?.status)
      if (!catalog.data.items?.length) {
        return 'There are no approved questions in the MoodlePilot AI catalog.'
      }
      return
    }
    if (!personalAi) return 'Personal 9Router is disabled for this workspace.'
    if (configuration.isPending) return 'Checking your saved 9Router connection…'
    if (configuration.isError) return 'Could not read your saved 9Router connection.'
    if (!isAiConfigured(configuration.data))
      return 'Save a 9Router key and model in AI Configuration.'
  }
  const providerIssue = selectedProviderIssue()
  const practiceEnabled = showAiControls && info.practiceEligible && !providerIssue
  const practiceUnavailable =
    info.practiceIssue ??
    providerIssue ??
    (!info.practiceEligible
      ? 'Moodle did not authorize AI Answer for this attempt.'
      : !online
        ? 'Connect to the internet to use AI Answer.'
        : busy
          ? 'Wait for the current quiz action to finish.'
          : undefined)
  const finishAvailable = page && (info.navigation === 'free' || page.next < 0 || expired)
  const touchedDuringAi = useRef(new Set<number>())
  const ai = usePracticeAi(
    account,
    location,
    attempt.id,
    practiceEnabled,
    (answer) => {
      const edits = currentEdits()
      if (edits[answer.slot] || touchedDuringAi.current.has(answer.slot)) return false
      if (
        page?.page === answer.page &&
        !page.questions.some(
          ({ slot, revision }) => slot === answer.slot && revision === answer.revision,
        )
      )
        return false
      replaceEdits({
        ...edits,
        [answer.slot]: {
          page: answer.page,
          slot: answer.slot,
          revision: answer.revision,
          values: answer.values,
          practiceAi: true,
        },
      })
      return true
    },
    flushAll,
  )
  function startAi(target?: { page: number; slot: number }) {
    if (!practiceEnabled || practiceUnavailable || ai.running) return
    touchedDuringAi.current.clear()
    void ai.start(Object.keys(currentEdits()).map(Number), target)
  }

  function flush(): Promise<boolean> {
    if (saving.current) return saving.current
    const drafts = Object.values(currentEdits())
    if (!drafts.length) return Promise.resolve(true)
    if (paused || !page || expired || !online || save === 'reconcile' || save === 'blocked')
      return Promise.resolve(false)

    const savePage = drafts[0]?.page ?? page.page
    const batch = drafts.filter((answer) => (answer.page ?? page.page) === savePage).slice(0, 100)
    retryable.current = false
    setSave('saving')
    setError('')
    const request = (async () => {
      try {
        const next = await run({
          kind: 'save',
          ...credentials,
          page: savePage,
          answers: await Promise.all(
            batch.map(async ({ files, slot, revision, values, flagged, practiceAi }) => ({
              slot,
              revision,
              values,
              flagged,
              practiceAi,
              files:
                files &&
                (await Promise.all(
                  files.map(async (file) => ({
                    name: file.name,
                    mime: file.type,
                    data: new Uint8Array(await file.arrayBuffer()),
                  })),
                )),
            })),
          ),
        })
        const outstanding = { ...currentEdits() }
        for (const sent of batch) {
          const latest = outstanding[sent.slot]
          if (!latest) continue
          if (latest === sent) {
            delete outstanding[sent.slot]
            continue
          }
          const revision = next.questions.find(({ slot }) => slot === sent.slot)?.revision
          if (!revision) continue
          const values = Object.fromEntries(
            Object.entries(latest.values).filter(([key, value]) => sent.values[key] !== value),
          )
          const flagged = latest.flagged === sent.flagged ? undefined : latest.flagged
          const files = latest.files === sent.files ? undefined : latest.files
          if (!Object.keys(values).length && flagged === undefined && !files)
            delete outstanding[sent.slot]
          else outstanding[sent.slot] = { ...latest, revision, values, flagged, files }
        }
        replaceEdits(outstanding)
        observeTiming(next)
        if (savePage === page.page) setPage(next)
        setQuestionIndex((index) =>
          index.map((item) => {
            const current = next.questions.find((question) => question.slot === item.slot)
            return current
              ? { ...item, answered: answered(current), flagged: current.flagged }
              : item
          }),
        )
        retryable.current = false
        setSave('idle')
        return true
      } catch (failure) {
        if (failure instanceof QuizRequestError && transientSaveErrors.has(failure.code)) {
          retryable.current = true
          setSave('retrying')
          notify('warning', 'Moodle could not save your changes. MoodlePilot will retry.')
        } else if (failure instanceof QuizRequestError && failure.code === 'conflict') {
          if (batch.every((answer) => answer.practiceAi)) {
            const remaining = { ...currentEdits() }
            for (const answer of batch) {
              if (remaining[answer.slot] === answer) delete remaining[answer.slot]
            }
            replaceEdits(remaining)
            setSave('idle')
            notify('warning', 'A Moodle response changed. Its AI answer was skipped.')
            return false
          }
          const latest = await run({ kind: 'page', ...credentials, page: page.page }).catch(
            () => undefined,
          )
          if (latest) {
            observeTiming(latest)
            setPage(latest)
            setSave('reconcile')
          } else {
            setSave('retrying')
          }
        } else {
          setSave('blocked')
          setError(message(failure))
        }
        return false
      } finally {
        saving.current = undefined
      }
    })()
    saving.current = request
    return request
  }

  async function flushAll() {
    let retries = 0
    while (Object.keys(currentEdits()).length) {
      if (!(await flush())) {
        if (!retryable.current || paused || expired || !online || retries >= 2) return false
        retries += 1
        await new Promise((resolve) => window.setTimeout(resolve, 700))
        continue
      }
      retries = 0
    }
    return true
  }

  const autosave = useEffectEvent(() => {
    if (!busy && !navigation.current) void flush()
  })
  const hasPendingEdits = Object.keys(dirty).length > 0

  useEffect(() => {
    if (paused || save !== 'idle' || !hasPendingEdits || expired || !online) return
    const period = window.setInterval(() => autosave(), 5000)
    return () => window.clearInterval(period)
  }, [expired, hasPendingEdits, online, paused, save])

  useEffect(() => {
    if (
      paused ||
      busy ||
      !['idle', 'retrying'].includes(save) ||
      expired ||
      !online ||
      !Object.keys(dirty).length
    )
      return
    const delay =
      save === 'retrying'
        ? 4000
        : ai.running
          ? 300
          : Math.min(1500, Math.max(500, (info.autosaveSeconds || 2) * 1000))
    const timer = window.setTimeout(() => autosave(), delay)
    return () => window.clearTimeout(timer)
  }, [ai.running, busy, dirty, expired, info.autosaveSeconds, online, paused, save])

  async function interact(action: () => Promise<void>, pending?: typeof pendingAction) {
    if (navigation.current || !online) return
    navigation.current = true
    setBusy(true)
    setPendingAction(pending)
    setError('')
    try {
      await action()
    } catch (error) {
      setError(message(error))
    } finally {
      navigation.current = false
      setBusy(false)
      setPendingAction(undefined)
    }
  }

  function change(
    question: NativeQuestion,
    control: { name: string; value: string } | boolean | File[],
  ) {
    if (ai.running) touchedDuringAi.current.add(question.slot)
    const before = currentEdits()[question.slot] ?? {
      slot: question.slot,
      revision: question.revision,
      values: {},
    }
    const edit =
      typeof control === 'boolean'
        ? { ...before, flagged: control }
        : Array.isArray(control)
          ? { ...before, files: control }
          : {
              ...before,
              practiceAi: undefined,
              values: { ...before.values, [control.name]: control.value },
            }
    replaceEdits({ ...currentEdits(), [question.slot]: edit })
    if (save === 'blocked') setSave('idle')
  }

  function goTo(next: number, slot?: number, button?: 'next' | 'previous') {
    void interact(async () => {
      if (!(await flushAll())) return
      const result = await run({ kind: 'page', ...credentials, page: next })
      observeTiming(result)
      setPage(result)
      setFocusSlot(slot)
      setDisplay('questions')
    }, button)
  }

  function finish() {
    ai.cancel()
    void interact(async () => {
      if (!expired && !(await flushAll())) return
      const result = await run({ kind: 'summary', ...credentials })
      observeTiming(result)
      setSummary(result)
      if (expired) setSummaryOnly(true)
      setDisplay('summary')
    }, 'finish')
  }

  const pending = Object.keys(dirty).length > 0
  const pageControlsDisabled =
    busy || save === 'reconcile' || save === 'saving' || expired || !online
  function leave() {
    ai.cancel()
    if (!pending || paused || expired || !online) close()
    else
      void interact(async () => {
        if (await flushAll()) close()
        else setConfirm(undefined)
      }, 'leave')
  }

  const back = (
    <QuizBackButton disabled={busy || save === 'saving'} onClick={() => setConfirm('leave')} />
  )
  const status = (
    <div className="quiz-attempt-status" role="group" aria-label="Quiz attempt status">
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
      {page && (
        <span className="quiz-save-status" role="status">
          {online && save === 'idle' && !pending && <CircleCheck size={14} aria-hidden />}
          {!online ? (
            'Connection lost'
          ) : save === 'saving' ? (
            <>
              <Spinner />
              Saving changes…
            </>
          ) : save === 'retrying' ? (
            'Waiting to retry autosave'
          ) : save === 'reconcile' ? (
            'Review changed responses'
          ) : pending ? (
            'Unsaved changes'
          ) : (
            'All changes saved'
          )}
        </span>
      )}
    </div>
  )
  const workspaceContent = (
    <section className="quiz-workspace learning-reader" ref={workspace} hidden={paused}>
      {fullscreen ? (
        <header className="page-heading quiz-fullscreen-heading">
          <div className="page-title">
            {back}
            <h1>{info.name}</h1>
          </div>
          {status}
        </header>
      ) : headerActions ? (
        createPortal(status, headerActions)
      ) : null}
      {!fullscreen && headerBack && createPortal(back, headerBack)}
      {error && <ErrorToast message={error} />}
      {pending && save === 'blocked' && !expired && (
        <Button type="button" variant="outline" disabled={!online} onClick={() => setSave('idle')}>
          Retry saving answers
        </Button>
      )}
      {!page && !summary && busy && <QuizQuestionSkeleton summary={summaryOnly} />}
      {!page && !summary && !busy && error && (
        <div className="learning-toolbar">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setError('')
              setBusy(true)
              setInitialRequest((request) => request + 1)
            }}
          >
            Retry loading attempt
          </Button>
        </div>
      )}
      {expired && (
        <div className="learning-toolbar">
          <p className="notice">Time is up. Moodle will determine the final attempt status.</p>
          <Button type="button" variant="outline" onClick={() => close()}>
            Check attempt status
          </Button>
        </div>
      )}
      {display === 'questions' && page && (
        <div className="quiz-layout">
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
                aiAction={
                  showAiControls &&
                  aiQuestionTypes.has(question.type) &&
                  !question.unsupported &&
                  question.controls.length > 0 &&
                  !/<(?:video|audio|svg)\b/i.test(question.html) ? (
                    <AiAnswerButton
                      running={ai.running?.slot === question.slot}
                      unavailable={
                        practiceUnavailable ??
                        (usesCloud && !supportsManagedQuizQuestion(question)
                          ? 'MoodlePilot AI cannot answer this question format.'
                          : undefined) ??
                        (usesCloud && managedQuizHasImage(question) && !catalog.data?.vision
                          ? 'MoodlePilot AI image input is unavailable.'
                          : undefined) ??
                        (ai.running
                          ? 'AI is already processing this attempt.'
                          : answered(question, dirty[question.slot])
                            ? 'This question already has an answer.'
                            : info.practiceImageInput === false && /<img\b/i.test(question.html)
                              ? 'The Moodle administrator did not approve AI image input for this quiz.'
                              : undefined)
                      }
                      onClick={() => startAi({ page: page.page, slot: question.slot })}
                    />
                  ) : undefined
                }
              />
            ))}
            <div className="learning-toolbar quiz-page-actions">
              {info.navigation === 'free' && page.totalPages > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pageControlsDisabled || page.page === 0}
                  loading={pendingAction === 'previous'}
                  onClick={() => goTo(page.page - 1, undefined, 'previous')}
                >
                  Previous page
                </Button>
              )}
              {page.next >= 0 && (
                <Button
                  type="button"
                  disabled={pageControlsDisabled}
                  loading={pendingAction === 'next'}
                  onClick={() => goTo(page.next, undefined, 'next')}
                >
                  Next page <ArrowRight size={14} aria-hidden />
                </Button>
              )}
            </div>
          </div>
          <aside className="quiz-side">
            <QuestionNavigator
              page={page}
              index={questionIndex}
              dirty={dirty}
              selected={focusSlot}
              free={info.navigation === 'free'}
              disabled={pageControlsDisabled}
              onSelect={(slot, target) => {
                if (target !== page.page) return goTo(target, slot)
                if (focusSlot === slot) jumpToQuestion(slot)
                else setFocusSlot(slot)
              }}
            />
            {(finishAvailable || showAiControls) && (
              <div className="learning-panel quiz-finish">
                {finishAvailable && (
                  <>
                    <p>Review your responses before submitting.</p>
                    <Button
                      type="button"
                      disabled={busy || save === 'saving' || !online}
                      loading={pendingAction === 'finish'}
                      onClick={finish}
                    >
                      Finish attempt… <ArrowRight size={14} aria-hidden />
                    </Button>
                  </>
                )}
                {showAiControls && (
                  <>
                    <AiAnswerButton
                      all
                      currentPage={info.navigation === 'seq'}
                      running={Boolean(ai.running && ai.running.slot === undefined)}
                      unavailable={
                        practiceUnavailable ??
                        (ai.running ? 'AI is already processing this attempt.' : undefined)
                      }
                      onClick={() => startAi()}
                    />
                    {practiceEnabled ? (
                      <p>
                        {usesCloud ? 'Uses MoodlePilot AI.' : 'Uses your saved 9Router connection.'}
                      </p>
                    ) : (
                      <p>{practiceUnavailable}</p>
                    )}
                    {ai.progress && (
                      <PracticeProgressPanel progress={ai.progress} cancel={ai.cancel} />
                    )}
                  </>
                )}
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
          {pending && expired && (
            <p className="notice">
              Some changes were not acknowledged by Moodle before time expired.
            </p>
          )}
          <div className="learning-toolbar quiz-summary-actions">
            {page && !summaryOnly && (
              <Button type="button" variant="outline" onClick={() => setDisplay('questions')}>
                Back to questions
              </Button>
            )}
            <Button type="button" disabled={busy || !online} onClick={() => setConfirm('submit')}>
              Submit attempt…
            </Button>
          </div>
        </section>
      )}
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
                  comparison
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
                replaceEdits({})
                setSave('idle')
              }}
            >
              Use Moodle responses
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                replaceEdits(
                  Object.fromEntries(
                    Object.entries(currentEdits()).map(([slot, edit]) => [
                      slot,
                      {
                        ...edit,
                        revision:
                          page?.questions.find((question) => question.slot === edit.slot)
                            ?.revision ?? edit.revision,
                      },
                    ]),
                  ),
                )
                setSave('idle')
              }}
            >
              Keep my unsaved responses
            </Button>
          </div>
        </section>
      )}
    </section>
  )
  const leaving = confirm === 'leave'
  return (
    <>
      {workspaceContent}
      <dialog
        ref={dialog}
        className="quiz-confirm"
        role="alertdialog"
        aria-labelledby="quiz-confirm-title"
        aria-describedby="quiz-confirm-description"
        onCancel={(event) => {
          event.preventDefault()
          if (!busy) setConfirm(undefined)
        }}
      >
        <h2 id="quiz-confirm-title">
          {leaving ? 'Leave this quiz attempt?' : 'Submit this quiz attempt?'}
        </h2>
        <p id="quiz-confirm-description">
          {leaving
            ? `You can resume while Moodle allows it.${seconds ? ' The timer will keep running.' : ''}`
            : 'Moodle will receive your final answers.'}
          {leaving &&
            pending &&
            (paused || expired || !online) &&
            ' Unsaved changes stay available in this app session.'}
        </p>
        <div className="learning-toolbar quiz-summary-actions">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            autoFocus
            onClick={() => setConfirm(undefined)}
          >
            {leaving ? 'Keep working' : 'Cancel'}
          </Button>
          <Button
            type="button"
            disabled={busy || (!leaving && !online)}
            loading={pendingAction === confirm && busy}
            onClick={() => {
              if (leaving) leave()
              else
                void interact(async () => {
                  try {
                    const submitted = await run({ kind: 'submit', ...credentials })
                    replaceEdits(emptyDraft)
                    close(submitted)
                  } catch (error) {
                    setConfirm(undefined)
                    throw error
                  }
                }, 'submit')
            }}
          >
            {leaving ? 'Leave attempt' : 'Confirm quiz submission'}
          </Button>
        </div>
      </dialog>
    </>
  )
}

function QuestionNavigator({
  page,
  index,
  dirty,
  selected,
  free,
  disabled,
  onSelect,
}: {
  page: QuizPage
  index: QuizSummary['questions']
  dirty: Record<number, DraftAnswer>
  selected?: number
  free: boolean
  disabled: boolean
  onSelect: (slot: number, page: number) => void
}) {
  const questions = new Map((free ? index : []).map((item) => [item.slot, item]))
  for (const question of page.questions) {
    if (question.type !== 'description')
      questions.set(question.slot, {
        number: question.number,
        slot: question.slot,
        page: page.page,
        status: question.status ?? '',
        answered: answered(question, dirty[question.slot]),
        flagged: dirty[question.slot]?.flagged ?? question.flagged,
      })
  }
  const entries = [...questions.values()].sort((a, b) => a.slot - b.slot)
  const answeredCount = entries.filter((question) => question.answered).length
  if (!entries.length) return null
  return (
    <nav className="learning-panel quiz-navigation" aria-label="Quiz questions">
      <h2>Questions</h2>
      <p>
        {answeredCount} answered · {entries.length - answeredCount} unanswered
      </p>
      <div>
        {entries.map((question) => (
          <Button
            type="button"
            variant="outline"
            key={question.slot}
            aria-label={`Go to question ${question.number}, ${question.answered ? 'answered' : 'unanswered'}${question.flagged ? ', flagged' : ''}`}
            aria-current={question.slot === selected ? 'location' : undefined}
            data-answered={question.answered === true}
            data-flagged={question.flagged}
            disabled={disabled && question.page !== page.page}
            onClick={() => onSelect(question.slot, question.page)}
          >
            {question.number}
          </Button>
        ))}
      </div>
      <small className="quiz-nav-legend">
        <span>Answered</span>
        <span>Unanswered</span>
        <span>
          <Flag size={12} aria-hidden /> Flagged
        </span>
      </small>
    </nav>
  )
}

function Question({
  question,
  answer,
  comparison = false,
  disabled,
  change,
  account,
  location,
  openFile,
  aiAction,
}: {
  account: string
  location: ActivityLocation
  openFile?: (file: LearningFile) => void
  aiAction?: React.ReactNode
  question: NativeQuestion
  answer?: DraftAnswer
  comparison?: boolean
  disabled: boolean
  change: (value: { name: string; value: string } | boolean | File[]) => void
}) {
  const values = { ...question.values, ...answer?.values }
  const heading = question.type === 'description' ? 'Information' : `Question ${question.number}`
  const isAnswered = answered(question, answer)
  const flagged = answer?.flagged ?? question.flagged
  const radio = question.controls.find((control) => control.kind === 'radio' && control.clearChoice)
  const clear = radio?.kind === 'radio' ? radio.clearChoice : undefined
  const fileLimits = question.attachments
  const attachments = answer?.files ?? []
  const openMedia = useCallback(
    (id: string) => {
      const file = question.files?.find((item) => item.id === id)
      if (file) openFile?.(file)
    },
    [openFile, question.files],
  )
  const educational = { account, location, files: question.files, openFile: openFile && openMedia }
  return (
    <fieldset
      id={comparison ? undefined : `quiz-slot-${question.slot}`}
      tabIndex={-1}
      className="quiz-question"
      disabled={disabled}
    >
      <legend className="sr-only">{heading}</legend>
      <header className="quiz-question-heading">
        <strong>{heading}</strong>
        {question.type !== 'description' && (
          <small>
            {question.unsupported ? question.status : isAnswered ? 'Answered' : 'Not yet answered'}
          </small>
        )}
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
            return (
              <div
                key={control.name}
                className="quiz-options"
                role="group"
                aria-label="Choose one answer"
              >
                {control.options.map((option, index) => (
                  <label key={option.value} className="quiz-choice">
                    <input
                      type="radio"
                      name={control.name}
                      checked={current === option.value}
                      onChange={() => update(option.value)}
                    />
                    {question.type === 'multichoice' && (
                      <span className="quiz-choice-letter">{choiceLetter(index)}.</span>
                    )}
                    <EducationalContent html={option.html} {...educational} />
                  </label>
                ))}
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
                {question.type === 'multichoice' && (
                  <span className="quiz-choice-letter">
                    {choiceLetter(
                      question.controls.slice(0, index).filter(({ kind }) => kind === 'checkbox')
                        .length,
                    )}
                    .
                  </span>
                )}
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
          if (control.kind === 'essay')
            return (
              <EssayResponse
                key={control.name}
                value={current}
                label={`Answer to ${heading}`}
                html={control.format === '1'}
                disabled={disabled}
                change={update}
              />
            )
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
            {openFile && (
              <FileList
                title="Saved essay attachments"
                files={fileLimits.existing}
                open={openFile}
              />
            )}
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
                    notify(
                      'error',
                      `Choose up to ${fileLimits.max} files, each up to ${fileSize(fileLimits.bytes)}.`,
                    )
                    return
                  }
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
          </div>
        )}
        {(clear || aiAction || (question.flaggable && !question.unsupported)) && (
          <div className="learning-toolbar quiz-question-actions">
            {clear && radio?.kind === 'radio' && (
              <Button
                type="button"
                variant="ghost"
                className="quiz-clear-choice"
                disabled={!radio.options.some((option) => option.value === values[radio.name])}
                onClick={() => change({ name: radio.name, value: clear.value })}
              >
                {clear.label}
              </Button>
            )}
            <div className="quiz-question-tools">
              {question.flaggable && !question.unsupported && (
                <Button
                  type="button"
                  variant="outline"
                  className="quiz-flag-control"
                  aria-pressed={flagged}
                  onClick={() => change(!flagged)}
                >
                  <Flag size={15} aria-hidden /> Flag for review
                </Button>
              )}
              {aiAction}
            </div>
          </div>
        )}
      </div>
    </fieldset>
  )
}
