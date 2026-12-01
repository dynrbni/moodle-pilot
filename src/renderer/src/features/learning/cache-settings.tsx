import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { fileSize, learningData } from './files'

export function CacheSettings({ account }: { account: string }) {
  return (
    <details className="connection-panel">
      <summary>Learning file cache</summary>
      <CacheLimit account={account} />
    </details>
  )
}

function CacheLimit({ account }: { account: string }) {
  const info = useQuery({
    queryKey: ['learning-cache', account],
    queryFn: async () => learningData(await window.moodlePilot.getLearningCache(account)),
    retry: false,
    networkMode: 'always',
  })
  const [limit, setLimit] = useState<string>()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function save(clear = false) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (clear) learningData(await window.moodlePilot.clearLearningCache(account))
      else learningData(await window.moodlePilot.getLearningCache(account, Number(limit)))
      setConfirm(false)
      setLimit(undefined)
      setNotice(clear ? 'Learning file cache cleared.' : 'Cache limit saved.')
      await info.refetch()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The cache could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  const valid = Boolean(
    limit !== undefined &&
    limit !== '' &&
    Number.isInteger(Number(limit)) &&
    Number(limit) >= 0 &&
    Number(limit) <= 4096,
  )
  return (
    <div className="learning-reader">
      {info.isPending && <p role="status">Reading cache size…</p>}
      {info.isError && (
        <p role="alert" className="notice error-notice">
          {info.error.message}
        </p>
      )}
      {info.data && (
        <>
          <p>
            {info.data.files} files · {fileSize(info.data.bytes)} on this device
          </p>
          <div className="learning-toolbar">
            <label>
              Cache limit (MiB){' '}
              <input
                className="learning-field"
                type="number"
                min={0}
                max={4096}
                value={limit ?? info.data.limitMiB}
                onChange={(event) => setLimit(event.target.value)}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              disabled={!valid || busy}
              onClick={() => void save()}
            >
              Save cache limit
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              Clear file cache…
            </Button>
          </div>
        </>
      )}
      {confirm && (
        <div role="alertdialog" aria-labelledby="learning-cache-confirm">
          <p id="learning-cache-confirm">Clear downloaded learning files for this account?</p>
          <div className="learning-toolbar">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Cancel
            </Button>
            <Button type="button" disabled={busy} onClick={() => void save(true)}>
              Clear learning files
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p className="notice error-notice" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  )
}
