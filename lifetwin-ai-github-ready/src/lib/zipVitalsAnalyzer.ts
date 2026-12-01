export type VitalCategory = 'heartRate' | 'oxygenSaturation' | 'bodyTemperature' | 'bloodPressure';

export interface NumericSample {
  id: string;
  value: number;
  timestamp: number;
  isoTime: string;
  sourceFile: string;
  detail?: string;
}

export interface BloodPressureSample {
  id: string;
  systolic: number;
  diastolic: number;
  timestamp: number;
  isoTime: string;
  sourceFile: string;
  detail?: string;
}

export interface VitalSummary {
  count: number;
  latest: NumericSample | null;
  min: number | null;
  max: number | null;
  average: number | null;
  samples: NumericSample[];
}

export interface BloodPressureSummary {
  count: number;
  latest: BloodPressureSample | null;
  avgSystolic: number | null;
  avgDiastolic: number | null;
  minSystolic: number | null;
  maxSystolic: number | null;
  samples: BloodPressureSample[];
}

export interface ScannedFileInfo {
  name: string;
  format: 'json' | 'csv' | 'xml' | 'xlsx' | 'sqlite' | 'ignored' | 'error';
  sizeBytes: number;
  extractedCount: number;
  note?: string;
}

export interface ZipAnalysisResult {
  archiveNames: string[];
  analyzedAt: string;
  filesScanned: ScannedFileInfo[];
  totalRecordsExtracted: number;
  heartRate: VitalSummary;
  oxygenSaturation: VitalSummary;
  bodyTemperature: VitalSummary;
  bloodPressure: BloodPressureSummary;
  warnings: string[];
}

interface Collector {
  heartRate: NumericSample[];
  oxygenSaturation: NumericSample[];
  bodyTemperature: NumericSample[];
  bloodPressure: BloodPressureSample[];
  filesScanned: ScannedFileInfo[];
  warnings: string[];
  counter: number;
}

interface ZipEntryData {
  name: string;
  data: Uint8Array;
}

interface SqlJsDatabase {
  exec(sql: string): Array<{ columns: string[]; values: unknown[][] }>;
  close(): void;
}

interface SqlJsStatic {
  Database: new (bytes: Uint8Array) => SqlJsDatabase;
}

const MAX_UNPACKED_BYTES = 80 * 1024 * 1024;
let sqlJsPromise: Promise<SqlJsStatic> | null = null;

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = new Promise((resolve, reject) => {
      const w = window as unknown as {
        initSqlJs?: (cfg: { locateFile: (file: string) => string }) => Promise<SqlJsStatic>;
      };
      const base = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.12.0/';
      if (w.initSqlJs) {
        w.initSqlJs({ locateFile: (f) => base + f }).then(resolve, reject);
        return;
      }
      const script = document.createElement('script');
      script.src = `${base}sql-wasm.js`;
      script.async = true;
      script.onload = () => {
        if (!w.initSqlJs) {
          reject(new Error('SQLite reader failed to initialize.'));
          return;
        }
        w.initSqlJs({ locateFile: (f) => base + f }).then(resolve, reject);
      };
      script.onerror = () => reject(new Error('Could not load SQLite WASM module for .db files.'));
      document.head.appendChild(script);
    });
  }
  return sqlJsPromise;
}

function nextId(collector: Collector, prefix: string): string {
  collector.counter += 1;
  return `${prefix}-${collector.counter}`;
}

async function unzipBuffer(buffer: ArrayBuffer): Promise<ZipEntryData[]> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;

  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('This file is not a readable ZIP archive.');

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  if (entryCount === 0xffff || cursor === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported.');
  }

  const decoder = new TextDecoder();
  const entries: ZipEntryData[] = [];
  let totalUncompressed = 0;

  for (let idx = 0; idx < entryCount; idx += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('The ZIP central directory is corrupted.');
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (
      name.endsWith('/') ||
      name.startsWith('__MACOSX/') ||
      name.split('/').some((seg) => seg.startsWith('._'))
    ) {
      continue;
    }
    if ((flags & 1) !== 0) {
      throw new Error(`Password-protected entry "${name}" cannot be decrypted.`);
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_UNPACKED_BYTES) {
      throw new Error('Uncompressed ZIP size exceeds the 80 MB browser safety limit.');
    }

    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid local header for "${name}".`);
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.slice(dataStart, dataStart + compressedSize);

    let data: Uint8Array;
    if (method === 0) {
      data = compressed;
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('This browser does not support DecompressionStream for DEFLATE ZIP files.');
      }
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for "${name}".`);
    }

    entries.push({ name, data });
  }

  return entries;
}

function parseTimestamp(raw: unknown, fallbackTime: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw > 1e14) return Math.round(raw / 1000);
    if (raw > 1e11) return Math.round(raw);
    if (raw > 1e8) return Math.round(raw * 1000);
    if (raw > 20000 && raw < 100000) {
      return Math.round(Date.UTC(1899, 11, 30) + raw * 86400000);
    }
    return fallbackTime;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallbackTime;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      return parseTimestamp(Number(trimmed), fallbackTime);
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallbackTime;
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^\d.+-]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '+' || cleaned === '.') return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function normalizeSpo2(val: number): number | null {
  const scaled = val > 0 && val <= 1 ? val * 100 : val;
  if (scaled < 40 || scaled > 100) return null;
  return Math.round(scaled * 10) / 10;
}

