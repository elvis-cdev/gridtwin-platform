"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import { Activity, FileJson, Layers3, MapPin, Search, Upload, X } from "lucide-react";

type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>;
type Collection = GeoJSON.FeatureCollection<GeoJSON.Geometry, Record<string, unknown>>;
type LayerState = { lines: boolean; substations: boolean; plants: boolean; transformers: boolean; stations: boolean };

const emptyCollection: Collection = { type: "FeatureCollection", features: [] };
const BASE_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

function voltageClass(properties: Record<string, unknown>) {
  const raw = properties.voltage ?? properties.voltage_kv ?? properties.voltageKV;
  const value = Number(String(raw ?? "").split(/[;, ]/)[0]);
  const kv = value > 1000 ? value / 1000 : value;
  if (kv >= 400) return "400kV+";
  if (kv >= 200) return "220kV";
  if (kv >= 100) return "110kV";
  if (kv >= 60) return "66kV";
  if (kv >= 30) return "33kV";
  if (kv >= 10) return "11kV";
  return "Other";
}

function toFeatureCollection(input: unknown): Collection {
  if (input && typeof input === "object") {
    const object = input as Record<string, unknown>;
    if (object.type === "FeatureCollection" && Array.isArray(object.features)) {
      return {
        type: "FeatureCollection",
        features: (object.features as Feature[]).map((feature) => ({
          ...feature,
          properties: { ...(feature.properties ?? {}), assetType: (feature.properties as Record<string, unknown> | null)?.power ?? (feature.properties as Record<string, unknown> | null)?.assetType ?? "", voltageClass: voltageClass((feature.properties ?? {}) as Record<string, unknown>) },
        })),
      };
    }
    if (object.type === "Feature") {
      return toFeatureCollection({ type: "FeatureCollection", features: [object] });
    }

    // OpenStreetMap Overpass JSON is a common source for power-line downloads.
    if (Array.isArray(object.elements)) {
      const features: Feature[] = [];
      for (const raw of object.elements as Record<string, unknown>[]) {
        const tags = (raw.tags ?? {}) as Record<string, unknown>;
        const type = String(raw.type ?? "");
        const coords = Array.isArray(raw.geometry)
          ? (raw.geometry as Record<string, unknown>[]).map((point) => [Number(point.lon), Number(point.lat)] as [number, number])
          : [];
        const lon = Number(raw.lon);
        const lat = Number(raw.lat);
        const power = String(tags.power ?? "");
        const props = { ...tags, osmId: raw.id, assetType: power, voltageClass: voltageClass(tags) };
        if (type === "node" && Number.isFinite(lon) && Number.isFinite(lat)) {
          features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: props });
        } else if (coords.length >= 2) {
          if (power === "substation" && coords.length >= 4) {
            const ring = coords[0][0] === coords[coords.length - 1][0] && coords[0][1] === coords[coords.length - 1][1]
              ? coords
              : [...coords, coords[0]];
            features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [ring] }, properties: props });
          } else {
            features.push({ type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: props });
          }
        }
      }
      return { type: "FeatureCollection", features };
    }
  }
  if (Array.isArray(input)) {
    return toFeatureCollection({ type: "FeatureCollection", features: input });
  }
  throw new Error("Unsupported JSON. Upload a GeoJSON FeatureCollection or OpenStreetMap Overpass JSON export.");
}

function countBy(features: Feature[], predicate: (feature: Feature) => boolean) {
  return features.filter(predicate).length;
}

