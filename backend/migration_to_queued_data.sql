-- Migration script to rename queue_process to queued_data
-- and simplify structure to only ref_id column

-- Step 1: Drop the old queue_process table
DROP TABLE IF EXISTS rossari.queue_process;

-- Step 2: Drop the queue_id column from submissions table
ALTER TABLE rossari.submissions DROP COLUMN IF EXISTS queue_id;

-- Step 3: Drop the queue sequence (no longer needed)
DROP SEQUENCE IF EXISTS rossari.queue_ref_seq;

-- Step 4: Create the new queued_data table with only ref_id
CREATE TABLE IF NOT EXISTS rossari.queued_data (
  ref_id VARCHAR(20) PRIMARY KEY
);

-- Step 5: Optionally, add foreign key constraint to ensure ref_id exists in submissions
ALTER TABLE rossari.queued_data 
ADD CONSTRAINT fk_queued_data_ref_id 
FOREIGN KEY (ref_id) REFERENCES rossari.submissions(ref_id) ON DELETE CASCADE;
