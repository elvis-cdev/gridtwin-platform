import { createHash } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { getDb } from "@/db";
import { organizationMembers } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DATASETS = [
  {
    key: "transformers",
    packageId: "kenya-distribution-transformers",
    label: "Distribution transformers",
    expectedGeometry: ["Point"],
  },
  {
    key: "stations",
    packageId: "kenya-transmission-stations",
    label: "Transmission stations",
    expectedGeometry: ["Point", "MultiPoint"],
  },
  {
    key: "network",
    packageId: "kenya-kenya-electricity-network",
    label: "Electricity network",
    expectedGeometry: ["LineString", "MultiLineString"],
  },
] as const;

const requestSchema = z.object({ organizationId: z.string().uuid() });
const MAX_RESOURCE_BYTES = 150 * 1024 * 1024;
const CKAN_API = "https://energydata.info/api/3/action/package_show";

type CatalogResource = {
  id: string;
  name?: string;
  format?: string;
  url?: string;
  size?: number;
  last_modified?: string | null;
  created?: string | null;
  mimetype?: string | null;
};

type ManifestResource = {
  id: string;
  name: string;
  dataset: string;
  objectKey: string;
  bytes: number;
  checksumSha256: string;
  featureCount: number;
  validFeatureCount: number;
  invalidFeatureCount: number;
  geometryTypes: string[];
  sourceUrl: string;
  resourceLastModified: string | null;
};

function getStorage() {
  const endpoint = process.env.AWS_ENDPOINT_URL_S3;
  const region = process.env.AWS_REGION;
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  const bucket = process.env.GRIDTWIN_DATA_BUCKET;

  if (!endpoint || !region || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("Infrastructure storage is not configured for this deployment.");
  }

  return {
    bucket,
    client: new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }),
  };
}

async function authorizeOrganization(organizationId: string, write: boolean) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const role = await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${session.user.id}, true)`);
    const [membership] = await tx
      .select({ role: organizationMembers.role })
      .from(organizationMembers)
      .where(and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, session.user.id),
      ))
      .limit(1);
    return membership?.role ?? null;
  });

  if (!role) {
    return { response: NextResponse.json({ error: "You do not have access to this organization." }, { status: 403 }) };
  }
  if (write && !["owner", "admin", "engineer"].includes(role)) {
    return { response: NextResponse.json({ error: "An organization owner, admin or engineer must initialize infrastructure data." }, { status: 403 }) };
  }

  return { user: session.user, role };
}

function validCoordinates(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  if (typeof value[0] === "number") {
    return value.length >= 2
      && Number.isFinite(value[0])
      && Number.isFinite(value[1])
      && Math.abs(value[0]) <= 180
      && Math.abs(value[1]) <= 90;
  }
  return value.length > 0 && value.every(validCoordinates);
}

function validateGeoJson(input: unknown, expectedGeometry: readonly string[]) {
  if (!input || typeof input !== "object") throw new Error("The source did not return a GeoJSON object.");
  const collection = input as { type?: unknown; features?: unknown };
  if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features)) {
    throw new Error("The source resource is not a GeoJSON FeatureCollection.");
  }
  if (collection.features.length === 0) throw new Error("The GeoJSON resource contains no features.");

  const geometryTypes = new Set<string>();
  let validFeatureCount = 0;
  let invalidFeatureCount = 0;

  for (const rawFeature of collection.features) {
    if (!rawFeature || typeof rawFeature !== "object") {
      invalidFeatureCount += 1;
      continue;
    }
    const feature = rawFeature as { geometry?: { type?: string; coordinates?: unknown; geometries?: unknown[] } | null };
    const geometry = feature.geometry;
    if (!geometry || typeof geometry.type !== "string") {
      invalidFeatureCount += 1;
      continue;
    }
    geometryTypes.add(geometry.type);
    const valid = geometry.type === "GeometryCollection"
      ? Array.isArray(geometry.geometries) && geometry.geometries.length > 0
      : validCoordinates(geometry.coordinates);
    if (valid) validFeatureCount += 1;
    else invalidFeatureCount += 1;
  }

  if (validFeatureCount === 0) throw new Error("No features have valid geographic coordinates.");
  const expectedMatch = [...geometryTypes].some((type) => expectedGeometry.includes(type));
  if (!expectedMatch) {
    throw new Error(`Unexpected geometry types: ${[...geometryTypes].join(", ")}.`);
  }

  return {
    featureCount: collection.features.length,
    validFeatureCount,
    invalidFeatureCount,
    geometryTypes: [...geometryTypes],
  };
}

async function discoverDataset(packageId: string) {
  const response = await fetch(`${CKAN_API}?id=${encodeURIComponent(packageId)}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`EnergyData catalogue request failed for ${packageId} (${response.status}).`);
  const payload = await response.json() as {
    success?: boolean;
    error?: { message?: string };
    result?: { title?: string; metadata_modified?: string; license_title?: string; resources?: CatalogResource[] };
  };
  if (!payload.success || !payload.result) {
    throw new Error(payload.error?.message ?? `EnergyData could not find ${packageId}.`);
  }
  const resources = (payload.result.resources ?? [])
    .filter((resource) => String(resource.format ?? "").toLowerCase() === "geojson" && resource.id && resource.url)
    .filter((resource, index, all) => all.findIndex((item) => item.id === resource.id) === index);
  if (!resources.length) throw new Error(`No GeoJSON resources were published for ${packageId}.`);
  return { metadata: payload.result, resources };
}

