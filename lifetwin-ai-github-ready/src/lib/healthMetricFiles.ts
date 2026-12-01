export interface HealthMetricCard {
  key: string;
  label: string;
  unit: string;
  latestValue: string;
  average: number | null;
  count: number;
  latestTime: number;
}

type MetricSample = { value: string; numberValue: number | null; timestamp: number };
type MetricGroup = { label: string; unit: string; samples: MetricSample[] };

function cells(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i += 1; }
      else quoted = !quoted;
    } else if (c === delimiter && !quoted) { out.push(value.trim()); value = ""; }
    else value += c;
  }
  out.push(value.trim());
  return out;
}

function descriptor(header: string): { key: string; label: string; unit: string; aggregate: string } | null {
  const raw = header.trim();
  if (!raw || /(^|\\b)(date|time|timestamp|source|sources|timezone|id|uuid)(\\b|$)/i.test(raw)) return null;
  const unit = raw.match(/\(([^()]*)\)\s*$/)?.[1]?.trim() ?? "";
  const noUnit = raw.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const match = noUnit.match(/\s+(min|max|avg|average)$/i);
  const aggregate = match?.[1]?.toLowerCase() ?? "";
  const base = (match ? noUnit.slice(0, match.index) : noUnit).replace(/[_-]+/g, " ").trim();
  if (!base || /^(date|time|source|sources|timezone|id|uuid)$/i.test(base)) return null;
  return {
    key: base.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    label: base.replace(/\b\w/g, (c) => c.toUpperCase()),
    unit,
    aggregate,
  };
}

function timestamp(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function numeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text || !/^[-+]?\d+(\.\d+)?$/.test(text)) return null;
  const result = Number(text);
  return Number.isFinite(result) ? result : null;
}

function addRows(
  headers: string[],
  rows: string[][],
  file: File,
  groups: Map<string, MetricGroup>
): void {
  const dateColumn = headers.findIndex((h) => /^(date|datetime|timestamp|recorded at|time)$/i.test(h.trim()));
  const definitions = headers.map(descriptor);
  for (const row of rows) {
    const ts = dateColumn >= 0 ? timestamp(row[dateColumn], file.lastModified || Date.now()) : file.lastModified || Date.now();
    const rowGroups = new Map<string, { def: NonNullable<typeof definitions[number]>; value: string; score: number }>();
    definitions.forEach((def, index) => {
      const value = row[index]?.trim();
      if (!def || !value) return;
      const n = numeric(value);
      const isBp = def.key.includes("blood pressure") && /^\s*\d{2,3}\s*\/\s*\d{2,3}\s*$/.test(value);
      if (n === null && !isBp) return;
      const score = def.aggregate === "avg" || def.aggregate === "average" ? 3 : def.aggregate === "" ? 2 : 1;
      const prior = rowGroups.get(def.key);
      if (!prior || score >= prior.score) rowGroups.set(def.key, { def, value, score });
    });
    for (const [key, item] of rowGroups) {
      const group = groups.get(key) ?? { label: item.def.label, unit: item.def.unit, samples: [] };
      group.samples.push({ value: item.value, numberValue: numeric(item.value), timestamp: ts });
      groups.set(key, group);
    }
  }
}

function parseCsv(text: string, file: File, groups: Map<string, MetricGroup>): void {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return;
  const first = lines[0];
  const delimiter = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const headers = cells(first, delimiter);
  addRows(headers, lines.slice(1).map((line) => cells(line, delimiter)), file, groups);
}

function flattenJson(value: unknown, file: File, groups: Map<string, MetricGroup>, inheritedTime: number): void {
  if (Array.isArray(value)) { value.forEach((item) => flattenJson(item, file, groups, inheritedTime)); return; }
  if (!value || typeof value !== "object") return;
  const obj = value as Record<string, unknown>;
  const dateEntry = Object.entries(obj).find(([key]) => /^(date|datetime|timestamp|recorded_at|recordedat|time)$/i.test(key));
  const ts = dateEntry ? timestamp(dateEntry[1], inheritedTime) : inheritedTime;
  const metricEntry = Object.entries(obj).find(([key]) => /^(metric|type|name|measurementtype)$/i.test(key));
  const valueEntry = Object.entries(obj).find(([key]) => /^(value|reading|measurement|result)$/i.test(key));
  if (metricEntry && typeof metricEntry[1] === "string" && valueEntry) {
    const def = descriptor(metricEntry[1]);
    const raw = String(valueEntry[1] ?? "").trim();
    const n = numeric(raw);
    if (def && (n !== null || (def.key.includes("blood pressure") && /^\d{2,3}\/\d{2,3}$/.test(raw)))) {
      const group = groups.get(def.key) ?? { label: def.label, unit: def.unit, samples: [] };
      group.samples.push({ value: raw, numberValue: n, timestamp: ts });
      groups.set(def.key, group);
    }
  }
  const columns = Object.entries(obj).map(([key, raw]) => {
    const def = descriptor(key);
    const val = String(raw ?? "").trim();
    const n = numeric(raw);
    const bp = !!def?.key.includes("blood pressure") && /^\d{2,3}\s*\/\s*\d{2,3}$/.test(val);
    return def && val && (n !== null || bp) ? { def, val, n } : null;
  }).filter((item): item is NonNullable<typeof item> => item !== null);
  for (const item of columns) {
    const group = groups.get(item.def.key) ?? { label: item.def.label, unit: item.def.unit, samples: [] };
    group.samples.push({ value: item.val, numberValue: item.n, timestamp: ts });
    groups.set(item.def.key, group);
  }
  Object.values(obj).forEach((child) => {
    if (child && typeof child === "object") flattenJson(child, file, groups, ts);
  });
}

export async function analyzeHealthMetricFiles(files: File[]): Promise<HealthMetricCard[]> {
  const groups = new Map<string, MetricGroup>();
  for (const file of files) {
    const text = await file.text();
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".csv") || lower.endsWith(".tsv")) parseCsv(text, file, groups);
    else if (lower.endsWith(".json")) {
      try { flattenJson(JSON.parse(text.replace(/^\uFEFF/, "")), file, groups, file.lastModified || Date.now()); }
      catch { throw new Error("Could not read " + file.name + " as JSON."); }
    } else if (lower.endsWith(".ndjson") || lower.endsWith(".jsonl")) {
      for (const line of text.split(/\r?\n/).filter((item) => item.trim())) {
        try { flattenJson(JSON.parse(line), file, groups, file.lastModified || Date.now()); }
        catch { throw new Error("Could not read " + file.name + " as JSON lines."); }
      }
    }
  }
  return Array.from(groups.entries()).map(([key, group]) => {
    const latest = group.samples.reduce((a, b) => b.timestamp >= a.timestamp ? b : a);
    const numericValues = group.samples.map((sample) => sample.numberValue).filter((n): n is number => n !== null);
    return {
      key, label: group.label, unit: group.unit, latestValue: latest.value,
      average: numericValues.length ? Number((numericValues.reduce((a, b) => a + b, 0) / numericValues.length).toFixed(2)) : null,
      count: group.samples.length, latestTime: latest.timestamp,
    };
  }).sort((a, b) => a.label.localeCompare(b.label));
}