export default function GridMap({ organizationId }: { organizationId?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const autoInitRef = useRef(false);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [data, setData] = useState<Collection>(emptyCollection);
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const [layers, setLayers] = useState<LayerState>({ lines: true, substations: true, plants: true, transformers: true, stations: true });
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncSummary, setSyncSummary] = useState("");
  const [hasPublishedData, setHasPublishedData] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const features = data.features as Feature[];
  const lineCount = useMemo(() => countBy(features, (feature) => feature.geometry.type === "LineString" || feature.geometry.type === "MultiLineString"), [features]);
  const substationCount = useMemo(() => countBy(features, (feature) => String(feature.properties.power ?? feature.properties.assetType ?? "").includes("substation")), [features]);
  const plantCount = useMemo(() => countBy(features, (feature) => ["plant", "generator"].includes(String(feature.properties.power ?? feature.properties.assetType ?? ""))), [features]);
  const transformerCount = useMemo(() => countBy(features, (feature) => feature.properties.gridLayer === "transformers"), [features]);
  const stationCount = useMemo(() => countBy(features, (feature) => feature.properties.gridLayer === "stations"), [features]);

  const updateVisibility = useCallback((next: LayerState) => {
    const map = mapRef.current;
    if (!map) return;
    if (map.getLayer("grid-lines-casing")) map.setLayoutProperty("grid-lines-casing", "visibility", next.lines ? "visible" : "none");
    if (map.getLayer("grid-lines")) map.setLayoutProperty("grid-lines", "visibility", next.lines ? "visible" : "none");
    if (map.getLayer("grid-assets")) map.setLayoutProperty("grid-assets", "visibility", next.substations ? "visible" : "none");
    if (map.getLayer("grid-substation-areas")) map.setLayoutProperty("grid-substation-areas", "visibility", next.substations ? "visible" : "none");
    if (map.getLayer("grid-plants")) map.setLayoutProperty("grid-plants", "visibility", next.plants ? "visible" : "none");
    for (const id of ["transformer-points", "transformer-clusters", "transformer-cluster-count"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", next.transformers ? "visible" : "none");
    }
    if (map.getLayer("transmission-stations")) map.setLayoutProperty("transmission-stations", "visibility", next.stations ? "visible" : "none");
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASE_STYLE,
      center: [37.9, 0.4],
      zoom: 5.1,
      pitch: 28,
      bearing: -8,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.on("load", () => {
      map.addSource("grid-network", { type: "geojson", data: emptyCollection });
      map.addSource("grid-transformers", { type: "geojson", data: emptyCollection, cluster: true, clusterRadius: 42, clusterMaxZoom: 10 });
      map.addSource("grid-stations", { type: "geojson", data: emptyCollection });
      map.addLayer({
        id: "grid-lines-casing", type: "line", source: "grid-network",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: { "line-color": "#06111f", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.8, 10, 7, 14, 11], "line-opacity": 0.92 },
      });
      map.addLayer({
        id: "grid-lines", type: "line", source: "grid-network",
        filter: ["in", ["geometry-type"], ["literal", ["LineString", "MultiLineString"]]],
        paint: {
          "line-color": ["match", ["get", "voltageClass"], "400kV+", "#f97316", "220kV", "#f5c451", "110kV", "#4e9cff", "66kV", "#c084fc", "33kV", "#48c7bb", "11kV", "#34d399", "#94a3b8"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.1, 10, 3, 14, 5],
          "line-opacity": 0.96,
        },
      });
      map.addLayer({
        id: "grid-substation-areas", type: "fill", source: "grid-network",
        filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "assetType"], "substation"]],
        paint: { "fill-color": "#55d6c2", "fill-opacity": 0.16, "fill-outline-color": "#55d6c2" },
      });
      map.addLayer({
        id: "grid-assets", type: "circle", source: "grid-network",
        filter: ["all", ["==", ["geometry-type"], "Point"], ["==", ["get", "assetType"], "substation"]],
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 3.5, 10, 6, 14, 9], "circle-color": "#55d6c2", "circle-stroke-color": "#e6fffb", "circle-stroke-width": 1.5, "circle-opacity": 0.96 },
      });
      map.addLayer({
        id: "grid-plants", type: "circle", source: "grid-network",
        filter: ["all", ["==", ["geometry-type"], "Point"], ["in", ["get", "assetType"], ["literal", ["plant", "generator"]]]],
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 4, 10, 7, 14, 10], "circle-color": "#a78bfa", "circle-stroke-color": "#f5f3ff", "circle-stroke-width": 1.5 },
      });
      map.addLayer({
        id: "transformer-clusters", type: "circle", source: "grid-transformers",
        filter: ["has", "point_count"],
        paint: { "circle-color": "#f59e0b", "circle-radius": ["step", ["get", "point_count"], 13, 100, 18, 1000, 24], "circle-stroke-color": "#fff7ed", "circle-stroke-width": 1.5 },
      });
      map.addLayer({
        id: "transformer-cluster-count", type: "symbol", source: "grid-transformers",
        filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 10 },
        paint: { "text-color": "#172033" },
      });
      map.addLayer({
        id: "transformer-points", type: "circle", source: "grid-transformers",
        filter: ["!", ["has", "point_count"]],
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.2, 10, 4.5, 14, 7], "circle-color": "#f59e0b", "circle-stroke-color": "#fff7ed", "circle-stroke-width": 1, "circle-opacity": 0.94 },
      });
      map.addLayer({
        id: "transmission-stations", type: "circle", source: "grid-stations",
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 5, 10, 8, 14, 11], "circle-color": "#22d3ee", "circle-stroke-color": "#ecfeff", "circle-stroke-width": 2, "circle-opacity": 0.98 },
      });
      map.on("click", "grid-lines", (event) => {
        const feature = event.features?.[0];
        if (feature) setSelected((feature.properties ?? {}) as Record<string, unknown>);
      });
      map.on("click", "grid-assets", (event) => {
        const feature = event.features?.[0];
        if (feature) setSelected((feature.properties ?? {}) as Record<string, unknown>);
      });
      map.on("click", "transformer-points", (event) => {
        const feature = event.features?.[0];
        if (feature) setSelected((feature.properties ?? {}) as Record<string, unknown>);
      });
      map.on("click", "transmission-stations", (event) => {
        const feature = event.features?.[0];
        if (feature) setSelected((feature.properties ?? {}) as Record<string, unknown>);
      });
      map.on("click", "transformer-clusters", (event) => {
        const feature = event.features?.[0];
        const clusterId = feature?.properties?.cluster_id;
        const source = map.getSource("grid-transformers") as GeoJSONSource;
        if (typeof clusterId === "number" && feature?.geometry.type === "Point") {
          const center = feature.geometry.coordinates as [number, number];
          source.getClusterExpansionZoom(clusterId).then((zoom: number) => {
            map.easeTo({ center, zoom });
          }).catch(() => undefined);
        }
      });
      map.on("click", "grid-plants", (event) => {
        const feature = event.features?.[0];
        if (feature) setSelected((feature.properties ?? {}) as Record<string, unknown>);
      });
      for (const layer of ["grid-lines", "grid-assets", "grid-plants", "transformer-points", "transformer-clusters", "transmission-stations"]) {
        map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
      }
      setMapReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    const source = mapRef.current?.getSource("grid-network") as GeoJSONSource | undefined;
    const transformerSource = mapRef.current?.getSource("grid-transformers") as GeoJSONSource | undefined;
    const stationSource = mapRef.current?.getSource("grid-stations") as GeoJSONSource | undefined;
    source?.setData({ type: "FeatureCollection", features: features.filter((feature) => !["transformers", "stations"].includes(String(feature.properties.gridLayer ?? ""))) });
    transformerSource?.setData({ type: "FeatureCollection", features: features.filter((feature) => feature.properties.gridLayer === "transformers") });
    stationSource?.setData({ type: "FeatureCollection", features: features.filter((feature) => feature.properties.gridLayer === "stations") });
    updateVisibility(layers);
    if (features.length) {
      const bounds = { current: null as maplibregl.LngLatBounds | null };
      const visit = (value: unknown) => {
        if (Array.isArray(value) && typeof value[0] === "number" && typeof value[1] === "number") {
          const coordinate: [number, number] = [value[0], value[1]];
          if (!bounds.current) bounds.current = new maplibregl.LngLatBounds(coordinate, coordinate);
          else bounds.current.extend(coordinate);
        } else if (Array.isArray(value)) value.forEach(visit);
      };
      const visitGeometry = (geometry: GeoJSON.Geometry) => {
        if ("coordinates" in geometry) visit(geometry.coordinates);
        else geometry.geometries.forEach(visitGeometry);
      };
      features.forEach((feature) => visitGeometry(feature.geometry));
      if (bounds.current) mapRef.current?.fitBounds(bounds.current, { padding: 70, maxZoom: 11, duration: 900 });
    }
  }, [data, features, layers, mapReady, updateVisibility]);

  const importFiles = async (fileList: FileList | null) => {
    const files = Array.from(fileList ?? []);
    if (!files.length) return;
    setError("");
    try {
      const collections = await Promise.all(files.map(async (file) => toFeatureCollection(JSON.parse(await file.text()))));
      const parsed: Collection = { type: "FeatureCollection", features: collections.flatMap((collection) => collection.features) };
      if (!parsed.features.length) throw new Error("The selected JSON files contain no mappable features.");
      setData(parsed);
      setFilename(files.map((file) => file.name).join(", "));
      setSelected(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the selected JSON files.");
    }
  };

  const initializeKenyaInfrastructure = async () => {
    if (!organizationId || syncBusy) return;
    setSyncBusy(true);
    setError("");
    setSyncSummary("");
    try {
      const syncResponse = await fetch("/api/infrastructure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", organizationId }),
      });
      const syncPayload = await syncResponse.json();
      if (!syncResponse.ok) throw new Error(syncPayload.error ?? "Could not discover Kenya infrastructure.");

      const completedIds = new Set<string>(syncPayload.completedResourceIds ?? []);
      let completed = completedIds.size;
      for (const resource of syncPayload.resources as Array<{ id: string; name: string }>) {
        if (completedIds.has(resource.id)) continue;
        setSyncSummary("Processing " + (completed + 1) + " of " + syncPayload.totalResourceCount + ": " + resource.name);
        const resourceResponse = await fetch("/api/infrastructure", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "resource", organizationId, resourceId: resource.id }),
        });
        const resourcePayload = await resourceResponse.json();
        if (!resourceResponse.ok) throw new Error(resourcePayload.error ?? "Could not process " + resource.name + ".");
        completed = resourcePayload.completedResourceCount ?? completed + 1;
        completedIds.add(resource.id);
      }
      if (completed !== syncPayload.totalResourceCount) throw new Error("The infrastructure import did not finish all discovered resources.");

      const manifestResponse = await fetch("/api/infrastructure?organizationId=" + encodeURIComponent(organizationId), { cache: "no-store" });
      const manifest = await manifestResponse.json();
      if (!manifestResponse.ok) throw new Error(manifest.error ?? "Could not load the imported infrastructure.");

      const importedFeatures: Feature[] = [];
      for (const resource of manifest.resources as Array<{ downloadUrl: string; dataset: string; name: string; sourceUrl: string }>) {
        const fileResponse = await fetch(resource.downloadUrl);
        if (!fileResponse.ok) throw new Error("Could not load " + resource.name + " from GridTwin storage.");
        const collection = toFeatureCollection(await fileResponse.json());
        for (const feature of collection.features) {
          const properties = feature.properties ?? {};
          importedFeatures.push({
            ...feature,
            properties: {
              ...properties,
              gridLayer: resource.dataset,
              assetType: resource.dataset === "transformers" ? "transformer" : resource.dataset === "stations" ? "transmission_station" : properties.power ?? properties.assetType ?? "power_line",
              sourceName: resource.name,
              sourceUrl: resource.sourceUrl,
              voltageClass: voltageClass(properties),
            },
          });
        }
      }
      if (!importedFeatures.length) throw new Error("The source files were downloaded but contained no mappable features.");
      setData({ type: "FeatureCollection", features: importedFeatures });
      setHasPublishedData(true);
      setFilename("EnergyData.info · Kenya electricity network, transmission stations and distribution transformers");
      setSelected(null);
      setSyncSummary("Imported " + importedFeatures.length.toLocaleString() + " features across " + syncPayload.totalResourceCount + " GeoJSON resources. Source dates are retained in the dataset manifest.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Infrastructure initialization failed.");
    } finally {
      setSyncBusy(false);
    }
  };

  useEffect(() => {
    if (!organizationId) return;
    let cancelled = false;
    const loadPublished = async () => {
      const response = await fetch("/api/infrastructure?organizationId=" + encodeURIComponent(organizationId), { cache: "no-store" });
      if (response.status === 404) {
        if (!cancelled && !autoInitRef.current) {
          autoInitRef.current = true;
          void initializeKenyaInfrastructure();
        }
        return;
      }
      const manifest = await response.json();
      if (!response.ok) throw new Error(manifest.error ?? "Could not load saved infrastructure.");
      const importedFeatures: Feature[] = [];
      for (const resource of manifest.resources as Array<{ downloadUrl: string; dataset: string; name: string; sourceUrl: string }>) {
        const fileResponse = await fetch(resource.downloadUrl);
        if (!fileResponse.ok) throw new Error("Could not load " + resource.name + " from GridTwin storage.");
        const collection = toFeatureCollection(await fileResponse.json());
        for (const feature of collection.features) {
          const properties = feature.properties ?? {};
          importedFeatures.push({
            ...feature,
            properties: {
              ...properties,
              gridLayer: resource.dataset,
              assetType: resource.dataset === "transformers" ? "transformer" : resource.dataset === "stations" ? "transmission_station" : properties.power ?? properties.assetType ?? "power_line",
              sourceName: resource.name,
              sourceUrl: resource.sourceUrl,
              voltageClass: voltageClass(properties),
            },
          });
        }
      }
      if (cancelled || !importedFeatures.length) return;
      setData({ type: "FeatureCollection", features: importedFeatures });
      setHasPublishedData(true);
      setFilename("Saved EnergyData.info infrastructure snapshot");
      setSyncSummary("Loaded " + importedFeatures.length.toLocaleString() + " published features. Last synchronized " + new Date(manifest.syncedAt).toLocaleString() + ".");
    };
    loadPublished().catch((cause) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load saved infrastructure.");
    });
    return () => { cancelled = true; };
  }, [organizationId]);

  const searchMatches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return features.filter((feature) => JSON.stringify(feature.properties).toLowerCase().includes(term)).slice(0, 8);
  }, [features, query]);

  const selectSearchResult = (feature: Feature) => {
    setSelected(feature.properties);
    setQuery(String(feature.properties.name ?? feature.properties.ref ?? feature.properties.id ?? "Selected asset"));
    const coordinates = feature.geometry.type === "Point" ? feature.geometry.coordinates : null;
    if (coordinates) mapRef.current?.flyTo({ center: coordinates as [number, number], zoom: 11, duration: 900 });
  };

  const toggleLayer = (key: keyof LayerState) => setLayers((current) => ({ ...current, [key]: !current[key] }));

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1421] shadow-[0_24px_70px_rgba(2,8,23,.18)]">
      <div className="flex flex-col gap-3 border-b border-white/10 bg-[#101d2d] p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200"><Activity size={19}/></div>
          <div><h2 className="text-sm font-bold text-white">Kenya transmission network</h2><p className="mt-1 text-[10px] text-slate-400">Geospatial asset explorer · imported source data</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {organizationId ? <button type="button" onClick={initializeKenyaInfrastructure} disabled={syncBusy} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-cyan-300 px-4 text-xs font-bold text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-50">
            <Activity size={15}/>{syncBusy ? "Fetching & processing…" : hasPublishedData ? "Refresh Kenya infrastructure" : "Initialize Kenya infrastructure"}
          </button> : <span className="flex h-10 items-center rounded-lg border border-white/10 px-4 text-xs font-medium text-slate-400">Public map preview · read-only</span>}
          <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-200 transition hover:bg-white/5">
            <Upload size={15}/> Manual JSON import
            <input type="file" multiple accept=".json,.geojson,application/json" className="hidden" onChange={(event) => importFiles(event.target.files)}/>
          </label>
        </div>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="relative min-h-[540px] bg-[#0b1421]">
          <div ref={containerRef} className="absolute inset-0"/>
          <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap gap-2">
            <span className="rounded-full border border-white/10 bg-slate-950/80 px-3 py-1.5 text-[10px] font-semibold text-slate-200 backdrop-blur">KENYA · GRID VIEW</span>
            <span className="rounded-full border border-emerald-300/20 bg-emerald-950/70 px-3 py-1.5 text-[10px] font-semibold text-emerald-200 backdrop-blur">{mapReady ? "MAP READY" : "LOADING MAP"}</span>
          </div>
          {!features.length && <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"><div className="max-w-xs rounded-2xl border border-white/10 bg-slate-950/85 p-6 text-center shadow-2xl backdrop-blur"><FileJson className="mx-auto text-cyan-200" size={30}/><h3 className="mt-3 text-sm font-bold text-white">{syncBusy ? "Connecting to Kenya infrastructure" : "Kenya network is not loaded yet"}</h3><p className="mt-2 text-xs leading-5 text-slate-400">{syncBusy ? (syncSummary || "GridTwin is automatically discovering, validating and loading the published network datasets.") : "GridTwin will automatically fetch the published Kenya network when no saved snapshot exists. Manual JSON import is available as a fallback."}</p></div></div>}
          <div className="absolute bottom-4 left-4 flex flex-wrap gap-3 rounded-xl border border-white/10 bg-slate-950/85 px-3 py-2.5 text-[10px] text-slate-300 backdrop-blur">
            <span className="flex items-center gap-1.5"><i className="h-2 w-5 rounded-full bg-orange-500"/>400 kV+</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-5 rounded-full bg-amber-300"/>220 kV</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-5 rounded-full bg-blue-400"/>110 kV</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-5 rounded-full bg-teal-400"/>33 kV</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-violet-400"/>Generation</span>
          </div>
        </div>
        <aside className="border-t border-white/10 bg-[#101d2d] p-4 lg:border-l lg:border-t-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={15}/>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search asset properties…" className="h-10 w-full rounded-lg border border-white/10 bg-slate-950/60 pl-9 pr-3 text-xs text-white outline-none placeholder:text-slate-500 focus:border-cyan-300/50"/>
            {searchMatches.length > 0 && <div className="absolute left-0 right-0 top-11 z-20 overflow-hidden rounded-lg border border-white/10 bg-[#17263a] shadow-xl">{searchMatches.map((feature,index)=><button key={index} onClick={()=>selectSearchResult(feature)} className="block w-full border-b border-white/5 px-3 py-2 text-left text-[10px] text-slate-200 hover:bg-white/5">{String(feature.properties.name??feature.properties.ref??feature.properties.power??"Network asset")}</button>)}</div>}
          </div>
          <div className="mt-5 grid grid-cols-3 gap-2">
            {[{label:"Lines",value:lineCount},{label:"Substations",value:substationCount},{label:"Transformers",value:transformerCount},{label:"Stations",value:stationCount},{label:"Plants",value:plantCount}].map((item)=><div key={item.label} className="rounded-lg border border-white/10 bg-white/[0.035] p-3"><div className="text-lg font-bold tabular-nums text-white">{item.value.toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-400">{item.label}</div></div>)}
          </div>
          <div className="mt-6"><div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.14em] text-slate-400"><Layers3 size={13}/> Map layers</div>
            {([{key:"lines",label:"Transmission & distribution lines",color:"bg-blue-400"},{key:"substations",label:"Other substations",color:"bg-teal-300"},{key:"stations",label:"Transmission stations",color:"bg-cyan-300"},{key:"transformers",label:"Distribution transformers",color:"bg-amber-400"},{key:"plants",label:"Generation plants",color:"bg-violet-400"}] as const).map((layer)=><label key={layer.key} className="flex cursor-pointer items-center justify-between border-b border-white/5 py-3 text-xs text-slate-200"><span className="flex items-center gap-2.5"><span className={`h-2.5 w-2.5 rounded-full ${layer.color}`}/>{layer.label}</span><input type="checkbox" checked={layers[layer.key]} onChange={()=>toggleLayer(layer.key)} className="accent-cyan-300"/></label>)}
          </div>
          <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.035] p-3">
            <div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-400">Selected asset</span>{selected&&<button onClick={()=>setSelected(null)} aria-label="Clear selected asset" className="text-slate-500 hover:text-white"><X size={14}/></button>}</div>
            {selected ? <div className="mt-3 space-y-2">{Object.entries(selected).slice(0,10).map(([key,value])=><div key={key} className="flex items-start justify-between gap-3 text-[10px]"><span className="shrink-0 text-slate-500">{key}</span><span className="break-all text-right text-slate-200">{String(value)}</span></div>)}</div> : <p className="mt-2 text-[10px] leading-5 text-slate-500">Select a line or asset on the map to inspect its source attributes.</p>}
          </div>
          {syncSummary&&<div className="mt-4 rounded-lg border border-emerald-300/20 bg-emerald-300/5 p-3 text-[10px] leading-5 text-emerald-200">{syncSummary}</div>}
          {filename&&<div className="mt-4 flex items-start gap-2 text-[10px] text-emerald-300"><FileJson size={14} className="mt-0.5 shrink-0"/><span className="break-all">{filename}</span></div>}
          {error&&<div className="mt-4 rounded-lg border border-rose-300/20 bg-rose-950/30 p-3 text-[10px] leading-5 text-rose-200">{error}</div>}
          <div className="mt-5 flex items-start gap-2 rounded-lg border border-amber-300/15 bg-amber-300/5 p-3 text-[10px] leading-5 text-amber-100/75"><MapPin size={13} className="mt-0.5 shrink-0"/> Imported geometry only. Operational status and power flow are not inferred from line locations.</div>
        </aside>
      </div>
    </div>
  );
}
