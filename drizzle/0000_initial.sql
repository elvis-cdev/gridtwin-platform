-- GridTwin initial schema. Applied to Neon project weathered-snow-16413620.
-- Auth identity is managed by Neon in neon_auth; application tables live in public.

CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  slug text NOT NULL UNIQUE,
  owner_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','admin','analyst','engineer','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,user_id)
);

CREATE TABLE public.data_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  publisher text NOT NULL,
  source_url text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('report','api','dataset','manual')),
  status text NOT NULL DEFAULT 'discovered' CHECK (status IN ('discovered','configured','healthy','degraded','unavailable','rejected')),
  last_checked_at timestamptz,
  created_by uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.source_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid NOT NULL REFERENCES public.data_sources(id) ON DELETE RESTRICT,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  source_url text NOT NULL,
  checksum_sha256 text,
  reporting_period_start timestamptz,
  reporting_period_end timestamptz,
  published_at timestamptz,
  ingested_at timestamptz,
  ingestion_status text NOT NULL DEFAULT 'discovered' CHECK (ingestion_status IN ('discovered','queued','ingested','failed','rejected')),
  validation_status text NOT NULL DEFAULT 'unverified' CHECK (validation_status IN ('unverified','validated','rejected')),
  created_by uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reporting_period_end IS NULL OR reporting_period_start IS NULL OR reporting_period_end >= reporting_period_start)
);

CREATE TABLE public.energy_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_document_id uuid NOT NULL REFERENCES public.source_documents(id) ON DELETE RESTRICT,
  geography text NOT NULL,
  metric_key text NOT NULL,
  metric_value numeric(20,6) NOT NULL,
  unit text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  data_status text NOT NULL DEFAULT 'historical' CHECK (data_status IN ('live','historical','estimated','forecast','unavailable')),
  quality_status text NOT NULL DEFAULT 'unverified' CHECK (quality_status IN ('unverified','validated','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);

CREATE TABLE public.infrastructure_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  asset_type text NOT NULL CHECK (asset_type IN ('power_station','substation','transformer','transmission_line','distribution_line','tower','other')),
  name text NOT NULL,
  external_reference text,
  latitude numeric(10,7) CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude numeric(10,7) CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  properties jsonb NOT NULL DEFAULT '{}'::jsonb,
  verified boolean NOT NULL DEFAULT false,
  source_document_id uuid REFERENCES public.source_documents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE RESTRICT,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX organization_members_user_idx ON public.organization_members(user_id);
CREATE INDEX data_sources_org_idx ON public.data_sources(organization_id);
CREATE INDEX source_documents_source_idx ON public.source_documents(data_source_id);
CREATE INDEX energy_observations_org_period_idx ON public.energy_observations(organization_id,period_start);
CREATE INDEX energy_observations_metric_geo_idx ON public.energy_observations(metric_key,geography);
CREATE INDEX infrastructure_assets_org_type_idx ON public.infrastructure_assets(organization_id,asset_type);
CREATE INDEX audit_logs_org_created_idx ON public.audit_logs(organization_id,created_at DESC);

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_sources FORCE ROW LEVEL SECURITY;
ALTER TABLE public.source_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.energy_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.energy_observations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.infrastructure_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.infrastructure_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

CREATE POLICY organizations_select_member ON public.organizations FOR SELECT USING (
  owner_user_id = NULLIF(current_setting('app.user_id',true),'')::uuid
  OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = organizations.id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY organizations_insert_owner ON public.organizations FOR INSERT WITH CHECK (owner_user_id = NULLIF(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY organizations_update_owner ON public.organizations FOR UPDATE USING (owner_user_id = NULLIF(current_setting('app.user_id',true),'')::uuid) WITH CHECK (owner_user_id = NULLIF(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY organizations_delete_owner ON public.organizations FOR DELETE USING (owner_user_id = NULLIF(current_setting('app.user_id',true),'')::uuid);

CREATE POLICY organization_members_select_self ON public.organization_members FOR SELECT USING (user_id = NULLIF(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY organization_members_insert_owner ON public.organization_members FOR INSERT WITH CHECK (
  user_id = NULLIF(current_setting('app.user_id',true),'')::uuid
  AND role = 'owner'
  AND EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = organization_members.organization_id AND o.owner_user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);

CREATE POLICY data_sources_select_scope ON public.data_sources FOR SELECT USING (
  organization_id IS NULL
  OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY data_sources_insert_member ON public.data_sources FOR INSERT WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY data_sources_update_member ON public.data_sources FOR UPDATE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
) WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY data_sources_delete_member ON public.data_sources FOR DELETE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);

CREATE POLICY source_documents_select_scope ON public.source_documents FOR SELECT USING (
  organization_id IS NULL
  OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY source_documents_insert_member ON public.source_documents FOR INSERT WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY source_documents_update_member ON public.source_documents FOR UPDATE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
) WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY source_documents_delete_member ON public.source_documents FOR DELETE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);

CREATE POLICY energy_observations_tenant_scope ON public.energy_observations FOR ALL USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = energy_observations.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
) WITH CHECK (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = energy_observations.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);

CREATE POLICY infrastructure_assets_tenant_scope ON public.infrastructure_assets FOR ALL USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = infrastructure_assets.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
) WITH CHECK (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = infrastructure_assets.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);

CREATE POLICY audit_logs_select_member ON public.audit_logs FOR SELECT USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = audit_logs.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY audit_logs_insert_actor ON public.audit_logs FOR INSERT WITH CHECK (
  actor_user_id = NULLIF(current_setting('app.user_id',true),'')::uuid
  AND organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = audit_logs.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
