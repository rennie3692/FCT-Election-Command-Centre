-- ============================================================================
-- FCT Election Command Centre (FCT-ECC)
-- Migration 006: Simplified Staff Registration & Automatic Email-Confirmed Activation
-- ============================================================================
-- Single idempotent executable migration for Supabase PostgreSQL.
-- Preserves all existing Super Administrators, Administrators, officers,
-- Area Council assignments, election records, and Row Level Security policies.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Align user_profiles Default Role with Simplified Registration Workflow
--    - New users default to data_entry_officer (never admin or super_admin)
--    - Existing rows are untouched
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_profiles
  ALTER COLUMN role_code SET DEFAULT 'data_entry_officer';

-- ----------------------------------------------------------------------------
-- 2. Stamp Deactivation Timestamp Consistently on user_profiles Updates
--    - Guarantees that any deactivation (via app RPC or Supabase Table Editor)
--      records deactivated_at so the account can NEVER be auto-reactivated.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_user_profile_deactivation_stamp()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.is_active = TRUE AND NEW.is_active = FALSE THEN
    NEW.deactivated_at := COALESCE(NEW.deactivated_at, NOW());
    IF NEW.deactivated_by IS NULL AND auth.uid() IS NOT NULL THEN
      NEW.deactivated_by := auth.uid();
    END IF;
  ELSIF OLD.is_active = FALSE AND NEW.is_active = TRUE THEN
    NEW.deactivated_at := NULL;
    NEW.deactivated_by := NULL;
    NEW.approval_status := 'approved';
    NEW.approved_at := COALESCE(NEW.approved_at, NOW());
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_profiles_deactivation_stamp ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_deactivation_stamp
  BEFORE UPDATE OF is_active ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_user_profile_deactivation_stamp();