function normalizeHeartRate(val: number): number | null {
  if (val < 20 || val > 260) return null;
  return Math.round(val);
}

function normalizeTemperatureCelsius(val: number, unitHint = ''): number | null {
  const hint = unitHint.toLowerCase();
  let celsius = val;
  if (hint.includes('f') || hint.includes('fahrenheit') || (val >= 80 && val <= 115 && !hint.includes('c'))) {
    celsius = ((val - 32) * 5) / 9;
  } else if (hint.includes('kelvin') || (val > 200 && val < 330)) {
    celsius = val - 273.15;
  }
  if (celsius < 25 || celsius > 45) return null;
  return Math.round(celsius * 100) / 100;
}

function parseBloodPressurePair(
  raw: unknown,
  systolicRaw?: unknown,
  diastolicRaw?: unknown
): { systolic: number; diastolic: number } | null {
  const sysNum = systolicRaw !== undefined ? toFiniteNumber(systolicRaw) : null;
  const diaNum = diastolicRaw !== undefined ? toFiniteNumber(diastolicRaw) : null;
  if (sysNum !== null && diaNum !== null) {
    if (sysNum >= 50 && sysNum <= 280 && diaNum >= 25 && diaNum <= 180 && sysNum > diaNum) {
      return { systolic: Math.round(sysNum), diastolic: Math.round(diaNum) };
    }
  }
  if (typeof raw === 'string') {
    const match = raw.match(/(\d{2,3})\s*[/\\-]\s*(\d{2,3})/);
    if (match) {
      const s = Number(match[1]);
      const d = Number(match[2]);
      if (s >= 50 && s <= 280 && d >= 25 && d <= 180 && s > d) {
        return { systolic: s, diastolic: d };
      }
    }
  }
  return null;
}

function pushHeartRate(collector: Collector, raw: unknown, ts: number, sourceFile: string): number {
  const num = toFiniteNumber(raw);
  if (num === null) return 0;
  const bpm = normalizeHeartRate(num);
  if (bpm === null) return 0;
  collector.heartRate.push({
    id: nextId(collector, 'hr'),
    value: bpm,
    timestamp: ts,
    isoTime: new Date(ts).toISOString(),
    sourceFile,
  });
  return 1;
}

function pushSpo2(collector: Collector, raw: unknown, ts: number, sourceFile: string): number {
  const num = toFiniteNumber(raw);
  if (num === null) return 0;
  const pct = normalizeSpo2(num);
  if (pct === null) return 0;
  collector.oxygenSaturation.push({
    id: nextId(collector, 'spo2'),
    value: pct,
    timestamp: ts,
    isoTime: new Date(ts).toISOString(),
    sourceFile,
  });
  return 1;
}

function pushTemp(collector: Collector, raw: unknown, ts: number, sourceFile: string, unitHint = ''): number {
  const num = toFiniteNumber(raw);
  if (num === null) return 0;
  const celsius = normalizeTemperatureCelsius(num, unitHint);
  if (celsius === null) return 0;
  collector.bodyTemperature.push({
    id: nextId(collector, 'temp'),
    value: celsius,
    timestamp: ts,
    isoTime: new Date(ts).toISOString(),
    sourceFile,
  });
  return 1;
}

function pushBp(collector: Collector, systolic: number, diastolic: number, ts: number, sourceFile: string): number {
  collector.bloodPressure.push({
    id: nextId(collector, 'bp'),
    systolic,
    diastolic,
    timestamp: ts,
    isoTime: new Date(ts).toISOString(),
    sourceFile,
  });
  return 1;
}

function classifyKey(key: string): VitalCategory | 'systolic' | 'diastolic' | null {
  const k = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (
    k === 'hr' ||
    k === 'bpm' ||
    k.includes('heartrate') ||
    k.includes('beatsperminute') ||
    k.includes('pulserate') ||
    k === 'pulse'
  ) {
    return 'heartRate';
  }
  if (
    k.includes('spo2') ||
    k.includes('oxygensaturation') ||
    k.includes('bloodoxygen') ||
    k === 'oxygen' ||
    k === 'o2sat' ||
    k === 'saturation'
  ) {
    return 'oxygenSaturation';
  }
  if (
    k.includes('bodytemperature') ||
    k.includes('temperature') ||
    k === 'temp' ||
    k === 'bodytemp' ||
    k === 'skintemp' ||
    k === 'incelsius' ||
    k === 'infahrenheit'
  ) {
    return 'bodyTemperature';
  }
  if (k.includes('systolic') || k === 'sbp' || k === 'sys') {
    return 'systolic';
  }
  if (k.includes('diastolic') || k === 'dbp' || k === 'dia') {
    return 'diastolic';
  }
  if (k.includes('bloodpressure') || k === 'bp') {
    return 'bloodPressure';
  }
  return null;
}

