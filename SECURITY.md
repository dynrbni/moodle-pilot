# Security

Use GitHub's private vulnerability reporting on the repository if it is available. Otherwise, request a private reporting channel from the repository owner without posting technical details or account data in an issue.

Include the affected version and a description of the impact. Redact credentials and private Moodle data from any attachments.

## Learning content and submissions

The Electron renderer stays sandboxed and cannot contact Moodle directly. A validated preload bridge exposes application-specific operations. The main process authenticates to the configured site, uses standard TLS verification, refuses redirected file requests, and keeps Moodle credentials out of renderer URLs. Files are scoped to the account and the Moodle activity, accessed through opaque tickets, and written to private cache paths. Educational HTML and document conversion output are sanitized before display.

Learning files and assignment drafts may contain private academic material. The operating system user profile controls local access. On shared devices, sign out or remove the account. Account removal clears its local academic data, learning files, and drafts. Store test credentials and generated content outside the repository.
