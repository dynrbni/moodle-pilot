import { toast } from 'sonner'

type NotificationKind = 'success' | 'error' | 'warning' | 'info'

export function notify(kind: NotificationKind, message: string) {
  const id = `moodlepilot:${message}`
  if (toast.getToasts().some((item) => item.id === id)) return
  toast[kind](message, { id })
}
