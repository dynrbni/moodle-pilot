# Moodle integration

The target development server is the existing MoodleLab installation at `http://localhost:8000`. Moodle administrators can inspect exposed functions under **Site administration → Server → Web services → API Documentation**.

The desktop client uses the Mobile service token endpoint and official REST API. Remote Moodle URLs require HTTPS. Plain HTTP is reserved for loopback development. Installations that use browser-based SSO may need a distinct supported sign-in flow.

[Official Moodle External Services documentation](https://moodledev.io/docs/4.5/apis/subsystems/external)

## Verify with MoodleLab

Use a dedicated test account with the Student role. From a shell that already has `MOODLE_TEST_USERNAME` and `MOODLE_TEST_PASSWORD` set, run `npm test`. The optional live test uses `MOODLE_TEST_URL` or defaults to `http://localhost:8000`. The test is skipped when credentials are absent.

MoodlePilot sends usernames and passwords by POST to `/login/token.php` and discards passwords once sent. It queries `core_webservice_get_site_info` to learn the account profile and available API functions. Requests stop on redirects to avoid forwarding credentials. Signing out removes the local token. Site administrators can revoke the token on Moodle itself.

The app encrypts saved tokens with Electron safeStorage. If the platform offers no secure credential storage, newly created tokens stay in memory until the application exits.

## Academic synchronization

MoodlePilot queries course enrollment and contents, assignment details and submission status, quiz metadata and attempts, calendar action events, and the user grade report where the corresponding capabilities are advertised. Calendar synchronization covers the previous month through the next two calendar months. The application exposes unsupported dataset capabilities and marks cached data shown during connectivity failures.

Periodic sync defaults to five minutes. Settings can configure scheduled sync, request timeout, retry count, and desktop deadline reminders. Grades are rendered from signed-in Moodle responses and hidden grades are filtered before caching. Course and activity links open the official Moodle URL in the default browser.

## Troubleshoot a connection

Open **Settings → Moodle Connections → Diagnostics**. The report shows the Moodle release, functions advertised for the selected account, and the latest state for each service. **Test connection** verifies the saved token and probes the academic services. **Test authentication** checks the token and site profile alone. A successful sign-in can coexist with unsupported, restricted, or partially available academic data.

Use **Retry synchronization** for the active account. Individual service tests read data without replacing the academic cache. Returned counts refer to normalized records, persisted counts refer to the SQLite snapshot, and displayed counts refer to records available to the workspace before filters. Request timings cover the service probe or synchronization task, including any pages or per-course requests. **Copy sanitized diagnostic report** copies the endpoint, version, statuses, counts, and timing. The report excludes raw Moodle responses, identities, academic content, and credentials. Nothing is uploaded automatically.

Moodle can return a null `lastaccess` for an enrolled course the user has never opened. Missing or null activity metadata does not prevent the course from being listed. When the enrollment function is unavailable, the client can use the authorized timeline function and follows Moodle’s cursor through empty filtered pages. Explicit permission errors remain visible. Course contents, assignments, quizzes, calendar, and grades publish results independently when their authorized endpoints succeed. A failed refresh preserves previously synchronized data for that account and marks it as cached.

The calendar reads the action-events endpoint first and can use the authorized general calendar API for compatibility errors. Assignment warnings about course or module context are reported as partial access. MoodlePilot displays the assignments that Moodle returned and leaves restricted ones unavailable.

## Native learning

For documents, quiz participation, and assignment submission, check the advertised functions in **Connections → Diagnostics** and verify the actual activity with a synthetic learner. File access also depends on the Moodle Mobile service's separate download and upload settings. See the [native learning guide](native-learning.md) and [local integration tests](development.md#local-moodle-integration).
