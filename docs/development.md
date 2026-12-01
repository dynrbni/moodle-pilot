# Development

MoodlePilot starts with an Electron foundation, then adds the desktop shell, Moodle authentication, and academic synchronization. All builds use the committed npm lockfile.

## Implementation sequence

1. Build the desktop entry point, an isolated preload bridge, strict TypeScript, and local and hosted verification.
2. Build the workspace shell with persistent appearance and navigation preferences.
3. Connect the official Moodle Mobile service and store credentials through the operating system.
4. Synchronize authorized academic data to a per-account SQLite cache.
5. Add AI provider configuration, verified practice processing, the learning assistant, and release packaging.

Each milestone must run through the normal Electron entry point and pass its relevant checks before being pushed. Synthetic Moodle fixtures belong in tests only.

## Local Moodle integration

The fixture CLI creates a fresh, synthetic student and course in the loopback Moodle 4.5 Docker instance. It requires Moodle's development PHPUnit dependency or a PHPUnit 9 PHAR inside the container, plus the PHP Zip extension. The Moodle Mobile service must be enabled with permission to download and upload files. Use a fresh fixture for each integration run because the tests create real attempts and submissions on the local server.

```sh
fixture_file=$(mktemp)
docker cp tests/fixtures/seed-local-moodle.php moodle-testing-webserver-1:/tmp/moodlepilot-seed.php
docker exec --user www-data moodle-testing-webserver-1 php /tmp/moodlepilot-seed.php > "$fixture_file"
npm run build
MOODLEPILOT_LOCAL_FIXTURE="$fixture_file" npm run test:e2e -- native-learning
rm "$fixture_file"
```

If the container uses a PHAR, set `MOODLEPILOT_PHPUNIT_PHAR` to its in-container path with `docker exec -e`. The generated file contains disposable sign-in data. Keep it outside the repository with owner-only access. The integration spec skips without a fixture. The default E2E suite uses synthetic services and covers offline file access, a large PDF, and account isolation.
