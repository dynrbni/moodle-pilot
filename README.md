# MoodlePilot

MoodlePilot is a cross-platform desktop client for Moodle. Browse course sections, read protected PDFs, Pages and Books, preview learning files, and complete supported quizzes and assignments in the desktop workspace. Calendar, grades, and completion update from the signed-in Moodle account's authorized services. Account-scoped caches make previously saved academic data and eligible learning files available offline.

![MoodlePilot overview with synthetic test data](docs/screenshots/overview.png)

## Technology

Electron, React, TypeScript, Electron Vite, Tailwind CSS, TanStack Query, SQLite, Drizzle ORM, Vitest, and Playwright. The desktop UI uses web services available to the signed-in Moodle account. AI integration is planned.

## Learning in MoodlePilot

Open an activity from **Courses**, **Quizzes**, or **Assignments**. Availability and permissions come from Moodle. Supported quizzes accept manual answers, and supported assignments accept online text or authorized files. The [native learning guide](docs/native-learning.md) describes supported formats, offline reading, and compatibility.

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
