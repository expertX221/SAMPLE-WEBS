import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ComponentType, DragEvent } from 'react';
import {
  Activity,
  ArrowUpRight,
  FileArchive,
  FileCheck2,
  Gauge,
  HeartPulse,
  ShieldCheck,
  Thermometer,
  Trash2,
  Upload,
  Droplets,
} from 'lucide-react';

type VitalsRow = {
  id: string;
  timestamp: string | null;
  source: string;
  order: number;
  heartRate?: number;
  spo2?: number;
  temperatureC?: number;
  systolic?: number;
  diastolic?: number;
};
type ZipEntry = { name: string; data: Uint8Array };
type FileSummary = { name: string; records: number; metrics: string[]; note?: string };
type MetricIcon = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

const MAX_ARCHIVE_BYTES = 30 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 80 * 1024 * 1024;
const SUPPORTED_DATA_FILE = /\.(csv|tsv|txt|json|xml|xlsx)$/i;

function normalizeKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findField(
  record: Record<string, unknown>,
  aliases: string[],
  excluded: string[] = [],
): { key: string; value: unknown } | undefined {
  const entries = Object.entries(record);
  const normalized = entries.map(([key, value]) => [key, normalizeKey(key), value] as const);
  const isAllowed = (key: string) => !excluded.some((part) => key.includes(part));
  for (const alias of aliases.map(normalizeKey)) {
    const exact = normalized.find(([, key]) => key === alias && isAllowed(key));
    if (exact) return { key: exact[0], value: exact[2] };
  }
  for (const alias of aliases.map(normalizeKey).filter((value) => value.length >= 4)) {
    const partial = normalized.find(([, key]) => key.includes(alias) && isAllowed(key));
    if (partial) return { key: partial[0], value: partial[2] };
  }
  return undefined;
}

function readNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const match = value.replace(/,/g, '').match(/[-+]?\d*\.?\d+/);
  if (!match) return undefined;
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : undefined;
}

function normalizeTimestamp(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 1_000_000_000_000) return new Date(value).toISOString();
    if (value > 1_000_000_000) return new Date(value * 1000).toISOString();
    if (value > 20_000 && value < 100_000) {
      return new Date(Date.UTC(1899, 11, 30) + value * 86_400_000).toISOString();
    }
    return null;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toISOString();
}

