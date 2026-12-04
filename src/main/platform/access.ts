import { app, net, shell } from 'electron'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { lt, valid } from 'semver'
import { z } from 'zod'
import { platformProfile, platformStatus } from '../../shared/platform'
import { cloudAnswer } from '../../shared/platform'
import type { AccessSnapshot, LoginProvider, PlatformStatus } from '../../shared/platform'
import { oauthRedirect, platformPublishableKey, platformUrl } from './config'
import { parseOAuthCallback } from './oauth'
import { SecureAuthStorage } from './secure-storage'
import { WorkspaceStorage } from './workspace-storage'

const leaseMs = 38_000
const oauthLifetime = 10 * 60_000
const heartbeatMs = 30_000
const storageKey = 'moodlepilot-platform-auth-token'
const oauthStarted = 'moodlepilot-oauth-started'
const releaseDestination =
  /^https:\/\/github\.com\/dynrbni\/moodle-pilot\/releases(?:\/tag\/[0-9A-Za-z._+-]+)?$/

export class PlatformAccess {
  private readonly storage: SecureAuthStorage
  private readonly workspace: WorkspaceStorage
  private readonly anonymous: SupabaseClient
  readonly client: SupabaseClient
  private readonly version = app.getVersion()
  private snapshot: AccessSnapshot = { state: 'INITIALIZING' }
  private settings?: PlatformStatus
  private leaseUntil = 0
  private flight?: Promise<void>
  private timer?: ReturnType<typeof setTimeout>
  private leaseTimer?: ReturnType<typeof setTimeout>
  private channel?: RealtimeChannel
  private channelAccount?: string
  private failures = 0
  private lifecycle = 0
  private authBusy = false
  private signedIn = false
  private authMessage?: string
  private closed = false

  constructor(
    root: string,
    private readonly onChange: (snapshot: AccessSnapshot) => void,
  ) {
    this.storage = new SecureAuthStorage(join(root, 'moodlepilot-auth.json'))
    this.signedIn = this.storage.locked || this.storage.getItem(storageKey) !== null
    this.workspace = new WorkspaceStorage(root)
    const timedFetch: typeof fetch = (input, init) => {
      const timeout = AbortSignal.timeout(6_000)
      return fetch(input, {
        ...init,
        signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
      })
    }
    const auth = {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    } as const
    this.anonymous = createClient(platformUrl, platformPublishableKey, {
      auth,
      global: { fetch: timedFetch },
    })
    this.client = createClient(platformUrl, platformPublishableKey, {
      global: { fetch: timedFetch },
      auth: { ...auth, persistSession: true, flowType: 'pkce', storageKey, storage: this.storage },
    })
  }

  read() {
    return this.snapshot
  }

  ready() {
    return this.snapshot.state === 'READY' && this.leaseUntil > Date.now() && net.isOnline()
  }

  directory(account: string) {
    return this.workspace.directory(account)
  }

  private set(snapshot: AccessSnapshot) {
    if (this.closed) return
    const next = snapshot.state === 'READY' ? snapshot : { ...snapshot, signedIn: this.signedIn }
    const changed = JSON.stringify(this.snapshot) !== JSON.stringify(next)
    this.snapshot = next
    if (changed) this.onChange(next)
  }

  private schedule(delay: number) {
    clearTimeout(this.timer)
    if (!this.closed) this.timer = setTimeout(() => void this.refresh(), delay)
  }

  connection() {
    if (!net.isOnline()) {
      this.lifecycle++
      this.leaseUntil = 0
      this.set({ state: 'OFFLINE' })
      this.schedule(1000)
      return Promise.resolve()
    }
    return this.refresh()
  }

  refresh() {
    if (this.closed) return Promise.resolve()
    if (this.flight) return this.flight
    clearTimeout(this.timer)
    const lifecycle = this.lifecycle
    this.flight = this.check(lifecycle)
      .catch(() => {
        if (this.lifecycle !== lifecycle) return
        this.failures++
        this.leaseUntil = 0
        this.set(net.isOnline() ? { state: 'BACKEND_UNAVAILABLE' } : { state: 'OFFLINE' })
      })
      .finally(() => {
        this.flight = undefined
        this.schedule(
          this.lifecycle !== lifecycle
            ? 50
            : this.failures
              ? Math.min(30_000, 1000 * 2 ** Math.min(this.failures, 5))
              : heartbeatMs,
        )
      })
    return this.flight
  }