function classifyHintText(text: string): VitalCategory | null {
  const t = text.toLowerCase();
  if (t.includes('heart_rate') || t.includes('heartrate') || t.includes('heart rate') || /\bbpm\b/.test(t)) {
    return 'heartRate';
  }
  if (
    t.includes('spo2') ||
    t.includes('oxygen_saturation') ||
    t.includes('oxygen saturation') ||
    t.includes('blood_oxygen') ||
    t.includes('blood oxygen')
  ) {
    return 'oxygenSaturation';
  }
  if (
    t.includes('body_temperature') ||
    t.includes('bodytemperature') ||
    t.includes('body temperature') ||
    t.includes('temperature')
  ) {
    return 'bodyTemperature';
  }
  if (t.includes('blood_pressure') || t.includes('bloodpressure') || t.includes('blood pressure')) {
    return 'bloodPressure';
  }
  return null;
}

function extractNestedNumber(value: unknown, preferredKeys: string[]): { num: number | null; unit: string } {
  if (typeof value === 'number' || typeof value === 'string') {
    return { num: toFiniteNumber(value), unit: '' };
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const unit = typeof obj.unit === 'string' ? obj.unit : '';
    for (const pk of preferredKeys) {
      if (pk in obj) {
        const n = toFiniteNumber(obj[pk]);
        if (n !== null) return { num: n, unit: unit || pk };
      }
    }
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'number' || typeof v === 'string') {
        const n = toFiniteNumber(v);
        if (n !== null && !k.toLowerCase().includes('time') && !k.toLowerCase().includes('id')) {
          return { num: n, unit: unit || k };
        }
      }
    }
  }
  return { num: null, unit: '' };
}

function getObjectTimestamp(obj: Record<string, unknown>, fallback: number): number {
  const timeKeys = [
    'timestamp',
    'time',
    'recordedAt',
    'recorded_at',
    'startTime',
    'start_time',
    'dateTime',
    'datetime',
    'date',
    'createdAt',
    'created_at',
    'endTime',
    'end_time',
    'epochMillis',
    'epoch_millis',
  ];
  for (const key of timeKeys) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null) {
      const ts = parseTimestamp(obj[key], Number.NaN);
      if (!Number.isNaN(ts)) return ts;
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (/time|date/i.test(k) && (typeof v === 'string' || typeof v === 'number')) {
      const ts = parseTimestamp(v, Number.NaN);
      if (!Number.isNaN(ts)) return ts;
    }
  }
  return fallback;
}

