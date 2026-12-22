-- Local authoring policy bundle, applied transactionally by wa_migrator.
-- No grants to PUBLIC, no provider tables and no table owner as runtime.
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM wa_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA app FROM wa_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON TABLES FROM wa_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON SEQUENCES FROM wa_runtime;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE OR REPLACE FUNCTION app.authoring_subject() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT NULLIF(current_setting('app.auth_subject', true), '')::uuid $$;
REVOKE ALL ON FUNCTION app.authoring_subject() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.authoring_subject() TO wa_runtime;

CREATE OR REPLACE FUNCTION app.authoring_member(target uuid, write_access boolean) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM app.memberships m JOIN app.users u ON u.id=m.user_id
    WHERE m.business_id=target AND u.auth_user_id=app.authoring_subject()
      AND (NOT write_access OR m.role IN ('owner','admin'))
  )
$$;
REVOKE ALL ON FUNCTION app.authoring_member(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.authoring_member(uuid, boolean) TO wa_runtime;

-- Bootstrap is the only operation needing the narrowly scoped definer privilege:
-- the owner membership does not exist until the business is created. Neither the
-- caller nor a client body may supply a user ID, business ID, or membership role.
CREATE OR REPLACE FUNCTION app.authoring_create_business(business_name text)
RETURNS TABLE(id uuid, name text, role text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  owner_id uuid;
  created_id uuid;
  trimmed_name text := btrim(business_name);
BEGIN
  IF app.authoring_subject() IS NULL OR trimmed_name IS NULL OR char_length(trimmed_name) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid authoring business request' USING ERRCODE='42501';
  END IF;
  SELECT u.id INTO owner_id FROM app.users u WHERE u.auth_user_id=app.authoring_subject();
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Verified authoring profile required' USING ERRCODE='42501';
  END IF;
  INSERT INTO app.businesses AS b(name,created_by) VALUES(trimmed_name,owner_id) RETURNING b.id INTO created_id;
  INSERT INTO app.memberships(business_id,user_id,role) VALUES(created_id,owner_id,'owner');
  RETURN QUERY SELECT created_id,trimmed_name,'owner'::text;
END;
$$;
REVOKE ALL ON FUNCTION app.authoring_create_business(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.authoring_create_business(text) TO wa_runtime;

GRANT SELECT (id,auth_user_id,email), INSERT (auth_user_id,email), UPDATE (email) ON app.users TO wa_runtime;
GRANT SELECT (business_id,user_id,role) ON app.memberships TO wa_runtime;
GRANT SELECT (id,name,created_at) ON app.businesses TO wa_runtime;
GRANT SELECT, INSERT (business_id,name,steps), UPDATE (name,steps,revision,updated_at) ON app.flows TO wa_runtime;
GRANT SELECT, INSERT (business_id,flow_id,version,source_revision,name,steps) ON app.flow_versions TO wa_runtime;
GRANT INSERT (auth_user_id,email,phone,name,message,plan,kind) ON app.commercial_requests TO wa_runtime;

DROP POLICY IF EXISTS authoring_user_read ON app.users;
CREATE POLICY authoring_user_read ON app.users FOR SELECT TO wa_runtime
  USING (auth_user_id=app.authoring_subject());
DROP POLICY IF EXISTS authoring_user_insert ON app.users;
CREATE POLICY authoring_user_insert ON app.users FOR INSERT TO wa_runtime
  WITH CHECK (auth_user_id=app.authoring_subject());
DROP POLICY IF EXISTS authoring_user_update ON app.users;
CREATE POLICY authoring_user_update ON app.users FOR UPDATE TO wa_runtime
  USING (auth_user_id=app.authoring_subject()) WITH CHECK (auth_user_id=app.authoring_subject());
DROP POLICY IF EXISTS authoring_membership_read ON app.memberships;
CREATE POLICY authoring_membership_read ON app.memberships FOR SELECT TO wa_runtime
  USING (user_id IN (SELECT u.id FROM app.users u WHERE u.auth_user_id=app.authoring_subject()));
DROP POLICY IF EXISTS authoring_business_read ON app.businesses;
CREATE POLICY authoring_business_read ON app.businesses FOR SELECT TO wa_runtime
  USING (app.authoring_member(id,false));
DROP POLICY IF EXISTS authoring_flow_read ON app.flows;
CREATE POLICY authoring_flow_read ON app.flows FOR SELECT TO wa_runtime USING (app.authoring_member(business_id,false));
DROP POLICY IF EXISTS authoring_flow_insert ON app.flows;
CREATE POLICY authoring_flow_insert ON app.flows FOR INSERT TO wa_runtime WITH CHECK (app.authoring_member(business_id,true));
DROP POLICY IF EXISTS authoring_flow_update ON app.flows;
CREATE POLICY authoring_flow_update ON app.flows FOR UPDATE TO wa_runtime
  USING (app.authoring_member(business_id,true)) WITH CHECK (app.authoring_member(business_id,true));
DROP POLICY IF EXISTS authoring_version_read ON app.flow_versions;
CREATE POLICY authoring_version_read ON app.flow_versions FOR SELECT TO wa_runtime USING (app.authoring_member(business_id,false));
DROP POLICY IF EXISTS authoring_version_insert ON app.flow_versions;
CREATE POLICY authoring_version_insert ON app.flow_versions FOR INSERT TO wa_runtime WITH CHECK (app.authoring_member(business_id,true));
DROP POLICY IF EXISTS authoring_commercial_insert ON app.commercial_requests;
CREATE POLICY authoring_commercial_insert ON app.commercial_requests FOR INSERT TO wa_runtime
  WITH CHECK (
    (kind='contact' AND auth_user_id IS NULL AND plan IS NULL AND app.authoring_subject() IS NULL)
    OR (kind='purchase' AND auth_user_id=app.authoring_subject() AND plan IN ('basic','pro'))
  );