  private async check(lifecycle: number) {
    if (!net.isOnline()) {
      this.failures = 1
      this.leaseUntil = 0
      this.set({ state: 'OFFLINE' })
      return
    }
    if (this.snapshot.state === 'INITIALIZING') this.set({ state: 'CHECKING_CONNECTION' })
    const { data: remote, error: statusError } = await this.anonymous.rpc('mp_desktop_status')
    if (this.lifecycle !== lifecycle) return
    if (statusError) throw statusError
    const settings = platformStatus.parse(remote)
    this.settings = settings
    this.failures = 0
    if (this.storage.locked) {
      this.signedIn = true
      this.set({
        state: 'BACKEND_UNAVAILABLE',
        message:
          'Saved credentials could not be unlocked. Sign out to clear them and sign in again.',
      })
      return
    }
    this.signedIn ||= this.storage.getItem(storageKey) !== null
    this.subscribe(this.channelAccount)
    if (settings.maintenance.active) {
      this.set({ state: 'MAINTENANCE', maintenance: settings.maintenance })
      return
    }
    if (!settings.enabled) {
      this.set({
        state: 'BACKEND_UNAVAILABLE',
        message: 'MoodlePilot access is temporarily disabled.',
      })
      return
    }
    const required = settings.version.forceLatest
      ? settings.version.latest
      : settings.version.minimum
    if (!valid(required) || !valid(this.version)) throw new Error('Invalid platform version.')
    if (lt(this.version, required)) {
      this.set({ state: 'UPDATE_REQUIRED', installed: this.version, required })
      return
    }
    if (this.authBusy) return
    const {
      data: { session },
      error: sessionError,
    } = await this.client.auth.getSession()
    if (this.lifecycle !== lifecycle) return
    if (sessionError && (!sessionError.status || sessionError.status >= 500)) throw sessionError
    if (!session) {
      this.signedIn = false
      this.subscribe()
      const started = Number(this.storage.getItem(oauthStarted))
      if (started && Date.now() - started < oauthLifetime) {
        this.set({ state: 'AUTHENTICATING' })
      } else {
        this.clearOAuth()
        this.set({ state: 'UNAUTHENTICATED', message: this.authMessage })
      }
      return
    }

    this.signedIn = true
    const { data, error } = await this.client.rpc('mp_desktop_account', {
      app_version: this.version,
    })
    if (this.lifecycle !== lifecycle) return
    if (error && error.code !== 'PGRST301' && error.code !== 'PGRST303') throw error
    if (!data) {
      await this.signOut('Your MoodlePilot session expired. Sign in again.', false)
      return
    }
    const profile = platformProfile.parse(data)
    if (profile.id !== session.user.id) throw new Error('Session account mismatch.')
    this.subscribe(profile.id)
    if (profile.status !== 'active') {
      this.set({ state: profile.status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_SUSPENDED' })
      return
    }
    this.leaseUntil = Date.now() + leaseMs
    clearTimeout(this.leaseTimer)
    this.leaseTimer = setTimeout(() => {
      if (this.snapshot.state === 'READY') {
        this.set({ state: net.isOnline() ? 'BACKEND_UNAVAILABLE' : 'OFFLINE' })
      }
    }, leaseMs)
    this.set({
      state: 'READY',
      profile,
      personalAi: settings.personalAi,
      cloudAi: settings.cloudAi,
      legacyAvailable: this.workspace.hasLegacy(profile.id),
    })
  }

  private subscribe(account?: string) {
    if (this.channel && this.channelAccount === account) return
    if (this.channel) void this.client.removeChannel(this.channel)
    this.channelAccount = account
    const channel = this.client
      .channel(account ? `platform-account-${account}` : 'platform-public')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'mp_global_revision' },
        () => void this.refreshAfterCurrent(),
      )
    if (account) {
      channel.on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'mp_account_revision',
          filter: `user_id=eq.${account}`,
        },
        () => void this.refreshAfterCurrent(),
      )
    }
    this.channel = channel.subscribe((status) => {
      if (status === 'SUBSCRIBED' && this.channel === channel && !this.flight) void this.refresh()
    })
  }

  async startOAuth(provider: LoginProvider) {
    if (this.snapshot.state !== 'UNAUTHENTICATED' && this.snapshot.state !== 'REGISTRATION_CLOSED')
      return
    if (!this.settings || !net.isOnline() || this.authBusy) return
    this.authBusy = true
    const lifecycle = ++this.lifecycle
    this.authMessage = undefined
    this.set({ state: 'AUTHENTICATING' })
    try {
      this.storage.requireEncryption()
      this.storage.setItem(oauthStarted, String(Date.now()))
      const { data, error } = await this.client.auth.signInWithOAuth({
        provider,
        options: { redirectTo: oauthRedirect, skipBrowserRedirect: true },
      })
      if (this.lifecycle !== lifecycle) return
      if (error || new URL(data.url).origin !== platformUrl)
        throw new Error('Unable to open sign-in.')
      await shell.openExternal(data.url)
    } catch {
      this.clearOAuth()
      this.authMessage =
        'Sign-in could not start. Check your connection and secure credential storage.'
      this.set({ state: 'UNAUTHENTICATED', message: this.authMessage })
    } finally {
      this.authBusy = false
      this.schedule(1000)
    }
  }

  async callback(raw: string) {
    if (this.authBusy || this.snapshot.state === 'READY') return
    const callback = parseOAuthCallback(raw)
    const started = Number(this.storage.getItem(oauthStarted))
    if (!callback || !started || Date.now() - started >= oauthLifetime) return
    if ('cancelled' in callback) {
      this.clearOAuth()
      this.authMessage = 'Sign-in was cancelled or declined. Existing accounts can try again.'
      await this.refreshAfterCurrent()
      if (!this.settings?.registrationOpen && this.snapshot.state === 'UNAUTHENTICATED') {
        this.set({ state: 'REGISTRATION_CLOSED', message: this.authMessage })
      }
      return
    }
    this.authBusy = true
    this.lifecycle++
    this.storage.removeItem(oauthStarted)
    this.set({ state: 'AUTHENTICATING' })
    try {
      const { error } = await this.client.auth.exchangeCodeForSession(callback.code)
      if (error)
        this.authMessage = 'Sign-in could not be completed. Return to your browser and start again.'
    } catch {
      this.authMessage = 'Sign-in could not be completed. Start a new sign-in.'
    } finally {
      this.clearOAuth()
      this.authBusy = false
      await this.refreshAfterCurrent()
    }
  }

  cancelOAuth() {
    if (this.snapshot.state !== 'AUTHENTICATING' || this.authBusy) return
    this.clearOAuth()
    this.set({ state: 'UNAUTHENTICATED' })
    this.schedule(50)
  }

  private clearOAuth() {
    this.storage.removeItem(oauthStarted)
    this.storage.removeItem(storageKey + '-code-verifier')
  }

  private async refreshAfterCurrent() {
    await this.flight
    await this.refresh()
  }

  async signOut(message?: string, recheck = true) {
    if (this.authBusy) return
    this.authBusy = true
    this.lifecycle++
    this.leaseUntil = 0
    this.signedIn = false
    this.authMessage = message
    this.set({ state: 'CHECKING_CONNECTION' })
    this.subscribe()
    try {
      await this.client.auth.signOut({ scope: 'local' })
    } finally {
      this.storage.clear()
      this.authBusy = false
    }
    if (recheck) await this.refreshAfterCurrent()
  }

  claim() {
    if (!this.ready() || this.snapshot.state !== 'READY')
      throw new Error('MoodlePilot access required.')
    this.workspace.claim(this.snapshot.profile.id)
    this.set({ ...this.snapshot, legacyAvailable: false })
  }

  async openUpdate() {
    const destination = this.settings?.version.downloadUrl
    if (destination && releaseDestination.test(destination)) await shell.openExternal(destination)
  }

  async dismiss(id: string) {
    if (!this.ready()) return
    const { error } = await this.client.rpc('mp_dismiss_announcement', {
      announcement: id,
      app_version: this.version,
    })
    if (error) throw new Error('Could not dismiss the announcement.')
    await this.refreshAfterCurrent()
  }

  async requestDeletion() {
    if (!this.ready()) return
    const { error } = await this.client.rpc('mp_request_account_deletion')
    if (error) throw new Error('Could not request account deletion.')
  }

  async catalog() {
    const { data, error } = await this.client.rpc('mp_ai_catalog', { app_version: this.version })
    if (error) throw new Error('MoodlePilot AI is temporarily unavailable.')
    return data
  }

  async runAi(body: Record<string, unknown>, signal: AbortSignal) {
    return this.invokeAi({ ...body, version: this.version }, signal)
  }

  async checkAiConnection() {
    return this.invokeAi({ action: 'status' }, AbortSignal.timeout(6000))
  }

  private async invokeAi(body: Record<string, unknown>, signal: AbortSignal) {
    const {
      data: { session },
    } = await this.client.auth.getSession()
    if (!session || !this.ready()) throw new Error('MoodlePilot access required.')
    const response = await fetch(platformUrl + '/functions/v1/managed-ai', {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        apikey: platformPublishableKey,
        authorization: `Bearer ${session.access_token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    return z
      .object({
        status: z.string(),
        answers: z.array(cloudAnswer).optional(),
      })
      .parse(await response.json())
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    clearTimeout(this.leaseTimer)
    if (this.channel) void this.client.removeChannel(this.channel)
  }
}
