-- Sessions issued before this moment are rejected. NULL means the password was never reset.
ALTER TABLE users
ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL;
