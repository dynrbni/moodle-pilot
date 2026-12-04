import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type {
  PracticeAnswer,
  PracticeOutcome,
  PracticeProgress,
  PracticeRequest,
} from '../../../../shared/ai'
import type { ActivityLocation } from '../../../../shared/learning'
import { Spinner } from '../../components/loading'
import { Button } from '../../components/ui/button'
import { notify } from '../../notifications'
import { aiData } from './configuration'

type Progress = {
  total: number
  outcomes: Record<number, PracticeOutcome>
  phase: 'processing' | 'saving' | 'complete' | 'partial' | 'cancelled' | 'failed'
}

export function usePracticeAi(
  account: string,
  { courseId, moduleId }: ActivityLocation,
  attemptId: number,
  enabled: boolean,
  apply: (answer: PracticeAnswer) => boolean,
  finalize?: () => Promise<boolean>,
) {
  const active = useRef<
    { id: string; slot?: number; cancelled: boolean; seen: Set<number> } | undefined
  >(undefined)
  const receiveProgress = useRef<((progress: PracticeProgress) => void) | undefined>(undefined)
  const [running, setRunning] = useState<{ slot?: number }>()
  const [progress, setProgress] = useState<Progress>()
  const applyAnswer = useEffectEvent((answer: PracticeAnswer) => apply(answer))
  const finalizeRef = useRef(finalize)
  useEffect(() => {
    finalizeRef.current = finalize
  }, [finalize])

  function cancel() {
    const job = active.current
    if (!job || job.cancelled) return
    job.cancelled = true
    void window.moodlePilot.cancelPracticeAi(job.id).catch(() => {})
  }

  useEffect(() => {
    if (!enabled) return
    const receive = ({ id, total, outcome }: PracticeProgress) => {
      const job = active.current
      if (!job || job.cancelled || id !== job.id) return
      if (outcome) {
        if (job.seen.has(outcome.slot)) return
        job.seen.add(outcome.slot)
      }
      let result = outcome
      if (result?.status === 'answered' && !applyAnswer(result.answer)) {
        result = { slot: result.slot, status: 'skipped' }
      }
      if (job.slot !== undefined) {
        if (result?.status === 'answered') notify('success', 'Practice answer added.')
        else if (result?.status === 'failed')
          notify('error', result.message ?? 'AI could not answer this question.')
        else if (result?.status === 'skipped')
          notify('info', result.message ?? 'This question was skipped.')
        return
      }
      setProgress((previous) => ({
        total,
        phase: 'processing',
        outcomes: result
          ? { ...previous?.outcomes, [result.slot]: result }
          : (previous?.outcomes ?? {}),
      }))
    }
    receiveProgress.current = receive
    const detach = window.moodlePilot.onPracticeAiProgress(receive)
    return () => {
      receiveProgress.current = undefined
      detach()
      cancel()
    }
  }, [account, courseId, moduleId, attemptId, enabled])

  async function start(skipSlots: number[], target?: PracticeRequest['target']) {
    if (!enabled || active.current) return
    const job = {
      id: crypto.randomUUID(),
      slot: target?.slot,
      cancelled: false,
      seen: new Set<number>(),
    }
    active.current = job
    setRunning({ slot: target?.slot })
    setProgress(target ? undefined : { total: 0, outcomes: {}, phase: 'processing' })
    let failed = false
    try {
      const result = aiData(
        await window.moodlePilot.runPracticeAi(
          account,
          { courseId, moduleId },
          {
            id: job.id,
            attemptId,
            skipSlots,
            target,
          },
        ),
      )
      for (const outcome of result.outcomes)
        receiveProgress.current?.({ id: job.id, total: result.total, outcome })
    } catch (error) {
      failed = true
      if (!job.cancelled && active.current === job)
        notify('error', error instanceof Error ? error.message : 'AI processing failed.')
    } finally {
      if (active.current === job) {
        active.current = undefined
        let saved = true
        if (!job.cancelled) {
          setProgress((current) => (current ? { ...current, phase: 'saving' } : current))
          try {
            saved = (await finalizeRef.current?.()) ?? true
          } catch {
            saved = false
          }
        }
        setRunning(undefined)
        setProgress((current) => {
          if (!current) return
          const outcomes = Object.values(current.outcomes)
          const hasAnswers = outcomes.some(({ status }) => status === 'answered')
          const hasFailures = outcomes.some(({ status }) => status === 'failed')
          const phase = job.cancelled
            ? 'cancelled'
            : failed || !saved || hasFailures
              ? hasAnswers
                ? 'partial'
                : 'failed'
              : 'complete'
          return { ...current, phase }
        })
      }
    }
  }

  return { running, progress, start, cancel }
}

