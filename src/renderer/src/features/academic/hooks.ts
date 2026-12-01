import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { AcademicResult } from '../../../../shared/academic'
import { accountsKey, moodleMessages, useAccounts } from '../accounts/accounts'

export const academicKey = ['moodle', 'academic'] as const

export function academicAccountKey(id: string | undefined) {
  return [...academicKey, id] as const
}

function unwrap(result: AcademicResult) {
  if (!result.ok) throw new Error(moodleMessages[result.error])
  return result.data
}

export function useAcademicLifecycle() {
  const client = useQueryClient()
  useEffect(() => {
    const refresh = window.moodlePilot.onAcademicChange((accountId) => {
      void client.invalidateQueries({
        queryKey: accountId ? academicAccountKey(accountId) : academicKey,
      })
      void client.invalidateQueries({ queryKey: accountsKey })
    })
    const online = () => void window.moodlePilot.onNetworkReconnect().catch(() => {})
    window.addEventListener('online', online)
    return () => {
      refresh()
      window.removeEventListener('online', online)
    }
  }, [client])
}

export function useAcademic() {
  const accounts = useAccounts()
  const id = accounts.data?.activeId ?? undefined
  const account = accounts.data?.entries.find((entry) => entry.id === id)
  const data = useQuery({
    queryKey: academicAccountKey(id),
    queryFn: async () => unwrap(await window.moodlePilot.getAcademic(id ?? '')),
    enabled: Boolean(id),
    retry: false,
  })
  return { accounts, account, data }
}

export function useSync() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (accountId: string) =>
      unwrap(await window.moodlePilot.syncAcademic(accountId)),
    onError: (error) => toast.error(error.message),
    onSettled: (_result, _error, id) =>
      void client.invalidateQueries({ queryKey: academicAccountKey(id) }),
    networkMode: 'always',
  })
}

export async function openMoodle(
  accountId: string | undefined,
  kind: 'course' | 'module',
  id: number,
) {
  try {
    if (accountId && (await window.moodlePilot.openMoodle(accountId, kind, id))) return
  } catch {
    // The operating system may fail to open the default browser.
  }
  toast.error('Could not open this activity in Moodle.')
}

export function useClock() {
  const [seconds, setSeconds] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Date.now() / 1000), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  return seconds
}
