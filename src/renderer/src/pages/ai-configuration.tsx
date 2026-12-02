import { useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { AiCatalog, AiConfiguration, AiModel, AiSettings } from '../../../shared/ai'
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
  const [savedUrl, setSavedUrl] = useState(initial.baseUrl)
  const [catalog, setCatalog] = useState<AiCatalog>()
  const [search, setSearch] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const refreshId = useRef(0)
  const [modelIssue, setModelIssue] = useState<string>()
  const [action, setAction] = useState<'save' | 'test' | 'reset' | 'remove'>()

  function update<K extends keyof AiSettings>(field: K, value: AiSettings[K]) {
    setDraft((previous) => ({ ...previous, [field]: value }))
  }

  function accept(configuration: AiConfiguration) {
    const { hasKey, ...settings } = configuration
    setDraft(settings)
    setHasKey(hasKey)
    setSavedUrl(settings.baseUrl)
    setKey('')
    reveal(false)
    cache.setQueryData(aiConfigurationKey, configuration)
  }

  function clearModels() {
    refreshId.current++
    if (refreshing) void window.moodlePilot.cancelAiModels()
    setCatalog(undefined)
    setModelIssue(undefined)
    setRefreshing(false)
    setSearch('')
  }

  function inputFor(kind?: 'remove') {
    const input = aiSettingsInput.safeParse({
      ...draft,
      key: kind === 'remove' ? null : key || undefined,
    })
    if (!input.success) throw new Error('Check the AI configuration fields.')
    return input.data
  }

  async function refresh(force = false) {
    const id = ++refreshId.current
    setRefreshing(true)
    setModelIssue(undefined)
    try {
      const result = aiData(await window.moodlePilot.getAiModels(inputFor(), force))
      if (id === refreshId.current) setCatalog(result)
    } catch (error) {
      if (id === refreshId.current) {
        const message = error instanceof Error ? error.message : 'Could not load models.'
        setModelIssue(message)
        notify('error', message)
      }
    } finally {
      if (id === refreshId.current) setRefreshing(false)
    }
  }

  const autoRefresh = useEffectEvent(() => void refresh())
  useEffect(
    () => () => {
      refreshId.current++
    },
    [],
  )
  const savedCredential = hasKey && draft.baseUrl.trim() === savedUrl
  const canDiscover = Boolean(key.trim() || savedCredential)
  useEffect(() => {
    if (!canDiscover) return
    const timer = window.setTimeout(() => autoRefresh(), key ? 450 : 0)
    return () => window.clearTimeout(timer)
  }, [canDiscover, draft.baseUrl, key])

  async function run(kind: NonNullable<typeof action>) {
    if (action) return
    setAction(kind)
    try {
      if (kind === 'reset') {
        const configuration = aiData(await window.moodlePilot.resetAiConfiguration())
        clearModels()
        accept(configuration)
        notify('success', 'AI configuration reset.')
        return
      }
      const input = inputFor(kind === 'remove' ? kind : undefined)
      if (kind === 'test') {
        const id = ++refreshId.current
        setRefreshing(true)
        try {
          const discovered = aiData(await window.moodlePilot.getAiModels(input, true))
          if (id !== refreshId.current) return
          setCatalog(discovered)
          setModelIssue(undefined)
          const verified = aiData(await window.moodlePilot.testAiConnection(input))
          if (id === refreshId.current) setCatalog(verified)
          notify('success', input.model ? 'Selected model verified.' : '9Router catalog reachable.')
        } catch (error) {
          if (id === refreshId.current && error instanceof Error) setModelIssue(error.message)
          throw error
        } finally {
          if (id === refreshId.current) setRefreshing(false)
        }
      } else {
        const configuration = aiData(await window.moodlePilot.saveAiConfiguration(input))
        if (kind === 'remove' || !configuration.hasKey) clearModels()
        accept(configuration)
        notify(
          'success',
          kind === 'remove' ? '9Router API key removed.' : 'AI configuration saved.',
        )
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not update AI configuration.'
      notify('error', message)
    } finally {
      setAction(undefined)
    }
  }

  const unavailable = Boolean(
    catalog && draft.model && !catalog.models.some(({ id }) => id === draft.model),
  )
  const modelGroups = new Map<string, AiModel[]>()
  const filter = search.trim().toLowerCase()
  for (const model of catalog?.models ?? []) {
    if (
      ![model.name, model.id, model.provider ?? ''].some((text) =>
        text.toLowerCase().includes(filter),
      )
    )
      continue
    const group = model.provider ?? 'Other models'
    const models = modelGroups.get(group)
    if (models) models.push(model)
    else modelGroups.set(group, [model])
  }
  const matchingSelection = [...modelGroups.values()].some((models) =>
    models.some(({ id }) => id === draft.model),
  )
  const selection = catalog?.models.find(({ id }) => id === draft.model)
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
            disabled={Boolean(action)}
            onChange={(event) => {
              update('baseUrl', event.target.value)
              clearModels()
            }}
          />
        </label>
        <div className="setting-row">
          <label htmlFor="router-key">
            API key<small>{savedCredential ? 'Configured' : 'Unconfigured'}</small>
          </label>
          <div className="ai-config-actions">
            <input
              id="router-key"
              className="learning-field"
              type={revealed ? 'text' : 'password'}
              autoComplete="off"
              placeholder={hasKey ? 'Enter replacement key' : 'Enter API key'}
              value={key}
              disabled={Boolean(action)}
              onChange={(event) => {
                clearModels()
                setKey(event.target.value)
              }}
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
            Model
            {catalog && (
              <small aria-live="polite">
                {catalog.models.length} discovered ·{' '}
                {catalog.cached || modelIssue ? 'Cached' : 'Refreshed'}
              </small>
            )}
            {unavailable && <small>Selected model unavailable. Choose another model.</small>}
            {modelIssue && <small>{modelIssue}</small>}
          </label>
          <div className="ai-model-controls">
            {refreshing && !catalog ? (
              <Skeleton width="100%" size="control" />
            ) : (
              <>
                <input
                  className="learning-field"
                  type="search"
                  aria-label="Search models"
                  placeholder="Search models"
                  value={search}
                  disabled={!catalog?.models.length}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <select
                  className="learning-field"
                  id="router-model"
                  value={draft.model}
                  disabled={Boolean(action) || !catalog?.models.length}
                  onChange={(event) => update('model', event.target.value)}
                >
                  <option value="" disabled>
                    Select a model
                  </option>
                  {draft.model && !matchingSelection && (
                    <option value={draft.model} disabled={unavailable}>
                      {selection?.name ?? draft.model}
                    </option>
                  )}
                  {[...modelGroups].map(([group, models]) => (
                    <optgroup key={group} label={group}>
                      {models.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name === model.id ? model.id : model.name + ' · ' + model.id}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </>
            )}
            {catalog && catalog.models.length === 0 && (
              <small>
                No models available. Enable providers or models in 9Router, then refresh.
              </small>
            )}
            {filter && catalog?.models.length && !modelGroups.size ? (
              <small>No matching models.</small>
            ) : null}
            {selection && (
              <small>
                {catalog?.verifiedModel === selection.id
                  ? 'Connection test passed for this model.'
                  : 'Advertised by 9Router. Run a connection test to verify this model.'}
              </small>
            )}
            <Button
              variant="outline"
              type="button"
              disabled={!canDiscover || Boolean(action) || refreshing}
              loading={refreshing}
              onClick={() => void refresh(true)}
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
              Approved, ungraded Moodle practice only. Question text is sent to the configured
              gateway.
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
        <Button
          type="submit"
          disabled={Boolean(action) || (unavailable && !key)}
          loading={action === 'save'}
        >
          Save configuration
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!canDiscover || Boolean(action)}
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
