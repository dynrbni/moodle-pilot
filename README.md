# MoodlePilot

MoodlePilot is a cross-platform desktop client for Moodle. The current build provides a desktop workspace and account management through the Moodle Mobile Web Service. Academic synchronization and the learning assistant are upcoming milestones.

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
