-- ============================================================================
-- ACADE-QUIZ: PHASE 2 — LIVE NORMALIZATION, PERFORMANCE INDEXES & STATS CACHE
-- ============================================================================
-- Idempotent zero-downtime migration:
-- 1. Adds is_discussed, category_stats_json, assigned_test_id on results (+ backfill)
-- 2. Adds full_name on students
-- 3. Creates normalized tables assigned_test_progress & student_practice_progress
--    with strict RLS ("Deny all public access") and backfills legacy rows from results
-- 4. Adds covering B-tree indexes across all hot query paths (including FK preset_id)
-- 5. Optimizes whatsapp_auth_state RLS initplan (Supabase Performance Lint 0003)
-- ============================================================================

-- 1. RESULTS COLUMNS & BACKFILL
ALTER TABLE IF EXISTS public.results
    ADD COLUMN IF NOT EXISTS is_discussed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS category_stats_json JSONB,
    ADD COLUMN IF NOT EXISTS assigned_test_id UUID;

UPDATE public.results
SET is_discussed = TRUE
WHERE student_email IN ('discussed', 'discutat')
  AND is_discussed = FALSE;

UPDATE public.results r
SET category_stats_json = sub.stats
FROM (
    SELECT
        r2.id,
        jsonb_object_agg(
            cat_agg.cat,
            jsonb_build_object('seen', cat_agg.seen_cnt, 'correct', cat_agg.correct_cnt)
        ) AS stats
    FROM public.results r2
    CROSS JOIN LATERAL (
        SELECT
            elem->>'category' AS cat,
            COUNT(*)::int AS seen_cnt,
            COUNT(*) FILTER (
                WHERE (elem->>'isCorrect') = 'true'
                   OR (elem->>'is_correct') = 'true'
                   OR (elem->>'correct') = 'true'
                   OR (
                       elem->>'studentAnswer' IS NOT NULL
                       AND elem->>'correctAnswer' IS NOT NULL
                       AND elem->>'studentAnswer' = elem->>'correctAnswer'
                   )
            )::int AS correct_cnt
        FROM jsonb_array_elements(r2.details_json) AS elem
        WHERE jsonb_typeof(r2.details_json) = 'array'
          AND elem ? 'category'
          AND NULLIF(elem->>'category', '') IS NOT NULL
        GROUP BY elem->>'category'
    ) AS cat_agg
    WHERE r2.category_stats_json IS NULL
      AND (
          r2.test_type IS NULL
          OR (
              r2.test_type NOT LIKE 'progress\_%' ESCAPE '\'
              AND r2.test_type NOT IN ('category_coverage', 'lead_diagnostic')
          )
      )
    GROUP BY r2.id
) sub
WHERE r.id = sub.id;

