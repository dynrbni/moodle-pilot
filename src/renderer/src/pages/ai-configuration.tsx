import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  Check,
  Eye,
  EyeOff,
  Info,
  LockKeyhole,
  Search,
  Server,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { AiCatalog, AiConfiguration, AiModel, AiSettings } from '../../../shared/ai'
import { aiSettingsInput, aiSettingsSchema } from '../../../shared/ai'
import { reasoningMode } from '../../../shared/platform'
import type { AiPreferences } from '../../../shared/platform'
import { ErrorToast } from '../components/error-toast'
import { PageSkeleton, Skeleton } from '../components/loading'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import {
  aiConfigurationKey,
  aiData,
  aiPreferencesKey,
  useAiConfiguration,
  useAiPreferences,
} from '../features/ai/configuration'
import { usePlatform } from '../features/platform/context'
import { cloudStatus, useCloudCatalog } from '../features/ai/cloud'
import { notify } from '../notifications'

export default function AiConfigurationPage() {
  const preferences = useAiPreferences()
  if (!preferences.data) {
    return (
      <Page title="AI Configuration">
        {preferences.isError ? (
          <Button variant="outline" onClick={() => void preferences.refetch()}>
            Retry
          </Button>
        ) : (
          <PageSkeleton kind="settings" />
        )}
      </Page>
    )
  }
  return <ChooseProvider saved={preferences.data} />
}

function ChooseProvider({ saved }: { saved: AiPreferences }) {
  const { personalAi } = usePlatform()
  const [selection, select] = useState(saved.provider)
  const cache = useQueryClient()
  const available = selection === '9router' && personalAi
  const chooser = (
    <fieldset className="ai-provider-list">
      <legend className="sr-only">Gateway provider</legend>
      {[
        {
          id: 'moodlepilot',
          label: 'MoodlePilot AI',
          tag: 'Built-in',
          description: 'Managed gateway · moodle-ai · no API key needed',
          Icon: Sparkles,
        },
        {
          id: '9router',
          label: '9Router',
          tag: 'Local gateway',
          description: 'Your endpoint, API key and model',
          Icon: Server,
        },
      ].map(({ id, label, tag, description, Icon }) => (
        <label className="ai-provider-card" key={id}>
          <input
            type="radio"
            name="gateway-provider"
            value={id}
            aria-label={label}
            checked={(available ? '9router' : 'moodlepilot') === id}
            disabled={id === '9router' && !personalAi}
            onChange={() => select(id === '9router' ? '9router' : 'moodlepilot')}
          />
          <span className="ai-provider-icon">
            <Icon size={17} aria-hidden />
          </span>
          <span className="ai-provider-copy">
            <strong>
              {label} <small>{tag}</small>
            </strong>
            <span>{description}</span>
          </span>
          <span className="ai-provider-check">
            <Check size={13} aria-hidden />
          </span>
        </label>
      ))}
    </fieldset>
  )
  async function save(next: AiPreferences) {
    const result = await window.moodlePilot.saveAiPreferences(next)
    cache.setQueryData(aiPreferencesKey, result)
  }
  return available ? (
    <PersonalConfiguration
      chooser={chooser}
      selectProvider={() => save({ ...saved, provider: '9router' })}
    />
  ) : (
    <ManagedConfiguration chooser={chooser} saved={saved} save={save} />
  )
}

