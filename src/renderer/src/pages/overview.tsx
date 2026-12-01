import { BookOpen } from 'lucide-react'
import { Page } from '../components/page'

export function Overview() {
  return (
    <Page title="Overview">
      <section className="empty-panel" aria-labelledby="empty-title">
        <div className="empty-icon">
          <BookOpen size={24} aria-hidden />
        </div>
        <h2 id="empty-title">No Moodle account connected</h2>
        <p>
          Courses, assignments, and quiz activity will appear here when a Moodle account is
          connected and synchronized.
        </p>
      </section>
    </Page>
  )
}
