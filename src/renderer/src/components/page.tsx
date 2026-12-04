import { Search } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

type SearchProps = {
  label: string
  value: string
  onChange: (value: string) => void
}

function PageSearch({ label, value, onChange }: SearchProps) {
  const input = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const target = event.target
      const field = input.current
      if (
        !field?.getClientRects().length ||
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
      field.focus()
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
  footer,
  children,
}: {
  title: string
  leading?: ReactNode
  layout?: 'learning'
  search?: SearchProps
  actions?: ReactNode
  footer?: ReactNode
  children: ReactNode
}) {
  const { pathname } = useLocation()
  return (
    <div className="page" data-layout={layout} data-has-footer={footer ? true : undefined}>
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
      <div className="page-view" key={pathname}>
        {children}
      </div>
      {footer && <footer className="page-footer">{footer}</footer>}
    </div>
  )
}
