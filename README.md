# MoodlePilot

MoodlePilot is a cross-platform desktop client for Moodle. The current build connects Moodle accounts through the Moodle Mobile Web Service and synchronizes course resources, assignments, quiz attempts, calendar events, and reported grades. It keeps an account-scoped SQLite cache for offline access.

![MoodlePilot overview with synthetic test data](docs/screenshots/overview.png)

## Technology

Electron, React, TypeScript, Electron Vite, Tailwind CSS, Motion, TanStack Query, SQLite, Drizzle ORM, Vitest, and Playwright. The desktop UI uses web services available to the signed-in Moodle account. AI integration is planned.

## Development

Install Node.js 24 LTS and npm. From the repository root:

```sh
npm ci
npm run dev
```

Run the verification suite:

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

On headless Linux, run the last command under `xvfb-run -a`. Use `npm run package:dir` to create an unpacked development build.

The target integration is Moodle 4.5 LTS with REST web services and the Moodle Mobile service enabled. For local development, use the existing Moodle installation at `http://localhost:8000`. Open **Connections → Add Moodle account** to sign in. Enable **Allow HTTP for local Moodle development** for the loopback test server. See the [integration guide](docs/moodle-integration.md) for live verification.

MoodlePilot is an independent project and is not affiliated with Moodle Pty Ltd. Source code is available for review. The proposed MIT license is pending owner approval.