function PersonalConfiguration({
  chooser,
  selectProvider,
}: {
  chooser: ReactNode
  selectProvider: () => Promise<void>
}) {
  const configuration = useAiConfiguration()
  if (configuration.data)
    return (
      <ProviderForm
        initial={configuration.data}
        chooser={chooser}
        selectProvider={selectProvider}
      />
    )
  return (
    <Page title="AI Configuration">
      {chooser}
      {configuration.isError ? (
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

function ProviderForm({
  initial,
  chooser,
  selectProvider,
}: {
  initial: AiConfiguration
  chooser: ReactNode
  selectProvider: () => Promise<void>
}) {
  const cache = useQueryClient()
  const [draft, setDraft] = useState(() => aiSettingsSchema.strip().parse(initial))
  const [saved, setSaved] = useState(initial)
  const [key, setKey] = useState('')
  const [revealed, reveal] = useState(false)
  const [catalog, setCatalog] = useState<AiCatalog>()
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refreshId = useRef(0)
  const [modelIssue, setModelIssue] = useState<string>()
  const [action, setAction] = useState<'save' | 'test' | 'reset' | 'remove'>()

  function update<K extends keyof AiSettings>(field: K, value: AiSettings[K]) {
    setDraft((previous) => ({ ...previous, [field]: value }))
  }

  function accept(configuration: AiConfiguration) {
    setDraft(aiSettingsSchema.strip().parse(configuration))
    setSaved(configuration)
    setKey('')
    reveal(false)
    cache.setQueryData(aiConfigurationKey, configuration)
    if (!configuration.hasKey || !configuration.model)
      void cache.invalidateQueries({ queryKey: aiPreferencesKey })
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
  const savedCredential = saved.hasKey && draft.baseUrl.trim() === saved.baseUrl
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
        if (kind === 'save') await selectProvider()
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
  const connected = Boolean(!modelIssue && selection && catalog?.verifiedModel === selection.id)
  const connectionStatus =
    action === 'test'
      ? 'Testing 9Router…'
      : connected
        ? '9Router connected'
        : modelIssue
          ? '9Router check failed'
          : canDiscover
            ? 'Connection not verified'
            : 'Set up 9Router'
  const { hasKey, savedAt, ...savedSettings } = saved
  const dirty = Boolean(key) || JSON.stringify(draft) !== JSON.stringify(savedSettings)
  const lastSaved = savedAt
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        savedAt,
      )
    : undefined
  return (
    <Page
      title="AI Configuration"
      actions={
        <span
          className="ai-config-status"
          role="status"
          data-tone={connected ? 'success' : modelIssue ? 'error' : 'neutral'}
        >
          {connectionStatus}
        </span>
      }
    >
      <form
        className="ai-config-form"
        onSubmit={(event) => {
          event.preventDefault()
          void run('save')
        }}
      >
        {chooser}
        <div className="ai-config-panels">
          <section className="ai-config-panel" aria-labelledby="ai-gateway-title">
            <PanelHeading
              id="ai-gateway-title"
              title="Gateway"
              detail="Where MoodlePilot sends AI Answer questions."
              icon={<Server size={17} />}
            />
            <div className="ai-config-fields">
              <label className="ai-config-field">
                <span className="ai-config-label">Base URL</span>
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
              <div className="ai-config-field">
                <div className="ai-config-label">
                  <label htmlFor="router-key">API key</label>
                  {savedCredential && <small>Encrypted on this device</small>}
                </div>
                <div className="ai-config-control-row">
                  <input
                    id="router-key"
                    className="learning-field"
                    type={revealed ? 'text' : 'password'}
                    autoComplete="off"
                    placeholder={savedCredential ? 'Saved API key' : 'Enter API key'}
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
                    disabled={!key || Boolean(action)}
                    aria-label={revealed ? 'Hide API key' : 'Show API key'}
                    title={revealed ? 'Hide API key' : 'Show API key'}
                    onClick={() => reveal(!revealed)}
                  >
                    {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
                  </Button>
                  {hasKey && (
                    <Button
                      variant="outline"
                      size="icon"
                      type="button"
                      aria-label="Remove key"
                      title="Remove key"
                      disabled={Boolean(action)}
                      loading={action === 'remove'}
                      onClick={() => void run('remove')}
                    >
                      <Trash2 size={16} />
                    </Button>
                  )}
                </div>
              </div>
              <div className="ai-config-field">
                <div className="ai-config-label">
                  <label htmlFor="router-model">Model</label>
                  {catalog && (
                    <small>
                      {catalog.models.length} discovered{catalog.cached ? ' · Cached' : ''}
                    </small>
                  )}
                </div>
                <div className="ai-config-control-row">
                  {refreshing && !catalog ? (
                    <Skeleton width="100%" size="control" />
                  ) : (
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
                  )}
                  <Button
                    variant="outline"
                    size="icon"
                    type="button"
                    aria-label={searchOpen ? 'Hide model search' : 'Show model search'}
                    title={searchOpen ? 'Hide model search' : 'Show model search'}
                    aria-expanded={searchOpen}
                    aria-controls={searchOpen ? 'router-model-search' : undefined}
                    disabled={!catalog?.models.length}
                    onClick={() => {
                      setSearchOpen(!searchOpen)
                      if (searchOpen) setSearch('')
                    }}
                  >
                    <Search size={16} />
                  </Button>
                  <Button
                    variant="outline"
                    type="button"
                    aria-label="Refresh models"
                    disabled={!canDiscover || Boolean(action) || refreshing}
                    loading={refreshing}
                    onClick={() => void refresh(true)}
                  >
                    Refresh
                  </Button>
                </div>
                {searchOpen && (
                  <input
                    id="router-model-search"
                    className="learning-field"
                    type="search"
                    aria-label="Search models"
                    placeholder="Search models"
                    value={search}
                    disabled={!catalog?.models.length}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                )}
                {unavailable && <small>Selected model unavailable. Choose another model.</small>}
                {modelIssue && <small className="ai-config-error">{modelIssue}</small>}
                {catalog && catalog.models.length === 0 && (
                  <small>
                    No models available. Enable providers or models in 9Router, then refresh.
                  </small>
                )}
                {filter && catalog?.models.length && !modelGroups.size ? (
                  <small>No matching models.</small>
                ) : null}
              </div>
            </div>
          </section>

          <section className="ai-config-panel" aria-labelledby="ai-generation-title">
            <PanelHeading
              id="ai-generation-title"
              title="Generation"
              detail="Limits applied to every AI Answer run."
              icon={<SlidersHorizontal size={17} />}
            />
            <div className="ai-config-fields">
              <fieldset className="ai-config-field" disabled={Boolean(action)}>
                <legend className="ai-config-label">
                  <span>Reasoning mode</span>
                  {draft.reasoning === 'deep' && <small>May take longer</small>}
                </legend>
                <div className="ai-reasoning-options">
                  {(['fast', 'balanced', 'deep'] as const).map((mode) => (
                    <label key={mode}>
                      <input
                        type="radio"
                        name="reasoning"
                        checked={draft.reasoning === mode}
                        onChange={() => update('reasoning', mode)}
                      />
                      <span>{mode}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="ai-config-limits">
                <LimitField
                  label="Request timeout"
                  unit="seconds"
                  min={5}
                  max={180}
                  value={draft.timeoutSeconds}
                  disabled={Boolean(action)}
                  change={(value) => update('timeoutSeconds', Number(value))}
                />
                <LimitField
                  label="Max concurrency"
                  unit="requests"
                  min={1}
                  max={5}
                  value={draft.concurrency}
                  disabled={Boolean(action)}
                  change={(value) => update('concurrency', Number(value))}
                />
                <LimitField
                  label="Questions per run"
                  unit="items"
                  min={1}
                  max={100}
                  value={draft.questionLimit}
                  disabled={Boolean(action)}
                  change={(value) => update('questionLimit', Number(value))}
                />
                <LimitField
                  label="Output tokens"
                  unit="tokens"
                  optional
                  min={64}
                  max={4096}
                  value={draft.outputTokens}
                  disabled={Boolean(action)}
                  change={(value) => update('outputTokens', value ? Number(value) : undefined)}
                />
              </div>
              <p className="ai-config-note">
                <LockKeyhole size={14} aria-hidden /> Saved changes apply to the next AI Answer run.
              </p>
            </div>
          </section>
        </div>

        <aside className="ai-config-panel ai-config-privacy" aria-labelledby="ai-privacy-title">
          <PanelHeading
            id="ai-privacy-title"
            title="How AI Answer uses this gateway"
            detail="AI Answer sends question text from approved Moodle activities to the gateway above. Answers stay with the Moodle attempt. The API key is encrypted on this device and is never synced."
            icon={<Info size={16} />}
          />
        </aside>

        <footer className="ai-config-panel ai-config-footer">
          <div
            className="ai-config-status"
            role="status"
            data-tone={dirty ? 'warning' : hasKey || savedAt ? 'success' : 'neutral'}
          >
            <span>
              {dirty
                ? 'Unsaved changes'
                : hasKey || savedAt
                  ? 'All settings saved'
                  : 'No saved configuration'}
              {!dirty && lastSaved && <small> · {lastSaved}</small>}
            </span>
          </div>
          <div className="ai-config-actions">
            <Button
              type="button"
              variant="outline"
              aria-label="Reset configuration"
              disabled={Boolean(action)}
              loading={action === 'reset'}
              onClick={() => void run('reset')}
            >
              Reset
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
              type="submit"
              disabled={Boolean(action) || (unavailable && !key)}
              loading={action === 'save'}
            >
              Save configuration
            </Button>
          </div>
        </footer>
      </form>
    </Page>
  )
}

function PanelHeading({
  id,
  title,
  detail,
  icon,
}: {
  id: string
  title: string
  detail: string
  icon: ReactNode
}) {
  return (
    <header className="ai-config-panel-heading">
      <span className="ai-config-panel-icon" aria-hidden>
        {icon}
      </span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{detail}</p>
      </div>
    </header>
  )
}

function LimitField({
  label,
  unit,
  min,
  max,
  value,
  disabled,
  optional = false,
  change,
}: {
  label: string
  unit: string
  min: number
  max: number
  value: number | undefined
  disabled: boolean
  optional?: boolean
  change: (value: string) => void
}) {
  return (
    <label className="ai-config-field">
      <span className="ai-config-label">{label}</span>
      <span className="ai-config-unit-field">
        <input
          className="learning-field"
          type="number"
          required={!optional}
          min={min}
          max={max}
          value={value || ''}
          placeholder={optional ? 'Default' : undefined}
          disabled={disabled}
          onChange={(event) => change(event.target.value)}
        />
        <span aria-hidden>{unit}</span>
      </span>
    </label>
  )
}

function AiUsageCard() {
  const {
    profile: { usage },
  } = usePlatform()
  const remaining = usage.remaining ?? 0
  const percent = usage.unlimited
    ? 100
    : usage.limit
      ? Math.max(0, Math.min(100, (remaining / usage.limit) * 100))
      : 0
  const reset = new Date(usage.resetAt)
  return (
    <section className="ai-config-panel ai-usage-card" aria-label="Daily AI usage">
      <div
        className="ai-usage-ring"
        style={{ background: `conic-gradient(var(--success) ${percent}%, var(--field) 0)` }}
        aria-hidden
      >
        <div>
          <strong>{usage.unlimited ? '∞' : remaining}</strong>
          <span>left</span>
        </div>
      </div>
      <div className="ai-usage-content">
        <dl>
          <div>
            <dt>Remaining</dt>
            <dd>{usage.unlimited ? 'Unlimited' : remaining}</dd>
          </div>
          <div>
            <dt>Used</dt>
            <dd>
              {usage.used}
              {usage.limit != null && <small> of {usage.limit}</small>}
            </dd>
          </div>
          {!usage.unlimited && (
            <div>
              <dt>Reset</dt>
              <dd>
                <time dateTime={usage.resetAt}>
                  {reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </time>
              </dd>
            </div>
          )}
        </dl>
        <p>Daily allowance shared across AI Answer runs.</p>
      </div>
    </section>
  )
}

function ManagedConfiguration({
  chooser,
  saved,
  save,
}: {
  chooser: ReactNode
  saved: AiPreferences
  save: (next: AiPreferences) => Promise<void>
}) {
  const catalog = useCloudCatalog()
  const [reasoning, setReasoning] = useState(saved.reasoning)
  const [saving, setSaving] = useState(false)
  const status = catalog.isPending
    ? 'Connecting…'
    : catalog.isError
      ? 'Connection failed'
      : cloudStatus(catalog.data?.status)
  const capabilities = catalog.data
  const configuredModes = capabilities?.modes ?? []
  const activeMode = configuredModes.includes(reasoning)
    ? reasoning
    : (configuredModes[0] ?? reasoning)
  const limits = [
    ['Request timeout', capabilities?.timeoutSeconds, 'seconds'],
    ['Max concurrency', capabilities?.concurrency, 'requests'],
    ['Questions per run', capabilities?.maxQuestions, 'items'],
    ['Output tokens', capabilities?.maxOutputTokens, 'tokens'],
  ] as const

  async function submit() {
    setSaving(true)
    try {
      await save({ provider: 'moodlepilot', reasoning: activeMode })
      notify('success', 'AI configuration saved.')
    } catch {
      notify('error', 'Could not save the AI configuration.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Page
      title="AI Configuration"
      actions={
        <span
          className="ai-config-status"
          role="status"
          data-tone={capabilities?.status === 'AVAILABLE' ? 'success' : 'neutral'}
        >
          {status}
        </span>
      }
    >
      <form
        className="ai-config-form"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {chooser}
        <div className="ai-config-panels">
          <div className="ai-config-column">
            <section className="ai-config-panel" aria-labelledby="managed-gateway-title">
              <PanelHeading
                id="managed-gateway-title"
                title="Gateway"
                detail="Where MoodlePilot sends AI Answer questions."
                icon={<Server size={17} />}
              />
              <div className="ai-config-fields">
                <label className="ai-config-field">
                  <span className="ai-config-label">
                    Endpoint <LockKeyhole size={13} aria-hidden />
                  </span>
                  <input className="learning-field" value="MoodlePilot managed service" readOnly />
                </label>
                <label className="ai-config-field">
                  <span className="ai-config-label">
                    Model <LockKeyhole size={13} aria-hidden />
                  </span>
                  <input className="learning-field" value="moodle-ai" readOnly />
                </label>
                <p className="ai-config-note">MoodlePilot manages the endpoint, key and model.</p>
              </div>
            </section>
            <AiUsageCard />
          </div>
          <section className="ai-config-panel" aria-labelledby="managed-generation-title">
            <PanelHeading
              id="managed-generation-title"
              title="Generation"
              detail="Settings and limits applied to managed practice."
              icon={<SlidersHorizontal size={17} />}
            />
            <div className="ai-config-fields">
              {configuredModes.length > 1 ? (
                <fieldset className="ai-config-field">
                  <legend className="ai-config-label">Reasoning mode</legend>
                  <div className="ai-reasoning-options">
                    {reasoningMode.options.map((mode) => (
                      <label key={mode}>
                        <input
                          type="radio"
                          name="managed-reasoning"
                          checked={mode === activeMode}
                          disabled={saving || !configuredModes.includes(mode)}
                          onChange={() => setReasoning(mode)}
                        />
                        <span>{mode}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : (
                <label className="ai-config-label">
                  Response preset <LockKeyhole size={13} aria-hidden /> Administrator managed
                </label>
              )}
              <div className="ai-config-limits">
                {limits.map(([label, value, unit]) => (
                  <label key={label} className="ai-config-field">
                    <span className="ai-config-label">
                      {label} <LockKeyhole size={13} aria-hidden />
                    </span>
                    <input
                      className="learning-field"
                      readOnly
                      value={value === undefined ? 'Unavailable' : value + ' ' + unit}
                    />
                  </label>
                ))}
              </div>
            </div>
          </section>
        </div>
        <aside className="ai-config-panel ai-config-privacy" aria-labelledby="managed-ai-info">
          <PanelHeading
            id="managed-ai-info"
            title="How MoodlePilot AI uses practice content"
            detail="MoodlePilot AI is a managed cloud service. No personal API key is required. Usage is subject to your account limits and service availability. Approved questions and images may be processed by an external AI provider. AI Answer supports approved quiz questions with text or an image."
            icon={<Info size={16} />}
          />
          <Button variant="outline" asChild>
            <Link to="/ai/practice">Open managed practice</Link>
          </Button>
        </aside>
        <footer className="ai-config-panel ai-config-footer">
          <span className="ai-config-status" role="status">
            {saved.provider === 'moodlepilot' && saved.reasoning === activeMode
              ? 'All settings saved'
              : 'Unsaved changes'}
          </span>
          <div className="ai-config-actions">
            <Button
              type="button"
              variant="outline"
              disabled={saving || !configuredModes.length}
              onClick={() => setReasoning('balanced')}
            >
              Reset
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={catalog.isFetching}
              loading={catalog.isFetching}
              onClick={() => void catalog.refetch()}
            >
              Test connection
            </Button>
            <Button type="submit" disabled={saving} loading={saving}>
              Save configuration
            </Button>
          </div>
        </footer>
      </form>
    </Page>
  )
}