function parseCsv(text: string): Record<string, unknown>[] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delimiters = [',', ';', '\t'];
  const delimiter = delimiters.sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < clean.length; index += 1) {
    const character = clean[index];
    if (character === '"') {
      if (quoted && clean[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && character === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && clean[index + 1] === '\n') index += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) matrix.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) matrix.push(row);
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((value, index) => value || 'column' + (index + 1));
  return matrix.slice(1).map((cells) => {
    const record: Record<string, unknown> = {};
    headers.forEach((header, index) => { record[header] = cells[index] ?? ''; });
    return record;
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasVitalField(record: Record<string, unknown>) {
  const keys = Object.keys(record).map(normalizeKey);
  const wide = keys.some((key) =>
    key.includes('heartrate') ||
    key.includes('pulserate') ||
    key.includes('spo2') ||
    key.includes('bloodoxygen') ||
    key.includes('oxygensaturation') ||
    key.includes('bodytemperature') ||
    key === 'temperature' ||
    key === 'temp' ||
    key.includes('systolic') ||
    key.includes('diastolic') ||
    key === 'bloodpressure' ||
    key === 'bp'
  );
  const hasDescriptor = keys.some((key) =>
    ['metric', 'type', 'measurementtype', 'datatype', 'vital', 'parameter', 'signal', 'name'].includes(key)
  );
  const hasValue = keys.some((key) =>
    ['value', 'measurementvalue', 'reading', 'quantity', 'result'].includes(key)
  );
  return wide || (hasDescriptor && hasValue);
}

function collectJsonRecords(
  value: unknown,
  output: Record<string, unknown>[],
  inherited: Record<string, unknown> = {},
  path = '',
) {
  if (Array.isArray(value)) {
    const allPrimitive = value.every((item) => item === null || typeof item !== 'object');
    const pathKey = normalizeKey(path);
    const knownPath = /heart|pulse|bpm|spo2|oxygen|saturation|temperature|systolic|diastolic|bloodpressure/.test(pathKey);
    if (allPrimitive && knownPath) {
      value.forEach((item) => output.push({ ...inherited, metric: path, value: item }));
      return;
    }
    value.forEach((item) => collectJsonRecords(item, output, inherited, path));
    return;
  }
  if (!isObject(value)) return;
  const current: Record<string, unknown> = { ...inherited };
  for (const [key, item] of Object.entries(value)) {
    if (item === null || typeof item !== 'object') current[key] = item;
  }
  if (path && !findField(current, ['metric', 'type', 'measurement type', 'data type', 'vital', 'parameter', 'signal']) &&
      findField(current, ['value', 'measurement value', 'reading', 'quantity', 'result'])) {
    current.metric = path;
  }
  if (hasVitalField(current)) output.push(current);
  for (const [key, item] of Object.entries(value)) {
    if (item !== null && typeof item === 'object') collectJsonRecords(item, output, current, key);
  }
}

function parseXml(text: string): Record<string, unknown>[] {
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.querySelector('parsererror')) throw new Error('The XML file could not be read.');
  const nodes = [
    ...Array.from(document.getElementsByTagName('Record')),
    ...Array.from(document.getElementsByTagName('Measurement')),
    ...Array.from(document.getElementsByTagName('record')),
    ...Array.from(document.getElementsByTagName('measurement')),
  ];
  return nodes.map((node) => {
    const record: Record<string, unknown> = {};
    Array.from(node.attributes).forEach((attribute) => { record[attribute.name] = attribute.value; });
    return record;
  });
}

function rowsFromMatrix(matrix: string[][]): Record<string, unknown>[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((value, index) => value || 'column' + (index + 1));
  return matrix.slice(1).map((cells) => {
    const record: Record<string, unknown> = {};
    headers.forEach((header, index) => { record[header] = cells[index] ?? ''; });
    return record;
  });
}

async function unzipEntries(buffer: ArrayBuffer): Promise<ZipEntry[]> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const minimum = Math.max(0, bytes.length - 65_557);
  let endOffset = -1;
  for (let index = bytes.length - 22; index >= minimum; index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) { endOffset = index; break; }
  }
  if (endOffset < 0) throw new Error('This file is not a readable ZIP archive.');
  const entryCount = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  if (entryCount === 0xffff || cursor === 0xffffffff) {
    throw new Error('This ZIP uses an unsupported ZIP64 format.');
  }
  if (entryCount > 500) throw new Error('This archive contains too many files to import at once.');
  const output: ZipEntry[] = [];
  let totalBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('The ZIP file directory is damaged.');
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    if ((flags & 1) !== 0) throw new Error('Password-protected ZIP files are not supported yet.');
    if (!SUPPORTED_DATA_FILE.test(name)) continue;
    if (uncompressedSize > 25 * 1024 * 1024) throw new Error('One file in this archive is too large to import safely.');
    totalBytes += uncompressedSize;
    if (totalBytes > MAX_UNPACKED_BYTES) throw new Error('The uncompressed archive is too large to import safely.');
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('A file inside the ZIP is damaged.');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.slice(dataOffset, dataOffset + compressedSize);
    let data: Uint8Array;
    if (method === 0) {
      data = compressed;
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('ZIP extraction needs a recent Chrome or Edge browser.');
      }
      const stream = new Blob([compressed.buffer as ArrayBuffer]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      throw new Error('This ZIP uses a compression method this page cannot read.');
    }
    output.push({ name, data });
  }
  return output;
}

