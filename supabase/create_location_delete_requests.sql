-- =============================================================================
-- Location Delete Requests Table (Store Inventory -> Admin/HQ Approval Queue)
-- Run this once in Supabase SQL Editor
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.location_delete_requests (
  id BIGSERIAL PRIMARY KEY,
  source_table TEXT NOT NULL DEFAULT 'store_inventory', -- 'store_inventory' (extensible to 'location_inventory')
  target_row_id TEXT NOT NULL,                          -- Exact row ID in store_inventory (UUID) or location_inventory (BIGINT as text)
  branch_id TEXT NOT NULL,
  barcode_no TEXT NOT NULL,
  item_name TEXT,
  location_code TEXT NOT NULL,                          -- Shelf/Rack location requested for deletion (e.g. PSN037)
  qty_at_request NUMERIC DEFAULT 0,                     -- Snapshot of qty when staff reported
  reason TEXT NOT NULL,                                 -- Selected deletion reason
  note TEXT,                                            -- Optional extra note from staff
  status TEXT NOT NULL DEFAULT 'pending',               -- 'pending' | 'approved' | 'rejected'
  requested_by TEXT NOT NULL,                           -- Staff name + ID
  reviewed_by TEXT,                                     -- Admin/HQ name + ID
  review_note TEXT,                                     -- Optional reject/approve note
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  reviewed_at TIMESTAMPTZ
);

-- Indexes for fast approval queue & per-branch pending checks
CREATE INDEX IF NOT EXISTS idx_loc_del_req_status
  ON public.location_delete_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_loc_del_req_branch_status
  ON public.location_delete_requests (branch_id, status);

CREATE INDEX IF NOT EXISTS idx_loc_del_req_target_row
  ON public.location_delete_requests (source_table, target_row_id, status);

-- Enable Row Level Security (RLS)
ALTER TABLE public.location_delete_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable all access for location_delete_requests" ON public.location_delete_requests;
CREATE POLICY "Enable all access for location_delete_requests"
  ON public.location_delete_requests
  FOR ALL
  USING (true)
  WITH CHECK (true);

-- Enable Realtime updates (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'location_delete_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.location_delete_requests;
  END IF;
END $$;
