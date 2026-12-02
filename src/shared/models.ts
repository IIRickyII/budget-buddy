/**
 * Model routing: Sonnet runs the chat and can consult Opus as its advisor;
 * Opus drafts monthly plans; Haiku does quick jobs (categorising imports, web research).
 */
export const MODELS = {
  chat: "claude-sonnet-5-5",
  advisor: "claude-opus-5-5",
  planner: "claude-opus-5-5",
  quick: "claude-haiku-5-5",
} as const;
