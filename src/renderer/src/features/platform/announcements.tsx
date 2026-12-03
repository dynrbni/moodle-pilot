import { usePlatform } from './context'
import { Button } from '../../components/ui/button'
import { notify } from '../../notifications'

export function Announcements() {
  const { profile } = usePlatform()
  if (!profile.announcements.length) return null
  return (
    <aside className="platform-announcements" aria-label="MoodlePilot announcements">
      {profile.announcements.map((announcement) => (
        <details
          key={announcement.id}
          className="platform-announcement"
          open={announcement.severity === 'critical'}
        >
          <summary>
            {announcement.severity === 'info'
              ? ''
              : announcement.severity === 'critical'
                ? 'Important · '
                : 'Notice · '}
            {announcement.title}
          </summary>
          <p>{announcement.message}</p>
          {announcement.dismissible && (
            <Button
              variant="outline"
              onClick={() => {
                void window.moodlePilot
                  .dismissAnnouncement(announcement.id)
                  .catch(() => notify('error', 'Could not dismiss this announcement.'))
              }}
            >
              Dismiss
            </Button>
          )}
        </details>
      ))}
    </aside>
  )
}