async function parseXlsx(bytes: Uint8Array): Promise<Record<string, unknown>[]> {
  const entries = await unzipEntries(bytes.slice().buffer as ArrayBuffer);
  const decoder = new TextDecoder();
  const sharedEntry = entries.find((entry) => entry.name === 'xl/sharedStrings.xml');
  const shared: string[] = [];
  if (sharedEntry) {
    const sharedDoc = new DOMParser().parseFromString(decoder.decode(sharedEntry.data), 'application/xml');
    Array.from(sharedDoc.getElementsByTagName('si')).forEach((item) => {
      shared.push(Array.from(item.getElementsByTagName('t')).map((node) => node.textContent || '').join(''));
    });
  }
  const sheet = entries.find((entry) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.name));
  if (!sheet) return [];
  const doc = new DOMParser().parseFromString(decoder.decode(sheet.data), 'application/xml');
  const matrix: string[][] = [];
  Array.from(doc.getElementsByTagName('row')).forEach((rowNode) => {
    const row: string[] = [];
    Array.from(rowNode.getElementsByTagName('c')).forEach((cell) => {
      const reference = cell.getAttribute('r') || '';
      const columnName = reference.match(/[A-Z]+/i)?.[0] || '';
      let columnIndex = 0;
      for (const character of columnName.toUpperCase()) {
        columnIndex = columnIndex * 26 + character.charCodeAt(0) - 64;
      }
      columnIndex = Math.max(0, columnIndex - 1);
      const type = cell.getAttribute('t');
      let cellValue = '';
      if (type === 'inlineStr') {
        cellValue = Array.from(cell.getElementsByTagName('t')).map((node) => node.textContent || '').join('');
      } else {
        const raw = cell.getElementsByTagName('v')[0]?.textContent || '';
        cellValue = type === 's' ? (shared[Number(raw)] ?? '') : raw;
      }
      row[columnIndex] = cellValue;
    });
    matrix.push(row);
  });
  return rowsFromMatrix(matrix);
}

async function parseDataFile(name: string, bytes: Uint8Array): Promise<Record<string, unknown>[]> {
  const extension = name.split('.').pop()?.toLowerCase() || '';
  if (extension === 'xlsx') return parseXlsx(bytes);
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  if (extension === 'json') {
    const parsed: unknown = JSON.parse(text);
    const records: Record<string, unknown>[] = [];
    collectJsonRecords(parsed, records);
    return records;
  }
  if (extension === 'xml') return parseXml(text);
  if (extension === 'csv' || extension === 'tsv' || extension === 'txt') return parseCsv(text);
  return [];
}

function parseTemperature(value: number, key: string, unit: string): number | undefined {
  const normalized = (key + ' ' + unit).toLowerCase();
  let celsius = value;
  if (/fahrenheit|degf|°f|tempf/.test(normalized) || (value > 45 && value <= 112)) {
    celsius = (value - 32) * 5 / 9;
  } else if (/kelvin|degk/.test(normalized) || (value > 200 && value < 330)) {
    celsius = value - 273.15;
  }
  if (celsius < 25 || celsius > 45) return undefined;
  return Math.round(celsius * 10) / 10;
}

function classifyMetric(label: string): 'heartRate' | 'spo2' | 'temperature' | 'systolic' | 'diastolic' | 'bloodPressure' | undefined {
  const key = normalizeKey(label);
  if (key.includes('spo2') || key.includes('bloodoxygen') || key.includes('oxygensaturation') || key.includes('o2sat')) return 'spo2';
  if (key.includes('systolic') || key === 'sbp') return 'systolic';
  if (key.includes('diastolic') || key === 'dbp') return 'diastolic';
  if (key.includes('bloodpressure') || key === 'bp') return 'bloodPressure';
  if (key.includes('bodytemperature') || key.includes('temperature') || key === 'temp') return 'temperature';
  if (key.includes('heartrate') || key.includes('pulserate') || key.includes('pulse') || key === 'bpm' || key === 'hr') return 'heartRate';
  return undefined;
}