-- ----------------------------------------------------------------------------
-- 3. Automatic Profile Creation on Registration (Always Data Entry Officer)
--    - Ignores any client-supplied role metadata (blocks public Admin signup)
--    - Remains inactive until email_confirmed_at is set by Supabase Auth
--    - Activates immediately if created with email already confirmed
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_confirmed BOOLEAN := (NEW.email_confirmed_at IS NOT NULL);
BEGIN
  v_full_name := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), '');
  IF v_full_name IS NULL THEN
    v_full_name := split_part(COALESCE(NEW.email, 'Staff User'), '@', 1);
  END IF;

  INSERT INTO public.user_profiles (
    id,
    email,
    full_name,
    role_code,
    approval_status,
    is_active,
    requested_role_code,
    approved_at,
    updated_at
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    v_full_name,
    'data_entry_officer',
    CASE WHEN v_confirmed THEN 'approved' ELSE 'pending' END,
    v_confirmed,
    NULL,
    CASE WHEN v_confirmed THEN COALESCE(NEW.email_confirmed_at, NOW()) ELSE NULL END,
    NOW()
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 4. Automatic Account Activation Upon Verified Email Confirmation
--    - Fires when Supabase Auth transitions email_confirmed_at from NULL -> timestamp
--    - Preserves existing Super Administrator / Administrator roles
--    - Assigns data_entry_officer for all standard registrations
--    - NEVER reactivates previously deactivated, disabled, or rejected accounts
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_auth_user_email_confirmed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_activated_role TEXT;
BEGIN
  IF OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL THEN
    v_full_name := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), '');
    IF v_full_name IS NULL THEN
      v_full_name := split_part(COALESCE(NEW.email, 'Staff User'), '@', 1);
    END IF;

    INSERT INTO public.user_profiles (
      id,
      email,
      full_name,
      role_code,
      approval_status,
      is_active,
      requested_role_code,
      approved_at,
      updated_at
    )
    VALUES (
      NEW.id,
      COALESCE(NEW.email, ''),
      v_full_name,
      'data_entry_officer',
      'approved',
      TRUE,
      NULL,
      COALESCE(NEW.email_confirmed_at, NOW()),
      NOW()
    )
    ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(NULLIF(EXCLUDED.email, ''), public.user_profiles.email),
        role_code = CASE
          WHEN public.user_profiles.role_code IN ('super_admin', 'admin')
            THEN public.user_profiles.role_code
          ELSE 'data_entry_officer'
        END,
        approval_status = 'approved',
        is_active = TRUE,
        requested_role_code = NULL,
        approved_at = COALESCE(public.user_profiles.approved_at, NEW.email_confirmed_at, NOW()),
        updated_at = NOW()
    WHERE public.user_profiles.deactivated_at IS NULL
      AND public.user_profiles.approval_status = 'pending'
    RETURNING role_code INTO v_activated_role;

    IF v_activated_role IS NOT NULL THEN
      INSERT INTO public.audit_logs (
        environment,
        actor_user_id,
        action,
        entity_type,
        entity_id,
        summary,
        metadata
      )
      VALUES (
        'production',
        NEW.id,
        'staff_email_confirmed_activated',
        'user_profiles',
        NEW.id,
        format('Staff account auto-activated after email confirmation (%s).', COALESCE(NEW.email, NEW.id::TEXT)),
        jsonb_build_object('role_code', v_activated_role, 'email_confirmed_at', NEW.email_confirmed_at)
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_email_confirmed();

-- ----------------------------------------------------------------------------
-- 5. Authenticated Profile Sync Helper (Server-Verified Safety Net)
--    - Callable by the signed-in user to guarantee profile activation once
--      auth.users.email_confirmed_at is verified on the server.
--    - Never grants Admin / Super Admin and never reactivates deactivated users.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_confirmed_profile()
RETURNS public.user_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth_email TEXT;
  v_auth_name TEXT;
  v_confirmed_at TIMESTAMPTZ;
  v_profile public.user_profiles;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT
    u.email,
    NULLIF(BTRIM(COALESCE(u.raw_user_meta_data->>'full_name', '')), ''),
    u.email_confirmed_at
  INTO v_auth_email, v_auth_name, v_confirmed_at
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_confirmed_at IS NOT NULL THEN
    INSERT INTO public.user_profiles (
      id,
      email,
      full_name,
      role_code,
      approval_status,
      is_active,
      requested_role_code,
      approved_at,
      updated_at
    )
    VALUES (
      v_uid,
      COALESCE(v_auth_email, ''),
      COALESCE(v_auth_name, split_part(COALESCE(v_auth_email, 'Staff User'), '@', 1)),
      'data_entry_officer',
      'approved',
      TRUE,
      NULL,
      v_confirmed_at,
      NOW()
    )
    ON CONFLICT (id) DO UPDATE
    SET role_code = CASE
          WHEN public.user_profiles.role_code IN ('super_admin', 'admin')
            THEN public.user_profiles.role_code
          ELSE 'data_entry_officer'
        END,
        approval_status = 'approved',
        is_active = TRUE,
        requested_role_code = NULL,
        approved_at = COALESCE(public.user_profiles.approved_at, v_confirmed_at, NOW()),
        updated_at = NOW()
    WHERE public.user_profiles.approval_status = 'pending'
      AND public.user_profiles.deactivated_at IS NULL;
  END IF;

  SELECT * INTO v_profile FROM public.user_profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_confirmed_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_confirmed_profile() TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Safe One-Time Backfill for Existing Confirmed Pending Accounts
--    - Activates any existing email-confirmed users still stuck in pending status
--    - Preserves all existing Super Admins, Admins, active officers, and
--      explicitly deactivated accounts (deactivated_at IS NOT NULL or
--      already approved but manually set to is_active = FALSE).
-- ----------------------------------------------------------------------------
UPDATE public.user_profiles up
SET role_code = CASE
      WHEN up.role_code IN ('super_admin', 'admin') THEN up.role_code
      ELSE 'data_entry_officer'
    END,
    approval_status = 'approved',
    is_active = TRUE,
    requested_role_code = NULL,
    approved_at = COALESCE(up.approved_at, au.email_confirmed_at, NOW()),
    updated_at = NOW()
FROM auth.users au
WHERE up.id = au.id
  AND au.email_confirmed_at IS NOT NULL
  AND up.approval_status = 'pending'
  AND up.deactivated_at IS NULL;

-- ----------------------------------------------------------------------------
-- 7. Simplified manage_staff_account RPC (Protected Against Privilege Escalation)
--    - Supports role updates and immediate deactivation / reactivation
--    - Never resets deactivated accounts to pending status
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_staff_account(
  p_target_user_id UUID,
  p_role_code TEXT,
  p_approval_status TEXT DEFAULT 'approved',
  p_is_active BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role TEXT := public.get_my_active_role();
  v_target public.user_profiles;
  v_effective_approval TEXT := 'approved';
BEGIN
  IF v_caller_role NOT IN ('super_admin', 'admin') THEN
    RAISE EXCEPTION 'Unauthorised: Admin privileges required.';
  END IF;

  IF p_role_code NOT IN ('public_viewer', 'data_entry_officer', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'Invalid role specified.';
  END IF;

  SELECT * INTO v_target FROM public.user_profiles WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found.';
  END IF;

  -- Prevent Administrators from promoting to or modifying Super Administrators
  IF v_caller_role = 'admin' AND (v_target.role_code = 'super_admin' OR p_role_code = 'super_admin') THEN
    RAISE EXCEPTION 'Privilege escalation blocked: Only a Super Administrator can manage Super Administrator accounts.';
  END IF;

  IF p_approval_status IN ('approved', 'rejected') THEN
    v_effective_approval := p_approval_status;
  END IF;

  IF p_is_active = TRUE THEN
    v_effective_approval := 'approved';
  END IF;

  UPDATE public.user_profiles
  SET role_code = p_role_code,
      approval_status = v_effective_approval,
      is_active = p_is_active,
      requested_role_code = NULL,
      approved_by = CASE WHEN v_effective_approval = 'approved' THEN COALESCE(approved_by, auth.uid()) ELSE approved_by END,
      approved_at = CASE WHEN v_effective_approval = 'approved' AND approved_at IS NULL THEN NOW() ELSE approved_at END,
      deactivated_by = CASE WHEN p_is_active = FALSE THEN auth.uid() ELSE NULL END,
      deactivated_at = CASE WHEN p_is_active = FALSE THEN NOW() ELSE NULL END,
      updated_at = NOW()
  WHERE id = p_target_user_id;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    'production',
    auth.uid(),
    'staff_account_updated',
    'user_profiles',
    p_target_user_id,
    format('Updated staff account (%s): role=%s, active=%s.', v_target.email, p_role_code, p_is_active),
    jsonb_build_object('role_code', p_role_code, 'is_active', p_is_active)
  );

  RETURN jsonb_build_object('updated', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.manage_staff_account(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_staff_account(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

-- Refresh PostgREST schema cache so new RPCs are immediately callable
NOTIFY pgrst, 'reload schema';

COMMIT;
