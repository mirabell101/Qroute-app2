-- ============================================================================
-- Migration: Automatic temporary ban and mute expiration
-- ============================================================================

-- 1. Partial indexes for fast expiration lookups
CREATE INDEX IF NOT EXISTS idx_user_moderation_active_temp_ban
  ON public.user_moderation (ban_expires_at)
  WHERE is_banned = true
    AND is_permanent_ban = false
    AND ban_expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_moderation_active_temp_mute
  ON public.user_moderation (mute_expires_at)
  WHERE is_muted = true
    AND mute_expires_at IS NOT NULL;

-- 2. Atomic, idempotent expiration RPC for service_role / scheduled execution
CREATE OR REPLACE FUNCTION public.expire_user_moderation_restrictions()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_category_id uuid;
  v_row public.user_moderation%ROWTYPE;
  v_ban_expired boolean;
  v_mute_expired boolean;
  v_target_label text;
  v_expired_bans_count integer := 0;
  v_expired_mutes_count integer := 0;
  v_expired_ban_user_ids text[] := ARRAY[]::text[];
  v_expired_mute_user_ids text[] := ARRAY[]::text[];
BEGIN
  SELECT id
  INTO v_category_id
  FROM public.admin_action_categories
  WHERE category_key = 'moderation'
    AND is_active = true
  LIMIT 1;

  FOR v_row IN
    SELECT *
    FROM public.user_moderation
    WHERE (
      is_banned = true
      AND is_permanent_ban = false
      AND ban_expires_at IS NOT NULL
      AND ban_expires_at <= v_now
    )
    OR (
      is_muted = true
      AND mute_expires_at IS NOT NULL
      AND mute_expires_at <= v_now
    )
    FOR UPDATE SKIP LOCKED
  LOOP
    v_ban_expired :=
      v_row.is_banned = true
      AND v_row.is_permanent_ban = false
      AND v_row.ban_expires_at IS NOT NULL
      AND v_row.ban_expires_at <= v_now;

    v_mute_expired :=
      v_row.is_muted = true
      AND v_row.mute_expires_at IS NOT NULL
      AND v_row.mute_expires_at <= v_now;

    UPDATE public.user_moderation
    SET
      is_banned = CASE WHEN v_ban_expired THEN false ELSE is_banned END,
      banned_at = CASE WHEN v_ban_expired THEN NULL ELSE banned_at END,
      ban_reason = CASE WHEN v_ban_expired THEN NULL ELSE ban_reason END,
      banned_by = CASE WHEN v_ban_expired THEN NULL ELSE banned_by END,
      is_permanent_ban = CASE WHEN v_ban_expired THEN false ELSE is_permanent_ban END,
      ban_expires_at = CASE WHEN v_ban_expired THEN NULL ELSE ban_expires_at END,
      expires_at = CASE WHEN v_ban_expired THEN NULL ELSE expires_at END,
      is_muted = CASE WHEN v_mute_expired THEN false ELSE is_muted END,
      muted_at = CASE WHEN v_mute_expired THEN NULL ELSE muted_at END,
      mute_reason = CASE WHEN v_mute_expired THEN NULL ELSE mute_reason END,
      muted_by = CASE WHEN v_mute_expired THEN NULL ELSE muted_by END,
      mute_expires_at = CASE WHEN v_mute_expired THEN NULL ELSE mute_expires_at END,
      updated_at = v_now
    WHERE user_id = v_row.user_id;

    SELECT COALESCE(NULLIF(trim(display_name), ''), NULLIF(trim(username), ''), v_row.user_id::text)
    INTO v_target_label
    FROM public.profiles
    WHERE id = v_row.user_id
    LIMIT 1;

    v_target_label := COALESCE(v_target_label, v_row.user_id::text);

    IF v_ban_expired THEN
      v_expired_bans_count := v_expired_bans_count + 1;
      v_expired_ban_user_ids := array_append(v_expired_ban_user_ids, v_row.user_id::text);

      IF v_category_id IS NOT NULL AND v_row.banned_by IS NOT NULL THEN
        INSERT INTO public.admin_audit_logs (
          admin_user_id,
          admin_display_name,
          admin_username,
          category_id,
          action_key,
          action_title,
          description,
          target_type,
          target_id,
          target_label,
          metadata,
          occurred_at
        )
        VALUES (
          v_row.banned_by,
          'System (Auto-Expiration)',
          NULL,
          v_category_id,
          'user_ban_expired',
          'User temporary ban expired',
          format('Temporary ban for %s expired automatically.', v_target_label),
          'user',
          v_row.user_id::text,
          v_target_label,
          jsonb_build_object(
            'automatic', true,
            'action', 'ban_expired',
            'reason', v_row.ban_reason,
            'issuedBy', v_row.banned_by,
            'bannedAt', v_row.banned_at,
            'banExpiresAt', v_row.ban_expires_at,
            'expiredAt', v_now
          ),
          v_now
        );
      END IF;
    END IF;

    IF v_mute_expired THEN
      v_expired_mutes_count := v_expired_mutes_count + 1;
      v_expired_mute_user_ids := array_append(v_expired_mute_user_ids, v_row.user_id::text);

      IF v_category_id IS NOT NULL AND v_row.muted_by IS NOT NULL THEN
        INSERT INTO public.admin_audit_logs (
          admin_user_id,
          admin_display_name,
          admin_username,
          category_id,
          action_key,
          action_title,
          description,
          target_type,
          target_id,
          target_label,
          metadata,
          occurred_at
        )
        VALUES (
          v_row.muted_by,
          'System (Auto-Expiration)',
          NULL,
          v_category_id,
          'user_mute_expired',
          'User temporary mute expired',
          format('Temporary mute for %s expired automatically.', v_target_label),
          'user',
          v_row.user_id::text,
          v_target_label,
          jsonb_build_object(
            'automatic', true,
            'action', 'mute_expired',
            'reason', v_row.mute_reason,
            'issuedBy', v_row.muted_by,
            'mutedAt', v_row.muted_at,
            'muteExpiresAt', v_row.mute_expires_at,
            'expiredAt', v_now
          ),
          v_now
        );
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'expiredBansCount', v_expired_bans_count,
    'expiredMutesCount', v_expired_mutes_count,
    'expiredBanUserIds', to_jsonb(v_expired_ban_user_ids),
    'expiredMuteUserIds', to_jsonb(v_expired_mute_user_ids),
    'processedAt', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.expire_user_moderation_restrictions() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.expire_user_moderation_restrictions() FROM anon;
REVOKE ALL ON FUNCTION public.expire_user_moderation_restrictions() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.expire_user_moderation_restrictions() TO service_role;

-- ============================================================================
-- Optional pg_cron + pg_net schedule (configure Vault secrets first):
--
-- SELECT vault.create_secret('https://<PROJECT_REF>.supabase.co', 'project_url');
-- SELECT vault.create_secret('<SUPABASE_SECRET_KEY>', 'service_role_key');
--
-- SELECT cron.schedule(
--   'expire-user-moderation-every-5-min',
--   '*/5 * * * *',
--   $$
--   SELECT net.http_post(
--     url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url') || '/functions/v1/expire-user-moderation',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key')
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );
-- ============================================================================