async function downloadAndStore(
  organizationId: string,
  dataset: (typeof DATASETS)[number],
  resource: CatalogResource,
  storage: ReturnType<typeof getStorage>,
): Promise<ManifestResource> {
  const sourceUrl = new URL(resource.url!);
  if (sourceUrl.protocol !== "https:" || sourceUrl.hostname !== "energydata.info") {
    throw new Error(`Rejected an unexpected resource host for ${resource.name ?? resource.id}.`);
  }
  if (resource.size && resource.size > MAX_RESOURCE_BYTES) {
    throw new Error(`Resource ${resource.name ?? resource.id} exceeds the 150 MB import limit.`);
  }

  const response = await fetch(sourceUrl, {
    cache: "no-store",
    signal: AbortSignal.timeout(120_000),
    headers: { accept: "application/geo+json, application/json" },
  });
  if (!response.ok) throw new Error(`Could not download ${resource.name ?? resource.id} (${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_RESOURCE_BYTES) {
    throw new Error(`Downloaded resource ${resource.name ?? resource.id} is empty or exceeds the 150 MB import limit.`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(`Resource ${resource.name ?? resource.id} is not valid JSON.`);
  }
  const validation = validateGeoJson(parsed, dataset.expectedGeometry);
  const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
  const objectKey = `organizations/${organizationId}/infrastructure/${dataset.key}/${checksumSha256}.geojson`;

  await storage.client.send(new PutObjectCommand({
    Bucket: storage.bucket,
    Key: objectKey,
    Body: bytes,
    ContentType: "application/geo+json",
    Metadata: {
      "source-resource-id": resource.id,
      "source-dataset": dataset.packageId,
      "checksum-sha256": checksumSha256,
    },
  }));

  return {
    id: resource.id,
    name: resource.name ?? dataset.label,
    dataset: dataset.key,
    objectKey,
    bytes: bytes.byteLength,
    checksumSha256,
    ...validation,
    sourceUrl: sourceUrl.toString(),
    resourceLastModified: resource.last_modified ?? null,
  };
}

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "A valid organizationId is required." }, { status: 400 });
  }

  const authorization = await authorizeOrganization(parsed.data.organizationId, true);
  if ("response" in authorization) return authorization.response;

  let storage: ReturnType<typeof getStorage>;
  try {
    storage = getStorage();
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Storage is unavailable." }, { status: 503 });
  }

  const resources: ManifestResource[] = [];
  const datasets: Record<string, unknown> = {};

  try {
    for (const dataset of DATASETS) {
      const discovered = await discoverDataset(dataset.packageId);
      const imported: ManifestResource[] = [];
      for (const resource of discovered.resources) {
        imported.push(await downloadAndStore(parsed.data.organizationId, dataset, resource, storage));
      }
      resources.push(...imported);
      datasets[dataset.key] = {
        label: dataset.label,
        packageId: dataset.packageId,
        title: discovered.metadata.title ?? dataset.label,
        catalogueUpdatedAt: discovered.metadata.metadata_modified ?? null,
        license: discovered.metadata.license_title ?? null,
        resourceCount: imported.length,
        featureCount: imported.reduce((sum, item) => sum + item.featureCount, 0),
      };
    }

    const manifest = {
      schemaVersion: 1,
      country: "Kenya",
      publisher: "Kenya Power and Lighting Company (KPLC), via ENERGYDATA.INFO / World Bank Group",
      syncedAt: new Date().toISOString(),
      datasets,
      resources,
      attribution: "ENERGYDATA.INFO. Source datasets attributed to Kenya Power and Lighting Company (KPLC).",
      note: "Catalogue metadata dates are not necessarily the dates when the geographic features were surveyed. Operational status and power flow are not included.",
    };
    const manifestKey = `organizations/${parsed.data.organizationId}/infrastructure/manifest.json`;
    await storage.client.send(new PutObjectCommand({
      Bucket: storage.bucket,
      Key: manifestKey,
      Body: JSON.stringify(manifest),
      ContentType: "application/json",
      CacheControl: "no-store",
    }));

    return NextResponse.json({
      success: true,
      syncedAt: manifest.syncedAt,
      datasetCount: Object.keys(datasets).length,
      resourceCount: resources.length,
      featureCount: resources.reduce((sum, item) => sum + item.featureCount, 0),
      datasets,
    });
  } catch (error) {
    console.error("GridTwin infrastructure sync failed", error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Infrastructure synchronization failed.",
      uploadedResourceCount: resources.length,
      published: false,
    }, { status: 502 });
  }
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const parsed = requestSchema.safeParse({ organizationId });
  if (!parsed.success) {
    return NextResponse.json({ error: "A valid organizationId is required." }, { status: 400 });
  }

  const authorization = await authorizeOrganization(parsed.data.organizationId, false);
  if ("response" in authorization) return authorization.response;

  try {
    const storage = getStorage();
    const manifestKey = `organizations/${parsed.data.organizationId}/infrastructure/manifest.json`;
    const object = await storage.client.send(new GetObjectCommand({ Bucket: storage.bucket, Key: manifestKey }));
    if (!object.Body) throw new Error("The infrastructure manifest is empty.");
    const manifest = JSON.parse(await object.Body.transformToString()) as {
      resources: ManifestResource[];
      [key: string]: unknown;
    };
    const resources = await Promise.all(manifest.resources.map(async (resource) => ({
      ...resource,
      downloadUrl: await getSignedUrl(
        storage.client,
        new GetObjectCommand({ Bucket: storage.bucket, Key: resource.objectKey }),
        { expiresIn: 3600 },
      ),
    })));
    return NextResponse.json({ ...manifest, resources });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Infrastructure manifest is unavailable.";
    if (message.includes("NoSuchKey") || message.includes("NotFound") || (error instanceof Error && error.name === "NoSuchKey")) {
      return NextResponse.json({ error: "Kenya infrastructure has not been initialized for this organization yet." }, { status: 404 });
    }
    console.error("GridTwin infrastructure manifest read failed", error);
    return NextResponse.json({ error: "Unable to read the infrastructure manifest." }, { status: 500 });
  }
}