export function PracticeProgressPanel({
  progress,
  cancel,
}: {
  progress: Progress
  cancel: () => void
}) {
  const outcomes = Object.values(progress.outcomes)
  const count = (status: PracticeOutcome['status']) =>
    outcomes.filter((outcome) => outcome.status === status).length
  const tokens = outcomes.reduce(
    (sum, outcome) => sum + (outcome.status === 'answered' ? (outcome.answer.tokens ?? 0) : 0),
    0,
  )
  const issue = outcomes.find((outcome) => 'message' in outcome && outcome.message)
  const processing = progress.phase === 'processing'
  const saving = progress.phase === 'saving'
  const percent = progress.total ? Math.round((outcomes.length / progress.total) * 100) : 0
  const title = {
    processing: 'AI processing',
    saving: 'Saving AI answers',
    complete: count('answered') ? 'AI processing complete' : 'No AI answers generated',
    partial: 'AI processing partially complete',
    cancelled: 'AI processing cancelled',
    failed: 'AI processing failed',
  }[progress.phase]
  return (
    <div className="quiz-ai-progress" data-phase={progress.phase}>
      <div className="quiz-ai-progress-heading">
        <strong role="status">{title}</strong>
        {progress.total > 0 && <span aria-hidden>{percent}%</span>}
      </div>
      {progress.total > 0 && (
        <div
          className="quiz-ai-progress-track"
          role="progressbar"
          aria-label="AI question progress"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={outcomes.length}
          aria-valuetext={`${outcomes.length} of ${progress.total} questions processed`}
        >
          <div
            className="quiz-ai-progress-fill"
            style={{ transform: `scaleX(${outcomes.length / progress.total})` }}
          />
        </div>
      )}
      {progress.total > 0 ? (
        <p>
          {outcomes.length} of {progress.total} questions processed
        </p>
      ) : processing ? (
        <p>Checking practice access…</p>
      ) : null}
      {!processing && !saving && issue && 'message' in issue && <p>{issue.message}</p>}
      {saving ? (
        <p>Saving all answers to Moodle…</p>
      ) : processing ? (
        <Button type="button" variant="outline" onClick={cancel}>
          Cancel AI processing
        </Button>
      ) : outcomes.length > 0 ? (
        <p>
          {count('answered')} answered · {count('skipped')} skipped · {count('failed')} failed ·{' '}
          {progress.phase === 'cancelled'
            ? progress.total - outcomes.length + count('cancelled')
            : count('cancelled')}{' '}
          cancelled{tokens ? ` · ${tokens} tokens` : ''}
        </p>
      ) : null}
    </div>
  )
}

export function AiAnswerButton({
  all = false,
  currentPage = false,
  running,
  unavailable,
  onClick,
}: {
  all?: boolean
  currentPage?: boolean
  running: boolean
  unavailable?: string
  onClick: () => void
}) {
  return (
    <Button
      className="quiz-ai-button"
      variant="outline"
      type="button"
      disabled={Boolean(unavailable) || running}
      title={unavailable}
      aria-description={unavailable}
      aria-busy={running || undefined}
      onClick={onClick}
    >
      {running ? <Spinner /> : <Sparkles size={15} aria-hidden />}
      {all
        ? currentPage
          ? 'AI Answer This Page'
          : 'AI Answer All'
        : running
          ? 'Answering…'
          : 'AI Answer'}
    </Button>
  )
}
