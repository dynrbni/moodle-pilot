# Native learning workspace

The existing client uses Electron with a sandboxed preload, a React hash router, an account-scoped SQLite academic snapshot, and Moodle Mobile Web Services. Course, assignment, and quiz lists already synchronize independently. Course details, assessments, and file access previously depended on opening Moodle in the system browser. The shell and its existing stylesheet and components are the visual reference for this work.

## Implementation sequence

1. Extend the course workspace and validated IPC for module resolution, authorized resource retrieval, and account-scoped disk caching. Test access denial, account switching and offline behavior at this boundary.
2. Add a lazy PDF.js viewer with a worker, page navigation, zoom, search, persistent reading state, and access to cached files. Verify against synthetic PDFs served by Moodle and capture application screenshots in both themes.
3. Render Moodle pages and books, images, text, Office previews, and supported media as native activities. Sanitize educational HTML and keep credentials in the main process.
4. Add manual quiz attempts using the advertised mobile functions, Moodle-provided answer controls, access checks, explicit submission, and released review. Use synthetic assessments for all writes in tests.
5. Add assignment instructions, attachments, local drafts, and the authorized text and file submission workflows. Reuse the academic cache for released grades and synchronization.
6. Run the existing and new tests, compare visual references, verify packaging where available, document compatibility, and push validated milestones.

Moodle remains authoritative for permissions, state transitions, and deadlines. Files and drafts belong to one account. Service capabilities and activity restrictions determine which actions are available.
