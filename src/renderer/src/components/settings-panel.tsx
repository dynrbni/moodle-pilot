import type { ReactNode } from 'react'

export function SettingsPanel({
  id,
  title,
  description,
  icon,
  children,
}: {
  id: string
  title: string
  description: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <section className="preferences-panel" aria-labelledby={id}>
      <header className="preferences-panel-heading">
        <span className="ai-config-panel-icon" aria-hidden>
          {icon}
        </span>
        <div>
          <h2 id={id}>{title}</h2>
          <p>{description}</p>
        </div>
      </header>
      {children}
    </section>
  )
}
