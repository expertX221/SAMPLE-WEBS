import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  FileArchive,
  FileSpreadsheet,
  HeartPulse,
  RefreshCw,
  Thermometer,
  Trash2,
  UploadCloud,
  Wind,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { analyzeHealthMetricFiles, type HealthMetricCard } from '../lib/healthMetricFiles';
import { useLifeTwin } from '../context/LifeTwinContext';
import { cacheHealthConnectSnapshot, clearRemoteHealthConnectSnapshot, loadHealthConnectSnapshot, parseHealthConnectCsvFiles, restoreHealthConnectSnapshot, saveHealthConnectCsvData, syncHealthConnectSnapshot, type HealthConnectSnapshot } from '../lib/healthConnectCsv';
import {
  analyzeHealthZipFiles,
  createSampleVitalsZipBlob,
  type VitalCategory,
  type ZipAnalysisResult,
} from '../lib/zipVitalsAnalyzer';

type FilterTab = 'all' | VitalCategory;

interface UnifiedRow {
  id: string;
  category: VitalCategory;
  label: string;
  displayValue: string;
  timestamp: number;
  isoTime: string;
  sourceFile: string;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getHrBadge(bpm: number): { text: string; tone: string } {
  if (bpm < 55) return { text: 'Low / Resting', tone: 'bg-sky-50 text-sky-700 border-sky-200' };
  if (bpm <= 100) return { text: 'Normal Range', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  return { text: 'Elevated', tone: 'bg-amber-50 text-amber-800 border-amber-200' };
}

function getSpo2Badge(pct: number): { text: string; tone: string } {
  if (pct >= 95) return { text: 'Normal (95–100%)', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (pct >= 90) return { text: 'Borderline', tone: 'bg-amber-50 text-amber-800 border-amber-200' };
  return { text: 'Low (<90%)', tone: 'bg-rose-50 text-rose-700 border-rose-200' };
}

function getTempBadge(celsius: number): { text: string; tone: string } {
  if (celsius < 36.1) return { text: 'Below Normal', tone: 'bg-sky-50 text-sky-700 border-sky-200' };
  if (celsius <= 37.2) return { text: 'Normal (36.1–37.2°C)', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (celsius <= 38.0) return { text: 'Mildly Elevated', tone: 'bg-amber-50 text-amber-800 border-amber-200' };
  return { text: 'Fever (>38.0°C)', tone: 'bg-rose-50 text-rose-700 border-rose-200' };
}

function getBpBadge(sys: number, dia: number): { text: string; tone: string } {
  if (sys < 120 && dia < 80) return { text: 'Normal (<120/80)', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (sys < 130 && dia < 80) return { text: 'Elevated', tone: 'bg-amber-50 text-amber-800 border-amber-200' };
  return { text: 'High Reading', tone: 'bg-rose-50 text-rose-700 border-rose-200' };
}

export default function BluetoothTestPage() {
  const { state, navigate } = useLifeTwin();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ZipAnalysisResult | null>(null);
  const [directMetrics, setDirectMetrics] = useState<HealthMetricCard[]>([]);
  const [directFiles, setDirectFiles] = useState<string[]>([]);
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>('C');
  const [activeChart, setActiveChart] = useState<VitalCategory>('heartRate');
  const [tableFilter, setTableFilter] = useState<FilterTab>('all');
  const [csvDashboardStatus, setCsvDashboardStatus] = useState('');
  const [savedCsvSnapshot, setSavedCsvSnapshot] = useState<HealthConnectSnapshot>(() => loadHealthConnectSnapshot(state.user?.id || 'guest'));

  React.useEffect(() => {
    let active = true;
    const userId = state.user?.id || 'guest';
    setSavedCsvSnapshot(loadHealthConnectSnapshot(userId));
    void (async () => {
      try {
        const remote = await restoreHealthConnectSnapshot(userId);
        if (!active || !remote?.days?.length) return;
        const local = loadHealthConnectSnapshot(userId);
        if (!local.updatedAt || remote.updatedAt > local.updatedAt) {
          setSavedCsvSnapshot(remote);
          cacheHealthConnectSnapshot(userId, remote);
        }
      } catch { /* local copy remains available when cloud sync is not configured */ }
    })();
    return () => { active = false; };
  }, [state.user?.id]);

  const formatTemp = (celsius: number) =>
    tempUnit === 'C' ? `${celsius.toFixed(1)} °C` : `${((celsius * 9) / 5 + 32).toFixed(1)} °F`;

  async function handleImportFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList).filter((file) => /\.(zip|csv|tsv|json|ndjson|jsonl)$/i.test(file.name));
    if (!files.length) { setError('Select ZIP, CSV, or JSON health data files.'); return; }
    const archives = files.filter((file) => file.name.toLowerCase().endsWith('.zip'));
    const dataFiles = files.filter((file) => !file.name.toLowerCase().endsWith('.zip'));
    if (archives.length && dataFiles.length) { setError('Choose ZIP archives or CSV/JSON files in one import at a time.'); return; }
    setAnalyzing(true);
    setError(null);
    try {
      if (dataFiles.length) {
        const metrics = await analyzeHealthMetricFiles(dataFiles);
        const dailyCsvRows = await parseHealthConnectCsvFiles(dataFiles);
        if (dailyCsvRows.length) {
          const snapshot = saveHealthConnectCsvData(state.user?.id || 'guest', dailyCsvRows, dataFiles.filter(file => /\.(csv|tsv)$/i.test(file.name)).map(file => file.name));
          setSavedCsvSnapshot(snapshot);
          try {
            const synced = await syncHealthConnectSnapshot(state.user?.id || 'guest', snapshot);
            setSavedCsvSnapshot(synced);
            setCsvDashboardStatus(dailyCsvRows.length + ' daily dates are saved to your LifeTwin health store and ready for Overview.');
          } catch {
            setCsvDashboardStatus(dailyCsvRows.length + ' daily dates are saved in this browser. Cloud storage is not connected yet.');
          }
        } else {
          setCsvDashboardStatus('');
        }
        setResult(null);
        setDirectFiles(dataFiles.map((file) => file.name));
        setDirectMetrics(metrics);
        if (!metrics.length) setError('No supported metrics with values were found in these files.');
      } else {
        const analysis = await analyzeHealthZipFiles(archives);
        setResult(analysis);
        setDirectFiles([]);
        setDirectMetrics([]);
        if (analysis.heartRate.count > 0) setActiveChart('heartRate');
        else if (analysis.oxygenSaturation.count > 0) setActiveChart('oxygenSaturation');
        else if (analysis.bodyTemperature.count > 0) setActiveChart('bodyTemperature');
        else if (analysis.bloodPressure.count > 0) setActiveChart('bloodPressure');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze the selected files.');
    } finally { setAnalyzing(false); }
  }

  async function handleRunSampleZip() {
    setAnalyzing(true);
    setError(null);
    try {
      const blob = await createSampleVitalsZipBlob();
      const sampleFile = new File([blob], 'sample_vitals_export.zip', {
        type: 'application/zip',
        lastModified: Date.now(),
      });
      await handleImportFiles([sampleFile]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate sample ZIP.');
      setAnalyzing(false);
    }
  }

  function handleExportAllocatedJson() {
    if (!result) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      archives: result.archiveNames,
      vitals: {
        heartRate: result.heartRate,
        oxygenSaturation: result.oxygenSaturation,
        bodyTemperature: result.bodyTemperature,
        bloodPressure: result.bloodPressure,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lifetwin-allocated-vitals.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function clearSavedCsvData() {
    if (!window.confirm('Clear imported CSV health data from this browser and its cloud health store?')) return;
    localStorage.removeItem('lifetwin-health-connect-csv-v1:' + (state.user?.id || 'guest'));
    localStorage.removeItem('lifetwin-health-connect-csv-v1:' + (state.user?.id || 'guest') + ':encryption-key');
    try { await clearRemoteHealthConnectSnapshot(state.user?.id || 'guest'); } catch { setError('Local data was cleared, but cloud data could not be reached.'); }
    setSavedCsvSnapshot({ days: [], files: [], updatedAt: '' });
    setCsvDashboardStatus('Imported CSV data cleared.');
  }

  const unifiedRows = useMemo<UnifiedRow[]>(() => {
    if (!result) return [];
    const rows: UnifiedRow[] = [
      ...result.heartRate.samples.map((s) => ({
        id: s.id,
        category: 'heartRate' as const,
        label: 'Heart Rate',
        displayValue: `${s.value} BPM`,
        timestamp: s.timestamp,
        isoTime: s.isoTime,
        sourceFile: s.sourceFile,
      })),
      ...result.oxygenSaturation.samples.map((s) => ({
        id: s.id,
        category: 'oxygenSaturation' as const,
        label: 'Oxygen Saturation',
        displayValue: `${s.value}%`,
        timestamp: s.timestamp,
        isoTime: s.isoTime,
        sourceFile: s.sourceFile,
      })),
      ...result.bodyTemperature.samples.map((s) => ({
        id: s.id,
        category: 'bodyTemperature' as const,
        label: 'Body Temperature',
        displayValue: formatTemp(s.value),
        timestamp: s.timestamp,
        isoTime: s.isoTime,
        sourceFile: s.sourceFile,
      })),
      ...result.bloodPressure.samples.map((s) => ({
        id: s.id,
        category: 'bloodPressure' as const,
        label: 'Blood Pressure',
        displayValue: `${s.systolic}/${s.diastolic} mmHg`,
        timestamp: s.timestamp,
        isoTime: s.isoTime,
        sourceFile: s.sourceFile,
      })),
    ];
    return rows.sort((a, b) => b.timestamp - a.timestamp);
  }, [result, tempUnit]);

  const filteredRows = useMemo(
    () => (tableFilter === 'all' ? unifiedRows : unifiedRows.filter((r) => r.category === tableFilter)),
    [unifiedRows, tableFilter]
  );

  const chartData = useMemo(() => {
    if (!result) return [];
    if (activeChart === 'heartRate') {
      return result.heartRate.samples.slice(-60).map((s) => ({
        time: formatTime(s.timestamp),
        primary: s.value,
      }));
    }
    if (activeChart === 'oxygenSaturation') {
      return result.oxygenSaturation.samples.slice(-60).map((s) => ({
        time: formatTime(s.timestamp),
        primary: s.value,
      }));
    }
    if (activeChart === 'bodyTemperature') {
      return result.bodyTemperature.samples.slice(-60).map((s) => ({
        time: formatTime(s.timestamp),
        primary: tempUnit === 'C' ? s.value : Number(((s.value * 9) / 5 + 32).toFixed(1)),
      }));
    }
    return result.bloodPressure.samples.slice(-60).map((s) => ({
      time: formatTime(s.timestamp),
      primary: s.systolic,
      secondary: s.diastolic,
    }));
  }, [result, activeChart, tempUnit]);

  const hrBadge = result?.heartRate.latest ? getHrBadge(result.heartRate.latest.value) : null;
  const spo2Badge = result?.oxygenSaturation.latest ? getSpo2Badge(result.oxygenSaturation.latest.value) : null;
  const tempBadge = result?.bodyTemperature.latest ? getTempBadge(result.bodyTemperature.latest.value) : null;
  const bpBadge = result?.bloodPressure.latest
    ? getBpBadge(result.bloodPressure.latest.systolic, result.bloodPressure.latest.diastolic)
    : null;

  return (
    <div className="min-h-full bg-gradient-to-br from-[#e9f7f6] via-[#f8fafd] to-[#edf3f7] text-[#0B1D39] px-4 sm:px-6 py-8 pb-20">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Page controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-extrabold tracking-widest uppercase text-[#087f82]">
            Personal health data import
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTempUnit((u) => (u === 'C' ? 'F' : 'C'))}
              className="rounded-full border border-[#b9dcda] bg-white px-3 py-1.5 text-xs font-bold text-[#087f82] hover:bg-[#eaf6f5] transition-colors cursor-pointer"
            >
              Temp Unit: °{tempUnit}
            </button>
            <span className="rounded-full border border-[#b9dcda] bg-white/90 px-3.5 py-1.5 text-[11px] font-extrabold tracking-widest uppercase text-[#087f82]">
              ZIP Vitals Analyzer
            </span>
          </div>
        </div>

        {/* Hero */}
        <header className="space-y-3">
          <div className="text-xs font-extrabold tracking-[0.16em] uppercase text-[#087f82]">
            Automated Health Archive Ingestion
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0B1D39] leading-[1.08]">
            Upload your health ZIP to analyze &amp; allot vitals.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
            Drop a <code className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-xs font-mono">.zip</code> export
            (Health Connect <code className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-xs font-mono">.db</code>,
            JSON, CSV, XLSX, or XML). LifeTwin extracts the files inside your browser, analyzes every vital record, and assigns the
            values directly to Heart Rate, Oxygen Saturation, Body Temperature, and Blood Pressure.
          </p>
        </header>

        {/* ZIP Upload Panel */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleImportFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-2xl border-2 border-dashed transition-all p-6 sm:p-8 bg-white/90 shadow-sm ${
            dragging ? 'border-[#087f82] bg-[#eaf6f5]/60 scale-[1.005]' : 'border-[#c6dfde]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,.csv,.tsv,.json,.ndjson,.jsonl,application/zip,text/csv,application/json"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleImportFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#eaf6f5] border border-[#b9dcda] flex items-center justify-center shrink-0 text-[#087f82]">
                {analyzing ? <RefreshCw className="w-6 h-6 animate-spin" /> : <UploadCloud className="w-6 h-6" />}
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#0B1D39]">
                  {analyzing ? 'Extracting & analyzing ZIP archive…' : 'Upload Health Data Files'}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Drag and drop ZIP, CSV, or JSON files here, or browse from your device.
                  CSV records are analyzed in your browser, then saved to the health store when cloud storage is enabled. A local copy is kept on this device.
                </p>
                <div className="flex flex-wrap gap-2 mt-3 text-[11px] font-semibold text-slate-500">
                  <span className="px-2 py-0.5 rounded bg-slate-100">Health Connect .db</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100">JSON / NDJSON</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100">CSV / TSV</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100">XLSX</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100">Apple Health XML</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={analyzing}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#087f82] hover:bg-[#06696c] text-white px-4 py-2.5 text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                <FileArchive className="w-4 h-4" />
                Select Files
              </button>
              <button
                type="button"
                disabled={analyzing}
                onClick={() => {
                  void handleRunSampleZip();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#c6dfde] bg-white hover:bg-[#eaf6f5] text-[#0B1D39] px-3.5 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                Load Sample ZIP
              </button>
              {result && (
                <>
                  <button
                    type="button"
                    onClick={handleExportAllocatedJson}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-3.5 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResult(null);
                      setError(null);
                    }}
                    aria-label="Clear analyzed data"
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-slate-500 px-3 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2 font-semibold text-[#0B1D39]">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Analyzed {result.archiveNames.join(', ')} · {result.filesScanned.length} inner file(s) ·{' '}
                {result.totalRecordsExtracted} vital reading(s) allotted
              </div>
              <div>Completed at {result.analyzedAt}</div>
            </div>
          )}
        </section>

        {savedCsvSnapshot.days.length > 0 && (
          <section aria-label="Saved CSV health data" className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0B1D39]">Health data saved for Overview</h2>
                <p className="mt-1 text-sm text-slate-600">{savedCsvSnapshot.days.length} dates · {savedCsvSnapshot.days[0].dateKey} through {savedCsvSnapshot.days[savedCsvSnapshot.days.length - 1].dateKey}</p>
                {savedCsvSnapshot.files.length > 0 && <p className="mt-1 text-xs text-slate-500">Files: {savedCsvSnapshot.files.join(', ')}</p>}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => navigate('overview')} className="rounded-lg bg-[#0B1D39] px-3 py-2 text-xs font-semibold text-white">View Overview</button>
                <button type="button" onClick={() => void clearSavedCsvData()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">Clear imported data</button>
              </div>
            </div>
          </section>
        )}

        {directFiles.length > 0 && (
          <section aria-label="Imported health metrics" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500">Analyzed locally: {directFiles.join(', ')}</div>
              <button type="button" onClick={() => { setDirectFiles([]); setDirectMetrics([]); setError(null); }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                <Trash2 className="w-3.5 h-3.5" /> Clear preview
              </button>
            </div>
            {csvDashboardStatus && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800"><span><CheckCircle2 className="mr-1.5 inline h-4 w-4" />{csvDashboardStatus}</span><button type="button" onClick={() => navigate('overview')} className="rounded-lg bg-[#0B1D39] px-3 py-2 text-xs font-semibold text-white">View Overview dashboard</button></div>}
            {directMetrics.length ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {directMetrics.map((metric) => (
                  <article key={metric.key} className="rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm min-h-[150px] flex flex-col justify-between">
                    <div>
                      <div className="text-xs font-extrabold tracking-widest uppercase text-slate-500">{metric.label}</div>
                      <div className="mt-4 flex items-baseline gap-1.5">
                        <span className="font-mono-tabular text-3xl font-extrabold text-[#0B1D39]">{metric.latestValue}</span>
                        {metric.unit && <span className="text-sm font-bold text-slate-500">{metric.unit}</span>}
                      </div>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500">
                      {metric.average !== null ? `Average ${metric.average}${metric.unit ? ' ' + metric.unit : ''} · ` : ''}{metric.count} reading(s) · {formatTime(metric.latestTime)}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 bg-white p-5 text-sm text-slate-500">No supported metrics with values were found.</p>
            )}
          </section>
        )}

        {/* Four Vital Cards */}
        <section aria-label="Allocated Vitals" hidden={directFiles.length > 0} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Heart Rate */}
          <article className="rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm flex flex-col justify-between min-h-[188px]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold tracking-widest uppercase text-slate-500">Heart Rate</span>
                <span className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <HeartPulse className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="font-mono-tabular text-3xl font-extrabold text-[#0B1D39]">
                  {result?.heartRate.latest ? result.heartRate.latest.value : '—'}
                </span>
                <span className="text-sm font-bold text-slate-500">BPM</span>
              </div>
              {hrBadge && (
                <span className={`inline-block mt-2 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${hrBadge.tone}`}>
                  {hrBadge.text}
                </span>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
              {result?.heartRate.latest ? (
                <>
                  <div className="flex justify-between">
                    <span>Avg / Range</span>
                    <span className="font-mono-tabular font-semibold text-slate-700">
                      {result.heartRate.average} ({result.heartRate.min}–{result.heartRate.max})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Samples ({result.heartRate.count})</span>
                    <span className="truncate max-w-[140px]" title={result.heartRate.latest.sourceFile}>
                      {formatTime(result.heartRate.latest.timestamp)}
                    </span>
                  </div>
                </>
              ) : (
                <div>{result ? 'No heart rate records found in ZIP' : 'Upload a ZIP file to assign value'}</div>
              )}
            </div>
          </article>

          {/* Oxygen Saturation */}
          <article className="rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm flex flex-col justify-between min-h-[188px]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold tracking-widest uppercase text-slate-500">Oxygen Saturation</span>
                <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                  <Wind className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="font-mono-tabular text-3xl font-extrabold text-[#0B1D39]">
                  {result?.oxygenSaturation.latest ? result.oxygenSaturation.latest.value : '—'}
                </span>
                <span className="text-sm font-bold text-slate-500">% SpO₂</span>
              </div>
              {spo2Badge && (
                <span className={`inline-block mt-2 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${spo2Badge.tone}`}>
                  {spo2Badge.text}
                </span>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
              {result?.oxygenSaturation.latest ? (
                <>
                  <div className="flex justify-between">
                    <span>Avg / Range</span>
                    <span className="font-mono-tabular font-semibold text-slate-700">
                      {result.oxygenSaturation.average}% ({result.oxygenSaturation.min}–{result.oxygenSaturation.max}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Samples ({result.oxygenSaturation.count})</span>
                    <span className="truncate max-w-[140px]" title={result.oxygenSaturation.latest.sourceFile}>
                      {formatTime(result.oxygenSaturation.latest.timestamp)}
                    </span>
                  </div>
                </>
              ) : (
                <div>{result ? 'No SpO₂ records found in ZIP' : 'Upload a ZIP file to assign value'}</div>
              )}
            </div>
          </article>

          {/* Body Temperature */}
          <article className="rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm flex flex-col justify-between min-h-[188px]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold tracking-widest uppercase text-slate-500">Body Temperature</span>
                <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Thermometer className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="font-mono-tabular text-3xl font-extrabold text-[#0B1D39]">
                  {result?.bodyTemperature.latest
                    ? tempUnit === 'C'
                      ? result.bodyTemperature.latest.value.toFixed(1)
                      : ((result.bodyTemperature.latest.value * 9) / 5 + 32).toFixed(1)
                    : '—'}
                </span>
                <span className="text-sm font-bold text-slate-500">°{tempUnit}</span>
              </div>
              {tempBadge && (
                <span className={`inline-block mt-2 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${tempBadge.tone}`}>
                  {tempBadge.text}
                </span>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
              {result?.bodyTemperature.latest && result.bodyTemperature.average !== null && result.bodyTemperature.min !== null && result.bodyTemperature.max !== null ? (
                <>
                  <div className="flex justify-between">
                    <span>Avg / Range</span>
                    <span className="font-mono-tabular font-semibold text-slate-700">
                      {formatTemp(result.bodyTemperature.average)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Samples ({result.bodyTemperature.count})</span>
                    <span className="truncate max-w-[140px]" title={result.bodyTemperature.latest.sourceFile}>
                      {formatTime(result.bodyTemperature.latest.timestamp)}
                    </span>
                  </div>
                </>
              ) : (
                <div>{result ? 'No temperature records found in ZIP' : 'Upload a ZIP file to assign value'}</div>
              )}
            </div>
          </article>

          {/* Blood Pressure */}
          <article className="rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm flex flex-col justify-between min-h-[188px]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold tracking-widest uppercase text-slate-500">Blood Pressure</span>
                <span className="w-8 h-8 rounded-xl bg-teal-50 text-[#087f82] flex items-center justify-center">
                  <Activity className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="font-mono-tabular text-3xl font-extrabold text-[#0B1D39]">
                  {result?.bloodPressure.latest
                    ? `${result.bloodPressure.latest.systolic}/${result.bloodPressure.latest.diastolic}`
                    : '—'}
                </span>
                <span className="text-sm font-bold text-slate-500">mmHg</span>
              </div>
              {bpBadge && (
                <span className={`inline-block mt-2 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${bpBadge.tone}`}>
                  {bpBadge.text}
                </span>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
              {result?.bloodPressure.latest ? (
                <>
                  <div className="flex justify-between">
                    <span>Average</span>
                    <span className="font-mono-tabular font-semibold text-slate-700">
                      {result.bloodPressure.avgSystolic}/{result.bloodPressure.avgDiastolic} mmHg
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Samples ({result.bloodPressure.count})</span>
                    <span className="truncate max-w-[140px]" title={result.bloodPressure.latest.sourceFile}>
                      {formatTime(result.bloodPressure.latest.timestamp)}
                    </span>
                  </div>
                </>
              ) : (
                <div>{result ? 'No blood pressure records found in ZIP' : 'Upload a ZIP file to assign value'}</div>
              )}
            </div>
          </article>
        </section>

        {/* Chart + Archive Breakdown when analyzed */}
        {result && (
          <>
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Trend Chart */}
              <div className="lg:col-span-2 rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0B1D39]">Analyzed Vital Trend</h2>
                    <p className="text-xs text-slate-500">Up to the latest 60 chronological samples extracted from your ZIP</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['heartRate', 'Heart Rate'],
                        ['oxygenSaturation', 'SpO₂'],
                        ['bodyTemperature', 'Temp'],
                        ['bloodPressure', 'Blood Pressure'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setActiveChart(key)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          activeChart === key
                            ? 'bg-[#087f82] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {chartData.length > 0 ? (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} domain={['auto', 'auto']} />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="primary"
                          name={
                            activeChart === 'heartRate'
                              ? 'Heart Rate (BPM)'
                              : activeChart === 'oxygenSaturation'
                              ? 'SpO₂ (%)'
                              : activeChart === 'bodyTemperature'
                              ? `Temp (°${tempUnit})`
                              : 'Systolic (mmHg)'
                          }
                          stroke="#087f82"
                          strokeWidth={2.5}
                          dot={{ r: 3 }}
                        />
                        {activeChart === 'bloodPressure' && (
                          <Line
                            type="monotone"
                            dataKey="secondary"
                            name="Diastolic (mmHg)"
                            stroke="#0284c7"
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                          />
                        )}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="h-64 flex items-center justify-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    No records extracted for this vital in the uploaded ZIP file.
                  </div>
                )}
              </div>

              {/* Files scanned inside ZIP */}
              <div className="rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm flex flex-col">
                <div className="flex items-center gap-2 mb-3">
                  <FileSpreadsheet className="w-4 h-4 text-[#087f82]" />
                  <h2 className="font-display text-lg font-bold text-[#0B1D39]">ZIP Contents Scanned</h2>
                </div>
                <div className="space-y-2.5 overflow-y-auto max-h-64 pr-1">
                  {result.filesScanned.map((file, idx) => (
                    <div
                      key={file.name + idx}
                      className="rounded-xl border border-slate-100 bg-[#f8fafd] px-3 py-2.5 text-xs"
                    >
                      <div className="font-semibold text-[#0B1D39] truncate" title={file.name}>
                        {file.name}
                      </div>
                      <div className="flex items-center justify-between text-slate-500 mt-1">
                        <span className="uppercase font-bold text-[10px] tracking-wider">{file.format}</span>
                        <span className="font-mono-tabular font-semibold text-[#087f82]">
                          {file.extractedCount} record(s)
                        </span>
                      </div>
                      {file.note && <div className="text-[11px] text-amber-700 mt-1">{file.note}</div>}
                    </div>
                  ))}
                </div>
                {result.warnings.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-amber-800 space-y-1">
                    {result.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Allotted Readings Table */}
            <section className="rounded-2xl border border-[#d8e7e6] bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0B1D39]">Allotted Vital Readings</h2>
                  <p className="text-xs text-slate-500">
                    Showing {Math.min(filteredRows.length, 100)} of {filteredRows.length} extracted reading(s), newest first
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', 'All'],
                      ['heartRate', 'Heart Rate'],
                      ['oxygenSaturation', 'SpO₂'],
                      ['bodyTemperature', 'Body Temp'],
                      ['bloodPressure', 'Blood Pressure'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTableFilter(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        tableFilter === key
                          ? 'bg-[#0B1D39] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredRows.length === 0 ? (
                <div className="text-sm text-slate-500 py-8 text-center">
                  No readings matched this filter.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="py-2.5 px-3 font-bold">Vital</th>
                        <th className="py-2.5 px-3 font-bold">Assigned Value</th>
                        <th className="py-2.5 px-3 font-bold">Recorded Time</th>
                        <th className="py-2.5 px-3 font-bold">Source Inside ZIP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.slice(0, 100).map((row) => (
                        <tr key={row.id} className="hover:bg-[#f8fafd]">
                          <td className="py-2.5 px-3 font-semibold text-[#0B1D39]">{row.label}</td>
                          <td className="py-2.5 px-3 font-mono-tabular font-bold text-[#087f82]">{row.displayValue}</td>
                          <td className="py-2.5 px-3 text-slate-600">{formatTime(row.timestamp)}</td>
                          <td className="py-2.5 px-3 text-slate-500 font-mono truncate max-w-[260px]" title={row.sourceFile}>
                            {row.sourceFile}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