function rowToVitals(record: Record<string, unknown>, source: string, order: number): VitalsRow | null {
  const timestampField = findField(record, [
    'timestamp', 'datetime', 'recordedat', 'createdat', 'startdate', 'date time', 'date', 'time',
  ]);
  const timestamp = normalizeTimestamp(timestampField?.value);
  const unitField = findField(record, ['unit', 'units', 'unitofmeasure']);
  const unit = typeof unitField?.value === 'string' ? unitField.value : '';
  const row: VitalsRow = { id: source + '-' + order, timestamp, source, order };

  const heart = findField(record, ['heartrate', 'pulserate', 'bpm', 'pulse', 'hr'], ['unit', 'zone', 'quality', 'max', 'min', 'pulseox']);
  const oxygen = findField(record, ['spo2', 'bloodoxygen', 'oxygensaturation', 'o2sat', 'oxygenpercent'], ['unit', 'quality', 'confidence']);
  const temperature = findField(record, ['bodytemperature', 'temperature', 'temp'], ['unit', 'skin', 'ambient', 'quality']);
  const systolic = findField(record, ['systolic', 'sbp'], ['unit', 'quality', 'target']);
  const diastolic = findField(record, ['diastolic', 'dbp'], ['unit', 'quality', 'target']);

  const heartValue = readNumber(heart?.value);
  if (heartValue !== undefined && heartValue >= 25 && heartValue <= 240) row.heartRate = Math.round(heartValue);

  let spo2Value = readNumber(oxygen?.value);
  if (spo2Value !== undefined) {
    if (spo2Value > 0 && spo2Value <= 1) spo2Value *= 100;
    if (spo2Value >= 50 && spo2Value <= 100) row.spo2 = Math.round(spo2Value * 10) / 10;
  }

  const temperatureValue = readNumber(temperature?.value);
  if (temperatureValue !== undefined) {
    const parsed = parseTemperature(temperatureValue, temperature?.key || '', unit);
    if (parsed !== undefined) row.temperatureC = parsed;
  }

  let sys = readNumber(systolic?.value);
  let dia = readNumber(diastolic?.value);
  const combined = Object.entries(record).find(([key]) => {
    const normalized = normalizeKey(key);
    return (normalized === 'bp' || normalized === 'bloodpressure' || normalized.startsWith('bloodpressure')) &&
      !normalized.includes('systolic') && !normalized.includes('diastolic') && !normalized.includes('unit');
  });
  if (combined && typeof combined[1] === 'string') {
    const match = combined[1].match(/(\d{2,3}(?:\.\d+)?)\s*[\/-]\s*(\d{2,3}(?:\.\d+)?)/);
    if (match) { sys = Number(match[1]); dia = Number(match[2]); }
  }
  if (/kpa/i.test(unit)) {
    if (sys !== undefined) sys *= 7.50062;
    if (dia !== undefined) dia *= 7.50062;
  }

  const metricLabel = findField(record, ['metric', 'measurementtype', 'datatype', 'vital', 'parameter', 'signal', 'name']);
  const metricValue = findField(record, ['value', 'measurementvalue', 'reading', 'quantity', 'result']);
  const kind = typeof metricLabel?.value === 'string' ? classifyMetric(metricLabel.value) : undefined;
  const longValue = readNumber(metricValue?.value);
  if (kind && longValue !== undefined) {
    if (kind === 'heartRate' && longValue >= 25 && longValue <= 240) row.heartRate = Math.round(longValue);
    if (kind === 'spo2') {
      const adjusted = longValue > 0 && longValue <= 1 ? longValue * 100 : longValue;
      if (adjusted >= 50 && adjusted <= 100) row.spo2 = Math.round(adjusted * 10) / 10;
    }
    if (kind === 'temperature') {
      const parsed = parseTemperature(longValue, String(metricLabel?.value || ''), unit);
      if (parsed !== undefined) row.temperatureC = parsed;
    }
    if (kind === 'systolic' && longValue >= 50 && longValue <= 260) sys = longValue;
    if (kind === 'diastolic' && longValue >= 30 && longValue <= 160) dia = longValue;
    if (kind === 'bloodPressure' && typeof metricValue?.value === 'string') {
      const match = metricValue.value.match(/(\d{2,3})\s*[\/-]\s*(\d{2,3})/);
      if (match) { sys = Number(match[1]); dia = Number(match[2]); }
    }
  }

  if (sys !== undefined && sys >= 50 && sys <= 260) row.systolic = Math.round(sys);
  if (dia !== undefined && dia >= 30 && dia <= 160) row.diastolic = Math.round(dia);
  if (row.systolic !== undefined && row.diastolic !== undefined && row.systolic <= row.diastolic) {
    delete row.systolic;
    delete row.diastolic;
  }
  return row.heartRate !== undefined || row.spo2 !== undefined || row.temperatureC !== undefined ||
    row.systolic !== undefined || row.diastolic !== undefined ? row : null;
}

