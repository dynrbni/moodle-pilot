import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CloudAnswer, CloudRequest } from '../../../shared/platform'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { cloudStatus, useCloudCatalog } from '../features/ai/cloud'
import { useAiPreferences } from '../features/ai/configuration'

export default function CloudPractice() {
  const catalog = useCloudCatalog()
  const preferences = useAiPreferences()
  const [selected, select] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [answers, setAnswers] = useState<CloudAnswer[]>([])
  const [busy, setBusy] = useState(false)
  const request = useRef<CloudRequest | null>(null)
  const inFlight = useRef<string | null>(null)
  const availability = catalog.data?.status
  const max = catalog.data?.maxQuestions ?? 0
  const available = availability === 'AVAILABLE' && preferences.data?.provider === 'moodlepilot'
  const items = catalog.data?.items ?? []
  useEffect(
    () => () => {
      if (inFlight.current)
        void window.moodlePilot.cancelCloudPractice(inFlight.current).catch(() => {})
    },
    [],
  )

  function toggle(id: string) {
    request.current = null
    select((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }

  async function explain() {
    if (busy || !available || !selected.length || selected.length > max) return
    const input = request.current ?? { id: crypto.randomUUID(), items: selected }
    request.current = input
    inFlight.current = input.id
    setMessage('')
    setAnswers([])
    setBusy(true)
    try {
      const result = await window.moodlePilot.runCloudPractice(input)
      if (result.status !== 'IN_PROGRESS') request.current = null
      if (result.answers) {
        setAnswers(result.answers)
      } else {
        setMessage(cloudStatus(result.status))
      }
    } catch {
      setMessage('Could not retrieve this request. Try again to check its status.')
    } finally {
      inFlight.current = null
      setBusy(false)
      void catalog.refetch()
    }
  }

  return (
    <Page
      title="Managed Practice"
      actions={
        <Button asChild variant="outline">
          <Link to="/ai">AI Configuration</Link>
        </Button>
      }
    >
      <section
        className="connection-panel platform-practice"
        aria-label="Approved practice questions"
      >
        <h2>Approved practice questions</h2>
        <p>
          MoodlePilot sends selected practice questions and their attached images to the managed AI
          provider for an explanation.
        </p>
        {catalog.isPending && <p role="status">Loading approved practice questions…</p>}
        {catalog.isError && (
          <Button variant="outline" onClick={() => void catalog.refetch()}>
            Retry
          </Button>
        )}
        {availability && !available && (
          <p role="status">
            {availability === 'AVAILABLE'
              ? 'Save MoodlePilot as your AI provider to use managed practice.'
              : cloudStatus(availability)}
          </p>
        )}
        {availability === 'AVAILABLE' && !items.length && (
          <p>No approved questions are available for your account.</p>
        )}
        {items.map(({ id, title, question, hasImage, choices }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={selected.includes(id)}
              disabled={busy || !available || (selected.length >= max && !selected.includes(id))}
              onChange={() => toggle(id)}
            />
            <span>
              <strong>
                {title}
                {hasImage ? ' · Includes an image' : ''}
              </strong>
              <br />
              {question}
              {choices?.map((choice) => (
                <span key={choice} className="block">
                  {choice}
                </span>
              ))}
            </span>
          </label>
        ))}
        {items.length > 0 && (
          <div className="platform-actions">
            <Button
              disabled={!available || !selected.length || selected.length > max || busy}
              loading={busy}
              onClick={() => void explain()}
            >
              Explain selected questions
            </Button>
            {busy && (
              <Button
                variant="outline"
                onClick={() => {
                  if (inFlight.current)
                    void window.moodlePilot.cancelCloudPractice(inFlight.current).catch(() => {})
                }}
              >
                Cancel request
              </Button>
            )}
          </div>
        )}
        {message && <p role="status">{message}</p>}
      </section>
      {answers.length > 0 && (
        <section
          className="connection-panel platform-practice"
          aria-label="Practice explanations"
          aria-live="polite"
        >
          <h2>Practice explanations</h2>
          {answers.map(({ id, explanation }) => (
            <article key={id}>
              <h3>{items.find((item) => item.id === id)?.title ?? 'Practice question'}</h3>
              <p className="platform-answer">{explanation}</p>
            </article>
          ))}
        </section>
      )}
    </Page>
  )
}
