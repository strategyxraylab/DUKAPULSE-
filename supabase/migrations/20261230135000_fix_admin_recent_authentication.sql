-- DUKAPULSE
-- Fix administrator recent-authentication verification.
-- Preserve the administrator UUID and five-minute password-authentication window.

CREATE OR REPLACE FUNCTION public.is_dukapulse_admin_recently_authenticated()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT
    auth.uid() = '373f45e6-017c-4083-b1b4-837bb91fe16a'::uuid

    AND COALESCE(
      (
        SELECT MAX((entry ->> 'timestamp')::bigint)
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(auth.jwt() -> 'amr') = 'array'
            THEN auth.jwt() -> 'amr'
            ELSE '[]'::jsonb
          END
        ) AS entries(entry)
        WHERE entry ->> 'method' = 'password'
          AND (entry ->> 'timestamp') ~ '^[0-9]+$'
      ),
      0
    ) >= extract(epoch FROM statement_timestamp())::bigint - 300

    AND COALESCE(
      (
        SELECT MAX((entry ->> 'timestamp')::bigint)
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(auth.jwt() -> 'amr') = 'array'
            THEN auth.jwt() -> 'amr'
            ELSE '[]'::jsonb
          END
        ) AS entries(entry)
        WHERE entry ->> 'method' = 'password'
          AND (entry ->> 'timestamp') ~ '^[0-9]+$'
      ),
      0
    ) <= extract(epoch FROM statement_timestamp())::bigint + 30;
$function$;
