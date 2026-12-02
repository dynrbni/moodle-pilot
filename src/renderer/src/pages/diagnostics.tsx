import { PageSkeleton, LoadingStatus } from '../components/loading'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { notify } from '../notifications'
import { diagnosticLabels, diagnosticServices } from '../../../shared/diagnostics'
import type {
  DiagnosticAction,
  DiagnosticReport,
  DiagnosticResult,
  DiagnosticState,
} from '../../../shared/diagnostics'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { useSync } from '../features/academic/hooks'
import { accountsKey, moodleMessages, useAccounts } from '../features/accounts/accounts'

const states: Record<DiagnosticState, string> = {
  operational: 'Operational',
  partial: 'Partial',
  restricted: 'Restricted',
  unsupported: 'Unsupported',
  failed: 'Failed',
  not_tested: 'Not tested',
}

const testLabels: Record<(typeof diagnosticServices)[number], string> = {
  profile: 'Test authentication',
  courses: 'Test course retrieval',
  contents: 'Test course contents',
  assignments: 'Test assignment retrieval',
  quizzes: 'Test quiz retrieval',
  events: 'Test calendar retrieval',
  grades: 'Test grade retrieval',
}

function unwrap(result: DiagnosticResult) {
  if (!result.ok) throw new Error(moodleMessages[result.error])
  return result.data
}

function date(value: number | undefined) {
  return value ? new Date(value).toLocaleString() : 'Unavailable'
}

export default function Diagnostics() {
  const accounts = useAccounts()
  const [params, setParams] = useSearchParams()
  const chosen = params.get('account')
  const id =
    accounts.data?.entries.find((account) => account.id === chosen)?.id ?? accounts.data?.activeId
  const account = accounts.data?.entries.find((entry) => entry.id === id)

  return (
    <Page title="Moodle connection diagnostics">
      <div className="section-toolbar">
        <h2>Diagnostics report</h2>
        <Link className="diagnostic-link" to="/settings">
          Back to settings
        </Link>
      </div>
      {accounts.isPending && <PageSkeleton kind="accounts" />}
      {accounts.isError && (
        <p role="alert" className="notice error-notice">
          {accounts.error.message}
        </p>
      )}
      {!accounts.isPending && !accounts.isError && !account && (
        <section className="connection-panel">
          <p>Add a Moodle account to run diagnostics.</p>
          <Link className="diagnostic-link" to="/connections">
            Open connections
          </Link>
        </section>
      )}
      {accounts.data && account && (
        <>
          <label className="filter diagnostic-account">
            Moodle account
            <select
              className="field"
              aria-label="Moodle account"
              value={account.id}
              onChange={(event) => setParams({ account: event.target.value })}
            >
              {accounts.data.entries.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.institution} · {entry.server}
                </option>
              ))}
            </select>
          </label>
          <ConnectionReport
            key={account.id}
            accountId={account.id}
            active={account.id === accounts.data.activeId}
          />
        </>
      )}
    </Page>
  )
}

