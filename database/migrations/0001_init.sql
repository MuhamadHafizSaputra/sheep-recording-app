-- Authoritative physical model for the farmer app and ESP32 weighing workflow.
-- Architecture: Mobile App & ESP32 -> Next.js API -> PostgreSQL (sheep_recording).
-- Apply to an empty PostgreSQL 15+ schema. Base tables stay private to the backend.
BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA sheep_recording;
SET LOCAL search_path = sheep_recording, public;

-- ============================================================
-- 1. Farms, members, sheep profiles, and age references
-- ============================================================

CREATE TABLE farms (
    farm_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (btrim(name) <> ''),
    time_zone text NOT NULL CHECK (btrim(time_zone) <> ''), -- IANA name from pg_timezone_names
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE farm_members (
    member_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id uuid NOT NULL REFERENCES farms,
    account_id uuid NOT NULL, -- verified external authentication subject (Supabase Auth user_id)
    display_name text NOT NULL CHECK (btrim(display_name) <> ''),
    role text NOT NULL DEFAULT 'farmer' CHECK (role IN ('farmer', 'tester', 'admin')),
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (farm_id, account_id),
    UNIQUE (farm_id, member_id)
);

CREATE TABLE sheep (
    sheep_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id uuid NOT NULL REFERENCES farms,
    display_name text NOT NULL CHECK (btrim(display_name) <> ''),
    identifying_marks text,
    breed text,
    sex text CHECK (sex IN ('female', 'male')),
    birth_date date,
    birth_precision text NOT NULL DEFAULT 'unknown'
        CHECK (birth_precision IN ('unknown', 'estimated', 'exact')),
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'sold', 'deceased')),
    status_changed_at timestamptz,
    dam_id uuid,
    sire_id uuid,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (farm_id, sheep_id),
    FOREIGN KEY (farm_id, dam_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, sire_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, created_by) REFERENCES farm_members (farm_id, member_id),
    CHECK ((birth_date IS NULL) = (birth_precision = 'unknown')),
    CHECK (dam_id IS DISTINCT FROM sheep_id AND sire_id IS DISTINCT FROM sheep_id),
    CHECK (dam_id IS NULL OR sire_id IS NULL OR dam_id <> sire_id)
);

-- Optional/Phase-2 age reference table (kept ready for PR-09 / U-18 simulation).
-- Each reviewed row applies to one farm, optional breed/sex, and an inclusive age band.
CREATE TABLE age_references (
    reference_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id uuid NOT NULL REFERENCES farms,
    breed text,
    sex text CHECK (sex IN ('female', 'male')),
    min_age_days integer NOT NULL CHECK (min_age_days >= 0),
    max_age_days integer NOT NULL CHECK (max_age_days >= min_age_days),
    lower_kg numeric NOT NULL CHECK (lower_kg > 0 AND lower_kg < 'Infinity'::numeric),
    source text NOT NULL CHECK (btrim(source) <> ''),
    version text NOT NULL CHECK (btrim(version) <> ''),
    reviewed_at timestamptz NOT NULL,
    enabled boolean NOT NULL DEFAULT false
);

-- ============================================================
-- 2. Maintenance records (client-UUID idempotent, editable, soft-deletable)
-- ============================================================

-- A client allocates an entry_id UUID once per save action (including retries).
CREATE TABLE health_records (
    entry_id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms,
    sheep_id uuid NOT NULL,
    recorded_by uuid NOT NULL,
    event_date date NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    kind text NOT NULL CHECK (kind IN ('observation', 'vaccination', 'medication', 'care')),
    detail text NOT NULL CHECK (btrim(detail) <> ''), -- finding, product name, or procedure
    amount numeric,
    unit text,
    lot_number text,
    practitioner text,
    reason_or_result text,
    notes text,
    updated_at timestamptz,
    updated_by uuid,
    deleted_at timestamptz,
    deleted_by uuid,
    FOREIGN KEY (farm_id, sheep_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, recorded_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, updated_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, deleted_by) REFERENCES farm_members (farm_id, member_id),
    CHECK ((amount IS NULL) = (unit IS NULL)),
    CHECK (amount > 0 AND amount < 'Infinity'::numeric AND btrim(unit) <> ''),
    CHECK (amount IS NULL OR kind IN ('vaccination', 'medication')),
    CHECK ((updated_at IS NULL) = (updated_by IS NULL)),
    CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);

