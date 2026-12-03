# Changelog

## Unreleased

- Run Secure Window quizzes in a normal window with copy, paste, cut, text selection, drag and drop, and context menus available. Secure Window is still reported as the quiz browser mode without local restrictions.
- Save all AI answers immediately when AI processing finishes, with faster in-progress autosave so Finish/Submit is available without waiting.
- Enable AI Answer on every accessible Moodle quiz attempt, including graded quizzes and Secure Window quizzes, without an administrator policy file.
- Initialize the Electron desktop application with React, Vite, strict TypeScript, and Tailwind CSS.
- Add a sandboxed preload bridge, renderer security policy, and automated desktop startup test.
- Add CI, dependency auditing, history scanning, and developer documentation.
- Add the desktop workspace, keyboard navigation, appearance settings, and persistent window dimensions.
- Add Moodle Mobile sign-in, account switching, capability display, and encrypted local tokens.
- Add account-scoped academic synchronization and offline caching, with pages for courses, assignments, quizzes, calendar events, and grades.
- Accept optional Moodle API fields and fall back to authorized timeline and calendar functions where needed.
- Isolate synchronization tasks, account switches, and stale caches. Add per-service Moodle connection diagnostics and a sanitized clipboard report.
- Open Moodle course sections, protected learning files, Pages, and Books inside the desktop workspace.
- Add PDF.js pagination, text search, zoom, reading position, and an account-scoped file cache with offline access.
- Add read-only document previews and compatible audio and video playback.
- Add manual quiz attempts with server deadlines, answer saving, resume, and released review.
- Add assignment instructions, local drafts, authorized uploads, and explicit Moodle submission.
- Add synthetic resource and assessment tests, including restricted access, large PDF reading, and cross-account isolation.
