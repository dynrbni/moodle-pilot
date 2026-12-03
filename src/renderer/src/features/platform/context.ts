import { createContext, useContext } from 'react'
import type { AccessSnapshot } from '../../../../shared/platform'

type ReadyAccess = Extract<AccessSnapshot, { state: 'READY' }>

export const PlatformContext = createContext<ReadyAccess | null>(null)

export function usePlatform() {
  const access = useContext(PlatformContext)
  if (!access) throw new Error('MoodlePilot access required.')
  return access
}
