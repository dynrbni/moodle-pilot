import { useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import type { AiConfiguration, AiModel, AiSettings } from '../../../shared/ai'
import { aiSettingsInput, aiSettingsSchema } from '../../../shared/ai'
import { ErrorToast } from '../components/error-toast'
import { PageSkeleton, Skeleton } from '../components/loading'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { aiConfigurationKey, aiData, useAiConfiguration } from '../features/ai/configuration'
import { notify } from '../notifications'

export default function AiConfigurationPage() {
  const configuration = useAiConfiguration()
  return (
    <Page title="AI Configuration">
      {configuration.data ? (
        <ProviderForm initial={configuration.data} />
      ) : configuration.isError ? (
        <>
          <ErrorToast message={configuration.error.message} />
          <Button variant="outline" onClick={() => void configuration.refetch()}>
            Retry
          </Button>
        </>
      ) : (
        <PageSkeleton kind="settings" />
      )}
    </Page>
  )
}

function ProviderForm({ initial }: { initial: AiConfiguration }) {
  const cache = useQueryClient()
  const [draft, setDraft] = useState(() => aiSettingsSchema.strip().parse(initial))
  const [hasKey, setHasKey] = useState(initial.hasKey)
  const [key, setKey] = useState('')
  const [revealed, reveal] = useState(false)
  const [models, setModels] = useState<AiModel[]>([])
  const [modelIssue, setModelIssue] = useState<string>()
  const [action, setAction] = useState<'save' | 'test' | 'models' | 'reset' | 'remove'>()

  function update<K extends keyof AiSettings>(field: K, value: AiSettings[K]) {
    setDraft((previous) => ({ ...previous, [field]: value }))
  }

  function accept(configuration: AiConfiguration) {
    const { hasKey, ...settings } = configuration
    setDraft(settings)
    setHasKey(hasKey)
    setKey('')
    reveal(false)
    cache.setQueryData(aiConfigurationKey, configuration)
  }

  async function run(kind: NonNullable<typeof action>) {
    if (action) return
    setAction(kind)
    try {
      if (kind === 'reset') {
        accept(aiData(await window.moodlePilot.resetAiConfiguration()))
        setModels([])
        setModelIssue(undefined)
        notify('success', 'AI configuration reset.')
        return
      }
      const input = aiSettingsInput.safeParse({
        ...draft,
        key: kind === 'remove' ? null : key || undefined,
      })
      if (!input.success) throw new Error('Check the AI configuration fields.')
      if (kind === 'models') {
        setModels(aiData(await window.moodlePilot.getAiModels(input.data)))
        setModelIssue(undefined)
      } else if (kind === 'test') {
        aiData(await window.moodlePilot.testAiConnection(input.data))
        notify('success', '9Router connection verified.')
      } else {
        accept(aiData(await window.moodlePilot.saveAiConfiguration(input.data)))
        notify(
          'success',
          kind === 'remove' ? '9Router API key removed.' : 'AI configuration saved.',
        )
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not update AI configuration.'
      if (kind === 'models') setModelIssue(message)
      notify('error', message)
    } finally {
      setAction(undefined)
    }
  }

  const unavailable =
    models.length > 0 && draft.model && !models.some(({ id }) => id === draft.model)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void run('save')
      }}
    >
      <section className="settings-section settings-primary" aria-label="9Router provider">
        <label className="setting-row">
          Provider
          <select className="learning-field" value="9router" disabled>
            <option value="9router">9Router</option>
          </select>
        </label>
        <label className="setting-row">
          Base URL
          <input
            className="learning-field"
            type="url"
            required
            value={draft.baseUrl}
            onChange={(event) => {
              update('baseUrl', event.target.value)
              setModels([])
              setModelIssue(undefined)
            }}
          />
        </label>
        <div className="setting-row">
          <label htmlFor="router-key">
            API key<small>{hasKey ? 'Configured' : 'Unconfigured'}</small>
          </label>
          <div className="ai-config-actions">
            <input
              id="router-key"
              className="learning-field"
              type={revealed ? 'text' : 'password'}
              autoComplete="off"
              placeholder={hasKey ? 'Enter replacement key' : 'Enter API key'}
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
            <Button
              variant="outline"
              size="icon"
              type="button"
              disabled={!key}
              aria-label={revealed ? 'Hide API key' : 'Show API key'}
              onClick={() => reveal(!revealed)}
            >
              {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
            </Button>
            {hasKey && (
              <Button
                variant="outline"
                type="button"
                disabled={Boolean(action)}
                loading={action === 'remove'}
                onClick={() => void run('remove')}
              >
                Remove key
              </Button>
            )}
          </div>
        </div>
        <div className="setting-row">
          <label htmlFor="router-model">
            Model identifier
            {unavailable && (
              <small>
                Model is absent from the current catalog. Test the connection to verify it.
              </small>
            )}
            {modelIssue && <small>{modelIssue}</small>}
          </label>
          <div className="ai-config-actions">
            {action === 'models' ? (
              <Skeleton width="160px" size="control" />
            ) : (
              <input
                id="router-model"
                className="learning-field"
                list="router-models"
                value={draft.model}
                onChange={(event) => update('model', event.target.value)}
              />
            )}
            <datalist id="router-models">
              {models.map(({ id, reasoning }) => (
                <option key={id} value={id} label={reasoning ? 'Reasoning available' : undefined} />
              ))}
            </datalist>
            <Button
              variant="outline"
              type="button"
              disabled={Boolean(action)}
              loading={action === 'models'}
              onClick={() => void run('models')}
            >
              Refresh models
            </Button>
          </div>
        </div>
        <label className="setting-row">
          Reasoning mode
          <select
            className="learning-field"
            value={draft.reasoning}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'fast' || value === 'balanced' || value === 'deep')
                update('reasoning', value)
            }}
          >
            <option value="fast">Fast</option>
            <option value="balanced">Balanced</option>
            <option value="deep">Deep</option>
          </select>
        </label>
        <label className="setting-row">
          Request timeout (seconds)
          <input
            className="learning-field"
            type="number"
            required
            min={5}
            max={180}
            value={draft.timeoutSeconds}
            onChange={(event) => update('timeoutSeconds', Number(event.target.value))}
          />
        </label>
        <label className="setting-row">
          Maximum concurrency
          <input
            className="learning-field"
            type="number"
            required
            min={1}
            max={5}
            value={draft.concurrency}
            onChange={(event) => update('concurrency', Number(event.target.value))}
          />
        </label>
        <label className="setting-row">
          Maximum questions per run
          <input
            className="learning-field"
            type="number"
            required
            min={1}
            max={100}
            value={draft.questionLimit}
            onChange={(event) => update('questionLimit', Number(event.target.value))}
          />
        </label>
        <label className="setting-row">
          Output token limit
          <input
            className="learning-field"
            type="number"
            min={64}
            max={4096}
            placeholder="Provider default"
            value={draft.outputTokens ?? ''}
            onChange={(event) =>
              update('outputTokens', event.target.value ? Number(event.target.value) : undefined)
            }
          />
        </label>
        <label className="setting-row">
          <span>
            Enable authorized practice automation
            <small>
              Approved, ungraded local Moodle quizzes only. Question text is sent to the configured
              provider.
            </small>
          </span>
          <input
            className="toggle"
            type="checkbox"
            checked={draft.practiceEnabled}
            onChange={(event) => update('practiceEnabled', event.target.checked)}
          />
        </label>
      </section>
      <div className="ai-config-actions ai-config-footer">
        <Button type="submit" disabled={Boolean(action)} loading={action === 'save'}>
          Save configuration
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={Boolean(action)}
          loading={action === 'test'}
          onClick={() => void run('test')}
        >
          Test connection
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={Boolean(action)}
          loading={action === 'reset'}
          onClick={() => void run('reset')}
        >
          Reset configuration
        </Button>
      </div>
    </form>
  )
}