CREATE TABLE feed_records (
    entry_id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms,
    sheep_id uuid NOT NULL,
    recorded_by uuid NOT NULL,
    event_date date NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    feed_name text NOT NULL CHECK (btrim(feed_name) <> ''),
    amount numeric CHECK (amount > 0 AND amount < 'Infinity'::numeric),
    unit text CHECK (unit IN ('kg', 'g', 'liter', 'porsi')),
    notes text,
    updated_at timestamptz,
    updated_by uuid,
    deleted_at timestamptz,
    deleted_by uuid,
    FOREIGN KEY (farm_id, sheep_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, recorded_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, updated_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, deleted_by) REFERENCES farm_members (farm_id, member_id),
    CHECK ((amount IS NULL) = (unit IS NULL)),
    CHECK ((updated_at IS NULL) = (updated_by IS NULL)),
    CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);

CREATE TABLE reproduction_records (
    entry_id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms,
    dam_id uuid NOT NULL,
    recorded_by uuid NOT NULL,
    event_date date NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    kind text NOT NULL CHECK (kind IN ('mating', 'pregnancy_check', 'birth')),
    sire_id uuid,
    mating_method text,
    pregnancy_result text CHECK (pregnancy_result IN ('positive', 'negative', 'uncertain')),
    total_born integer CHECK (total_born >= 1),
    born_alive integer CHECK (born_alive BETWEEN 0 AND total_born),
    notes text,
    updated_at timestamptz,
    updated_by uuid,
    deleted_at timestamptz,
    deleted_by uuid,
    FOREIGN KEY (farm_id, dam_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, sire_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, recorded_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, updated_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, deleted_by) REFERENCES farm_members (farm_id, member_id),
    CHECK (sire_id <> dam_id),
    CHECK (kind = 'mating' OR (sire_id IS NULL AND mating_method IS NULL)),
    CHECK ((kind = 'pregnancy_check') = (pregnancy_result IS NOT NULL)),
    CHECK ((kind = 'birth') = (total_born IS NOT NULL)),
    CHECK (kind = 'birth' OR born_alive IS NULL),
    CHECK ((updated_at IS NULL) = (updated_by IS NULL)),
    CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);

-- ============================================================
-- 3. Scales, RFID tag assignments, and two-stage scan requests
-- ============================================================

CREATE TABLE scales (
    scale_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id uuid NOT NULL REFERENCES farms,
    device_code text NOT NULL UNIQUE CHECK (btrim(device_code) <> '' AND device_code = btrim(device_code)),
    display_name text NOT NULL CHECK (btrim(display_name) <> ''),
    api_key_hash bytea NOT NULL UNIQUE CHECK (octet_length(api_key_hash) = 32), -- SHA-256 of device secret
    firmware_version text,
    last_seen_at timestamptz,
    reported_queue_count integer CHECK (reported_queue_count >= 0),
    queue_reported_at timestamptz,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (farm_id, scale_id),
    CHECK ((reported_queue_count IS NULL) = (queue_reported_at IS NULL))
);

