# Architecture

The main process owns the Electron window, validated IPC handlers, and privileged operations. The sandboxed preload exposes a small typed API through Electron's context bridge. The React renderer calls that API and renders its data as text or trusted application components.

Shared contracts live in `src/shared`. The application version comes from Electron. The main process rejects IPC calls from an unexpected document or a child frame, and the window denies navigation, new windows, webviews, and permission requests. The renderer has a production content security policy and no direct network connection.

Moodle authentication, credentials, and requests live in the main process. The academic SQLite cache also lives there. The renderer receives account-scoped domain data. Educational HTML passes through URL filtering in the main process and sanitization in the renderer before display.

The React workspace uses hash routing to keep all desktop navigation inside the trusted renderer document. Local renderer preferences contain only appearance, sidebar, and motion options. The main process persists window bounds and clamps restored positions to the active display. The shell uses the native system font, a grouped sidebar, and a compact heading bar for page search and synchronization. Platform window controls remain native.

The synchronization engine reads the active Moodle account’s authorized datasets, converts rich descriptions into plain text, and commits a dated snapshot through Drizzle ORM. If a dataset fails, the previous cached result remains available with its original timestamp. On sign-out, the main process cancels work for that account before deleting its token. Account removal also clears the account snapshot.

The academic job and renderer query both use the stored account identity derived from the normalized Moodle base URL and remote user ID. SQLite uses the same identity as the snapshot primary key, so remote resource IDs may overlap between installations without a migration. Account changes cancel the previous job, and the main process verifies the selected identity again before returning a snapshot or accepting an academic action. Each successful dataset is made visible as it completes.

## Native learning activities

Course activity routes use the same React shell and account selection as synchronized lists. Validated IPC binds each activity to the active account and its Moodle course and module identifiers. Scoped access checks resolve authorized files and assessment operations. The main process streams file responses to the account's filesystem cache and exposes bounded byte reads through short-lived tickets. Ticket readers verify account selection and are closed on route disposal or account transitions.

The resource cache uses private files and versioned activity metadata in Electron's user data directory. Assignment drafts live in a separate account directory. Reading preferences store the chosen page, zoom, and chapter per account. The existing SQLite schema continues to hold synchronized academic datasets.

Quiz and assignment operations use official Web Services and reconcile writes with Moodle. The client validates advertised capabilities and refuses examination controls it cannot satisfy. PDF pages render in a worker, and additional viewers load on demand. See [native learning features and limitations](native-learning.md).
