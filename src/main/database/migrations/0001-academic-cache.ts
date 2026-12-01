export const migration =
  'CREATE TABLE academic_cache (account_id TEXT PRIMARY KEY NOT NULL, status TEXT NOT NULL CHECK (json_valid(status)))'