function analyzeJsonValue(
  node: unknown,
  collector: Collector,
  sourceFile: string,
  fallbackTs: number,
  contextHint: VitalCategory | null
): number {
  if (node === null || node === undefined) return 0;
  let added = 0;

  if (Array.isArray(node)) {
    for (const item of node) {
      added += analyzeJsonValue(item, collector, sourceFile, fallbackTs, contextHint);
    }
    return added;
  }

  if (typeof node !== 'object') return 0;

  const obj = node as Record<string, unknown>;
  const ts = getObjectTimestamp(obj, fallbackTs);

  const typeField = [obj.type, obj.recordType, obj.metric, obj.dataType, obj.name, obj.kind, obj.category]
    .filter((v): v is string => typeof v === 'string')
    .join(' ');
  const localHint = classifyHintText(typeField) ?? contextHint;
  const unitHint = typeof obj.unit === 'string' ? obj.unit : '';

  let sysVal: number | null = null;
  let diaVal: number | null = null;
  for (const [k, v] of Object.entries(obj)) {
    const cls = classifyKey(k);
    if (cls === 'systolic') {
      sysVal = extractNestedNumber(v, ['inMillimetersOfMercury', 'mmHg', 'value']).num;
    } else if (cls === 'diastolic') {
      diaVal = extractNestedNumber(v, ['inMillimetersOfMercury', 'mmHg', 'value']).num;
    }
  }
  if (sysVal !== null && diaVal !== null) {
    const pair = parseBloodPressurePair(null, sysVal, diaVal);
    if (pair) added += pushBp(collector, pair.systolic, pair.diastolic, ts, sourceFile);
  }

  if (localHint && ('value' in obj || 'reading' in obj || 'percentage' in obj || 'beatsPerMinute' in obj)) {
    const rawCandidate = obj.beatsPerMinute ?? obj.percentage ?? obj.value ?? obj.reading;
    if (localHint === 'heartRate') {
      const ext = extractNestedNumber(rawCandidate, ['bpm', 'beatsPerMinute', 'value']);
      if (ext.num !== null) added += pushHeartRate(collector, ext.num, ts, sourceFile);
    } else if (localHint === 'oxygenSaturation') {
      const ext = extractNestedNumber(rawCandidate, ['percentage', 'pct', 'value']);
      if (ext.num !== null) added += pushSpo2(collector, ext.num, ts, sourceFile);
    } else if (localHint === 'bodyTemperature') {
      const ext = extractNestedNumber(rawCandidate, ['inCelsius', 'inFahrenheit', 'celsius', 'fahrenheit', 'value']);
      if (ext.num !== null) added += pushTemp(collector, ext.num, ts, sourceFile, ext.unit || unitHint);
    } else if (localHint === 'bloodPressure' && typeof rawCandidate === 'string') {
      const pair = parseBloodPressurePair(rawCandidate);
      if (pair) added += pushBp(collector, pair.systolic, pair.diastolic, ts, sourceFile);
    }
  }

  let handledScalar = false;
  for (const [k, v] of Object.entries(obj)) {
    const cls = classifyKey(k);
    if (!cls || cls === 'systolic' || cls === 'diastolic') continue;

    if (cls === 'heartRate') {
      if (Array.isArray(v)) added += analyzeJsonValue(v, collector, sourceFile, ts, 'heartRate');
      else {
        const ext = extractNestedNumber(v, ['bpm', 'beatsPerMinute', 'value']);
        if (ext.num !== null) {
          added += pushHeartRate(collector, ext.num, ts, sourceFile);
          handledScalar = true;
        } else if (typeof v === 'object' && v !== null) {
          added += analyzeJsonValue(v, collector, sourceFile, ts, 'heartRate');
        }
      }
    } else if (cls === 'oxygenSaturation') {
      if (Array.isArray(v)) added += analyzeJsonValue(v, collector, sourceFile, ts, 'oxygenSaturation');
      else {
        const ext = extractNestedNumber(v, ['percentage', 'pct', 'value']);
        if (ext.num !== null) {
          added += pushSpo2(collector, ext.num, ts, sourceFile);
          handledScalar = true;
        } else if (typeof v === 'object' && v !== null) {
          added += analyzeJsonValue(v, collector, sourceFile, ts, 'oxygenSaturation');
        }
      }
    } else if (cls === 'bodyTemperature') {
      if (Array.isArray(v)) added += analyzeJsonValue(v, collector, sourceFile, ts, 'bodyTemperature');
      else {
        const ext = extractNestedNumber(v, ['inCelsius', 'inFahrenheit', 'celsius', 'fahrenheit', 'value']);
        if (ext.num !== null) {
          added += pushTemp(collector, ext.num, ts, sourceFile, ext.unit || unitHint || k);
          handledScalar = true;
        } else if (typeof v === 'object' && v !== null) {
          added += analyzeJsonValue(v, collector, sourceFile, ts, 'bodyTemperature');
        }
      }
    } else if (cls === 'bloodPressure') {
      if (typeof v === 'string') {
        const pair = parseBloodPressurePair(v);
        if (pair) added += pushBp(collector, pair.systolic, pair.diastolic, ts, sourceFile);
      } else if (v && typeof v === 'object') {
        added += analyzeJsonValue(v, collector, sourceFile, ts, 'bloodPressure');
      }
    }
  }

  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object') {
      const keyHint = classifyHintText(k) ?? localHint;
      if (handledScalar && !Array.isArray(v) && Object.keys(v as object).length <= 3) continue;
      const cls = classifyKey(k);
      if (cls === 'heartRate' || cls === 'oxygenSaturation' || cls === 'bodyTemperature' || cls === 'bloodPressure') {
        if (!Array.isArray(v)) continue;
      }
      added += analyzeJsonValue(v, collector, sourceFile, ts, keyHint);
    }
  }

  return added;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function analyzeMatrixRows(
  headers: string[],
  rows: string[][],
  collector: Collector,
  sourceFile: string,
  fallbackTs: number
): number {
  const lowerHeaders = headers.map((h) => h.toLowerCase());
  const fileHint = classifyHintText(sourceFile);

  const timeCol = lowerHeaders.findIndex((h) =>
    ['timestamp', 'time', 'date', 'datetime', 'start_time', 'starttime', 'recorded_at', 'recordedat'].some((t) =>
      h.includes(t)
    )
  );
  const metricCol = lowerHeaders.findIndex((h) =>
    ['metric', 'type', 'measurementtype', 'data_type', 'datatype', 'vital'].includes(h.replace(/[^a-z_]/g, ''))
  );
  const valueCol = lowerHeaders.findIndex((h) => ['value', 'reading', 'measurement', 'result'].includes(h));
  const unitCol = lowerHeaders.findIndex((h) => h === 'unit' || h === 'units');

  const colMap = headers.map((h) => classifyKey(h));
  let added = 0;

  for (const row of rows) {
    if (row.length === 0) continue;
    const ts = timeCol >= 0 ? parseTimestamp(row[timeCol], fallbackTs) : fallbackTs;
    const rowUnit = unitCol >= 0 ? row[unitCol] ?? '' : '';

    let rowSys: number | null = null;
    let rowDia: number | null = null;
    for (let c = 0; c < headers.length; c += 1) {
      const cls = colMap[c];
      const cell = row[c];
      if (!cell) continue;
      if (cls === 'heartRate') added += pushHeartRate(collector, cell, ts, sourceFile);
      else if (cls === 'oxygenSaturation') added += pushSpo2(collector, cell, ts, sourceFile);
      else if (cls === 'bodyTemperature') added += pushTemp(collector, cell, ts, sourceFile, `${headers[c]} ${rowUnit}`);
      else if (cls === 'systolic') rowSys = toFiniteNumber(cell);
      else if (cls === 'diastolic') rowDia = toFiniteNumber(cell);
      else if (cls === 'bloodPressure') {
        const pair = parseBloodPressurePair(cell);
        if (pair) added += pushBp(collector, pair.systolic, pair.diastolic, ts, sourceFile);
      }
    }
    if (rowSys !== null && rowDia !== null) {
      const pair = parseBloodPressurePair(null, rowSys, rowDia);
      if (pair) added += pushBp(collector, pair.systolic, pair.diastolic, ts, sourceFile);
    }

    if (valueCol >= 0 && row[valueCol]) {
      const hint = (metricCol >= 0 ? classifyHintText(row[metricCol] ?? '') : null) ?? fileHint;
      if (hint === 'heartRate') added += pushHeartRate(collector, row[valueCol], ts, sourceFile);
      else if (hint === 'oxygenSaturation') added += pushSpo2(collector, row[valueCol], ts, sourceFile);
      else if (hint === 'bodyTemperature') added += pushTemp(collector, row[valueCol], ts, sourceFile, rowUnit);
      else if (hint === 'bloodPressure') {
        const pair = parseBloodPressurePair(row[valueCol]);
        if (pair) added += pushBp(collector, pair.systolic, pair.diastolic, ts, sourceFile);
      }
    }
  }

  return added;
}