function mergeVitals(rows: VitalsRow[]): VitalsRow[] {
  const grouped = new Map<string, VitalsRow>();
  for (const row of rows) {
    const key = row.timestamp ? row.source + '|' + row.timestamp : row.id;
    const existing = grouped.get(key);
    if (!existing) grouped.set(key, { ...row });
    else grouped.set(key, { ...existing, ...row, id: existing.id, order: Math.max(existing.order, row.order) });
  }
  return Array.from(grouped.values()).sort((a, b) => {
    const left = a.timestamp ? Date.parse(a.timestamp) : NaN;
    const right = b.timestamp ? Date.parse(b.timestamp) : NaN;
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return left - right;
    return a.order - b.order;
  });
}

async function parseUploadedFiles(files: File[], nextOrder: () => number) {
  const rows: VitalsRow[] = [];
  const summaries: FileSummary[] = [];
  const issues: string[] = [];
  for (const file of files) {
    if (file.size > MAX_ARCHIVE_BYTES) {
      issues.push(file.name + ': file is larger than the 30 MB import limit.');
      continue;
    }
    try {
      const fileEntries: ZipEntry[] = [];
      if (/\.zip$/i.test(file.name)) {
        fileEntries.push(...await unzipEntries(await file.arrayBuffer()));
      } else {
        fileEntries.push({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) });
      }
      let fileRows: VitalsRow[] = [];
      for (const entry of fileEntries) {
        if (!SUPPORTED_DATA_FILE.test(entry.name)) continue;
        try {
          const records = await parseDataFile(entry.name, entry.data);
          for (const record of records) {
            const parsed = rowToVitals(record, entry.name, nextOrder());
            if (parsed) fileRows.push(parsed);
          }
        } catch (error) {
          issues.push(entry.name + ': ' + (error instanceof Error ? error.message : 'could not be read.'));
        }
      }
      fileRows = mergeVitals(fileRows);
      const kinds = new Set<string>();
      fileRows.forEach((row) => {
        if (row.heartRate !== undefined) kinds.add('Heart rate');
        if (row.spo2 !== undefined) kinds.add('SpO₂');
        if (row.temperatureC !== undefined) kinds.add('Body temperature');
        if (row.systolic !== undefined && row.diastolic !== undefined) kinds.add('Blood pressure');
      });
      rows.push(...fileRows);
      summaries.push({
        name: file.name,
        records: fileRows.length,
        metrics: Array.from(kinds),
        note: fileRows.length ? undefined : 'No recognized vital columns were found in supported files.',
      });
    } catch (error) {
      issues.push(file.name + ': ' + (error instanceof Error ? error.message : 'could not be read.'));
      summaries.push({ name: file.name, records: 0, metrics: [], note: 'Could not read this file.' });
    }
  }
  return { rows: mergeVitals(rows), summaries, issues };
}

