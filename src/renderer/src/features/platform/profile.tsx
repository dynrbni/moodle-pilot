import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { usePlatform } from './context'
import { Button } from '../../components/ui/button'
import { notify } from '../../notifications'

export function ConfirmAction({
  label,
  detail,
  action,
  children,
  onDone,
}: {
  label: string
  detail: string
  action: () => Promise<void>
  children?: ReactNode
  onDone?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  async function confirm() {
    setBusy(true)
    try {
      await action()
      dialog.current?.close()
      onDone?.()
    } catch {
      notify('error', 'This action could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => dialog.current?.showModal()}>
        {children ?? label}
      </Button>
      <dialog
        ref={dialog}
        className="platform-dialog"
        aria-label={label}
        onCancel={(event) => {
          if (busy) event.preventDefault()
        }}
      >
        <h2>{label}</h2>
        <p>{detail}</p>
        <div className="platform-actions">
          <Button variant="outline" disabled={busy} onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button loading={busy} disabled={busy} onClick={() => void confirm()}>
            {label}
          </Button>
        </div>
      </dialog>
    </>
  )
}

export function ProfileAvatar({ url }: { url: string | null }) {
  const [broken, setBroken] = useState<string>()
  const allowed = url?.match(
    /^https:\/\/(?:avatars\.githubusercontent\.com|lh3\.googleusercontent\.com)\//,
  )
  return url && allowed && url !== broken ? (
    <img
      src={url}
      width={40}
      height={40}
      className="platform-avatar"
      referrerPolicy="no-referrer"
      alt=""
      onError={() => setBroken(url)}
    />
  ) : (
    <img src={`${import.meta.env.BASE_URL}moodlepilot.png`} width={40} height={40} alt="" />
  )
}

export function SignOutAction() {
  return (
    <ConfirmAction
      label="Sign out"
      detail="Your Moodle connections and local data will be available the next time you sign in with this MoodlePilot account."
      action={window.moodlePilot.signOutPlatform}
    />
  )
}

export function AccountSettings() {
  const { profile } = usePlatform()
  return (
    <section className="connection-panel settings-links" aria-label="MoodlePilot Account">
      <div className="section-toolbar">
        <h2>MoodlePilot Account</h2>
        <div className="platform-actions">
          <Button asChild variant="outline">
            <Link to="/settings/profile">View profile</Link>
          </Button>
          <SignOutAction />
        </div>
      </div>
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
          <dt>Sign-in provider</dt>
          <dd>{providerName(profile.provider)}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{profile.status}</dd>
        </div>
      </dl>
    </section>
  )
}

export function providerName(provider: string | null) {
  if (provider === 'google') return 'Google'
  if (provider === 'github') return 'GitHub'
  return provider ?? 'Unavailable'
}

export function UsageDetails() {
  const {
    profile: { usage },
  } = usePlatform()
  return (
    <dl className="platform-facts">
      <div>
        <dt>Daily allowance</dt>
        <dd>{usage.unlimited ? 'Unlimited' : usage.limit}</dd>
      </div>
      <div>
        <dt>Used today</dt>
        <dd>{usage.used}</dd>
      </div>
      <div>
        <dt>Remaining</dt>
        <dd>{usage.unlimited ? 'Unlimited' : usage.remaining}</dd>
      </div>
      <div>
        <dt>Resets at</dt>
        <dd>{new Date(usage.resetAt).toLocaleString()}</dd>
      </div>
    </dl>
  )
}
