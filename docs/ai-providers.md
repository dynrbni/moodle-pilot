# 9Router integration

Open **Intelligence → AI Configuration** and enter the 9Router base URL and API key. The local default is `http://localhost:20128/v1`. Remote gateways require HTTPS. Only the desktop main process sends gateway requests or retrieves the API key from encrypted storage.

MoodlePilot loads models using 9Router's [OpenAI-compatible API](https://github.com/decolua/9router/blob/master/gitbook/content/en/integration/other-tools.md). Search the catalog, select a model and save. The gateway's exact model ID is used in each request. A model shown in the catalog is advertised by 9Router. **Test connection** refreshes the catalog and checks the selected model with a small inference request. Testing without a selection uses only the catalog. Refresh after changing provider connections or enabled models in 9Router. Models withdrawn from the catalog require a new selection. The app caches catalogs in memory for five minutes without polling.

Fast and Balanced vary the final answer instructions. Deep requires advertised reasoning support. Timeouts, concurrency, per-run question limits and an optional output token limit are configurable. Catalog requests can retry a short rate limit. Completion requests require an explicit retry.

## Moodle quiz attempts

Save an API key and model in AI Configuration to show AI Answer. Every quiz attempt is eligible: graded or ungraded, practice or exam, standard or Secure Window. AI works during active attempts, including timed quizzes. For sequential navigation, AI can process the current page. Generated answers use the existing draft and autosave flow. Submission is manual.

Moodle remains the authority on attempt access. The app requires an active attempt and the Moodle web-service functions that read and save responses. Safe Exam Browser quizzes and expired attempts are not accessible from the desktop workspace. Secure Window attempts retain their reported browser mode but run in the normal window with standard editing and clipboard access.

The selected vision-capable 9Router model can receive Moodle-hosted question images when the endpoint advertises vision in its model catalog. AI Answer supports up to three PNG, JPEG or WebP images of at most 2 MiB each per question. Images are retrieved using the current Moodle session and kept in memory for the request.
