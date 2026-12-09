import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth/server";
import { getDb } from "@/db";
import { publicEnergyFacts, sourceDocuments } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const [facts, documents] = await Promise.all([
    db.select().from(publicEnergyFacts),
    db
      .select({
        title: sourceDocuments.title,
        sourceUrl: sourceDocuments.sourceUrl,
        reportingPeriodStart: sourceDocuments.reportingPeriodStart,
        reportingPeriodEnd: sourceDocuments.reportingPeriodEnd,
        publishedAt: sourceDocuments.publishedAt,
        ingestedAt: sourceDocuments.ingestedAt,
        validationStatus: sourceDocuments.validationStatus,
      })
      .from(sourceDocuments)
      .where(eq(sourceDocuments.validationStatus, "validated"))
      .limit(1),
  ]);

  const value = (key: string) => {
    const fact = facts.find((item) => item.metricKey === key);
    return fact ? Number(fact.metricValue) : null;
  };

  const grouped = (key: string) =>
    facts
      .filter((item) => item.metricKey === key)
      .map((item) => ({
        name: item.category ?? item.geography,
        value: Number(item.metricValue),
        unit: item.unit,
        periodStart: item.periodStart,
        periodEnd: item.periodEnd,
        sourcePage: item.sourcePage,
      }));

  const source = documents[0];
  return NextResponse.json({
    dataStatus: "historical",
    periodLabel: "FY 2025/26",
    source: source
      ? {
          title: source.title,
          url: source.sourceUrl,
          publishedAt: source.publishedAt,
          ingestedAt: source.ingestedAt,
          validationStatus: source.validationStatus,
        }
      : null,
    metrics: {
      peakDemandMw: value("peak_demand"),
      totalGenerationGwh: value("total_energy_generated"),
      importsGwh: value("electricity_imports"),
      installedCapacityMw: value("installed_generation_capacity"),
      connectedCustomers: value("connected_customers"),
    },
    demandTrend: grouped("monthly_peak_demand").map((item) => ({
      month: item.name,
      demandMw: item.value,
    })),
    generationMix: grouped("generation_share").map((item) => ({
      source: item.name,
      share: item.value,
    })),
    generationBySource: grouped("generation_by_source").map((item) => ({
      source: item.name,
      generationGwh: item.value,
    })),
    regionalConsumption: grouped("regional_consumption").map((item) => ({
      region: item.name,
      consumptionGwh: item.value,
    })),
    customerCategories: grouped("customer_category_consumption").map((item) => ({
      category: item.name,
      consumptionGwh: item.value,
    })),
    importOrigins: grouped("electricity_imports_by_country").map((item) => ({
      origin: item.name,
      importsGwh: item.value,
    })),
  }, {
    headers: {
      "Cache-Control": "private, max-age=300, stale-while-revalidate=600",
    },
  });
}
