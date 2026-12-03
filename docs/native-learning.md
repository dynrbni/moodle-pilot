# Native learning workspace

MoodlePilot uses the existing Electron shell, React hash routes, sandboxed preload, and account-scoped SQLite academic snapshots. Open a course section to access its activities. The Quizzes and Assignments lists also link to the corresponding native workspaces. The API connection and the authenticated account determine which activities and actions are available.

## Reading and resources

| Content                    | In-app support                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Moodle Resource and Folder | Open authorized files in Moodle's order, inspect file details, and download to a chosen path                                             |
| Moodle Page and Book       | Read course HTML with protected inline media, tables, math, and same-course activity links. Book tracks the most recently opened chapter |
| PDF                        | Worker-rendered pages, page jump, zoom, fit width or page, searchable text with matches, focus mode, and restored reading position       |
| Images, audio, and video   | Image zoom and focus mode, plus Chromium controls and playback speed for supported audio and video codecs                                |
| Plain text and Markdown    | Read text and sanitized Markdown                                                                                                         |
| DOCX                       | Read a converted preview with headings, lists, tables, and supported embedded images                                                     |
| XLSX                       | Select visible worksheets and browse rows and columns in a read-only grid. Formula cells display values saved by the workbook            |
| PPTX                       | Navigate a slide outline containing available text and supported raster images                                                           |

Supported file previews run in the existing renderer and load on demand. PDF.js draws one page at a time. It reads byte ranges over validated IPC from the completed local transfer. Large transfers stream to the main process filesystem, with cancellation and progress. Non-PDF media and Office viewers use bounded local previews. Unsupported formats remain available for explicit download when Moodle grants file access.

Learning files have a separate cache from the SQLite academic snapshot. The default per-account file limit is 512 MiB. **Learning file cache** in a resource lets you set it from 0 to 4,096 MiB and clear files. **Clear academic cache** also clears learning files. The cache uses file modification metadata for versioning, a seven-day offline window, and least-recently-used eviction. Online access revalidates the activity and file with Moodle. Offline access requires a locally connected account and a previously cached, versioned resource. Signing out removes cached learning files. Removing an account also deletes its learning metadata and assignment drafts.

## Quizzes

Native manual participation requires the account's official quiz access, attempt, autosave, navigation, and submission Web Services. Moodle provides attempt limits, rules, question order, response controls, time limits, and available reviews. The workspace supports single and multiple choice, true/false, short answer, numerical fields with Moodle's units, matching, select missing words, essays, and descriptive content. Compatible essays expose text or HTML formatting and authorized attachment fields. Moodle settings can expose math and protected question images.

The application transmits responses entered or explicitly attached by the learner. The quiz tracks unsaved changes, serializes writes, and checks Moodle's response revision before retrying a conflict. Confirmed saves can be resumed from Moodle after restart. Submission requires confirmation and refreshes the authoritative attempt state. Free navigation exposes page controls. Sequential navigation advances through Moodle's view-attempt function. The deadline comes from the attempt access API and is evaluated against the server's response time.

Quiz passwords are sent to Moodle during the required preflight. Regular quizzes allow text selection and native editing shortcuts. Moodle's fullscreen pop-up rule (`securewindow`) uses a fullscreen native quiz workspace with clipboard restrictions. Exiting fullscreen hides the questions until the learner returns and leaves Moodle's timer running. Quizzes that require Safe Exam Browser direct the learner to Moodle for the exam instructions. Attempt review shows only the feedback and marks Moodle releases. Pending quiz edits are held in memory so the learner can return after navigating away. See [Authorized Moodle practice](ai-providers.md#authorized-moodle-practice) to configure AI Answer.

## Assignments

The workspace displays authorized instructions, attachments, submission status, and released feedback. Online text drafts stay on the device and can be reopened offline. Moodle submissions require a connected session. Supported file uploads use Moodle's draft area and respect advertised count, size, and type constraints. Files are staged before the submission is saved. The app offers separate save and submit steps when Moodle uses draft submissions. It displays Moodle's submission statement and requires acceptance where applicable.

Timed and group assignments require additional workflows. Custom submission plugins and media embedded within an essay response format depend on the installation's capabilities. An assignment's teacher, submission, and feedback attachments use Moodle's individual file authorization rules.

## Compatibility

The local integration target is Moodle 4.5 LTS. **Connections → Diagnostics → Required API capabilities** lists the functions advertised for an account. Resource pages use the course contents export and, when available, the Page API. Book chapters use Moodle's exported structure and protected chapter files. Moodle's service must allow file downloads or uploads as applicable. Each workspace evaluates its own permissions, errors, and network state.

The PDF viewer supports text search where the PDF contains text. Image-only PDFs require a text layer for search. Office previews are bounded and may omit original layout or advanced formatting. Playback depends on the codecs available in Electron. Third-party activities and videos that require their own website or DRM remain unsupported as native workspaces.

See [Moodle file handling](https://moodledev.io/docs/4.5/apis/subsystems/external/files), [PDF.js](https://github.com/mozilla/pdf.js), and [local test setup](development.md#local-moodle-integration).
