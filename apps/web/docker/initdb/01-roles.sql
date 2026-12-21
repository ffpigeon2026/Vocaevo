-- Local development bootstrap: owner role is POSTGRES_USER (vocaevo).
-- Runtime uses the non-owner vocaevo_app role so Postgres RLS is enforced.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vocaevo_app') THEN
    CREATE ROLE vocaevo_app LOGIN PASSWORD 'vocaevo_app_pass' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT CONNECT ON DATABASE vocaevo TO vocaevo_app;
GRANT USAGE ON SCHEMA public TO vocaevo_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vocaevo_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vocaevo_app;
