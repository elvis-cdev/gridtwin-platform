import { createHash, randomUUID } from "node:crypto";
import { GetObjectCommand, PutBucketCorsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { getDb } from "@/db";
import { organizationMembers } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DATASETS = [
  { key: "transformers", packageId: "kenya-distribution-transformers", label: "Distribution transformers", expectedGeometry: ["Point"] },
  { key: "stations", packageId: "kenya-transmission-stations", label: "Transmission stations", expectedGeometry: ["Point", "MultiPoint"] },
  { key: "network", packageId: "kenya-kenya-electricity-network", label: "Electricity network", expectedGeometry: ["LineString", "MultiLineString"] },
] as const;

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), organizationId: z.string().uuid() }),
  z.object({ action: z.literal("resource"), organizationId: z.string().uuid(), resourceId: z.string().uuid() }),
]);
const MAX_RESOURCE_BYTES = 150 * 1024 * 1024;
const CKAN_API = "https://energydata.info/api/3/action/package_show";

type CatalogResource = { id: string; name?: string; format?: string; url?: string; size?: number; last_modified?: string | null };
type DatasetMetadata = { key: string; packageId: string; label: string; title: string; catalogueUpdatedAt: string | null; license: string | null };
type ExpectedResource = { id: string; name: string; dataset: string; packageId: string; size: number | null; lastModified: string | null };
type ImportedResource = ExpectedResource & { objectKey: string; bytes: number; checksumSha256: string; featureCount: number; validFeatureCount: number; invalidFeatureCount: number; geometryTypes: string[]; sourceUrl: string };

function getStorage() {
  const endpoint = process.env.AWS_ENDPOINT_URL_S3;
  const region = process.env.AWS_REGION;
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  const bucket = process.env.GRIDTWIN_DATA_BUCKET;
  if (!endpoint || !region || !accessKeyId || !secretAccessKey || !bucket) throw new Error("Infrastructure storage is not configured for this deployment.");
  return { bucket, client: new S3Client({ endpoint, region, forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } }) };
}

