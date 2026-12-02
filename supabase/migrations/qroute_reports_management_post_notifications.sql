BEGIN;

-- ============================================================================
-- QROUTE REPORTS MANAGEMENT: HIDE-POST NOTIFICATIONS
--
-- Recipients:
--   * the exact community-post author; and
--   * every distinct reporter for that exact post.
--
-- A user who is both author and reporter receives one notification.
-- Only active registered-user accounts are eligible, matching the existing
-- QRoute user-notification triggers.
--
-- The notification trigger only reacts to a moderation audit record carrying
-- metadata.notificationSource = 'reports_management'. The accompanying RPC
-- performs the post visibility update and audit insertion in one transaction,
-- so a notification failure also rolls back that Reports-page hide operation.
-- Existing generic Post Management visibility calls remain on their old path.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. NOTIFY THE AUTHOR AND DISTINCT REPORTERS AFTER THE EXACT AUDIT EVENT
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.notify_reports_management_post_hidden_from_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actual_category_key text;
    v_post_id uuid;
    v_post_title text;
    v_author_id uuid;
    v_distinct_reporter_count integer;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RETURN NEW;
    END IF;

    -- Match only the post-hide event explicitly originating from the
    -- Reports Management workflow.
    IF NEW.action_key IS DISTINCT FROM 'community_post_hidden'
       OR NEW.target_type IS DISTINCT FROM 'community_post'
       OR NEW.metadata ->> 'notificationSource'
            IS DISTINCT FROM 'reports_management'
    THEN
        RETURN NEW;
    END IF;

    -- The moderation category is retained for the admin audit history.
    SELECT category.category_key
    INTO v_actual_category_key
    FROM public.admin_action_categories AS category
    WHERE category.id = NEW.category_id
    LIMIT 1;

    IF v_actual_category_key IS DISTINCT FROM 'moderation' THEN
        RETURN NEW;
    END IF;

    -- Validate the UUID before casting the audit target.
    IF NEW.target_id IS NULL
       OR NEW.target_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN
        RETURN NEW;
    END IF;

    v_post_id := NEW.target_id::uuid;

    SELECT
        post.title,
        post.author_id
    INTO
        v_post_title,
        v_author_id
    FROM public.community_posts AS post
    WHERE post.id = v_post_id;

    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    SELECT pg_catalog.count(DISTINCT report.reporter_id)::integer
    INTO v_distinct_reporter_count
    FROM public.community_reports AS report
    WHERE report.target_type = 'post'
      AND report.post_id = v_post_id;

    -- UNION ALL followed by GROUP BY collapses repeated reports and also
    -- collapses the author/reporter overlap into one recipient row.
    WITH recipient_flags AS (
        SELECT
            v_author_id AS user_id,
            true AS is_author,
            false AS is_reporter

        UNION ALL

        SELECT
            report.reporter_id AS user_id,
            false AS is_author,
            true AS is_reporter
        FROM public.community_reports AS report
        WHERE report.target_type = 'post'
          AND report.post_id = v_post_id
    ),
    recipients AS (
        SELECT
            source.user_id,
            pg_catalog.bool_or(source.is_author) AS is_author,
            pg_catalog.bool_or(source.is_reporter) AS is_reporter
        FROM recipient_flags AS source
        WHERE source.user_id IS NOT NULL
        GROUP BY source.user_id
    )
    INSERT INTO public.user_notifications (
        recipient_user_id,
        category,
        notification_type,
        title,
        message,
        reason,
        related_entity_type,
        related_entity_id,
        metadata,
        deduplication_key,
        created_at
    )
    SELECT
        profile.id,
        'reports_management',
        'reported_post_hidden',
        'Post hidden after review',
        CASE
            WHEN recipient.is_author AND recipient.is_reporter THEN
                pg_catalog.format(
                    'Your post "%s", which you also reported, was hidden after review.',
                    v_post_title
                )
            WHEN recipient.is_author THEN
                pg_catalog.format(
                    'Your post "%s" was hidden after review.',
                    v_post_title
                )
            ELSE
                pg_catalog.format(
                    'A post you reported, "%s", was hidden after review.',
                    v_post_title
                )
        END,
        NULL,
        'community_post',
        v_post_id::text,
        pg_catalog.jsonb_build_object(
            'audit_log_id', NEW.id,
            'action_key', NEW.action_key,
            'notification_source', 'reports_management',
            'post_id', v_post_id,
            'post_title', v_post_title,
            'recipient_is_author', recipient.is_author,
            'recipient_is_reporter', recipient.is_reporter,
            'distinct_reporter_count', v_distinct_reporter_count,
            'occurred_at', NEW.occurred_at
        ),
        'reports_management:post_hidden:audit:' || NEW.id::text,
        NEW.occurred_at
    FROM recipients AS recipient
    INNER JOIN public.profiles AS profile
        ON profile.id = recipient.user_id
    INNER JOIN public.user_roles AS role_row
        ON role_row.user_id = profile.id
    WHERE role_row.role::text = 'registered_user'
      AND COALESCE(profile.is_deleted, false) IS FALSE
    ON CONFLICT (
        recipient_user_id,
        deduplication_key
    )
    DO NOTHING;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.notify_reports_management_post_hidden_from_audit_log()
    OWNER TO postgres;

REVOKE ALL ON FUNCTION public.notify_reports_management_post_hidden_from_audit_log()
    FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zzzzzz_notify_reports_management_post_hidden_audit
    ON public.admin_audit_logs;

