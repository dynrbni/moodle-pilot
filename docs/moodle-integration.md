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