async function authorizeOrganization(organizationId: string, write: boolean) {
  const { data: session } = await auth.getSession();
  if (!session?.user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const role = await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${session.user.id}, true)`);
    const [membership] = await tx.select({ role: organizationMembers.role }).from(organizationMembers)
      .where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.userId, session.user.id))).limit(1);
    return membership?.role ?? null;
  });
  if (!role) return { response: NextResponse.json({ error: "You do not have access to this organization." }, { status: 403 }) };
  if (write && !["owner", "admin", "engineer"].includes(role)) {
    return { response: NextResponse.json({ error: "An organization owner, admin or engineer must initialize infrastructure data." }, { status: 403 }) };
  }
  return { user: session.user, role };
}

function validCoordinates(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  if (typeof value[0] === "number") return value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1]) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
  return value.length > 0 && value.every(validCoordinates);
}

function validateGeoJson(input: unknown, expectedGeometry: readonly string[]) {
  if (!input || typeof input !== "object") throw new Error("The source did not return a GeoJSON object.");
  const collection = input as { type?: unknown; features?: unknown };
  if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features)) throw new Error("The source resource is not a GeoJSON FeatureCollection.");
  if (collection.features.length === 0) throw new Error("The GeoJSON resource contains no features.");
  const geometryTypes = new Set<string>();
  let validFeatureCount = 0;
  let invalidFeatureCount = 0;
  for (const rawFeature of collection.features) {
    if (!rawFeature || typeof rawFeature !== "object") { invalidFeatureCount += 1; continue; }
    const feature = rawFeature as { geometry?: { type?: string; coordinates?: unknown; geometries?: unknown[] } | null };
    const geometry = feature.geometry;
    if (!geometry || typeof geometry.type !== "string") { invalidFeatureCount += 1; continue; }
    geometryTypes.add(geometry.type);
    const valid = geometry.type === "GeometryCollection" ? Array.isArray(geometry.geometries) && geometry.geometries.length > 0 : validCoordinates(geometry.coordinates);
    if (valid) validFeatureCount += 1; else invalidFeatureCount += 1;
  }
  if (validFeatureCount === 0) throw new Error("No features have valid geographic coordinates.");
  if (![...geometryTypes].some((type) => expectedGeometry.includes(type))) throw new Error("Unexpected geometry types: " + [...geometryTypes].join(", ") + ".");
  return { featureCount: collection.features.length, validFeatureCount, invalidFeatureCount, geometryTypes: [...geometryTypes] };
}

async function discoverDataset(dataset: (typeof DATASETS)[number]) {
  const response = await fetch(CKAN_API + "?id=" + encodeURIComponent(dataset.packageId), { cache: "no-store", signal: AbortSignal.timeout(25_000), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("EnergyData catalogue request failed for " + dataset.packageId + " (" + response.status + ").");
  const payload = await response.json() as { success?: boolean; error?: { message?: string }; result?: { title?: string; metadata_modified?: string; license_title?: string; resources?: CatalogResource[] } };
  if (!payload.success || !payload.result) throw new Error(payload.error?.message ?? "EnergyData could not find " + dataset.packageId + ".");
  const resources = (payload.result.resources ?? []).filter((resource) => String(resource.format ?? "").toLowerCase() === "geojson" && resource.id && resource.url)
    .filter((resource, index, all) => all.findIndex((item) => item.id === resource.id) === index);
  if (!resources.length) throw new Error("No GeoJSON resources were published for " + dataset.packageId + ".");
  return { metadata: payload.result, resources };
}

async function readJsonObject(storage: ReturnType<typeof getStorage>, key: string): Promise<any | null> {
  try {
    const result = await storage.client.send(new GetObjectCommand({ Bucket: storage.bucket, Key: key }));
    if (!result.Body) return null;
    return JSON.parse(await result.Body.transformToString());
  } catch (error) {
    if (error instanceof Error && error.name === "NoSuchKey") return null;
    throw error;
  }
}

async function downloadAndStore(organizationId: string, expected: ExpectedResource, dataset: (typeof DATASETS)[number], resource: CatalogResource, storage: ReturnType<typeof getStorage>): Promise<ImportedResource> {
  const sourceUrl = new URL(resource.url!);
  if (sourceUrl.protocol !== "https:" || sourceUrl.hostname !== "energydata.info") throw new Error("Rejected an unexpected resource host for " + expected.name + ".");
  if (resource.size && resource.size > MAX_RESOURCE_BYTES) throw new Error("Resource " + expected.name + " exceeds the 150 MB import limit.");
  const response = await fetch(sourceUrl, { cache: "no-store", signal: AbortSignal.timeout(40_000), headers: { accept: "application/geo+json, application/json" } });
  if (!response.ok) throw new Error("Could not download " + expected.name + " (" + response.status + ").");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_RESOURCE_BYTES) throw new Error("Downloaded resource " + expected.name + " is empty or exceeds the 150 MB import limit.");
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("Resource " + expected.name + " is not valid JSON."); }
  const validation = validateGeoJson(parsed, dataset.expectedGeometry);
  const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
  const objectKey = "organizations/" + organizationId + "/infrastructure/" + dataset.key + "/" + checksumSha256 + ".geojson";
  await storage.client.send(new PutObjectCommand({ Bucket: storage.bucket, Key: objectKey, Body: bytes, ContentType: "application/geo+json", Metadata: { "source-resource-id": resource.id, "source-dataset": dataset.packageId, "checksum-sha256": checksumSha256 } }));
  return { ...expected, objectKey, bytes: bytes.byteLength, checksumSha256, ...validation, sourceUrl: sourceUrl.toString() };
}

function organizationKey(organizationId: string, filename: string) {
  return "organizations/" + organizationId + "/infrastructure/" + filename;
}

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Provide an organizationId and a valid infrastructure action." }, { status: 400 });
  const authorization = await authorizeOrganization(parsed.data.organizationId, true);
  if ("response" in authorization) return authorization.response;
  let storage: ReturnType<typeof getStorage>;
  try { storage = getStorage(); } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Storage is unavailable." }, { status: 503 });
  }

  try {
    const progressKey = organizationKey(parsed.data.organizationId, "progress.json");
    if (parsed.data.action === "start") {
      const discovered = await Promise.all(DATASETS.map(async (dataset) => ({ dataset, result: await discoverDataset(dataset) })));
      const expectedResources: ExpectedResource[] = [];
      const datasets: Record<string, DatasetMetadata> = {};
      for (const item of discovered) {
        datasets[item.dataset.key] = { key: item.dataset.key, packageId: item.dataset.packageId, label: item.dataset.label, title: item.result.metadata.title ?? item.dataset.label, catalogueUpdatedAt: item.result.metadata.metadata_modified ?? null, license: item.result.metadata.license_title ?? null };
        for (const resource of item.result.resources) expectedResources.push({
          id: resource.id, name: resource.name ?? item.dataset.label, dataset: item.dataset.key, packageId: item.dataset.packageId,
          size: resource.size ?? null, lastModified: resource.last_modified ?? null,
        });
      }
      await storage.client.send(new PutBucketCorsCommand({ Bucket: storage.bucket, CORSConfiguration: { CORSRules: [{
        AllowedOrigins: ["https://gridtwin-platform.vercel.app", "https://*.vercel.app", "http://localhost:3000"],
        AllowedMethods: ["GET", "HEAD"], AllowedHeaders: ["*"], ExposeHeaders: ["ETag", "Content-Length"], MaxAgeSeconds: 3600,
      }] } }));
      const existing = await readJsonObject(storage, progressKey) as { runId?: string; status?: string; expectedResources?: ExpectedResource[]; datasets?: Record<string, DatasetMetadata>; resources?: ImportedResource[] } | null;
      const sameRun = existing?.status === "processing"
        && JSON.stringify((existing.expectedResources ?? []).map((item) => item.id).sort()) === JSON.stringify(expectedResources.map((item) => item.id).sort());
      const progress = sameRun ? existing! : { runId: randomUUID(), status: "processing", startedAt: new Date().toISOString(), expectedResources, datasets, resources: [] as ImportedResource[] };
      if (!sameRun) {
        await storage.client.send(new PutObjectCommand({ Bucket: storage.bucket, Key: progressKey, Body: JSON.stringify(progress), ContentType: "application/json", CacheControl: "no-store" }));
      }
      return NextResponse.json({
        success: true,
        runId: progress.runId,
        datasets,
        resources: expectedResources,
        completedResourceIds: (progress.resources ?? []).map((item) => item.id),
        totalResourceCount: expectedResources.length,
      });
    }

    if (parsed.data.action !== "resource") return NextResponse.json({ error: "Unsupported infrastructure action." }, { status: 400 });

    const resourceId = "resourceId" in parsed.data ? parsed.data.resourceId : null;
    if (!resourceId) return NextResponse.json({ error: "A resourceId is required for resource processing." }, { status: 400 });
    const progress = await readJsonObject(storage, progressKey) as { runId: string; status: string; expectedResources: ExpectedResource[]; datasets: Record<string, DatasetMetadata>; resources: ImportedResource[] } | null;
    if (!progress || progress.status !== "processing") return NextResponse.json({ error: "Start an infrastructure import before processing resources." }, { status: 409 });
    const expected = progress.expectedResources.find((item) => item.id === resourceId);
    if (!expected) return NextResponse.json({ error: "This resource is not part of the current Kenya infrastructure import." }, { status: 404 });
    if (progress.resources.some((item) => item.id === expected.id)) return NextResponse.json({ success: true, alreadyProcessed: true, completedResourceCount: progress.resources.length, totalResourceCount: progress.expectedResources.length });
    const dataset = DATASETS.find((item) => item.key === expected.dataset);
    if (!dataset) throw new Error("The resource has an unknown infrastructure category.");
    const discovered = await discoverDataset(dataset);
    const resource = discovered.resources.find((item) => item.id === expected.id);
    if (!resource) throw new Error("The resource is no longer listed in the EnergyData catalogue.");
    const imported = await downloadAndStore(parsed.data.organizationId, expected, dataset, resource, storage);
    progress.resources.push(imported);
    const complete = progress.resources.length === progress.expectedResources.length;
    if (complete) {
      const manifest = {
        schemaVersion: 1, status: "published", country: "Kenya",
        publisher: "Kenya Power and Lighting Company (KPLC), via ENERGYDATA.INFO / World Bank Group",
        syncedAt: new Date().toISOString(), datasets: progress.datasets, resources: progress.resources,
        attribution: "ENERGYDATA.INFO. Source datasets attributed to Kenya Power and Lighting Company (KPLC).",
        note: "Catalogue metadata dates are not necessarily the dates when the geographic features were surveyed. Operational status and power flow are not included.",
      };
      await storage.client.send(new PutObjectCommand({ Bucket: storage.bucket, Key: organizationKey(parsed.data.organizationId, "manifest.json"), Body: JSON.stringify(manifest), ContentType: "application/json", CacheControl: "no-store" }));
      progress.status = "published";
    }
    await storage.client.send(new PutObjectCommand({ Bucket: storage.bucket, Key: progressKey, Body: JSON.stringify(progress), ContentType: "application/json", CacheControl: "no-store" }));
    return NextResponse.json({ success: true, processedResource: imported.name, featureCount: imported.featureCount, completedResourceCount: progress.resources.length, totalResourceCount: progress.expectedResources.length, published: complete });
  } catch (error) {
    console.error("GridTwin infrastructure ingestion failed", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Infrastructure synchronization failed.", published: false }, { status: 502 });
  }
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const parsed = z.string().uuid().safeParse(organizationId);
  if (!parsed.success) return NextResponse.json({ error: "A valid organizationId is required." }, { status: 400 });
  const authorization = await authorizeOrganization(parsed.data, false);
  if ("response" in authorization) return authorization.response;
  try {
    const storage = getStorage();
    const manifest = await readJsonObject(storage, organizationKey(parsed.data, "manifest.json"));
    if (!manifest || manifest.status !== "published") return NextResponse.json({ error: "Kenya infrastructure has not been initialized for this organization yet." }, { status: 404 });
    const resources = await Promise.all(manifest.resources.map(async (resource: ImportedResource) => ({
      ...resource,
      downloadUrl: await getSignedUrl(storage.client, new GetObjectCommand({ Bucket: storage.bucket, Key: resource.objectKey }), { expiresIn: 3600 }),
    })));
    return NextResponse.json({ ...manifest, resources });
  } catch (error) {
    console.error("GridTwin infrastructure manifest read failed", error);
    return NextResponse.json({ error: "Unable to read the infrastructure manifest." }, { status: 500 });
  }
}