function formatTimestamp(value: string | null): string {
  if (!value) return 'Timestamp not included in file';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function average(values: number[]): string {
  if (!values.length) return '—';
  return (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1);
}

function range(values: number[]): string {
  if (!values.length) return 'No readings yet';
  const bounds = values.reduce((result, value) => ({
    min: Math.min(result.min, value),
    max: Math.max(result.max, value),
  }), { min: values[0], max: values[0] });
  return bounds.min.toFixed(1) + '–' + bounds.max.toFixed(1);
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const points = values.slice(-14);
  if (points.length < 2) return <div className="mt-4 h-9 text-xs text-slate-400">Add more readings to see a trend</div>;
  const low = Math.min(...points);
  const high = Math.max(...points);
  const spread = high - low || 1;
  const coordinates = points.map((value, index) => {
    const x = 2 + index * (196 / (points.length - 1));
    const y = 32 - ((value - low) / spread) * 25;
    return x + ',' + y;
  }).join(' ');
  return (
    <svg className="mt-3 h-9 w-full" viewBox="0 0 200 36" role="img" aria-label="Recent reading trend">
      <polyline points={coordinates} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MetricCard({
  title, value, unit, detail, count, icon: Icon, color, values,
}: {
  title: string;
  value: string;
  unit: string;
  detail: string;
  count: number;
  icon: MetricIcon;
  color: string;
  values: number[];
}) {
  return (
    <article className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-600">{title}</p>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">{value}</span>
            {value !== '—' && <span className="text-sm font-semibold text-slate-500">{unit}</span>}
          </div>
        </div>
        <div className="rounded-2xl p-3" style={{ backgroundColor: color + '18', color }}>
          <Icon size={21} strokeWidth={2.2} />
        </div>
      </div>
      <p className="mt-2 min-h-5 text-xs text-slate-500">{detail}</p>
      <Sparkline values={values} color={color} />
      <div className="mt-2 border-t border-slate-100 pt-3 text-xs font-medium text-slate-500">{count} readings in imported files</div>
    </article>
  );
}

function isVitalsReading(row: VitalsRow) {
  return row.heartRate !== undefined || row.spo2 !== undefined || row.temperatureC !== undefined ||
    (row.systolic !== undefined && row.diastolic !== undefined);
}

export default function BluetoothTestPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const orderRef = useRef(0);
  const [rows, setRows] = useState<VitalsRow[]>([]);
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function importFiles(selected: File[]) {
    if (!selected.length) return;
    setLoading(true);
    setError('');
    setNotice('');
    orderRef.current = 0;
    try {
      const result = await parseUploadedFiles(selected, () => {
        orderRef.current += 1;
        return orderRef.current;
      });
      setRows(result.rows);
      setFiles(result.summaries);
      if (result.issues.length) setError(result.issues.slice(0, 4).join(' '));
      if (!result.rows.length) {
        setNotice('No supported vital readings were found. ZIP archives can contain CSV, TSV, JSON, XML, or XLSX data. Check that the file has timestamp and measurement columns.');
      } else {
        setNotice('Imported ' + result.rows.length + ' time-stamped or ordered record(s). The archive was analyzed in this browser tab.');
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not read the selected files.');
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    void importFiles(Array.from(event.target.files || []));
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void importFiles(Array.from(event.dataTransfer.files || []));
  }

  const heartRows = useMemo(() => rows.filter((row) => row.heartRate !== undefined), [rows]);
  const oxygenRows = useMemo(() => rows.filter((row) => row.spo2 !== undefined), [rows]);
  const temperatureRows = useMemo(() => rows.filter((row) => row.temperatureC !== undefined), [rows]);
  const pressureRows = useMemo(() => rows.filter((row) => row.systolic !== undefined && row.diastolic !== undefined), [rows]);
  const latest = <T extends VitalsRow>(items: T[]) => items[items.length - 1];
  const latestHeart = latest(heartRows);
  const latestOxygen = latest(oxygenRows);
  const latestTemperature = latest(temperatureRows);
  const latestPressure = latest(pressureRows);
  const recent = [...rows].filter(isVitalsReading).reverse().slice(0, 12);

  const heartValues = heartRows.map((row) => row.heartRate!);
  const oxygenValues = oxygenRows.map((row) => row.spo2!);
  const temperatureValues = temperatureRows.map((row) => row.temperatureC!);
  const systolicValues = pressureRows.map((row) => row.systolic!);

  return (
    <div className="min-h-screen bg-[#f3f7fa] text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#0b2738] text-white">
              <Activity size={21} />
            </div>
            <div>
              <div className="font-bold tracking-tight text-slate-900">LifeTwin <span className="text-teal-700">Vitals</span></div>
              <div className="text-xs text-slate-500">Private health data workspace</div>
            </div>
          </div>
          <a href="/" className="inline-flex items-center gap-1 text-sm font-semibold text-slate-600 transition hover:text-teal-700">
            Back to LifeTwin <ArrowUpRight size={15} />
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-11">
        <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#102d41] via-[#0f5261] to-[#087d7c] px-6 py-8 text-white shadow-xl shadow-teal-950/10 sm:px-10 sm:py-11">
          <div className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute -right-6 -top-16 h-64 w-64 rounded-full border border-white/10" />
          <div className="relative max-w-3xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold tracking-wide text-teal-50">
              <ShieldCheck size={15} /> LOCAL FILE ANALYSIS
            </div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Your health data, in one clear view.</h1>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-teal-50/90 sm:text-base">
              Import ZIP exports and review heart rate, oxygen saturation, body temperature, and blood pressure together.
            </p>
            <div className="mt-7 flex flex-wrap gap-2 text-xs font-semibold text-white/85">
              <span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">4 vital categories</span>
              <span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">ZIP · CSV · JSON · XML · XLSX</span>
              <span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">Processed in this browser</span>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-5 lg:grid-cols-[1.35fr_.65fr]">
          <div
            className={'rounded-3xl border-2 border-dashed p-6 transition sm:p-8 ' +
              (dragging ? 'border-teal-600 bg-teal-50' : 'border-slate-300 bg-white')}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".zip,.csv,.tsv,.txt,.json,.xml,.xlsx"
              multiple
              className="hidden"
              onChange={handleFileChange}
              aria-label="Choose health data ZIP or export files"
            />
            <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
                <FileArchive size={27} />
              </div>
              <div className="flex-1">
                <h2 className="text-lg font-bold text-slate-900">Import your health export</h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">Drop one or more ZIP files here, or select them. We read supported CSV, TSV, JSON, XML, and XLSX files inside each archive.</p>
              </div>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={loading}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#0b2738] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60"
              >
                <Upload size={17} /> {loading ? 'Analyzing…' : 'Choose ZIP files'}
              </button>
            </div>
            <p className="mt-5 text-xs text-slate-500">Up to 30 MB per archive. Your selected files stay in this browser tab and are not sent to LifeTwin’s server.</p>
            {loading && <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full w-2/3 animate-pulse rounded-full bg-teal-600" /></div>}
          </div>

          <aside className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><FileCheck2 size={18} className="text-teal-700" /> What gets mapped</div>
            <ul className="mt-4 space-y-3 text-sm text-slate-600">
              <li className="flex justify-between gap-3"><span>Heart rate</span><span className="font-medium text-slate-800">BPM / pulse</span></li>
              <li className="flex justify-between gap-3"><span>Oxygen saturation</span><span className="font-medium text-slate-800">SpO₂ / blood oxygen</span></li>
              <li className="flex justify-between gap-3"><span>Body temperature</span><span className="font-medium text-slate-800">°C or °F</span></li>
              <li className="flex justify-between gap-3"><span>Blood pressure</span><span className="font-medium text-slate-800">Systolic / diastolic</span></li>
            </ul>
            <p className="mt-4 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">Column names are matched automatically. Imported values are kept only in this page session; clearing or refreshing the tab removes them.</p>
          </aside>
        </section>

        {error && (
          <div role="alert" className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">{error}</div>
        )}
        {notice && (
          <div role="status" className="mt-5 rounded-2xl border border-teal-100 bg-teal-50 px-4 py-3 text-sm leading-6 text-teal-900">{notice}</div>
        )}

        {files.length > 0 && (
          <section className="mt-7 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-slate-900">Imported files</h2>
                <p className="mt-1 text-xs text-slate-500">{files.length} file(s) analyzed in this tab</p>
              </div>
              <button type="button" onClick={() => { setRows([]); setFiles([]); setError(''); setNotice('Imported data cleared from this tab.'); }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 transition hover:border-rose-200 hover:text-rose-700">
                <Trash2 size={16} /> Clear data
              </button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {files.map((file) => (
                <div key={file.name} className="rounded-2xl bg-slate-50 p-4">
                  <div className="truncate text-sm font-semibold text-slate-800" title={file.name}>{file.name}</div>
                  <div className="mt-2 text-xs text-slate-500">{file.records} records{file.metrics.length ? ' · ' + file.metrics.join(', ') : ''}</div>
                  {file.note && <div className="mt-2 text-xs text-amber-700">{file.note}</div>}
                </div>
              ))}
            </div>
          </section>
        )}

        {rows.length > 0 && (
          <>
            <section className="mt-7">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[.18em] text-teal-700">Imported overview</p>
                  <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Your latest readings</h2>
                </div>
                <div className="text-sm text-slate-500">{rows.length} combined record(s)</div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  title="Heart rate"
                  value={latestHeart ? String(latestHeart.heartRate) : '—'}
                  unit="BPM"
                  detail={latestHeart ? 'Latest in file · avg ' + average(heartValues) + ' · range ' + range(heartValues) : 'No matching heart-rate column found'}
                  count={heartRows.length}
                  icon={HeartPulse}
                  color="#df5268"
                  values={heartValues}
                />
                <MetricCard
                  title="Oxygen saturation"
                  value={latestOxygen ? String(latestOxygen.spo2) : '—'}
                  unit="%"
                  detail={latestOxygen ? 'Latest in file · avg ' + average(oxygenValues) + ' · range ' + range(oxygenValues) : 'No matching SpO₂ column found'}
                  count={oxygenRows.length}
                  icon={Droplets}
                  color="#3f78d6"
                  values={oxygenValues}
                />
                <MetricCard
                  title="Body temperature"
                  value={latestTemperature ? latestTemperature.temperatureC!.toFixed(1) : '—'}
                  unit="°C"
                  detail={latestTemperature ? 'Latest in file · avg ' + average(temperatureValues) + ' °C' : 'No matching body-temperature column found'}
                  count={temperatureRows.length}
                  icon={Thermometer}
                  color="#e58846"
                  values={temperatureValues}
                />
                <MetricCard
                  title="Blood pressure"
                  value={latestPressure ? latestPressure.systolic + ' / ' + latestPressure.diastolic : '—'}
                  unit="mmHg"
                  detail={latestPressure ? 'Latest pair · systolic avg ' + average(pressureRows.map((row) => row.systolic!)) + ' · diastolic avg ' + average(pressureRows.map((row) => row.diastolic!)) : 'No paired systolic and diastolic columns found'}
                  count={pressureRows.length}
                  icon={Gauge}
                  color="#835ed0"
                  values={systolicValues}
                />
              </div>
            </section>

            <section className="mt-7 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-5 sm:px-6">
                <div>
                  <h2 className="font-bold text-slate-900">Recent imported measurements</h2>
                  <p className="mt-1 text-xs text-slate-500">Values are shown only when matching fields were found in your files.</p>
                </div>
                <div className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600"><Activity size={14} /> {rows.length} rows</div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold sm:px-6">Recorded</th>
                      <th className="px-4 py-3 font-semibold">Heart rate</th>
                      <th className="px-4 py-3 font-semibold">SpO₂</th>
                      <th className="px-4 py-3 font-semibold">Temperature</th>
                      <th className="px-4 py-3 font-semibold">Blood pressure</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recent.map((row) => (
                      <tr key={row.id} className="text-slate-700">
                        <td className="px-5 py-3 text-xs text-slate-500 sm:px-6">{formatTimestamp(row.timestamp)}</td>
                        <td className="px-4 py-3 font-semibold">{row.heartRate === undefined ? '—' : row.heartRate + ' BPM'}</td>
                        <td className="px-4 py-3 font-semibold">{row.spo2 === undefined ? '—' : row.spo2 + '%'}</td>
                        <td className="px-4 py-3 font-semibold">{row.temperatureC === undefined ? '—' : row.temperatureC.toFixed(1) + ' °C'}</td>
                        <td className="px-4 py-3 font-semibold">{row.systolic === undefined || row.diastolic === undefined ? '—' : row.systolic + ' / ' + row.diastolic + ' mmHg'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        <footer className="mt-8 flex flex-col gap-2 border-t border-slate-200 py-5 text-xs leading-5 text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span className="inline-flex items-center gap-2"><ShieldCheck size={14} className="text-teal-700" /> Imported files are processed locally in this browser tab.</span>
          <span>Descriptive summaries only; not a medical diagnosis.</span>
        </footer>
      </main>
    </div>
  );
}
