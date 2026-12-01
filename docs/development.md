# Development

MoodlePilot starts with an Electron foundation, then adds the desktop shell, Moodle authentication, and academic synchronization. All builds use the committed npm lockfile.

## Implementation sequence

1. Build the desktop entry point, an isolated preload bridge, strict TypeScript, and local and hosted verification.
2. Build the workspace shell with persistent appearance and navigation preferences.
3. Connect the official Moodle Mobile service and store credentials through the operating system.
4. Synchronize authorized academic data to a per-account SQLite cache.
5. Add AI provider configuration, verified practice processing, the learning assistant, and release packaging.

Each milestone must run through the normal Electron entry point and pass its relevant checks before being pushed. Synthetic Moodle fixtures belong in tests only.
