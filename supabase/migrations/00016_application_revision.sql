-- Allow students to revise rejected applications while the period is open
-- or under verification. Rejected documents also allow a targeted revision.
CREATE OR REPLACE FUNCTION save_student_application_values(
  p_application_id UUID,
  p_period_id UUID,
  p_values JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_application_period_id UUID;
  v_application_status TEXT;
  v_period_status TEXT;
  v_is_rejected_revision BOOLEAN;
  v_item JSONB;
  v_criteria_id UUID;
  v_scale_id UUID;
  v_raw_value NUMERIC;
  v_score NUMERIC;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM user_roles
    WHERE user_id = auth.uid() AND role = 'student'
  ) THEN
    RAISE EXCEPTION 'Student access required';
  END IF;

  SELECT a.period_id, a.status::TEXT, sp.status::TEXT
    INTO v_application_period_id, v_application_status, v_period_status
  FROM applications a
  JOIN scholarship_periods sp ON sp.id = a.period_id
  WHERE a.id = p_application_id AND a.user_id = auth.uid();

  IF NOT FOUND OR v_application_period_id <> p_period_id THEN
    RAISE EXCEPTION 'Application not found';
  END IF;

  v_is_rejected_revision :=
    v_period_status IN ('open', 'verification')
    AND (
      v_application_status = 'rejected'
      OR (
        v_application_status IN ('submitted', 'verified')
        AND EXISTS (
          SELECT 1
          FROM documents
          WHERE application_id = p_application_id
            AND status_verifikasi = 'rejected'
        )
      )
    );

  IF NOT (
    (v_application_status = 'draft' AND v_period_status = 'open')
    OR v_is_rejected_revision
  ) THEN
    RAISE EXCEPTION 'Application is not editable';
  END IF;

  IF jsonb_typeof(p_values) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid application values';
  END IF;

  FOR v_item IN
    SELECT entry.value
    FROM jsonb_array_elements(p_values) AS entry(value)
  LOOP
    v_criteria_id := (v_item->>'criteria_id')::UUID;
    v_scale_id := NULLIF(v_item->>'selected_scale_id', '')::UUID;
    v_raw_value := NULLIF(v_item->>'nilai_mentah', '')::NUMERIC;

    IF NOT EXISTS (
      SELECT 1
      FROM criteria
      WHERE id = v_criteria_id AND period_id = p_period_id
    ) THEN
      RAISE EXCEPTION 'Invalid application criterion';
    END IF;

    IF v_scale_id IS NULL AND v_raw_value IS NULL THEN
      DELETE FROM application_values
      WHERE application_id = p_application_id
        AND criteria_id = v_criteria_id;
      CONTINUE;
    END IF;

    IF v_scale_id IS NOT NULL THEN
      SELECT nilai_min, skor
        INTO v_raw_value, v_score
      FROM criteria_scales
      WHERE id = v_scale_id AND criteria_id = v_criteria_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid scale for application criterion';
      END IF;
    ELSE
      IF EXISTS (
        SELECT 1
        FROM criteria_scales
        WHERE criteria_id = v_criteria_id
      ) THEN
        RAISE EXCEPTION 'A scale selection is required for this criterion';
      END IF;

      v_score := v_raw_value;
    END IF;

    INSERT INTO application_values (
      application_id,
      criteria_id,
      nilai_mentah,
      skor,
      updated_at
    )
    VALUES (
      p_application_id,
      v_criteria_id,
      v_raw_value,
      v_score,
      now()
    )
    ON CONFLICT (application_id, criteria_id)
    DO UPDATE SET
      nilai_mentah = EXCLUDED.nilai_mentah,
      skor = EXCLUDED.skor,
      updated_at = EXCLUDED.updated_at;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION save_student_application_values(UUID, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION save_student_application_values(UUID, UUID, JSONB) TO authenticated;
