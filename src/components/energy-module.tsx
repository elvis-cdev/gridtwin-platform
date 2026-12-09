"use client";

import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, Database, FileBarChart, ShieldCheck, Zap } from "lucide-react";

type EnergyData = {
  metrics: { peakDemandMw: number | null; totalGenerationGwh: number | null; importsGwh: number | null; installedCapacityMw: number | null; connectedCustomers: number | null };
  demandTrend: { month: string; demandMw: number }[];
  generationMix: { source: string; share: number }[];
  generationBySource: { source: string; generationGwh: number }[];
  regionalConsumption: { region: string; consumptionGwh: number }[];
  customerCategories: { category: string; consumptionGwh: number }[];
  importOrigins: { origin: string; importsGwh: number }[];
  periodLabel: string;
  source: { title: string; url: string; publishedAt: string | null; validationStatus: string } | null;
};

const colors = ["#2563eb", "#0d9488", "#8b5cf6", "#f59e0b", "#64748b", "#06b6d4"];
const number = (value: number | null, digits = 1) => value === null ? "—" : value.toLocaleString("en-KE", { maximumFractionDigits: digits });
const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="rounded-xl border border-line bg-white p-5 shadow-panel"><h2 className="text-sm font-bold text-ink">{title}</h2><div className="mt-4">{children}</div></section>;
const Metric = ({ title, value, unit }: { title: string; value: string; unit: string }) => <div className="rounded-xl border border-line bg-white p-5"><p className="text-xs text-slate-500">{title}</p><p className="mt-3 text-2xl font-bold text-ink">{value} <span className="text-xs font-medium text-slate-400">{unit}</span></p></div>;

export default function EnergyModule({ active, data }: { active: string; data: EnergyData | null }) {
  const sourceNote = <p className="mt-4 text-[11px] text-slate-500">Source: {data?.source?.title ?? "EPRA FY 2025/26 published statistics"}. Historical reporting only; these figures are not live SCADA telemetry.</p>;
  if (!data) return <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900"><AlertTriangle className="mb-2" size={20}/>The published energy dataset could not be loaded. Check the energy summary connection before interpreting this module.</div>;

  if (active === "Generation") return <div className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"><Metric title="Total generated" value={number(data.metrics.totalGenerationGwh)} unit="GWh"/><Metric title="Installed capacity" value={number(data.metrics.installedCapacityMw)} unit="MW"/><Metric title="Peak demand" value={number(data.metrics.peakDemandMw)} unit="MW"/></div>
    <div className="grid gap-5 xl:grid-cols-2"><Panel title="Generation by source · GWh"><div className="h-80"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.generationBySource}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="source" tick={{fontSize:11}}/><YAxis/><Tooltip/><Bar dataKey="generationGwh" name="Generation (GWh)" radius={[5,5,0,0]}>{data.generationBySource.map((entry,index)=><Cell key={entry.source} fill={colors[index%colors.length]}/>)}</Bar></BarChart></ResponsiveContainer></div></Panel>
    <Panel title="Reported generation mix"><div className="h-80"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.generationMix} dataKey="share" nameKey="source" outerRadius={105} label={({name,percent})=>name+" "+((percent??0)*100).toFixed(1)+"%"}>{data.generationMix.map((entry,index)=><Cell key={entry.source} fill={colors[index%colors.length]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer></div></Panel></div>{sourceNote}</div>;

  if (active === "Consumption") return <div className="space-y-5"><Panel title="Electricity consumption by KPLC region · GWh"><div className="h-80"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.regionalConsumption} layout="vertical" margin={{left:20,right:24}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number"/><YAxis type="category" dataKey="region" width={115} tick={{fontSize:11}}/><Tooltip/><Bar dataKey="consumptionGwh" name="Consumption (GWh)" fill="#0d9488" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></div></Panel><Panel title="Consumption by customer category · GWh"><div className="h-80"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.customerCategories} layout="vertical" margin={{left:20,right:24}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number"/><YAxis type="category" dataKey="category" width={140} tick={{fontSize:11}}/><Tooltip/><Bar dataKey="consumptionGwh" name="Consumption (GWh)" fill="#2563eb" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></div></Panel>{sourceNote}</div>;

  if (active === "Grid Analytics") return <div className="space-y-5"><div className="grid gap-4 sm:grid-cols-2"><Metric title="Annual generation" value={number(data.metrics.totalGenerationGwh)} unit="GWh"/><Metric title="Electricity imports" value={number(data.metrics.importsGwh)} unit="GWh"/></div><Panel title="Monthly peak-demand trend · MW"><div className="h-80"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.demandTrend}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month" tick={{fontSize:10}}/><YAxis/><Tooltip/><Bar dataKey="demandMw" name="Peak demand (MW)" fill="#4f46e5" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div></Panel><Panel title="Cross-border imports by origin"><div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.importOrigins}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="origin"/><YAxis/><Tooltip/><Bar dataKey="importsGwh" name="Imports (GWh)" fill="#d97706"/></BarChart></ResponsiveContainer></div></Panel>{sourceNote}</div>;

  const descriptions: Record<string,string> = {
    "Infrastructure":"The Kenya infrastructure ingestion service is available from Digital Twin. It discovers KPLC transformer, transmission-station and network GeoJSON resources and stores a validated, organization-scoped snapshot.",
    "Risk & Reliability":"This module currently presents historical indicators only. Outage frequency, asset condition, N-1 contingency and live load-flow risk require validated operational or utility datasets that are not present in the EPRA annual baseline.",
    "Data Sources":"The current energy baseline is sourced from EPRA's FY 2025/26 Energy & Petroleum Statistics Report. Kenya network geometry is sourced separately from ENERGYDATA.INFO datasets attributed to KPLC.",
    "Reports":"Use the workspace Export CSV action to export the validated FY 2025/26 energy baseline. Report scheduling and PDF generation are not yet connected.",
    "Intelligence Assistant":"The assistant is not connected to a production data-query workflow yet. No generated answer should be treated as an operational instruction.",
    "Team & Access":"Workspace membership and role-based access are managed by the organization and authentication services.",
    "Organizations":"Your organization owns its imported infrastructure snapshot and workspace access.",
    "Audit Logs":"Audit event browsing is not yet exposed in this interface.",
    "Settings":"Workspace settings are not yet exposed in this interface."
  };
  const icons: Record<string,typeof Database> = { "Infrastructure":Database,"Risk & Reliability":ShieldCheck,"Data Sources":Database,"Reports":FileBarChart,"Intelligence Assistant":Activity };
  const Icon = icons[active] ?? Zap;
  return <div className="rounded-xl border border-line bg-white p-6 shadow-panel"><div className="flex items-center gap-3"><div className="rounded-xl bg-blue-50 p-3 text-blue-700"><Icon size={21}/></div><div><h2 className="font-bold text-ink">{active}</h2><p className="mt-1 text-xs text-slate-500">Module status · {data.periodLabel}</p></div></div><p className="mt-5 max-w-3xl text-sm leading-7 text-slate-600">{descriptions[active] ?? "This workspace area is managed through the existing organization and access services."}</p>{sourceNote}</div>;
}
