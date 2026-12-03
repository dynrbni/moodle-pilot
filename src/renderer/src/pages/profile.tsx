import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Page } from '../components/page'
import { useAcademic } from '../features/academic/hooks'
import { usePlatform } from '../features/platform/context'
import {
  ConfirmAction,
  ProfileAvatar,
  SignOutAction,
  UsageDetails,
  providerName,
} from '../features/platform/profile'
import { notify } from '../notifications'

export default function Profile() {
  const { profile, legacyAvailable } = usePlatform()
  const { accounts } = useAcademic()
  const cache = useQueryClient()
  const navigate = useNavigate()
  return (
    <Page title="MoodlePilot Profile" actions={<SignOutAction />}>
      <section className="connection-panel settings-links" aria-label="Profile">
        <div className="platform-identity">
          <ProfileAvatar url={profile.avatarUrl} />
          <div>
            <strong>{profile.displayName}</strong>
            <p>{profile.email ?? 'Verified email unavailable'}</p>
          </div>
        </div>
        <dl className="platform-facts">
          <div>
            <dt>Role</dt>
            <dd>{profile.role}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{profile.status}</dd>
          </div>
          <div>
            <dt>Signed in with</dt>
            <dd>{providerName(profile.provider)}</dd>
          </div>
          <div>
            <dt>Account created</dt>
            <dd>{new Date(profile.createdAt).toLocaleDateString()}</dd>
          </div>
        </dl>
      </section>
      <section className="connection-panel settings-links" aria-labelledby="profile-usage">
        <h2 id="profile-usage">Cloud AI usage</h2>
        <UsageDetails />
      </section>
      <section className="connection-panel settings-links" aria-labelledby="profile-connections">
        <div className="section-toolbar">
          <h2 id="profile-connections">Moodle Connections</h2>
          {legacyAvailable && (
            <ConfirmAction
              label="Associate existing data"
              detail="This account will have access to Moodle connections, cached academic data, and personal AI settings saved by earlier versions on this device."
              action={window.moodlePilot.claimLocalWorkspace}
              onDone={() => {
                cache.clear()
                navigate('/connections')
                notify('success', 'Existing MoodlePilot data associated.')
              }}
            />
          )}
        </div>
        {accounts.isPending ? (
          <p>Loading connections…</p>
        ) : accounts.isError ? (
          <p>Could not load Moodle connections.</p>
        ) : accounts.data?.entries.length ? (
          <ul className="platform-connections">
            {accounts.data.entries.map((account) => (
              <li key={account.id}>
                {account.displayName} · {account.institution ?? account.server}
              </li>
            ))}
          </ul>
        ) : (
          <p>No Moodle accounts connected.</p>
        )}
      </section>
      <section className="connection-panel settings-links" aria-labelledby="privacy">
        <div className="section-toolbar">
          <h2 id="privacy">Privacy</h2>
          <ConfirmAction
            label="Request account deletion"
            detail="Send a deletion request to the MoodlePilot administrators. Local Moodle connections and data stay on this device."
            action={window.moodlePilot.requestPlatformAccountDeletion}
            onDone={() => notify('success', 'Account deletion requested.')}
          />
        </div>
      </section>
    </Page>
  )
}
