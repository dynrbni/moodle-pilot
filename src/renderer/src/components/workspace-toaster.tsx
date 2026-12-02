import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Toaster } from 'sonner'
import type { Appearance } from '../preferences'

const icons = {
  success: <CircleCheck size={16} aria-hidden />,
  error: <CircleAlert size={16} aria-hidden />,
  warning: <TriangleAlert size={16} aria-hidden />,
  info: <Info size={16} aria-hidden />,
  close: <X size={13} aria-hidden />,
}

export function WorkspaceToaster({
  appearance,
  reduceMotion,
  content,
}: {
  appearance: Appearance
  reduceMotion: boolean
  content: RefObject<HTMLElement | null>
}) {
  const [host] = useState(() => {
    const element = document.createElement('div')
    element.className = 'workspace-toast-host'
    return element
  })

  useLayoutEffect(() => {
    function placeHost() {
      const target = document.fullscreenElement ?? content.current
      if (target && host.parentElement !== target) target.append(host)
    }
    placeHost()
    document.addEventListener('fullscreenchange', placeHost)
    return () => {
      document.removeEventListener('fullscreenchange', placeHost)
      host.remove()
    }
  }, [content, host])

  return createPortal(
    <Toaster
      position="top-center"
      theme={appearance}
      duration={3000}
      closeButton
      expand
      visibleToasts={3}
      gap={8}
      icons={icons}
      toastOptions={{ closeButtonAriaLabel: 'Dismiss notification' }}
      className={reduceMotion ? 'workspace-toasts reduce-motion' : 'workspace-toasts'}
    />,
    host,
  )
}