function analyzeCsvText(text: string, collector: Collector, sourceFile: string, fallbackTs: number): number {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return 0;

  const first = lines[0];
  const delimiter = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const headers = splitDelimitedLine(first, delimiter);
  const rows = lines.slice(1).map((line) => splitDelimitedLine(line, delimiter));
  return analyzeMatrixRows(headers, rows, collector, sourceFile, fallbackTs);
}

async function analyzeXlsxBytes(
  bytes: Uint8Array,
  collector: Collector,
  sourceFile: string,
  fallbackTs: number
): Promise<number> {
  const entries = await unzipBuffer(bytes.slice().buffer as ArrayBuffer);
  const decoder = new TextDecoder();
  const sharedEntry = entries.find((e) => e.name === 'xl/sharedStrings.xml');
  const shared: string[] = [];
  if (sharedEntry) {
    const sharedDoc = new DOMParser().parseFromString(decoder.decode(sharedEntry.data), 'application/xml');
    Array.from(sharedDoc.getElementsByTagName('si')).forEach((item) => {
      shared.push(Array.from(item.getElementsByTagName('t')).map((n) => n.textContent || '').join(''));
    });
  }
  const sheet = entries.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name));
  if (!sheet) return 0;

  const doc = new DOMParser().parseFromString(decoder.decode(sheet.data), 'application/xml');
  const matrix: string[][] = [];
  Array.from(doc.getElementsByTagName('row')).forEach((rowNode) => {
    const row: string[] = [];
    Array.from(rowNode.getElementsByTagName('c')).forEach((cell) => {
      const ref = cell.getAttribute('r') || '';
      const colLetters = ref.match(/[A-Z]+/i)?.[0] || '';
      let colIdx = 0;
      for (const ch of colLetters.toUpperCase()) {
        colIdx = colIdx * 26 + ch.charCodeAt(0) - 64;
      }
      colIdx = Math.max(0, colIdx - 1);
      const t = cell.getAttribute('t');
      let cellVal = '';
      if (t === 'inlineStr') {
        cellVal = Array.from(cell.getElementsByTagName('t')).map((n) => n.textContent || '').join('');
      } else {
        const raw = cell.getElementsByTagName('v')[0]?.textContent || '';
        cellVal = t === 's' ? (shared[Number(raw)] ?? '') : raw;
      }
      row[colIdx] = cellVal;
    });
    matrix.push(row);
  });

  if (matrix.length < 2) return 0;
  return analyzeMatrixRows(matrix[0], matrix.slice(1), collector, sourceFile, fallbackTs);
}

