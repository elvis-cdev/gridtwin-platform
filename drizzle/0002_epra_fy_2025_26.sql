-- Published historical dataset extracted from EPRA's FY 2025/26 report.
-- Source: https://epra.go.ke/sites/default/files/2026-09/Energy%20%26%20Petroleum%20Statistics%20Report%202026.pdf
-- The figures are historical report values, not live grid telemetry.

CREATE TABLE public.public_energy_facts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source_document_id uuid NOT NULL REFERENCES public.source_documents(id) ON DELETE RESTRICT,
 metric_key text NOT NULL,
 metric_label text NOT NULL,
 geography text NOT NULL DEFAULT 'Kenya',
 category text,
 metric_value numeric(20,6) NOT NULL,
 unit text NOT NULL,
 period_start date NOT NULL,
 period_end date NOT NULL,
 data_status text NOT NULL DEFAULT 'historical' CHECK (data_status IN ('historical','estimated','forecast','live')),
 quality_status text NOT NULL DEFAULT 'validated' CHECK (quality_status IN ('unverified','validated','rejected')),
 source_page integer,
 source_note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (source_document_id,metric_key,geography,category,unit,period_start,period_end)
);
CREATE INDEX public_energy_facts_metric_period_idx ON public.public_energy_facts(metric_key,period_start,period_end);
CREATE INDEX public_energy_facts_geo_idx ON public.public_energy_facts(geography,metric_key);
ALTER TABLE public.public_energy_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_energy_facts FORCE ROW LEVEL SECURITY;
CREATE POLICY public_energy_facts_read_all ON public.public_energy_facts FOR SELECT USING (true);

INSERT INTO public.data_sources (organization_id,name,publisher,source_url,source_type,status,last_checked_at)
VALUES (NULL,'EPRA Energy & Petroleum Statistics Reports','Energy and Petroleum Regulatory Authority (EPRA)','https://epra.go.ke/statistics-0','report','healthy',now())
ON CONFLICT DO NOTHING;

INSERT INTO public.source_documents (
 data_source_id,organization_id,title,source_url,reporting_period_start,reporting_period_end,published_at,ingested_at,ingestion_status,validation_status
)
SELECT id,NULL,'Energy & Petroleum Statistics Report for the year ended 30 June 2026',
'https://epra.go.ke/sites/default/files/2026-09/Energy%20%26%20Petroleum%20Statistics%20Report%202026.pdf',
'2025-07-01T00:00:00Z','2026-06-30T23:59:59Z','2026-09-28T00:00:00Z',now(),'ingested','validated'
FROM public.data_sources WHERE source_url='https://epra.go.ke/statistics-0'
AND NOT EXISTS (SELECT 1 FROM public.source_documents d WHERE d.source_url='https://epra.go.ke/sites/default/files/2026-09/Energy%20%26%20Petroleum%20Statistics%20Report%202026.pdf');

