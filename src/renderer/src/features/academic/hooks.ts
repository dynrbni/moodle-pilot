import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { AcademicResult } from '../../../../shared/academic'
import { accountsKey, moodleMessages, useAccounts } from '../accounts/accounts'

export const academicKey = ['academic'] as const

function unwrap(result: AcademicResult) {
  if (!result.ok) throw new Error(moodleMessages[result.error])
  return result.data
}

export function useAcademicLifecycle() {
  const client = useQueryClient()
  useEffect(() => {
    const refresh = window.moodlePilot.onAcademicChange(() => {
      void client.invalidateQueries({ queryKey: academicKey })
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
    queryKey: [...academicKey, id],
    queryFn: async () => unwrap(await window.moodlePilot.getAcademic(id ?? '')),
    enabled: Boolean(id),
    retry: false,
  })
  return { accounts, account, data }
}

export function useSync() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async () => unwrap(await window.moodlePilot.syncAcademic()),
    onError: (error) => toast.error(error.message),
    onSettled: () => void client.invalidateQueries({ queryKey: academicKey }),
    networkMode: 'always',
  })
}

export async function openMoodle(kind: 'course' | 'module', id: number) {
  try {
    if (await window.moodlePilot.openMoodle(kind, id)) return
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
