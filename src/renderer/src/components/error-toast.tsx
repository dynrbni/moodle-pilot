import { useEffect } from 'react'
import { notify } from '../notifications'

export function ErrorToast({ message }: { message: string }) {
  useEffect(() => {
    notify('error', message)
  }, [message])
  return null
}
