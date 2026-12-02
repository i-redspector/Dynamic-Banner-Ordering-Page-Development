CREATE TABLE demo_admin_auth (
  grant_hash TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  session_hash TEXT UNIQUE
);
--> statement-breakpoint
CREATE INDEX demo_admin_auth_expiry ON demo_admin_auth (expires_at);
