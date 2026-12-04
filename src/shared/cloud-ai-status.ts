export function cloudStatus(status?: string) {
  switch (status) {
    case 'AVAILABLE':
      return 'MoodlePilot AI connected'
    case 'QUOTA_REACHED':
      return 'Daily quota reached'
    case 'CAPACITY':
      return 'MoodlePilot AI has reached its free service capacity. Try again after capacity resets.'
    case 'FREE_TIER_EXHAUSTED':
      return 'The free AI allocation resets at 00:00 UTC (07:00 WIB).'
    case 'RATE_LIMITED':
      return 'MoodlePilot AI received too many requests. Try again shortly.'
    case 'PROVIDER_OUTAGE':
      return 'The MoodlePilot AI provider is temporarily unavailable.'
    case 'INVALID_PROVIDER_RESPONSE':
      return 'MoodlePilot AI did not return a usable answer for this question.'
    case 'PROVIDER_TIMEOUT':
      return 'The MoodlePilot AI provider did not respond in time.'
    case 'LICENSE_REQUIRED':
      return 'The MoodlePilot AI provider still requires license activation.'
    case 'INVALID_IMAGE':
      return 'The approved image does not meet the AI provider’s input requirements.'
    case 'MODEL_UNAVAILABLE':
      return 'The configured MoodlePilot AI model is unavailable.'
    case 'MAINTENANCE':
      return 'MoodlePilot is undergoing maintenance.'
    case 'AI_DISABLED':
      return 'MoodlePilot AI is disabled on the server.'
    case 'LEARNING_CONTEXT_DENIED':
      return 'These questions are no longer available for managed practice.'
    case 'IN_PROGRESS':
      return 'This request is still processing. Try checking again shortly.'
    case 'REQUEST_CLOSED':
      return 'The previous request ended. Select the questions to start another request.'
    case 'CANCELLED':
      return 'Practice request cancelled.'
    default:
      return 'Managed AI is temporarily unavailable.'
  }
}