INSERT INTO public.public_energy_facts
(source_document_id,metric_key,metric_label,geography,category,metric_value,unit,period_start,period_end,data_status,quality_status,source_page,source_note)
SELECT d.id,v.metric_key,v.metric_label,v.geography,v.category,v.metric_value,v.unit,v.period_start::date,v.period_end::date,'historical','validated',v.source_page,v.source_note
FROM public.source_documents d
CROSS JOIN (VALUES
('peak_demand','Recorded annual peak demand','Kenya',NULL::text,2514.28,'MW','2026-06-29','2026-06-29',16,'New system peak reported on 29 June 2026'),
('total_energy_generated','Total electricity generated','Kenya',NULL::text,15692.81,'GWh','2025-07-01','2026-06-30',9,'Annual total reported in the year-at-a-glance section'),
('installed_generation_capacity','Total installed generation capacity','Kenya',NULL::text,3987.20,'MW','2025-07-01','2026-06-30',13,'Installed capacity as at June 2026'),
('connected_customers','Cumulative grid-connected customers','Kenya',NULL::text,10432707,'customers','2025-07-01','2026-06-30',16,'Cumulative grid-connected customers at year end'),
('electricity_imports','Total electricity imports','Kenya',NULL::text,1913.66,'GWh','2025-07-01','2026-06-30',15,'Total imported electricity during FY 2025/26'),
('generation_by_source','Electricity generation by source','Kenya','Geothermal',6420.51,'GWh','2025-07-01','2026-06-30',15,'Reported generation by source'),
('generation_by_source','Electricity generation by source','Kenya','Hydro',3554.31,'GWh','2025-07-01','2026-06-30',15,'Reported generation by source'),
('generation_by_source','Electricity generation by source','Kenya','Wind',1931.72,'GWh','2025-07-01','2026-06-30',15,'Reported generation by source'),
('generation_by_source','Electricity generation by source','Kenya','Imports',1913.66,'GWh','2025-07-01','2026-06-30',15,'Reported imported electricity'),
('generation_by_source','Electricity generation by source','Kenya','Thermal',1309.42,'GWh','2025-07-01','2026-06-30',15,'Reported generation by source'),
('generation_share','Share of electricity supply by source','Kenya','Geothermal',40.91,'%','2025-07-01','2026-06-30',15,'EPRA reported energy mix'),
('generation_share','Share of electricity supply by source','Kenya','Hydro',22.65,'%','2025-07-01','2026-06-30',15,'EPRA reported energy mix'),
('generation_share','Share of electricity supply by source','Kenya','Wind',12.31,'%','2025-07-01','2026-06-30',15,'EPRA reported energy mix'),
('generation_share','Share of electricity supply by source','Kenya','Thermal',8.34,'%','2025-07-01','2026-06-30',15,'EPRA reported energy mix'),
('generation_share','Share of electricity supply by source','Kenya','Imports',12.19,'%','2025-07-01','2026-06-30',15,'EPRA reported energy mix'),
('generation_share','Share of electricity supply by source','Kenya','Solar',3.00,'%','2025-07-01','2026-06-30',15,'Utility-scale solar share reported by EPRA'),
('generation_share','Share of electricity supply by source','Kenya','Off-grid',0.58,'%','2025-07-01','2026-06-30',15,'Off-grid share reported by EPRA'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','Nairobi',5465.36,'GWh','2025-07-01','2026-06-30',18,'43.92 percent of national electricity consumption'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','Coast',2087.62,'GWh','2025-07-01','2026-06-30',18,'17.74 percent of national electricity consumption'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','North Eastern',1411.66,'GWh','2025-07-01','2026-06-30',18,'Regional electricity sales'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','Central Rift',1176.45,'GWh','2025-07-01','2026-06-30',18,'Regional electricity sales'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','Mt. Kenya',813.50,'GWh','2025-07-01','2026-06-30',18,'Regional electricity sales'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','West Kenya',655.14,'GWh','2025-07-01','2026-06-30',18,'Regional electricity sales'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','North Rift',574.85,'GWh','2025-07-01','2026-06-30',18,'Regional electricity sales'),
('regional_consumption','Electricity consumption by KPLC region','Kenya','South Nyanza',260.12,'GWh','2025-07-01','2026-06-30',18,'Regional electricity sales'),
('customer_category_consumption','Electricity consumption by customer category','Kenya','Industrial',5920.06,'GWh','2025-07-01','2026-06-30',17,'Large commercial and industrial consumers'),
('customer_category_consumption','Electricity consumption by customer category','Kenya','Domestic',4327.07,'GWh','2025-07-01','2026-06-30',17,'Domestic consumers'),
('customer_category_consumption','Electricity consumption by customer category','Kenya','Small commercial (SMEs)',2012.17,'GWh','2025-07-01','2026-06-30',17,'Small commercial consumers'),
('customer_category_consumption','Electricity consumption by customer category','Kenya','Street Lighting',173.17,'GWh','2025-07-01','2026-06-30',17,'Street lighting'),
('customer_category_consumption','Electricity consumption by customer category','Kenya','E-Mobility',12.25,'GWh','2025-07-01','2026-06-30',17,'Electric mobility'),
('monthly_peak_demand','Monthly peak demand','Kenya','Jul-25',2362,'MW','2025-07-01','2025-07-31',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Aug-25',2392,'MW','2025-08-01','2025-08-31',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Sep-25',2391,'MW','2025-09-01','2025-09-30',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Oct-25',2412,'MW','2025-10-01','2025-10-31',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Nov-25',2419,'MW','2025-11-01','2025-11-30',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Dec-25',2439,'MW','2025-12-01','2025-12-31',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Jan-26',2444,'MW','2026-01-01','2026-01-31',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Feb-26',2443,'MW','2026-02-01','2026-02-28',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Mar-26',2428,'MW','2026-03-01','2026-03-31',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Apr-26',2436,'MW','2026-04-01','2026-04-30',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','May-26',2433,'MW','2026-05-01','2026-05-31',16,'Chart values rounded as displayed in EPRA report'),
('monthly_peak_demand','Monthly peak demand','Kenya','Jun-26',2514,'MW','2026-06-01','2026-06-30',16,'Chart values rounded as displayed in EPRA report'),
('peak_demand_by_financial_year','Annual peak demand by financial year','Kenya','2021/22',2057,'MW','2021-07-01','2022-06-30',16,'Rounded values transcribed from EPRA figure 2.5'),
('peak_demand_by_financial_year','Annual peak demand by financial year','Kenya','2022/23',2149,'MW','2022-07-01','2023-06-30',16,'Rounded values transcribed from EPRA figure 2.5'),
('peak_demand_by_financial_year','Annual peak demand by financial year','Kenya','2023/24',2177,'MW','2023-07-01','2024-06-30',16,'Rounded values transcribed from EPRA figure 2.5'),
('peak_demand_by_financial_year','Annual peak demand by financial year','Kenya','2024/25',2316,'MW','2024-07-01','2025-06-30',16,'Rounded values transcribed from EPRA figure 2.5'),
('peak_demand_by_financial_year','Annual peak demand by financial year','Kenya','2025/26',2514,'MW','2025-07-01','2026-06-30',16,'Rounded values transcribed from EPRA figure 2.5'),
('electricity_imports_by_country','Electricity imports by origin','Kenya','Ethiopia - EEP',1577.66,'GWh','2025-07-01','2026-06-30',15,'Share of total imports: 82.45 percent'),
('electricity_imports_by_country','Electricity imports by origin','Kenya','Uganda',322.06,'GWh','2025-07-01','2026-06-30',15,'Share of total imports: 16.83 percent'),
('electricity_imports_by_country','Electricity imports by origin','Kenya','Tanzania',6.53,'GWh','2025-07-01','2026-06-30',15,'Import volume reported by EPRA'),
('electricity_imports_by_country','Electricity imports by origin','Kenya','Ethiopia - EEU (Moyale)',7.40,'GWh','2025-07-01','2026-06-30',15,'Import volume reported by EPRA')
) AS v(metric_key,metric_label,geography,category,metric_value,unit,period_start,period_end,source_page,source_note)
WHERE d.source_url='https://epra.go.ke/sites/default/files/2026-09/Energy%20%26%20Petroleum%20Statistics%20Report%202026.pdf'
ON CONFLICT DO NOTHING;
