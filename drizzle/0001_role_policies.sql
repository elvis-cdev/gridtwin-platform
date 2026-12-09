-- GridTwin role-aware row-level security policies.
-- Applied to Neon project weathered-snow-16413620 after the initial baseline.

DROP POLICY data_sources_insert_member ON public.data_sources;
DROP POLICY data_sources_update_member ON public.data_sources;
DROP POLICY data_sources_delete_member ON public.data_sources;
CREATE POLICY data_sources_insert_member ON public.data_sources FOR INSERT WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);
CREATE POLICY data_sources_update_member ON public.data_sources FOR UPDATE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
) WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);
CREATE POLICY data_sources_delete_member ON public.data_sources FOR DELETE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = data_sources.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);

DROP POLICY source_documents_insert_member ON public.source_documents;
DROP POLICY source_documents_update_member ON public.source_documents;
DROP POLICY source_documents_delete_member ON public.source_documents;
CREATE POLICY source_documents_insert_member ON public.source_documents FOR INSERT WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);
CREATE POLICY source_documents_update_member ON public.source_documents FOR UPDATE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
) WITH CHECK (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);
CREATE POLICY source_documents_delete_member ON public.source_documents FOR DELETE USING (
  organization_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = source_documents.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);

DROP POLICY energy_observations_tenant_scope ON public.energy_observations;
CREATE POLICY energy_observations_select_member ON public.energy_observations FOR SELECT USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = energy_observations.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY energy_observations_insert_analyst ON public.energy_observations FOR INSERT WITH CHECK (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = energy_observations.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);
CREATE POLICY energy_observations_update_analyst ON public.energy_observations FOR UPDATE USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = energy_observations.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
) WITH CHECK (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = energy_observations.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);
CREATE POLICY energy_observations_delete_analyst ON public.energy_observations FOR DELETE USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = energy_observations.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','analyst'))
);

DROP POLICY infrastructure_assets_tenant_scope ON public.infrastructure_assets;
CREATE POLICY infrastructure_assets_select_member ON public.infrastructure_assets FOR SELECT USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = infrastructure_assets.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid)
);
CREATE POLICY infrastructure_assets_insert_engineer ON public.infrastructure_assets FOR INSERT WITH CHECK (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = infrastructure_assets.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','engineer'))
);
CREATE POLICY infrastructure_assets_update_engineer ON public.infrastructure_assets FOR UPDATE USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = infrastructure_assets.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','engineer'))
) WITH CHECK (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = infrastructure_assets.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','engineer'))
);
CREATE POLICY infrastructure_assets_delete_engineer ON public.infrastructure_assets FOR DELETE USING (
  organization_id = NULLIF(current_setting('app.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = infrastructure_assets.organization_id AND m.user_id = NULLIF(current_setting('app.user_id',true),'')::uuid AND m.role IN ('owner','admin','engineer'))
);