function analyzeXmlText(text: string, collector: Collector, sourceFile: string, fallbackTs: number): number {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) return 0;

  let added = 0;
  const records = [
    ...Array.from(doc.getElementsByTagName('Record')),
    ...Array.from(doc.getElementsByTagName('Measurement')),
    ...Array.from(doc.getElementsByTagName('record')),
    ...Array.from(doc.getElementsByTagName('measurement')),
  ];
  const bpByTime = new Map<number, { systolic?: number; diastolic?: number }>();

  for (const rec of records) {
    const type = rec.getAttribute('type') ?? rec.getAttribute('metric') ?? '';
    const value = rec.getAttribute('value') ?? '';
    const unit = rec.getAttribute('unit') ?? '';
    const ts = parseTimestamp(
      rec.getAttribute('startDate') ?? rec.getAttribute('endDate') ?? rec.getAttribute('timestamp'),
      fallbackTs
    );

    if (/heartrate|heart_rate/i.test(type)) {
      added += pushHeartRate(collector, value, ts, sourceFile);
    } else if (/oxygensaturation|spo2/i.test(type)) {
      added += pushSpo2(collector, value, ts, sourceFile);
    } else if (/bodytemperature|temperature/i.test(type)) {
      added += pushTemp(collector, value, ts, sourceFile, unit);
    } else if (/bloodpressuresystolic|systolic/i.test(type)) {
      const n = toFiniteNumber(value);
      if (n !== null) {
        const entry = bpByTime.get(ts) ?? {};
        entry.systolic = n;
        bpByTime.set(ts, entry);
      }
    } else if (/bloodpressurediastolic|diastolic/i.test(type)) {
      const n = toFiniteNumber(value);
      if (n !== null) {
        const entry = bpByTime.get(ts) ?? {};
        entry.diastolic = n;
        bpByTime.set(ts, entry);
      }
    }
  }

  for (const [ts, pair] of bpByTime.entries()) {
    const validated = parseBloodPressurePair(null, pair.systolic, pair.diastolic);
    if (validated) {
      added += pushBp(collector, validated.systolic, validated.diastolic, ts, sourceFile);
    }
  }

  return added;
}

function queryRows(db: SqlJsDatabase, sql: string): Array<Record<string, unknown>> {
  const res = db.exec(sql);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map((row) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      obj[col] = row[i];
    });
    return obj;
  });
}

async function analyzeSqliteBytes(
  bytes: Uint8Array,
  collector: Collector,
  sourceFile: string,
  fallbackTs: number
): Promise<number> {
  const SQL = await getSqlJs();
  const db = new SQL.Database(bytes);
  let added = 0;

  try {
    const tables = queryRows(db, "SELECT name FROM sqlite_master WHERE type='table'");
    const tableNames = tables.map((t) => String(t.name ?? '')).filter(Boolean);

    const parentTimeByTable = new Map<string, Map<number, number>>();
    const getParentTimeMap = (parentTable: string): Map<number, number> => {
      if (parentTimeByTable.has(parentTable)) return parentTimeByTable.get(parentTable)!;
      const map = new Map<number, number>();
      if (tableNames.includes(parentTable)) {
        const cols = queryRows(db, `PRAGMA table_info("${parentTable}")`).map((c) => String(c.name));
        const idCol = cols.find((c) => c === 'row_id' || c === 'id' || c === '_id') ?? cols[0];
        const timeCol = cols.find((c) => ['start_time', 'time', 'timestamp', 'epoch_millis'].includes(c));
        if (idCol && timeCol) {
          for (const row of queryRows(db, `SELECT "${idCol}" AS id, "${timeCol}" AS t FROM "${parentTable}"`)) {
            const id = Number(row.id);
            const t = parseTimestamp(row.t, fallbackTs);
            if (Number.isFinite(id)) map.set(id, t);
          }
        }
      }
      parentTimeByTable.set(parentTable, map);
      return map;
    };

    for (const table of tableNames) {
      const lower = table.toLowerCase();
      const cols = queryRows(db, `PRAGMA table_info("${table}")`).map((c) => String(c.name));
      const lowerCols = cols.map((c) => c.toLowerCase());

      const findCol = (candidates: string[]) => {
        for (const cand of candidates) {
          const idx = lowerCols.findIndex((c) => c === cand || c.includes(cand));
          if (idx >= 0) return cols[idx];
        }
        return null;
      };

      const timeCol = findCol(['epoch_millis', 'start_time', 'time', 'timestamp', 'recorded_at', 'date']);
      const parentKeyCol = findCol(['parent_key', 'record_id']);
      const parentMap =
        !timeCol && parentKeyCol && lower.includes('heart_rate')
          ? getParentTimeMap('heart_rate_record_table')
          : null;

      const rowTimestamp = (row: Record<string, unknown>): number => {
        if (timeCol && row[timeCol] !== null && row[timeCol] !== undefined) {
          return parseTimestamp(row[timeCol], fallbackTs);
        }
        if (parentMap && parentKeyCol) {
          const pk = Number(row[parentKeyCol]);
          if (parentMap.has(pk)) return parentMap.get(pk)!;
        }
        return fallbackTs;
      };

      if (lower.includes('heart_rate') || lowerCols.includes('beats_per_minute')) {
        const bpmCol = findCol(['beats_per_minute', 'heart_rate', 'bpm']);
        if (bpmCol) {
          for (const row of queryRows(db, `SELECT * FROM "${table}"`)) {
            added += pushHeartRate(collector, row[bpmCol], rowTimestamp(row), `${sourceFile} · ${table}`);
          }
        }
      }

      if (lower.includes('oxygen_saturation') || lower.includes('spo2') || lowerCols.includes('spo2')) {
        const spo2Col = findCol(['percentage', 'spo2', 'oxygen_saturation', 'value']);
        if (spo2Col) {
          for (const row of queryRows(db, `SELECT * FROM "${table}"`)) {
            added += pushSpo2(collector, row[spo2Col], rowTimestamp(row), `${sourceFile} · ${table}`);
          }
        }
      }

      if (lower.includes('body_temperature') || lower.includes('temperature')) {
        const tempCol = findCol(['temperature', 'body_temperature', 'celsius', 'value']);
        const unitCol = findCol(['unit', 'temperature_unit']);
        if (tempCol) {
          for (const row of queryRows(db, `SELECT * FROM "${table}"`)) {
            const unit = unitCol ? String(row[unitCol] ?? '') : '';
            added += pushTemp(collector, row[tempCol], rowTimestamp(row), `${sourceFile} · ${table}`, unit);
          }
        }
      }

      if (lower.includes('blood_pressure') || (lowerCols.includes('systolic') && lowerCols.includes('diastolic'))) {
        const sysCol = findCol(['systolic']);
        const diaCol = findCol(['diastolic']);
        if (sysCol && diaCol) {
          for (const row of queryRows(db, `SELECT * FROM "${table}"`)) {
            const pair = parseBloodPressurePair(null, row[sysCol], row[diaCol]);
            if (pair) {
              added += pushBp(collector, pair.systolic, pair.diastolic, rowTimestamp(row), `${sourceFile} · ${table}`);
            }
          }
        }
      }
    }
  } finally {
    db.close();
  }

  return added;
}