UPDATE public.results
SET assigned_test_id = (details_json->0->>'assigned_test_id')::uuid
WHERE assigned_test_id IS NULL
  AND jsonb_typeof(details_json) = 'array'
  AND jsonb_array_length(details_json) > 0
  AND (details_json->0->>'assigned_test_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

-- 2. STUDENTS FULL NAME COLUMN
ALTER TABLE IF EXISTS public.students
    ADD COLUMN IF NOT EXISTS full_name TEXT;

-- 3. NORMALIZED ASSIGNED TEST PROGRESS TABLE
CREATE TABLE IF NOT EXISTS public.assigned_test_progress (
    id BIGSERIAL PRIMARY KEY,
    student_username TEXT NOT NULL,
    assigned_test_id TEXT NOT NULL,
    answers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    questions_order JSONB NOT NULL DEFAULT '[]'::jsonb,
    current_index INTEGER NOT NULL DEFAULT 0,
    time_taken_ms BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (student_username, assigned_test_id)
);

INSERT INTO public.assigned_test_progress (
    student_username,
    assigned_test_id,
    answers_json,
    questions_order,
    current_index,
    time_taken_ms,
    updated_at
)
SELECT DISTINCT ON (LOWER(TRIM(student_username)), SUBSTRING(test_type FROM 10))
    LOWER(TRIM(student_username)) AS student_username,
    SUBSTRING(test_type FROM 10) AS assigned_test_id,
    COALESCE(answers_json, '[]'::jsonb),
    CASE
        WHEN jsonb_typeof(details_json) = 'array' THEN details_json
        ELSE '[]'::jsonb
    END AS questions_order,
    COALESCE(score, 0) AS current_index,
    COALESCE(time_taken_ms, 0) AS time_taken_ms,
    COALESCE(created_at, NOW()) AS updated_at
FROM public.results
WHERE test_type LIKE 'progress\_%' ESCAPE '\'
  AND student_username IS NOT NULL
  AND LENGTH(SUBSTRING(test_type FROM 10)) > 0
ORDER BY LOWER(TRIM(student_username)), SUBSTRING(test_type FROM 10), created_at DESC
ON CONFLICT (student_username, assigned_test_id) DO NOTHING;

ALTER TABLE IF EXISTS public.assigned_test_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Deny all public access" ON public.assigned_test_progress;
CREATE POLICY "Deny all public access" ON public.assigned_test_progress FOR ALL USING (false);

-- 4. NORMALIZED STUDENT PRACTICE PROGRESS TABLE
CREATE TABLE IF NOT EXISTS public.student_practice_progress (
    id BIGSERIAL PRIMARY KEY,
    student_username TEXT NOT NULL UNIQUE,
    mastered_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    wrong_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_points INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.student_practice_progress (
    student_username,
    mastered_ids,
    wrong_answers,
    total_points,
    updated_at
)
SELECT DISTINCT ON (LOWER(TRIM(student_username)))
    LOWER(TRIM(student_username)) AS student_username,
    CASE
        WHEN jsonb_typeof(details_json) = 'array' THEN details_json
        ELSE '[]'::jsonb
    END AS mastered_ids,
    COALESCE(answers_json, '[]'::jsonb) AS wrong_answers,
    COALESCE(total_points, 0) AS total_points,
    COALESCE(created_at, NOW()) AS updated_at
FROM public.results
WHERE test_type = 'category_coverage'
  AND student_username IS NOT NULL
ORDER BY LOWER(TRIM(student_username)), created_at DESC
ON CONFLICT (student_username) DO NOTHING;

ALTER TABLE IF EXISTS public.student_practice_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Deny all public access" ON public.student_practice_progress;
CREATE POLICY "Deny all public access" ON public.student_practice_progress FOR ALL USING (false);

-- 5. PERFORMANCE INDEXES
CREATE INDEX IF NOT EXISTS idx_assigned_tests_preset_id
    ON public.assigned_tests (preset_id);

CREATE INDEX IF NOT EXISTS idx_assigned_tests_student_status
    ON public.assigned_tests (LOWER(student_username), status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_results_student_created
    ON public.results (LOWER(student_username), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_results_test_type_created
    ON public.results (test_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_results_is_discussed
    ON public.results (is_discussed);

CREATE INDEX IF NOT EXISTS idx_results_assigned_test_id
    ON public.results (assigned_test_id)
    WHERE assigned_test_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_assigned_progress_student
    ON public.assigned_test_progress (LOWER(student_username));

CREATE INDEX IF NOT EXISTS idx_practice_progress_student
    ON public.student_practice_progress (LOWER(student_username));

CREATE INDEX IF NOT EXISTS idx_questions_cat_subcat
    ON public.questions (category, subcategory);

CREATE INDEX IF NOT EXISTS idx_students_lower_username
    ON public.students (LOWER(username));

-- 6. FIX WHATSAPP_AUTH_STATE RLS INITPLAN (Performance Advisor 0003)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'whatsapp_auth_state'
          AND policyname = 'Service Role Full Access'
    ) THEN
        DROP POLICY "Service Role Full Access" ON public.whatsapp_auth_state;
        CREATE POLICY "Service Role Full Access" ON public.whatsapp_auth_state
            FOR ALL
            USING ((SELECT auth.role()) = 'service_role'::text)
            WITH CHECK ((SELECT auth.role()) = 'service_role'::text);
    END IF;
END $$;
