-- ============================================================================
-- Migration: Enable Cross-Branch Stock Requisition & Messaging on store_requests
-- Run this script once in Supabase SQL Editor after deploying the frontend code.
-- Backward-compatible: existing same-branch store requests stay intact.
-- ============================================================================

-- 1. Add cross-branch columns safely (idempotent)
ALTER TABLE store_requests
  ADD COLUMN IF NOT EXISTS request_type TEXT NOT NULL DEFAULT 'same_branch',
  ADD COLUMN IF NOT EXISTS target_branch_id TEXT,
  ADD COLUMN IF NOT EXISTS request_note TEXT,
  ADD COLUMN IF NOT EXISTS reply_note TEXT;

-- 2. Backfill any legacy NULL rows as same_branch
UPDATE store_requests
SET request_type = 'same_branch'
WHERE request_type IS NULL;

-- 3. Performance indexes for cross-branch warehouse inbox & branch requester view
CREATE INDEX IF NOT EXISTS idx_store_requests_target_branch_status
  ON store_requests (target_branch_id, request_type, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_store_requests_branch_type_status
  ON store_requests (branch_id, request_type, status, created_at DESC);

-- 4. Ensure realtime publication includes store_requests (no-op if already added)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'store_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE store_requests;
  END IF;
END $$;

