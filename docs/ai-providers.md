# 9Router integration

Open **Intelligence → AI Configuration** and enter the 9Router base URL and API key. The local default is `http://localhost:20128/v1`. Remote gateways require HTTPS. Only the desktop main process sends gateway requests or retrieves the API key from encrypted storage.

MoodlePilot loads models using 9Router's [OpenAI-compatible API](https://github.com/decolua/9router/blob/master/gitbook/content/en/integration/other-tools.md). Search the catalog, select a model and save. The gateway's exact model ID is used in each request. A model shown in the catalog is advertised by 9Router. **Test connection** refreshes the catalog and checks the selected model with a small inference request. Testing without a selection uses only the catalog. Refresh after changing provider connections or enabled models in 9Router. Models withdrawn from the catalog require a new selection. The app caches catalogs in memory for five minutes without polling.

Fast and Balanced vary the final answer instructions. Deep requires advertised reasoning support. Timeouts, concurrency, per-run question limits and an optional output token limit are configurable. Catalog requests can retry a short rate limit. Completion requests require an explicit retry.

## Authorized Moodle practice

Save an API key and model in AI Configuration to show AI Answer. Only unrestricted, untimed, ungraded quizzes with a current Moodle-approved attempt qualify. Generated answers use the existing draft and autosave flow. Submission is manual.

On a loopback test Moodle instance, the teacher can mark a fixture by prefixing the activity name with `MoodlePilot AI Practice: `. The Moodle connection can use any loopback port or installation path.

For remote Moodle, the site administrator serves a JSON policy at `/.well-known/moodlepilot-ai-practice.json` on the same HTTPS origin, with content type `application/json`. The site administrator must control this path outside user-uploaded or educator-editable content. Include only dedicated practice activities whose enrolled participants are authorized for AI automation and whose material may be sent to the configured gateway.

```json
{
  "version": 1,
  "moodle": "https://moodle.example.edu/campus",
  "activities": [{ "courseId": 12, "moduleId": 34, "quizId": 56, "allowAiAutomation": true }]
}
```

Set `moodle` to the exact Moodle base URL without a trailing slash. MoodlePilot sends no account credentials to the policy URL, rejects redirects, and checks the policy again during automation and AI autosave. Remove an entry to revoke permission. Moodle's own activity access, current attempt ownership, and security checks still apply.
