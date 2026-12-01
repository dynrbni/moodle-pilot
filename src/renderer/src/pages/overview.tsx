import { BookOpen } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { useAccounts } from '../features/accounts/accounts'

export function Overview() {
  const accounts = useAccounts()
  const active = accounts.data?.entries.find(({ id }) => id === accounts.data?.activeId)

  return (
    <Page title="Overview">
      <section className="empty-panel" aria-labelledby="empty-title">
        <div className="empty-icon">
          <BookOpen size={24} aria-hidden />
        </div>
        <h2 id="empty-title">{active ? `Welcome, ${active.displayName}` : 'Moodle workspace'}</h2>
        {accounts.isPending ? (
          <p role="status">Loading Moodle connection…</p>
        ) : accounts.isError ? (
          <p role="alert">{accounts.error.message}</p>
        ) : active ? (
          <p>
            {active.institution} ·{' '}
            {active.session === 'saved' || active.session === 'temporary'
              ? 'Signed in'
              : 'Reconnect to Moodle'}
          </p>
        ) : (
          <p>Connect your Moodle account with the Moodle Mobile Web Service.</p>
        )}
        <Button asChild>
          <Link to="/connections">{active ? 'Manage Moodle connection' : 'Connect Moodle'}</Link>
        </Button>
      </section>
    </Page>
  )
}