CREATE TRIGGER zzzzzz_notify_reports_management_post_hidden_audit
AFTER INSERT ON public.admin_audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.notify_reports_management_post_hidden_from_audit_log();


-- ---------------------------------------------------------------------------
-- 2. ATOMIC REPORTS-PAGE VISIBILITY RPC
--
-- The Express Admin router calls this only when the Reports page explicitly
-- identifies the request source as 'reports_management'. Generic Post
-- Management requests continue using the existing server update + audit path.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_set_reported_post_visibility(
    p_post_id uuid,
    p_is_hidden boolean,
    p_admin_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_admin_role text;
    v_admin_display_name text;
    v_admin_username text;
    v_category_id uuid;
    v_post_title text;
    v_current_is_hidden boolean;
    v_action_key text;
    v_action_title text;
    v_description text;
    v_metadata jsonb;
    v_occurred_at timestamptz;
    v_audit_id uuid;
BEGIN
    -- This function is reserved for the trusted Express server, which passes
    -- the verified administrator ID from the existing requireAdmin boundary.
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION 'Trusted Reports Management service required.'
            USING ERRCODE = '42501';
    END IF;

    IF p_post_id IS NULL
       OR p_is_hidden IS NULL
       OR p_admin_user_id IS NULL
    THEN
        RAISE EXCEPTION 'A post, visibility value, and administrator are required.'
            USING ERRCODE = '22023';
    END IF;

    SELECT role_row.role::text
    INTO v_admin_role
    FROM public.user_roles AS role_row
    WHERE role_row.user_id = p_admin_user_id
      AND role_row.role::text IN ('admin', 'moderator')
    LIMIT 1;

    IF v_admin_role IS NULL THEN
        RAISE EXCEPTION 'An authorized administrator is required.'
            USING ERRCODE = '42501';
    END IF;

    -- Lock the exact post. Repeating the same visibility action is a no-op:
    -- it must not create another audit event or another notification batch.
    SELECT
        post.title,
        post.is_hidden
    INTO
        v_post_title,
        v_current_is_hidden
    FROM public.community_posts AS post
    WHERE post.id = p_post_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Community post not found.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_current_is_hidden IS NOT DISTINCT FROM p_is_hidden THEN
        RETURN pg_catalog.jsonb_build_object(
            'success', true,
            'updated', false,
            'post_id', p_post_id,
            'is_hidden', p_is_hidden,
            'notification_count', 0
        );
    END IF;

    UPDATE public.community_posts AS post
    SET is_hidden = p_is_hidden
    WHERE post.id = p_post_id;

    SELECT category.id
    INTO v_category_id
    FROM public.admin_action_categories AS category
    WHERE category.category_key = 'moderation'
      AND category.is_active IS TRUE
    LIMIT 1;

    IF v_category_id IS NULL THEN
        RAISE EXCEPTION 'The moderation audit category is unavailable.';
    END IF;

    SELECT
        profile.display_name,
        profile.username
    INTO
        v_admin_display_name,
        v_admin_username
    FROM public.profiles AS profile
    WHERE profile.id = p_admin_user_id;

    v_admin_display_name := COALESCE(
        NULLIF(pg_catalog.btrim(v_admin_display_name), ''),
        NULLIF(pg_catalog.btrim(v_admin_username), ''),
        CASE
            WHEN v_admin_role = 'moderator' THEN 'Moderator'
            ELSE 'Administrator'
        END
    );

    v_action_key := CASE
        WHEN p_is_hidden THEN 'community_post_hidden'
        ELSE 'community_post_unhidden'
    END;

    v_action_title := CASE
        WHEN p_is_hidden THEN 'Community post hidden'
        ELSE 'Community post restored'
    END;

    v_description := CASE
        WHEN p_is_hidden THEN 'Hid community post ' || p_post_id::text || '.'
        ELSE 'Restored community post ' || p_post_id::text || '.'
    END;

    v_metadata := pg_catalog.jsonb_build_object(
        'postId', p_post_id,
        'isHidden', p_is_hidden
    );

    -- This exact marker is what scopes notifications to Reports Management.
    -- Restore actions deliberately do not carry the notification marker.
    IF p_is_hidden THEN
        v_metadata := v_metadata || pg_catalog.jsonb_build_object(
            'notificationSource', 'reports_management'
        );
    END IF;

    v_occurred_at := pg_catalog.clock_timestamp();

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
        p_admin_user_id,
        v_admin_display_name,
        v_admin_username,
        v_category_id,
        v_action_key,
        v_action_title,
        v_description,
        'community_post',
        p_post_id::text,
        'Post ' || p_post_id::text,
        v_metadata,
        v_occurred_at
    )
    RETURNING id INTO v_audit_id;

    -- The AFTER INSERT audit trigger inserts recipient-specific notifications
    -- inside this same transaction. Any insert failure rolls back the post
    -- visibility change and audit row as well.
    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'updated', true,
        'post_id', p_post_id,
        'is_hidden', p_is_hidden,
        'audit_log_id', v_audit_id
    );
END;
$function$;

ALTER FUNCTION public.admin_set_reported_post_visibility(uuid, boolean, uuid)
    OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_set_reported_post_visibility(uuid, boolean, uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_set_reported_post_visibility(uuid, boolean, uuid)
    TO service_role;

COMMIT;
