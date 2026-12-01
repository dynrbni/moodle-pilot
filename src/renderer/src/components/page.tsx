import { Search } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

type SearchProps = {
  label: string
  value: string
  onChange: (value: string) => void
}

function PageSearch({ label, value, onChange }: SearchProps) {
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const target = event.target
      if (
        event.key !== '/' ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest('input, textarea, select')))
      )
        return

      event.preventDefault()
      input.current?.focus()
    }

    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  return (
    <label className="page-search">
      <Search size={14} aria-hidden />
      <input
        ref={input}
        aria-label={label}
        aria-keyshortcuts="/"
        type="search"
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onChange('')
            event.currentTarget.blur()
          }
        }}
      />
      <kbd aria-hidden>/</kbd>
    </label>
  )
}

export function Page({
  title,
  leading,
  layout,
  search,
  actions,
  children,
}: {
  title: string
  leading?: ReactNode
  layout?: 'learning'
  search?: SearchProps
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="page" data-layout={layout}>
      <header className="page-heading">
        <div className="page-title">
          {leading}
          <h1>{title}</h1>
        </div>
        {(search || actions) && (
          <div className="page-actions">
            {search && <PageSearch {...search} />}
            {actions}
          </div>
        )}
      </header>
      <div className="page-view" key={title}>
        {children}
      </div>
    </div>
  )
}
