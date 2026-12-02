# AI Configuration

Open **Intelligence → AI Configuration**. Enter the 9Router base URL (default `http://localhost:20128/v1`), API key, and model ID. Use **Refresh models** to populate the searchable list or type a model ID, then **Test connection** and **Save configuration**. Remote provider URLs require HTTPS. MoodlePilot stores the key in Electron's encrypted local storage and clears the input after saving.

Fast and Balanced vary the instructions for the final answer. Deep requires a model that advertises reasoning support in the catalog. The app requests structured answers and does not display hidden reasoning. Timeouts, concurrency, per-run question limits, and optional output limits are configurable. Catalog requests can retry a short rate limit. Completion requests require an explicit retry.

## Approve a lab quiz

On the local Moodle sandbox at `http://localhost:8000` or `http://127.0.0.1:8000`, a teacher can designate a dedicated sandbox exercise by naming it with the prefix `MoodlePilot AI Practice: `. Set maximum grade to zero, use free navigation, and leave browser security, passwords, dates, time limits, and additional attempt restrictions off. In AI Configuration, enable authorized practice automation. The local fixture generator creates an activity named **MoodlePilot AI Practice: Fixture**.

The main process verifies the quiz settings, active Moodle account, and ownership of the current non-preview attempt. AI sends the prompt and answer choices to the selected provider. Images, attachments, account metadata, and Moodle credentials are excluded. The engine can suggest selections and text for multiple choice, true/false, short answer, essay, numerical, matching, and select missing words when Moodle exposes compatible text controls.

Use **AI Answer** beside the question controls or **AI Answer All** below **Finish attempt**. Batch progress counts generated, skipped, failed, and cancelled questions. New answers use MoodlePilot's existing autosave. Questions you already answered are skipped. Submission remains a separate manual action.
