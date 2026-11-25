CREATE OR REPLACE FUNCTION public.changelog_trigger_func()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_old_data jsonb;
    v_new_data jsonb;
    v_diff jsonb;
    v_pk_value TEXT;
    v_diff_keys text[];
    v_actor_type text;
    v_actor_id text;
    v_actor_type_enum "RequestSource";
    v_organization_id text;
    v_row jsonb;
BEGIN
    v_actor_type := NULLIF(current_setting('brokkr.actor_type', true), '');
    IF v_actor_type IS NOT NULL AND EXISTS (
        SELECT 1 FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'RequestSource' AND e.enumlabel = v_actor_type
    ) THEN
        v_actor_id := NULLIF(current_setting('brokkr.actor_id', true), '');
        v_actor_type_enum := v_actor_type::"RequestSource";
    ELSE
        v_actor_id := session_user;
        v_actor_type_enum := 'DATABASE';
    END IF;

    v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
    IF v_row ? 'organizationId' THEN
        v_organization_id := NULLIF(v_row->>'organizationId', '');
    ELSE
        v_organization_id := NULLIF(current_setting('brokkr.organization_id', true), '');
    END IF;

    IF (TG_OP = 'UPDATE') THEN
        v_old_data := row_to_json(OLD)::jsonb;
        v_new_data := row_to_json(NEW)::jsonb;
        v_diff := json_diff(v_new_data, v_old_data);
        v_pk_value := COALESCE((v_old_data->>'id'), 'unknown');

        IF (v_diff = '{}' OR v_diff IS NULL) THEN
            RETURN NULL;
        END IF;

        v_diff_keys := ARRAY(SELECT jsonb_object_keys(v_diff));
        IF array_length(v_diff_keys, 1) = 1 AND v_diff_keys[1] = 'updatedAt' THEN
            RETURN NULL;
        END IF;

        INSERT INTO "Changelog" ("id", "tableName", "pk", "before", "after", "diff", "organizationId", "actorId", "actorType", "createdAt")
        VALUES (
            gen_random_uuid(),
            TG_TABLE_NAME::TEXT,
            v_pk_value::UUID,
            v_old_data,
            v_new_data,
            v_diff,
            v_organization_id,
            v_actor_id,
            v_actor_type_enum,
            CURRENT_TIMESTAMP
        );
        RETURN NEW;

    ELSIF (TG_OP = 'DELETE') THEN
        v_old_data := row_to_json(OLD)::jsonb;
        v_pk_value := COALESCE((v_old_data->>'id'), 'unknown');

        INSERT INTO "Changelog" ("id", "tableName", "pk", "before", "after", "diff", "organizationId", "actorId", "actorType", "createdAt")
        VALUES (
            gen_random_uuid(),
            TG_TABLE_NAME::TEXT,
            v_pk_value::UUID,
            v_old_data,
            '{}'::jsonb,
            v_old_data,
            v_organization_id,
            v_actor_id,
            v_actor_type_enum,
            CURRENT_TIMESTAMP
        );
        RETURN OLD;

    ELSIF (TG_OP = 'INSERT') THEN
        v_new_data := row_to_json(NEW)::jsonb;
        v_pk_value := COALESCE((v_new_data->>'id'), 'unknown');

        INSERT INTO "Changelog" ("id", "tableName", "pk", "before", "after", "diff", "organizationId", "actorId", "actorType", "createdAt")
        VALUES (
            gen_random_uuid(),
            TG_TABLE_NAME::TEXT,
            v_pk_value::UUID,
            '{}'::jsonb,
            v_new_data,
            v_new_data,
            v_organization_id,
            v_actor_id,
            v_actor_type_enum,
            CURRENT_TIMESTAMP
        );
        RETURN NEW;

    ELSE
        RAISE WARNING '[CHANGELOG_TRIGGER_FUNC] - Other action occurred: %, at %', TG_OP, now();
        RETURN NULL;
    END IF;
END;
$function$
;
