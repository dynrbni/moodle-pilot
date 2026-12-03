export function cloudStatus(status?: string) {
  switch (status) {
    case 'AVAILABLE':
      return 'MoodlePilot AI connected'
    case 'QUOTA_REACHED':
      return 'Daily quota reached'
    case 'CAPACITY':
      return 'MoodlePilot AI has reached its free service capacity. Try again after capacity resets.'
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
