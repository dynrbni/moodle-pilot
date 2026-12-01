# MoodlePilot

MoodlePilot is a cross-platform desktop client for Moodle. The project currently provides the Electron foundation on which Moodle connectivity, academic synchronization, and the learning assistant will be built.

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

The target integration is Moodle 4.5 LTS with REST web services and the Moodle Mobile service enabled. For local development, use the existing Moodle installation at `http://localhost:8000`. Keep credentials in the shell or supply them through the app once onboarding is available.

MoodlePilot is an independent project and is not affiliated with Moodle Pty Ltd. Source code is available for review. The proposed MIT license is pending owner approval.