function ConnectionReport({ accountId, active }: { accountId: string; active: boolean }) {
  const queryClient = useQueryClient()
  const location = useLocation()
  const autoTest = useRef<string | undefined>(undefined)
  const key = ['moodle', 'diagnostics', accountId]
  const report = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await window.moodlePilot.getDiagnostics(accountId)),
    retry: false,
  })
  const run = useMutation({
    mutationFn: async (action: DiagnosticAction) =>
      unwrap(await window.moodlePilot.runDiagnostics(accountId, action)),
    onSuccess: (result) => queryClient.setQueryData(key, result),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: accountsKey }),
    networkMode: 'always',
  })
  const { mutate: runTest } = run
  const sync = useSync()
  const copy = useMutation({
    mutationFn: async () => unwrap(await window.moodlePilot.copyDiagnosticReport(accountId)),
    onSuccess: () => notify('success', 'Sanitized report copied.'),
    onError: (error) => notify('error', error.message),
    networkMode: 'always',
  })

  useEffect(() => {
    if (!new URLSearchParams(location.search).has('test') || autoTest.current === location.key)
      return
    autoTest.current = location.key
    runTest('connection')
  }, [location.key, location.search, runTest])

  const data = report.data
  const canTest = data?.session === 'saved' || data?.session === 'temporary'
  const busy = sync.isPending || run.isPending || copy.isPending
  const failure = run.error
  return (
    <>
      {report.isPending && <PageSkeleton kind="quiz" label="Reading connection diagnostics…" />}
      {report.isError && (
        <p role="alert" className="notice error-notice">
          {report.error.message}
        </p>
      )}
      {failure && (
        <p role="alert" className="notice error-notice">
          {failure.message}
        </p>
      )}
      {data && (
        <>
          <section className="connection-panel" aria-labelledby="diagnostic-summary">
            <h2 id="diagnostic-summary">Connection</h2>
            <dl className="details-grid diagnostic-summary">
              <div>
                <dt>Server</dt>
                <dd>{data.server}</dd>
              </div>
              <div>
                <dt>Moodle version</dt>
                <dd>
                  {data.release ?? 'Unavailable'}
                  {data.version && ` (${data.version})`}
                </dd>
              </div>
              <div>
                <dt>Connection</dt>
                <dd>{data.connection.replaceAll('_', ' ')}</dd>
              </div>
              <div>
                <dt>Authentication</dt>
                <dd>{data.authentication.replaceAll('_', ' ')}</dd>
              </div>
              <div>
                <dt>Available capabilities</dt>
                <dd>{data.capabilityCount}</dd>
              </div>
              <div>
                <dt>Synchronization</dt>
                <dd>{data.syncStatus}</dd>
              </div>
              <div>
                <dt>Last sync attempt</dt>
                <dd>{date(data.lastAttempt)}</dd>
              </div>
              <div>
                <dt>Last successful sync</dt>
                <dd>{date(data.lastSuccessfulSync)}</dd>
              </div>
            </dl>
            {run.isPending && <LoadingStatus>Testing Moodle services…</LoadingStatus>}
            {sync.isPending && <LoadingStatus>Synchronizing Moodle…</LoadingStatus>}
            {!canTest && <p>Reconnect the account to run live checks.</p>}
            <div className="form-actions">
              <Button
                type="button"
                disabled={!canTest || busy}
                loading={run.isPending && run.variables === 'connection'}
                onClick={() => runTest('connection')}
              >
                Test connection
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!canTest || busy}
                loading={run.isPending && run.variables === 'all'}
                onClick={() => runTest('all')}
              >
                Run all diagnostics
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!active || !canTest || busy}
                onClick={() => sync.mutate(accountId, { onSettled: () => void report.refetch() })}
              >
                Retry synchronization
              </Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => copy.mutate()}>
                Copy sanitized diagnostic report
              </Button>
            </div>
          </section>
          <section className="connection-panel" aria-labelledby="diagnostic-services">
            <h2 id="diagnostic-services">Academic services</h2>
            <ul className="record-list">
              {diagnosticServices.map((service) => (
                <ServiceRow
                  key={service}
                  report={data}
                  service={service}
                  disabled={!canTest || busy}
                  onTest={() => runTest(service)}
                />
              ))}
            </ul>
          </section>
          <details className="connection-panel">
            <summary>Required API capabilities</summary>
            <ul className="record-list">
              {Object.entries(data.capabilities).map(([method, available]) => (
                <li key={method}>
                  <code>{method}</code>
                  <span>{available ? 'Available' : 'Unavailable'}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </>
  )
}

function ServiceRow({
  report,
  service,
  disabled,
  onTest,
}: {
  report: DiagnosticReport
  service: (typeof diagnosticServices)[number]
  disabled: boolean
  onTest: () => void
}) {
  const details = report.services[service]
  const shown = report.displayed[service]
  return (
    <li>
      <div>
        <strong>
          {diagnosticLabels[service]} · {states[details?.state ?? 'not_tested']}
        </strong>
        {details?.error && (
          <p>
            {details.state === 'partial' && details.error === 'denied'
              ? 'Moodle restricted access to some records.'
              : moodleMessages[details.error]}
          </p>
        )}
        {details?.restricted && <p>{details.restricted} Moodle permission warnings.</p>}
        <p>
          {[
            details?.durationMs === undefined ? undefined : `${details.durationMs} ms`,
            details?.validation && `Validation: ${details.validation.replaceAll('_', ' ')}`,
            details?.returned === undefined ? undefined : `Returned: ${details.returned}`,
            details?.persisted === undefined ? undefined : `Persisted: ${details.persisted}`,
            shown === undefined ? undefined : `Displayed before filters: ${shown}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {details?.method && <code>{details.method}</code>}
      </div>
      <Button type="button" variant="outline" disabled={disabled} onClick={onTest}>
        {testLabels[service]}
      </Button>
    </li>
  )
}
