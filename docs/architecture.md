# Architecture

The main process owns the Electron window, validated IPC handlers, and privileged operations. The sandboxed preload exposes a small typed API through Electron's context bridge. The React renderer calls that API and renders its data as text or trusted application components.

Shared contracts live in `src/shared`. The application version comes from Electron. The main process rejects IPC calls from an unexpected document or a child frame, and the window denies navigation, new windows, webviews, and permission requests. The renderer has a production content security policy and no direct network connection.

Moodle authentication, credentials, and requests live in the main process. The academic SQLite cache also lives there. The renderer will receive domain data rather than raw credentials or Moodle HTML. Cache records will be scoped to an authenticated account.

The React workspace uses hash routing to keep all desktop navigation inside the trusted renderer document. Local renderer preferences contain only appearance, sidebar, and motion options. The main process persists window bounds and clamps restored positions to the active display. The shell uses the native system font for platform continuity and a muted blue to identify the selected route and primary actions. The sidebar separates navigation from the work area, and brief entrance transitions help locate each new page heading.

The synchronization engine reads the active Moodle account’s authorized datasets, converts rich descriptions into plain text, and commits a dated snapshot through Drizzle ORM. If a dataset fails, the previous cached result remains available with its original timestamp. On sign-out, the main process cancels work for that account before deleting its token. Account removal also clears the account snapshot.

The academic job and renderer query both use the stored account identity derived from the normalized Moodle base URL and remote user ID. SQLite uses the same identity as the snapshot primary key, so remote resource IDs may overlap between installations without a migration. Account changes cancel the previous job, and the main process verifies the selected identity again before returning a snapshot or accepting an academic action. Each successful dataset is made visible as it completes.
