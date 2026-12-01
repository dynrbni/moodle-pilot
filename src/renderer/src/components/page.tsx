import { m, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import { usePreferences } from '../preferences'

export function Page({ title, children }: { title: string; children: ReactNode }) {
  const systemReducedMotion = useReducedMotion()
  const preferredReducedMotion = usePreferences((state) => state.reduceMotion)
  const reduceMotion = systemReducedMotion || preferredReducedMotion
  return (
    <div className="page">
      <m.header
        initial={reduceMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15 }}
        className="page-heading"
      >
        <h1>{title}</h1>
      </m.header>
      <m.div
        initial={reduceMotion ? false : { opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.17, delay: reduceMotion ? 0 : 0.045 }}
      >
        {children}
      </m.div>
    </div>
  )
}