async function processZipBuffer(
  buffer: ArrayBuffer,
  archiveLabel: string,
  collector: Collector,
  fallbackTs: number,
  depth = 0
): Promise<void> {
  if (depth > 2) {
    collector.warnings.push(`Skipped deeply nested archive: ${archiveLabel}`);
    return;
  }

  const entries = await unzipBuffer(buffer);
  if (entries.length === 0) {
    collector.warnings.push(`${archiveLabel} did not contain any files.`);
    return;
  }

  const decoder = new TextDecoder();

  for (const entry of entries) {
    const fullName = `${archiveLabel}/${entry.name}`;
    const lower = entry.name.toLowerCase();

    try {
      if (lower.endsWith('.zip')) {
        await processZipBuffer(entry.data.slice().buffer as ArrayBuffer, fullName, collector, fallbackTs, depth + 1);
        continue;
      }

      if (lower.endsWith('.json') || lower.endsWith('.ndjson') || lower.endsWith('.jsonl')) {
        const text = decoder.decode(entry.data).replace(/^\uFEFF/, '');
        let count = 0;
        if (lower.endsWith('.ndjson') || lower.endsWith('.jsonl')) {
          for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
            count += analyzeJsonValue(JSON.parse(line), collector, entry.name, fallbackTs, classifyHintText(entry.name));
          }
        } else {
          count = analyzeJsonValue(JSON.parse(text), collector, entry.name, fallbackTs, classifyHintText(entry.name));
        }
        collector.filesScanned.push({
          name: fullName,
          format: 'json',
          sizeBytes: entry.data.byteLength,
          extractedCount: count,
        });
        continue;
      }

      if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
        const text = decoder.decode(entry.data);
        const count = analyzeCsvText(text, collector, entry.name, fallbackTs);
        collector.filesScanned.push({
          name: fullName,
          format: 'csv',
          sizeBytes: entry.data.byteLength,
          extractedCount: count,
        });
        continue;
      }

      if (lower.endsWith('.xlsx')) {
        const count = await analyzeXlsxBytes(entry.data, collector, entry.name, fallbackTs);
        collector.filesScanned.push({
          name: fullName,
          format: 'xlsx',
          sizeBytes: entry.data.byteLength,
          extractedCount: count,
        });
        continue;
      }

      if (lower.endsWith('.xml')) {
        const text = decoder.decode(entry.data);
        const count = analyzeXmlText(text, collector, entry.name, fallbackTs);
        collector.filesScanned.push({
          name: fullName,
          format: 'xml',
          sizeBytes: entry.data.byteLength,
          extractedCount: count,
        });
        continue;
      }

      if (lower.endsWith('.db') || lower.endsWith('.sqlite') || lower.endsWith('.sqlite3')) {
        const count = await analyzeSqliteBytes(entry.data, collector, entry.name, fallbackTs);
        collector.filesScanned.push({
          name: fullName,
          format: 'sqlite',
          sizeBytes: entry.data.byteLength,
          extractedCount: count,
        });
        continue;
      }

      if (lower.endsWith('.txt')) {
        const text = decoder.decode(entry.data);
        const trimmed = text.trim();
        let count = 0;
        let fmt: ScannedFileInfo['format'] = 'ignored';
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          count = analyzeJsonValue(JSON.parse(trimmed), collector, entry.name, fallbackTs, classifyHintText(entry.name));
          fmt = 'json';
        } else if (trimmed.includes(',') || trimmed.includes('\t') || trimmed.includes(';')) {
          count = analyzeCsvText(trimmed, collector, entry.name, fallbackTs);
          fmt = 'csv';
        }
        collector.filesScanned.push({
          name: fullName,
          format: fmt,
          sizeBytes: entry.data.byteLength,
          extractedCount: count,
        });
        continue;
      }

      collector.filesScanned.push({
        name: fullName,
        format: 'ignored',
        sizeBytes: entry.data.byteLength,
        extractedCount: 0,
        note: 'Unsupported file extension',
      });
    } catch (err) {
      collector.filesScanned.push({
        name: fullName,
        format: 'error',
        sizeBytes: entry.data.byteLength,
        extractedCount: 0,
        note: err instanceof Error ? err.message : String(err),
      });
      collector.warnings.push(`Could not parse ${fullName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function summarizeNumeric(samples: NumericSample[]): VitalSummary {
  if (samples.length === 0) {
    return { count: 0, latest: null, min: null, max: null, average: null, samples: [] };
  }
  const sorted = [...samples].sort((a, b) => a.timestamp - b.timestamp);
  const values = sorted.map((s) => s.value);
  const sum = values.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    latest: sorted[sorted.length - 1],
    min: Math.min(...values),
    max: Math.max(...values),
    average: Math.round((sum / sorted.length) * 10) / 10,
    samples: sorted,
  };
}

function summarizeBloodPressure(samples: BloodPressureSample[]): BloodPressureSummary {
  if (samples.length === 0) {
    return {
      count: 0,
      latest: null,
      avgSystolic: null,
      avgDiastolic: null,
      minSystolic: null,
      maxSystolic: null,
      samples: [],
    };
  }
  const sorted = [...samples].sort((a, b) => a.timestamp - b.timestamp);
  const sysValues = sorted.map((s) => s.systolic);
  const diaValues = sorted.map((s) => s.diastolic);
  return {
    count: sorted.length,
    latest: sorted[sorted.length - 1],
    avgSystolic: Math.round(sysValues.reduce((a, b) => a + b, 0) / sorted.length),
    avgDiastolic: Math.round(diaValues.reduce((a, b) => a + b, 0) / sorted.length),
    minSystolic: Math.min(...sysValues),
    maxSystolic: Math.max(...sysValues),
    samples: sorted,
  };
}

export async function analyzeHealthZipFiles(files: File[]): Promise<ZipAnalysisResult> {
  const collector: Collector = {
    heartRate: [],
    oxygenSaturation: [],
    bodyTemperature: [],
    bloodPressure: [],
    filesScanned: [],
    warnings: [],
    counter: 0,
  };

  for (const file of files) {
    try {
      const buffer = await file.arrayBuffer();
      const fallbackTs = file.lastModified || Date.now();
      await processZipBuffer(buffer, file.name, collector, fallbackTs);
    } catch (err) {
      collector.warnings.push(`Failed to open ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const heartRate = summarizeNumeric(collector.heartRate);
  const oxygenSaturation = summarizeNumeric(collector.oxygenSaturation);
  const bodyTemperature = summarizeNumeric(collector.bodyTemperature);
  const bloodPressure = summarizeBloodPressure(collector.bloodPressure);

  const totalRecordsExtracted =
    heartRate.count + oxygenSaturation.count + bodyTemperature.count + bloodPressure.count;

  return {
    archiveNames: files.map((f) => f.name),
    analyzedAt: new Date().toLocaleTimeString(),
    filesScanned: collector.filesScanned,
    totalRecordsExtracted,
    heartRate,
    oxygenSaturation,
    bodyTemperature,
    bloodPressure,
    warnings: collector.warnings,
  };
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZipBlob(files: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const blobParts: BlobPart[] = [...localParts, ...centralParts, eocd].map(
    (part) => part.slice().buffer as ArrayBuffer
  );
  return new Blob(blobParts, { type: 'application/zip' });
}

export async function createSampleVitalsZipBlob(): Promise<Blob> {
  const now = Date.now();
  const hours = (h: number) => new Date(now - h * 3600 * 1000).toISOString();

  const jsonContent = JSON.stringify(
    {
      source: 'LifeTwin Sample Wearable Export',
      records: [
        { timestamp: hours(6), heartRateBpm: 68, spo2Pct: 98.1, bodyTemperatureCelsius: 36.5, bloodPressure: { systolic: 116, diastolic: 76 } },
        { timestamp: hours(4), heartRateBpm: 74, spo2Pct: 98.4, bodyTemperatureCelsius: 36.7, bloodPressure: { systolic: 118, diastolic: 78 } },
        { timestamp: hours(2), heartRateBpm: 81, spo2Pct: 97.9, bodyTemperatureCelsius: 36.8, bloodPressure: { systolic: 121, diastolic: 79 } },
        { timestamp: hours(0.25), heartRateBpm: 72, spo2Pct: 98.6, bodyTemperatureCelsius: 36.6, bloodPressure: { systolic: 118, diastolic: 77 } },
      ],
    },
    null,
    2
  );

  const csvContent = [
    'timestamp,heart_rate,spo2,body_temperature,systolic,diastolic',
    `${hours(5)},71,98.2,36.6,117,75`,
    `${hours(1)},76,98.5,36.7,120,78`,
  ].join('\n');

  return buildStoredZipBlob([
    { name: 'vitals_records.json', content: jsonContent },
    { name: 'spot_checks.csv', content: csvContent },
  ]);
}