CREATE TABLE tag_assignments (
    assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id uuid NOT NULL REFERENCES farms,
    sheep_id uuid NOT NULL,
    tag_code text NOT NULL CHECK (btrim(tag_code) <> '' AND tag_code = btrim(tag_code)),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz,
    assigned_by uuid NOT NULL,
    removed_by uuid,
    UNIQUE (farm_id, assignment_id),
    FOREIGN KEY (farm_id, sheep_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, assigned_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, removed_by) REFERENCES farm_members (farm_id, member_id),
    CHECK ((ends_at IS NULL) = (removed_by IS NULL)),
    CHECK (ends_at > starts_at),
    -- Farm-scoped non-overlapping tag intervals and single active tag per sheep ([starts_at, ends_at))
    EXCLUDE USING gist (farm_id WITH =, tag_code WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&),
    EXCLUDE USING gist (sheep_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
);

-- Two-stage timeout matching Proposal Bab 3:
-- Stage 1 (waiting -> ready/busy): ready_expires_at (10-15 s)
-- Stage 2 (ready -> scanned):      scan_expires_at  (30-60 s from ready_at)
CREATE TABLE scan_requests (
    request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id uuid NOT NULL REFERENCES farms,
    sheep_id uuid NOT NULL,
    scale_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    expected_assignment_id uuid, -- null for first tag
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ready_expires_at timestamptz NOT NULL,
    scan_expires_at timestamptz,
    state text NOT NULL DEFAULT 'waiting'
        CHECK (state IN ('waiting', 'ready', 'busy', 'scanned', 'cancelled', 'expired', 'saved')),
    ready_at timestamptz,
    busy_at timestamptz,
    scanned_at timestamptz,
    scanned_tag text,
    saved_assignment_id uuid UNIQUE,
    FOREIGN KEY (farm_id, sheep_id) REFERENCES sheep (farm_id, sheep_id),
    FOREIGN KEY (farm_id, scale_id) REFERENCES scales (farm_id, scale_id),
    FOREIGN KEY (farm_id, requested_by) REFERENCES farm_members (farm_id, member_id),
    FOREIGN KEY (farm_id, expected_assignment_id) REFERENCES tag_assignments (farm_id, assignment_id),
    FOREIGN KEY (farm_id, saved_assignment_id) REFERENCES tag_assignments (farm_id, assignment_id),
    CHECK (ready_expires_at > created_at),
    CHECK ((ready_at IS NULL) = (scan_expires_at IS NULL)),
    CHECK (ready_at >= created_at AND ready_at < ready_expires_at),
    CHECK (scan_expires_at > ready_at),
    CHECK (busy_at >= created_at AND busy_at < ready_expires_at),
    CHECK ((state = 'busy') = (busy_at IS NOT NULL)),
    CHECK (scanned_at >= ready_at AND scanned_at < scan_expires_at),
    CHECK (state NOT IN ('ready', 'scanned', 'saved') OR ready_at IS NOT NULL),
    CHECK ((scanned_at IS NULL) = (scanned_tag IS NULL)),
    CHECK (scanned_at IS NULL OR (ready_at IS NOT NULL AND btrim(scanned_tag) <> '')),
    CHECK (state NOT IN ('scanned', 'saved') OR scanned_at IS NOT NULL),
    CHECK ((state = 'saved') = (saved_assignment_id IS NOT NULL))
);

-- ============================================================
-- 4. Weighing batches (optional), passes, samples, reconciliation, and evaluation
-- ============================================================

CREATE TABLE weighing_batches (
    batch_id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms,
    scale_id uuid NOT NULL,
    opened_at timestamptz NOT NULL,
    UNIQUE (scale_id, batch_id),
    FOREIGN KEY (farm_id, scale_id) REFERENCES scales (farm_id, scale_id)
);

-- Stable ESP32 pass ID (one sheep weighing attempt). batch_id is optional.
-- measured_at MUST equal sampled_at of sample_no = window_end_no.
-- A committed row serves as the durable receipt once all deferred checks pass.
CREATE TABLE weighing_passes (
    pass_id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms,
    scale_id uuid NOT NULL,
    batch_id uuid,
    original_tag text NOT NULL CHECK (btrim(original_tag) <> '' AND original_tag = btrim(original_tag)),
    measured_at timestamptz NOT NULL,
    clock_status text NOT NULL CHECK (clock_status IN ('trusted', 'uncertain', 'unknown')),
    first_sample_no integer NOT NULL CHECK (first_sample_no >= 0),
    last_sample_no integer NOT NULL CHECK (last_sample_no >= first_sample_no),
    window_start_no integer NOT NULL,
    window_end_no integer NOT NULL,
    local_weight_kg numeric NOT NULL CHECK (local_weight_kg > 0 AND local_weight_kg < 'Infinity'::numeric),
    rule_version text NOT NULL CHECK (btrim(rule_version) <> ''),
    contract_version text NOT NULL CHECK (btrim(contract_version) <> ''),
    raw_unit text NOT NULL CHECK (btrim(raw_unit) <> ''),
    payload_digest bytea NOT NULL CHECK (octet_length(payload_digest) = 32),
    receipt_id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (farm_id, scale_id) REFERENCES scales (farm_id, scale_id),
    FOREIGN KEY (scale_id, batch_id) REFERENCES weighing_batches (scale_id, batch_id),
    CHECK (first_sample_no <= window_start_no AND window_start_no <= window_end_no
           AND window_end_no <= last_sample_no)
);

CREATE TABLE weighing_samples (
    pass_id uuid NOT NULL REFERENCES weighing_passes,
    sample_no integer NOT NULL CHECK (sample_no >= 0),
    sampled_at timestamptz NOT NULL,
    raw_value numeric NOT NULL CHECK (raw_value > '-Infinity'::numeric AND raw_value < 'Infinity'::numeric),
    PRIMARY KEY (pass_id, sample_no)
);

-- Interval-based reconciliation (Proposal Bab 1 & 3, SRS RK-01):
-- Any trusted-clock pass matching exactly one [starts_at, ends_at) interval becomes 'official',
-- even if the assignment already ended before reconciliation ran (tracked via assignment_active_at_decision).
CREATE TABLE pass_decisions (
    pass_id uuid PRIMARY KEY REFERENCES weighing_passes,
    assignment_id uuid REFERENCES tag_assignments,
    outcome text NOT NULL CHECK (outcome IN ('official', 'no_assignment',
                                             'ambiguous_assignment', 'untrusted_clock')),
    assignment_active_at_decision boolean,
    decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((assignment_id IS NOT NULL) = (outcome = 'official')),
    CHECK ((assignment_active_at_decision IS NOT NULL) = (outcome = 'official'))
);

CREATE TABLE upload_conflicts (
    conflict_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pass_id uuid NOT NULL REFERENCES weighing_passes,
    sending_scale_id uuid NOT NULL REFERENCES scales,
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    conflicting_digest bytea NOT NULL CHECK (octet_length(conflicting_digest) = 32),
    submitted_evidence jsonb NOT NULL,
    UNIQUE (pass_id, sending_scale_id, conflicting_digest)
);

-- Field evidence can exist for a failed local attempt that never reached the server.
CREATE TABLE trial_observations (
    observation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id uuid NOT NULL REFERENCES farms,
    scale_id uuid NOT NULL,
    pass_id uuid REFERENCES weighing_passes,
    observer_id uuid NOT NULL,
    observed_at timestamptz NOT NULL,
    local_attempt_ref text,
    local_outcome text NOT NULL CHECK (local_outcome IN ('accepted', 'rejected', 'timeout', 'storage_failure')),
    fully_on_platform boolean,
    warning_count integer CHECK (warning_count >= 0),
    reference_kg numeric CHECK (reference_kg > 0 AND reference_kg < 'Infinity'::numeric),
    evidence_ref text, -- test log / raw local recording, including failed attempts
    notes text,
    FOREIGN KEY (farm_id, scale_id) REFERENCES scales (farm_id, scale_id),
    FOREIGN KEY (farm_id, observer_id) REFERENCES farm_members (farm_id, member_id)
);

-- ============================================================
-- 5. Indexes
-- ============================================================

CREATE INDEX sheep_farm_status_idx ON sheep (farm_id, status);
CREATE INDEX health_history_idx ON health_records (sheep_id, event_date DESC, recorded_at DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX feed_history_idx ON feed_records (sheep_id, event_date DESC, recorded_at DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX reproduction_history_idx ON reproduction_records (dam_id, event_date DESC, recorded_at DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX tag_active_sheep_idx ON tag_assignments (sheep_id)
    WHERE ends_at IS NULL;
CREATE INDEX tag_active_code_idx ON tag_assignments (farm_id, tag_code)
    WHERE ends_at IS NULL;
CREATE UNIQUE INDEX uq_scan_requests_active_scale ON scan_requests (scale_id)
    WHERE state IN ('waiting', 'ready');
CREATE INDEX scan_poll_idx ON scan_requests (scale_id, ready_expires_at, scan_expires_at)
    WHERE state IN ('waiting', 'ready');
CREATE INDEX passes_scale_measured_idx ON weighing_passes (scale_id, measured_at DESC);
CREATE INDEX passes_batch_idx ON weighing_passes (batch_id)
    WHERE batch_id IS NOT NULL;
CREATE INDEX passes_tag_measured_idx ON weighing_passes (farm_id, original_tag, measured_at DESC);
CREATE INDEX official_assignment_idx ON pass_decisions (assignment_id)
    WHERE outcome = 'official';
CREATE INDEX decisions_outcome_idx ON pass_decisions (outcome, decided_at DESC);
CREATE INDEX conflicts_pass_idx ON upload_conflicts (pass_id, received_at DESC);

-- ============================================================
-- 6. Integrity & reconciliation triggers
-- ============================================================

-- All tag edits and pass reconciliation serialize on the farm row. At READ COMMITTED,
-- queries after acquiring FOR NO KEY UPDATE see the preceding transaction's committed rows.
CREATE FUNCTION lock_assignment_farm() RETURNS trigger
LANGUAGE plpgsql SET search_path = sheep_recording, pg_catalog AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Tag assignments cannot be deleted';
    END IF;
    PERFORM 1 FROM farms f WHERE f.farm_id = NEW.farm_id FOR NO KEY UPDATE OF f;
    IF TG_OP = 'UPDATE' AND (OLD.ends_at IS NOT NULL OR NEW.ends_at IS NULL OR
       (NEW.assignment_id, NEW.farm_id, NEW.sheep_id, NEW.tag_code, NEW.starts_at, NEW.assigned_by)
       IS DISTINCT FROM
       (OLD.assignment_id, OLD.farm_id, OLD.sheep_id, OLD.tag_code, OLD.starts_at, OLD.assigned_by)) THEN
        RAISE EXCEPTION 'An assignment may only be closed once';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER assignment_lock BEFORE INSERT OR UPDATE OR DELETE ON tag_assignments
    FOR EACH ROW EXECUTE FUNCTION lock_assignment_farm();

-- Prevent post-commit mutation or deletion of weighing evidence and decisions.
CREATE FUNCTION prevent_evidence_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = sheep_recording, pg_catalog AS $$
BEGIN
    RAISE EXCEPTION 'Immutable weighing evidence (%) cannot be modified or deleted', TG_TABLE_NAME;
END $$;

CREATE TRIGGER passes_immutable BEFORE UPDATE OR DELETE ON weighing_passes
    FOR EACH ROW EXECUTE FUNCTION prevent_evidence_mutation();

CREATE TRIGGER samples_immutable BEFORE UPDATE OR DELETE ON weighing_samples
    FOR EACH ROW EXECUTE FUNCTION prevent_evidence_mutation();

CREATE TRIGGER decisions_immutable BEFORE UPDATE OR DELETE ON pass_decisions
    FOR EACH ROW EXECUTE FUNCTION prevent_evidence_mutation();

-- Deferred constraint trigger: verifies complete, monotonic samples and measured_at alignment,
-- then executes deterministic interval-based reconciliation (RK-01 / RK-02 / RK-04).
CREATE FUNCTION decide_complete_pass() RETURNS trigger
LANGUAGE plpgsql SET search_path = sheep_recording, pg_catalog AS $$
DECLARE
    matched tag_assignments%ROWTYPE;
    reason text;
    active_at_decision boolean;
    samples bigint;
    first_no integer;
    last_no integer;
    has_decreasing_ts boolean;
BEGIN
    SELECT count(*), min(sample_no), max(sample_no)
      INTO samples, first_no, last_no
      FROM weighing_samples
     WHERE pass_id = NEW.pass_id;

    IF samples <> NEW.last_sample_no::bigint - NEW.first_sample_no + 1
       OR first_no <> NEW.first_sample_no
       OR last_no <> NEW.last_sample_no THEN
        RAISE EXCEPTION 'Incomplete or out-of-range samples for pass %', NEW.pass_id;
    END IF;

    SELECT coalesce(bool_or(prev_at IS NOT NULL AND sampled_at < prev_at), false)
      INTO has_decreasing_ts
      FROM (
          SELECT sampled_at, lag(sampled_at) OVER (ORDER BY sample_no) AS prev_at
          FROM weighing_samples
          WHERE pass_id = NEW.pass_id
      ) ordered;

    IF has_decreasing_ts THEN
        RAISE EXCEPTION 'Non-monotonic sample timestamps for pass %', NEW.pass_id;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM weighing_samples
         WHERE pass_id = NEW.pass_id
           AND sample_no = NEW.window_end_no
           AND sampled_at = NEW.measured_at
    ) THEN
        RAISE EXCEPTION 'measured_at must match sampled_at of window_end_no (%) for pass %',
            NEW.window_end_no, NEW.pass_id;
    END IF;

    PERFORM 1 FROM farms f WHERE f.farm_id = NEW.farm_id FOR NO KEY UPDATE OF f;

    IF NEW.clock_status <> 'trusted' THEN
        reason := 'untrusted_clock';
        active_at_decision := NULL;
    ELSE
        BEGIN
            SELECT t.* INTO STRICT matched
              FROM tag_assignments t
             WHERE t.farm_id = NEW.farm_id
               AND t.tag_code = NEW.original_tag
               AND tstzrange(t.starts_at, t.ends_at, '[)') @> NEW.measured_at;
            reason := 'official';
            active_at_decision := (matched.ends_at IS NULL);
        EXCEPTION
            WHEN no_data_found THEN
                reason := 'no_assignment';
                active_at_decision := NULL;
            WHEN too_many_rows THEN
                reason := 'ambiguous_assignment';
                active_at_decision := NULL;
        END;
    END IF;

    INSERT INTO pass_decisions (pass_id, assignment_id, outcome, assignment_active_at_decision)
    VALUES (
        NEW.pass_id,
        CASE WHEN reason = 'official' THEN matched.assignment_id END,
        reason,
        active_at_decision
    );
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER complete_pass AFTER INSERT ON weighing_passes
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION decide_complete_pass();

-- Ensure samples can only be added inside the transaction creating the pass.
CREATE FUNCTION check_sample_open() RETURNS trigger
LANGUAGE plpgsql SET search_path = sheep_recording, pg_catalog AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM pass_decisions WHERE pass_id = NEW.pass_id) THEN
        RAISE EXCEPTION 'Pass already sealed';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER sample_seal BEFORE INSERT ON weighing_samples
    FOR EACH ROW EXECUTE FUNCTION check_sample_open();

-- ============================================================
-- 7. Internal ingestion RPC (called by Next.js API after device auth)
-- ============================================================

-- Validates completeness, bounds, monotonicity, and window_end_no alignment BEFORE
-- checking existing pass_id so malformed retries return validation errors (400)
-- rather than polluting upload_conflicts (409).
CREATE FUNCTION store_pass(source_scale_id uuid, evidence jsonb)
RETURNS TABLE (storage_state text, durable_receipt uuid)
LANGUAGE plpgsql SET search_path = sheep_recording, pg_catalog AS $$
DECLARE
    source_farm_id uuid;
    p weighing_passes%ROWTYPE;
    saved weighing_passes%ROWTYPE;
    batch_opened_at timestamptz;
    sample_total bigint;
    distinct_sample_nos bigint;
    min_no integer;
    max_no integer;
    has_decreasing_ts boolean;
    window_end_matches boolean;
    normalized_samples jsonb;
    canonical jsonb;
    digest bytea;
BEGIN
    IF source_scale_id IS NULL THEN
        RAISE EXCEPTION 'source_scale_id is required';
    END IF;

    SELECT s.farm_id INTO source_farm_id
      FROM scales s
     WHERE s.scale_id = source_scale_id AND s.enabled;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Unknown or disabled scale';
    END IF;

    IF evidence IS NULL OR jsonb_typeof(evidence) <> 'object' THEN
        RAISE EXCEPTION 'Evidence payload must be a JSON object';
    END IF;

    SELECT * INTO p FROM jsonb_populate_record(NULL::weighing_passes, evidence);

    IF p.pass_id IS NULL THEN
        RAISE EXCEPTION 'pass_id is required';
    END IF;

    p.original_tag := btrim(coalesce(p.original_tag, ''));
    p.rule_version := btrim(coalesce(p.rule_version, ''));
    p.contract_version := btrim(coalesce(p.contract_version, ''));
    p.raw_unit := btrim(coalesce(p.raw_unit, ''));

    IF p.original_tag = '' THEN
        RAISE EXCEPTION 'original_tag is required';
    END IF;
    IF p.measured_at IS NULL THEN
        RAISE EXCEPTION 'measured_at is required';
    END IF;
    IF p.clock_status IS NULL OR p.clock_status NOT IN ('trusted', 'uncertain', 'unknown') THEN
        RAISE EXCEPTION 'Invalid clock_status';
    END IF;
    IF p.first_sample_no IS NULL OR p.last_sample_no IS NULL
       OR p.window_start_no IS NULL OR p.window_end_no IS NULL
       OR p.first_sample_no < 0
       OR p.last_sample_no < p.first_sample_no
       OR p.window_start_no < p.first_sample_no
       OR p.window_end_no < p.window_start_no
       OR p.window_end_no > p.last_sample_no THEN
        RAISE EXCEPTION 'Invalid sample or stable window bounds';
    END IF;
    IF p.local_weight_kg IS NULL
       OR NOT (p.local_weight_kg > 0 AND p.local_weight_kg < 'Infinity'::numeric) THEN
        RAISE EXCEPTION 'local_weight_kg must be a finite positive number';
    END IF;
    IF p.rule_version = '' OR p.contract_version = '' OR p.raw_unit = '' THEN
        RAISE EXCEPTION 'rule_version, contract_version, and raw_unit are required';
    END IF;

    IF jsonb_typeof(evidence->'samples') IS DISTINCT FROM 'array'
       OR jsonb_array_length(evidence->'samples') = 0 THEN
        RAISE EXCEPTION 'Expected a non-empty array of numbered samples';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(evidence->'samples') AS elem
         WHERE jsonb_typeof(elem) <> 'object'
            OR elem->>'sample_no' IS NULL
            OR elem->>'sampled_at' IS NULL
            OR elem->>'raw_value' IS NULL
    ) THEN
        RAISE EXCEPTION 'Every sample must be an object with sample_no, sampled_at, and raw_value';
    END IF;

    -- Parse, validate finiteness/non-negativity, deduplicate exact copies,
    -- reject divergent duplicates, check contiguous range, timestamp monotonicity,
    -- and measured_at == sampled_at(window_end_no).
    WITH parsed AS (
        SELECT
            (elem->>'sample_no')::integer AS sample_no,
            (elem->>'sampled_at')::timestamptz AS sampled_at,
            (elem->>'raw_value')::numeric AS raw_value
          FROM jsonb_array_elements(evidence->'samples') AS elem
    ),
    validated AS (
        SELECT
            sample_no,
            sampled_at,
            CASE
                WHEN sample_no < 0 THEN NULL
                WHEN NOT (raw_value > '-Infinity'::numeric AND raw_value < 'Infinity'::numeric) THEN NULL
                ELSE trim_scale(raw_value)
            END AS norm_value
          FROM parsed
    ),
    deduped AS (
        SELECT DISTINCT sample_no, sampled_at, norm_value
          FROM validated
    ),
    ordered AS (
        SELECT
            sample_no,
            sampled_at,
            norm_value,
            lag(sampled_at) OVER (ORDER BY sample_no, sampled_at) AS prev_at
          FROM deduped
    )
    SELECT
        count(*),
        count(DISTINCT sample_no),
        min(sample_no),
        max(sample_no),
        coalesce(bool_or(norm_value IS NULL), false) OR coalesce(bool_or(prev_at IS NOT NULL AND sampled_at < prev_at), false),
        coalesce(bool_or(sample_no = p.window_end_no AND sampled_at = p.measured_at), false),
        jsonb_agg(
            jsonb_build_object(
                'sample_no', sample_no,
                'sampled_at', to_char(sampled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
                'raw_value', norm_value::text
            )
            ORDER BY sample_no
        )
      INTO sample_total, distinct_sample_nos, min_no, max_no,
           has_decreasing_ts, window_end_matches, normalized_samples
      FROM ordered;

    IF sample_total <> distinct_sample_nos THEN
        RAISE EXCEPTION 'Divergent duplicate sample_no entries in payload';
    END IF;
    IF has_decreasing_ts THEN
        RAISE EXCEPTION 'Invalid sample values or non-monotonic sample timestamps';
    END IF;
    IF sample_total <> p.last_sample_no::bigint - p.first_sample_no + 1
       OR min_no <> p.first_sample_no
       OR max_no <> p.last_sample_no THEN
        RAISE EXCEPTION 'Incomplete or out-of-range samples for pass %', p.pass_id;
    END IF;
    IF NOT window_end_matches THEN
        RAISE EXCEPTION 'measured_at must match sampled_at of window_end_no (%)', p.window_end_no;
    END IF;

    -- Optional batch handling: verify ownership or auto-register when batch_opened_at is supplied.
    IF p.batch_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM weighing_batches WHERE batch_id = p.batch_id) THEN
            IF evidence ? 'batch_opened_at' AND evidence->>'batch_opened_at' IS NOT NULL THEN
                batch_opened_at := (evidence->>'batch_opened_at')::timestamptz;
                INSERT INTO weighing_batches (batch_id, farm_id, scale_id, opened_at)
                VALUES (p.batch_id, source_farm_id, source_scale_id, batch_opened_at)
                ON CONFLICT (batch_id) DO NOTHING;
            ELSE
                RAISE EXCEPTION 'Unknown batch_id % (provide batch_opened_at to register)', p.batch_id;
            END IF;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM weighing_batches
             WHERE batch_id = p.batch_id AND scale_id = source_scale_id
        ) THEN
            RAISE EXCEPTION 'batch_id % does not belong to scale %', p.batch_id, source_scale_id;
        END IF;
    END IF;

    -- Build typed, transport-agnostic canonical payload for deterministic SHA-256 hashing.
    canonical := jsonb_build_object(
        'pass_id', p.pass_id,
        'scale_id', source_scale_id,
        'batch_id', p.batch_id,
        'original_tag', p.original_tag,
        'measured_at', to_char(p.measured_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'clock_status', p.clock_status,
        'first_sample_no', p.first_sample_no,
        'last_sample_no', p.last_sample_no,
        'window_start_no', p.window_start_no,
        'window_end_no', p.window_end_no,
        'local_weight_kg', trim_scale(p.local_weight_kg)::text,
        'rule_version', p.rule_version,
        'contract_version', p.contract_version,
        'raw_unit', p.raw_unit,
        'samples', normalized_samples
    );
    digest := sha256(convert_to(canonical::text, 'UTF8'));

    -- Serialize concurrent uploads for the same pass_id even before the row exists.
    PERFORM pg_advisory_xact_lock(hashtextextended(p.pass_id::text, 0));

    SELECT * INTO saved FROM weighing_passes WHERE pass_id = p.pass_id;
    IF FOUND THEN
        IF saved.farm_id <> source_farm_id THEN
            RAISE EXCEPTION 'pass_id belongs to another farm';
        END IF;
        IF saved.payload_digest = digest THEN
            RETURN QUERY SELECT 'stored'::text, saved.receipt_id;
        ELSE
            INSERT INTO upload_conflicts (pass_id, sending_scale_id, conflicting_digest, submitted_evidence)
            VALUES (p.pass_id, source_scale_id, digest, evidence)
            ON CONFLICT DO NOTHING;
            RETURN QUERY SELECT 'conflict'::text, NULL::uuid;
        END IF;
        RETURN;
    END IF;

    INSERT INTO weighing_passes (
        pass_id, farm_id, scale_id, batch_id, original_tag, measured_at, clock_status,
        first_sample_no, last_sample_no, window_start_no, window_end_no, local_weight_kg,
        rule_version, contract_version, raw_unit, payload_digest
    )
    VALUES (
        p.pass_id, source_farm_id, source_scale_id, p.batch_id, p.original_tag,
        p.measured_at, p.clock_status, p.first_sample_no, p.last_sample_no,
        p.window_start_no, p.window_end_no, trim_scale(p.local_weight_kg),
        p.rule_version, p.contract_version, p.raw_unit, digest
    )
    RETURNING receipt_id INTO saved.receipt_id;

    INSERT INTO weighing_samples (pass_id, sample_no, sampled_at, raw_value)
    SELECT
        p.pass_id,
        (s->>'sample_no')::integer,
        (s->>'sampled_at')::timestamptz,
        (s->>'raw_value')::numeric
      FROM jsonb_array_elements(normalized_samples) AS s;

    RETURN QUERY SELECT 'stored'::text, saved.receipt_id;
END $$;

-- ============================================================
-- 8. Application read views
-- ============================================================

CREATE VIEW official_weights AS
SELECT t.farm_id, t.sheep_id, p.pass_id, t.assignment_id, p.measured_at,
       p.local_weight_kg AS weight_kg, d.assignment_active_at_decision
FROM pass_decisions d
JOIN weighing_passes p USING (pass_id)
JOIN tag_assignments t USING (assignment_id)
WHERE d.outcome = 'official';

CREATE VIEW weight_trends AS
SELECT s.farm_id, s.sheep_id, pair.previous_at, pair.latest_at, pair.previous_kg, pair.latest_kg,
       round(100 * (pair.latest_kg - pair.previous_kg) / nullif(pair.previous_kg, 0), 1) AS change_pct,
       round(1000 * (pair.latest_kg - pair.previous_kg) /
             nullif((pair.latest_at AT TIME ZONE f.time_zone)::date -
                    (pair.previous_at AT TIME ZONE f.time_zone)::date, 0)) AS daily_gain_g
FROM sheep s
JOIN farms f USING (farm_id)
LEFT JOIN LATERAL (
    SELECT w.measured_at AS latest_at, w.weight_kg AS latest_kg,
           lead(w.measured_at) OVER by_time AS previous_at,
           lead(w.weight_kg) OVER by_time AS previous_kg
    FROM official_weights w
    WHERE w.sheep_id = s.sheep_id
    WINDOW by_time AS (ORDER BY w.measured_at DESC, w.pass_id DESC)
    ORDER BY w.measured_at DESC, w.pass_id DESC
    LIMIT 1
) pair ON true;

CREATE VIEW age_weight_assessments AS
SELECT s.farm_id, s.sheep_id, w.latest_at, w.latest_kg, age.days AS age_days,
       ref.reference_id, ref.lower_kg, ref.source, ref.version,
       CASE WHEN w.latest_at IS NULL THEN 'no_official_weight'
            WHEN s.birth_precision <> 'exact' THEN 'birth_date_uncertain'
            WHEN age.days < 0 THEN 'measurement_before_birth'
            WHEN ref.matches = 0 THEN 'no_reviewed_reference'
            WHEN ref.matches > 1 THEN 'ambiguous_reference'
            WHEN w.latest_kg < ref.lower_kg THEN 'below_reference'
            ELSE 'at_or_above_reference' END AS assessment
FROM sheep s
JOIN farms f USING (farm_id)
JOIN weight_trends w USING (sheep_id)
CROSS JOIN LATERAL (SELECT (w.latest_at AT TIME ZONE f.time_zone)::date - s.birth_date AS days) age
CROSS JOIN LATERAL (
    SELECT count(*) AS matches,
           CASE WHEN count(*) = 1 THEN (array_agg(r.reference_id))[1] END AS reference_id,
           CASE WHEN count(*) = 1 THEN min(r.lower_kg) END AS lower_kg,
           CASE WHEN count(*) = 1 THEN min(r.source) END AS source,
           CASE WHEN count(*) = 1 THEN min(r.version) END AS version
    FROM age_references r
    WHERE r.farm_id = s.farm_id
      AND r.enabled
      AND s.birth_precision = 'exact'
      AND (r.breed IS NULL OR (s.breed IS NOT NULL AND lower(btrim(r.breed)) = lower(btrim(s.breed))))
      AND (r.sex IS NULL OR r.sex = s.sex)
      AND age.days BETWEEN r.min_age_days AND r.max_age_days
) ref;

-- ============================================================
-- 9. Private-schema access lockdown (Next.js server-only access)
-- ============================================================

REVOKE ALL ON SCHEMA sheep_recording FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA sheep_recording FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sheep_recording FROM PUBLIC;

DO $$
DECLARE
    role_name text;
BEGIN
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
            EXECUTE format('REVOKE ALL ON SCHEMA sheep_recording FROM %I', role_name);
            EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA sheep_recording FROM %I', role_name);
            EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sheep_recording FROM %I', role_name);
        END IF;
    END LOOP;
END $$;

COMMIT;
