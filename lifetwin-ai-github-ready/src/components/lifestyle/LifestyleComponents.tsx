import React, { useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Edit2,
  FileDown, FileUp, Flame, Plus, Search, Trash2, X,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { HealthMeasurement } from '../../types/lifetwin';

const card = 'rounded-xl border border-slate-200 bg-white';
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2';

export interface LifestyleForm {
  dateKey: string;
  sleepStart: string;
  sleepEnd: string;
  sleepHours: number;
  sleepHoursManual: boolean;
  sleepQuality: number;
  exerciseType: string;
  customExerciseType: string;
  exerciseMinutes: number;
  steps: number;
  activeMinutes: number;
  moodScore: number;
  energyScore: number;
  focusScore: number;
  stressLevel: number;
  waterLiters: number;
  screenTimeMinutes: number;
  habits: string[];
  notes: string;
  tags: string[];
  dailyWin: string;
  tomorrowIntention: string;
}

export interface GoalTargets { sleepHours: number; steps: number; waterLiters: number; exerciseMinutes: number; }

export function TodaySummary({ entry, completion, streak, onLog }: {
  entry?: HealthMeasurement; completion: number; streak: number; onLog: () => void;
}) {
  return (
    <section className={card + ' p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-5'}>
      <div>
        <div className="flex items-center gap-2">
          <span className={entry ? 'rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-1 text-xs font-semibold' : 'rounded-full bg-slate-100 text-slate-600 px-2.5 py-1 text-xs font-semibold'}>
            {entry ? 'Logged today' : 'Not logged yet'}
          </span>
          <span className="text-xs text-slate-500">{entry ? 'Your check-in is saved' : 'A quick check-in keeps your trends useful'}</span>
        </div>
        <p className="mt-3 text-lg font-semibold text-[#0B1D39]">
          {entry ? 'Nice work showing up for yourself.' : streak > 0 ? 'Log today to keep your ' + streak + '-day streak.' : 'Log today to start your streak.'}
        </p>
        <p className="mt-1 text-sm text-slate-500">Daily goals completed: {completion}%</p>
      </div>
      <div className="flex items-center gap-4">
        <div className="relative flex h-20 w-20 items-center justify-center rounded-full" style={{ background: 'conic-gradient(#059669 ' + completion + '%, #e2e8f0 0)' }} aria-label={completion + '% of daily goals completed'}>
          <div className="flex h-[62px] w-[62px] items-center justify-center rounded-full bg-white text-lg font-bold tabular-nums text-[#0B1D39]">{completion}%</div>
        </div>
        <button type="button" onClick={onLog} className={'rounded-lg bg-[#0B1D39] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132E59] ' + focus}>
          {entry ? 'Edit today' : 'Log today'}
        </button>
      </div>
    </section>
  );
}

export function StatCard({ title, unit, current, previous, samples, emptyText }: {
  title: string; unit: string; current: number | null; previous: number | null; samples: number[]; emptyText: string;
}) {
  const change = current !== null && previous !== null ? Number((current - previous).toFixed(1)) : null;
  return (
    <article className={card + ' p-4'}>
      <p className="text-xs font-medium text-slate-500">{title} · 7-day average</p>
      {current === null ? (
        <p className="mt-3 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tabular-nums text-[#0B1D39]">{current}</span><span className="text-xs text-slate-500">{unit}</span>
            {change !== null && <span className={'ml-auto flex items-center gap-0.5 text-xs font-semibold ' + (change > 0 ? 'text-emerald-700' : change < 0 ? 'text-slate-500' : 'text-slate-400')}>
              {change > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : change < 0 ? <ArrowDownRight className="h-3.5 w-3.5" /> : null}
              {change > 0 ? '+' : ''}{change} vs prior 7 days
            </span>}
          </div>
          <div className="mt-2 h-10">
            {samples.length > 1 ? <ResponsiveContainer width="100%" height="100%">
              <LineChart data={samples.map((value, index) => ({ index, value }))}>
                <Line type="monotone" dataKey="value" stroke="#0284C7" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer> : <p className="pt-2 text-xs text-slate-400">Log 3 more days to see your averages</p>}
          </div>
        </>
      )}
    </article>
  );
}

export function HabitPills({ habits, selected, onToggle, onAdd, onMove }: {
  habits: string[]; selected: string[]; onToggle: (habit: string) => void; onAdd: () => void; onMove: (habit: string, direction: -1 | 1) => void;
}) {
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {habits.map((habit, index) => {
        const active = selected.includes(habit);
        return <div key={habit} className="flex items-center">
          <button type="button" aria-pressed={active} onClick={() => onToggle(habit)} className={'inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-medium ' + focus + (active ? ' border-emerald-600 bg-emerald-600 text-white' : ' border-slate-200 bg-white text-slate-600 hover:bg-slate-50')}>
            {active && <Check className="h-3.5 w-3.5" />}{habit}
          </button>
          <div className="ml-0.5 flex flex-col">
            <button type="button" aria-label={'Move ' + habit + ' earlier'} disabled={index === 0} onClick={() => onMove(habit, -1)} className={'px-1 text-[10px] leading-3 text-slate-400 hover:text-slate-700 disabled:opacity-30 ' + focus}>▲</button>
            <button type="button" aria-label={'Move ' + habit + ' later'} disabled={index === habits.length - 1} onClick={() => onMove(habit, 1)} className={'px-1 text-[10px] leading-3 text-slate-400 hover:text-slate-700 disabled:opacity-30 ' + focus}>▼</button>
          </div>
        </div>;
      })}
      <button type="button" onClick={onAdd} className={'rounded-full border border-dashed border-slate-300 px-3 py-2 text-xs font-medium text-slate-500 hover:border-slate-500 ' + focus}><Plus className="mr-1 inline h-3.5 w-3.5" />Add habit</button>
    </div>
    <p className="text-[11px] text-slate-400">Use the arrows to reorder your habit pills.</p>
  </div>;
}

export function HydrationTracker({ value, goal, onChange }: { value: number; goal: number; onChange: (value: number) => void }) {
  const percent = Math.min(100, Math.round((value / Math.max(goal, 0.1)) * 100));
  return <div className={card + ' p-4'}>
    <div className="flex items-center justify-between text-sm"><span className="font-semibold text-[#0B1D39]">{value.toFixed(2)} L</span><span className="text-xs text-slate-500">of {goal.toFixed(1)} L goal</span></div>
    <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: percent + '%' }} /></div>
    <p className="mt-1 text-right text-[11px] text-slate-500">{percent}%</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={() => onChange(Math.max(0, Number((value - 0.25).toFixed(2))))} className={'rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50 ' + focus}>− 250 ml</button>
      <button type="button" onClick={() => onChange(Number((value + 0.25).toFixed(2)))} className={'rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50 ' + focus}>+250 ml</button>
      <button type="button" onClick={() => onChange(Number((value + 0.5).toFixed(2)))} className={'rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50 ' + focus}>+500 ml</button>
      <button type="button" onClick={() => onChange(Number((value + 1).toFixed(2)))} className={'rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50 ' + focus}>+1 L</button>
    </div>
  </div>;
}

const sliderLabels = ['😣', '😟', '🙁', '😕', '😐', '🙂', '😊', '😄', '😁', '🤩'];
function RatingSlider({ label, value, onChange, min = 1, max = 10 }: { label: string; value: number; onChange: (value: number) => void; min?: number; max?: number }) {
  return <label className="block">
    <span className="flex items-center justify-between text-xs font-medium text-slate-700"><span>{label}</span><span aria-live="polite" className="text-slate-500">{sliderLabels[Math.max(0, Math.min(9, Math.round(value) - 1))]} {value}/10</span></span>
    <input aria-label={label} type="range" min={min} max={max} step="1" value={value} onChange={(event) => onChange(Number(event.target.value))} className={'mt-2 w-full accent-sky-700 ' + focus} />
  </label>;
}

function Field({ label, value, onChange, type = 'number', min, max, step = '1', error }: {
  label: string; value: string | number; onChange: (value: string) => void; type?: string; min?: number; max?: number; step?: string; error?: string;
}) {
  return <label className="block">
    <span className="mb-1 block text-xs font-medium text-slate-700">{label}</span>
    <input aria-label={label} type={type} value={value} min={min} max={max} step={step} onChange={(event) => onChange(event.target.value)} className={'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-[#0B1D39] tabular-nums ' + focus + (error ? ' border-rose-400' : '')} />
    {error && <span role="alert" className="mt-1 block text-xs text-rose-600">{error}</span>}
  </label>;
}

export function EntryForm({ form, errors, habits, onPatch, onToggleHabit, onAddHabit, onMoveHabit, onSave, onCancel, editing, saving, savedMessage, waterGoal }: {
  form: LifestyleForm; errors: Record<string, string>; habits: string[]; onPatch: (patch: Partial<LifestyleForm>) => void; onToggleHabit: (habit: string) => void;
  onAddHabit: () => void; onMoveHabit: (habit: string, direction: -1 | 1) => void; onSave: (event: React.FormEvent) => void; onCancel: () => void;
  editing: boolean; saving: boolean; savedMessage: string; waterGoal: number;
}) {
  const setTime = (field: 'sleepStart' | 'sleepEnd', value: string) => {
    const start = field === 'sleepStart' ? value : form.sleepStart;
    const end = field === 'sleepEnd' ? value : form.sleepEnd;
    const parts = (time: string) => time.split(':').map(Number);
    const a = parts(start); const b = parts(end);
    let minutes = (b[0] * 60 + b[1]) - (a[0] * 60 + a[1]);
    if (minutes <= 0) minutes += 1440;
    const hours = Number((minutes / 60).toFixed(1));
    onPatch({ [field]: value, ...(!form.sleepHoursManual ? { sleepHours: Math.min(16, hours) } : {}) });
  };
  const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-[#0B1D39] tabular-nums ' + focus;
  const section = 'rounded-xl border border-slate-200 p-4';
  return <form onSubmit={onSave} className="space-y-3">
    <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-[#0B1D39]">{editing ? 'Your check-in, your way' : 'Daily check-in'}</h2><p className="mt-0.5 text-xs text-slate-500">{editing ? 'Update any section, add a personal reflection, and save your changes.' : 'A few honest details make your patterns more useful.'}</p></div>{editing && <button type="button" onClick={onCancel} className={'text-xs font-medium text-slate-500 hover:text-slate-800 ' + focus}>Cancel edit</button>}</div>
    <details open={editing || undefined} className={section}><summary className="cursor-pointer text-sm font-semibold text-[#0B1D39]">Sleep</summary>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="Bedtime" type="time" value={form.sleepStart} onChange={(value) => setTime('sleepStart', value)} />
        <Field label="Wake-up time" type="time" value={form.sleepEnd} onChange={(value) => setTime('sleepEnd', value)} />
        <div className="col-span-2 flex items-end gap-3"><div className="flex-1"><Field label="Sleep duration (hours)" value={form.sleepHours} min={0} max={16} step="0.1" error={errors.sleepHours} onChange={(value) => onPatch({ sleepHours: Number(value), sleepHoursManual: true })} /></div><label className="mb-2 flex items-center gap-1.5 text-[11px] text-slate-600"><input type="checkbox" checked={form.sleepHoursManual} onChange={(event) => onPatch({ sleepHoursManual: event.target.checked })} />Override</label></div>
        <div className="col-span-2"><RatingSlider label="Sleep quality" value={form.sleepQuality} onChange={(value) => onPatch({ sleepQuality: value })} /></div>
      </div>
    </details>
    <details open={editing || undefined} className={section}><summary className="cursor-pointer text-sm font-semibold text-[#0B1D39]">Movement</summary>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">Exercise type</span><select value={form.exerciseType} onChange={(event) => onPatch({ exerciseType: event.target.value })} className={input}><option>Walk</option><option>Run</option><option>Cycling</option><option>Gym</option><option>Yoga</option><option>Swimming</option><option>Sports</option><option>Custom</option></select></label>
        {form.exerciseType === 'Custom' && <Field label="Custom activity" type="text" value={form.customExerciseType} onChange={(value) => onPatch({ customExerciseType: value })} />}
        <Field label="Exercise minutes" value={form.exerciseMinutes} min={0} error={errors.exerciseMinutes} onChange={(value) => onPatch({ exerciseMinutes: Number(value) })} />
        <Field label="Steps" value={form.steps} min={0} error={errors.steps} onChange={(value) => onPatch({ steps: Number(value) })} />
        <Field label="Active minutes" value={form.activeMinutes} min={0} onChange={(value) => onPatch({ activeMinutes: Number(value) })} />
        <Field label="Screen time (minutes)" value={form.screenTimeMinutes} min={0} onChange={(value) => onPatch({ screenTimeMinutes: Number(value) })} />
      </div>
    </details>
    <details className={section}><summary className="cursor-pointer text-sm font-semibold text-[#0B1D39]">Wellbeing</summary>
      <div className="mt-4 space-y-4"><RatingSlider label="Mood" value={form.moodScore} onChange={(value) => onPatch({ moodScore: value })} /><RatingSlider label="Energy" value={form.energyScore} onChange={(value) => onPatch({ energyScore: value })} /><RatingSlider label="Focus" value={form.focusScore} onChange={(value) => onPatch({ focusScore: value })} /><RatingSlider label="Stress level" value={form.stressLevel} onChange={(value) => onPatch({ stressLevel: value })} /></div>
    </details>
    <details className={section}><summary className="cursor-pointer text-sm font-semibold text-[#0B1D39]">Hydration</summary><div className="mt-4 space-y-3"><HydrationTracker value={form.waterLiters} goal={waterGoal} onChange={(value) => onPatch({ waterLiters: value })} /><Field label="Water total (L)" value={form.waterLiters} min={0} max={15} step="0.05" onChange={(value) => onPatch({ waterLiters: Number(value) })} /></div></details>
    <details className={section}><summary className="cursor-pointer text-sm font-semibold text-[#0B1D39]">Habits</summary><div className="mt-4"><HabitPills habits={habits} selected={form.habits} onToggle={onToggleHabit} onAdd={onAddHabit} onMove={onMoveHabit} /></div></details>
    <details className={section}><summary className="cursor-pointer text-sm font-semibold text-[#0B1D39]">Notes</summary>
      <div className="mt-4 space-y-3"><div className="grid gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">A win from today</span><textarea rows={2} value={form.dailyWin} onChange={(event) => onPatch({ dailyWin: event.target.value })} placeholder="What felt good or went well?" className={'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm ' + focus} /></label><label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">Tomorrow’s intention</span><textarea rows={2} value={form.tomorrowIntention} onChange={(event) => onPatch({ tomorrowIntention: event.target.value })} placeholder="One small thing you want to focus on…" className={'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm ' + focus} /></label></div><label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">Daily notes</span><textarea rows={3} value={form.notes} onChange={(event) => onPatch({ notes: event.target.value })} placeholder="Meals, caffeine, travel, illness, or anything worth remembering…" className={'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm ' + focus} /></label><div className="flex flex-wrap gap-2">{['caffeine','alcohol','meals','stress','travel','illness'].map((tag) => <button key={tag} type="button" aria-pressed={form.tags.includes(tag)} onClick={() => onPatch({ tags: form.tags.includes(tag) ? form.tags.filter((item) => item !== tag) : [...form.tags, tag] })} className={'rounded-full border px-3 py-1.5 text-xs ' + focus + (form.tags.includes(tag) ? ' border-emerald-600 bg-emerald-50 text-emerald-800' : ' border-slate-200 text-slate-500')}>{form.tags.includes(tag) ? '✓ ' : ''}{tag}</button>)}</div></div>
    </details>
    <div className="hidden lg:block"><button type="submit" disabled={saving} className={'w-full rounded-lg bg-[#0B1D39] px-4 py-3 text-sm font-semibold text-white hover:bg-[#132E59] disabled:opacity-50 ' + focus}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save entry'}</button></div>
    <div className="sticky bottom-0 z-10 -mx-4 border-t border-slate-200 bg-white/95 p-4 backdrop-blur lg:hidden"><button type="submit" disabled={saving} className={'w-full rounded-lg bg-[#0B1D39] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 ' + focus}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save entry'}</button></div>
    <p role="status" aria-live="polite" className="min-h-5 text-sm font-medium text-emerald-700">{savedMessage}</p>
  </form>;
}

export function CalendarView({ records, metric, onMetric, selectedDay, onSelectDay }: {
  records: HealthMeasurement[]; metric: 'mood' | 'sleep' | 'habits' | 'logged'; onMetric: (metric: 'mood' | 'sleep' | 'habits' | 'logged') => void;
  selectedDay: string; onSelectDay: (day: string) => void;
}) {
  const [month, setMonth] = useState(selectedDay.slice(0, 7));
  const start = new Date(month + '-01T12:00:00');
  const offset = start.getDay();
  const days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const recordMap = new Map(records.map((record) => [record.dateKey, record]));
  const pad = (value: number) => String(value).padStart(2, '0');
  const cells = Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, index) => index - offset + 1);
  const tone = (record?: HealthMeasurement) => {
    if (!record) return 'bg-slate-50 text-slate-300';
    if (metric === 'logged') return 'bg-emerald-100 text-emerald-800';
    const value = metric === 'mood' ? record.moodScore : metric === 'sleep' ? record.sleepHours : record.habits.length;
    if (value === null || value === undefined) return 'bg-slate-100 text-slate-400';
    const score = metric === 'mood' ? Number(value) / 10 : metric === 'sleep' ? Number(value) / 10 : Math.min(1, Number(value) / 4);
    return score >= 0.7 ? 'bg-emerald-200 text-emerald-900' : score >= 0.4 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600';
  };
  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><button type="button" aria-label="Previous month" onClick={() => { const d = new Date(month + '-01T12:00:00'); d.setMonth(d.getMonth() - 1); setMonth(d.toISOString().slice(0,7)); }} className={'rounded-md border border-slate-200 p-2 ' + focus}><ChevronLeft className="h-4 w-4" /></button><h3 className="min-w-32 text-center font-semibold text-[#0B1D39]">{start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3><button type="button" aria-label="Next month" onClick={() => { const d = new Date(month + '-01T12:00:00'); d.setMonth(d.getMonth() + 1); setMonth(d.toISOString().slice(0,7)); }} className={'rounded-md border border-slate-200 p-2 ' + focus}><ChevronRight className="h-4 w-4" /></button></div>
      <select aria-label="Calendar color metric" value={metric} onChange={(event) => onMetric(event.target.value as typeof metric)} className={'rounded-lg border border-slate-200 px-3 py-2 text-xs ' + focus}><option value="mood">Color by mood</option><option value="sleep">Color by sleep</option><option value="habits">Color by habits</option><option value="logged">Logged or not</option></select>
    </div>
    <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-slate-500">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day) => <div key={day} className="py-1">{day}</div>)}
      {cells.map((number, index) => {
        if (number < 1 || number > days) return <div key={'empty-' + index} className="min-h-16 rounded-lg" />;
        const day = month + '-' + pad(number);
        const record = recordMap.get(day);
        return <button key={day} type="button" onClick={() => onSelectDay(day)} className={'min-h-16 rounded-lg p-1 text-xs ' + tone(record) + (selectedDay === day ? ' ring-2 ring-[#0B1D39]' : '') + ' ' + focus}>
          <span className="block font-semibold tabular-nums">{number}</span>
          <span className="mt-1 block truncate text-[10px]">{!record ? '' : metric === 'mood' ? 'Mood ' + (record.moodScore ?? '—') : metric === 'sleep' ? (record.sleepHours ?? '—') + 'h' : metric === 'habits' ? record.habits.length + ' habits' : 'Logged'}</span>
        </button>;
      })}
    </div>
    <div className="mt-3 text-xs text-slate-500">{recordMap.get(selectedDay) ? 'Selected: ' + selectedDay + ' · ' + recordMap.get(selectedDay)?.notes.slice(0, 120) : 'No entry for ' + selectedDay + '. Select the day to start a check-in.'}</div>
  </div>;
}

export function RecordsPanel({ records, view, onView, onEdit, onDelete, selectedIds, onToggle, onDeleteSelected, onExportCsv, onExportJson, onImportCsv, onClearRange, selectedDay, onSelectDay, calendarMetric, onCalendarMetric, habits, tagsByDate = {} }: {
  records: HealthMeasurement[]; view: 'records' | 'calendar'; onView: (view: 'records' | 'calendar') => void; onEdit: (record: HealthMeasurement) => void; onDelete: (record: HealthMeasurement) => void;
  selectedIds: string[]; onToggle: (id: string) => void; onDeleteSelected: () => void; onExportCsv: () => void; onExportJson: () => void; onImportCsv: (file: File) => void;
  onClearRange: (from: string, to: string) => void; selectedDay: string; onSelectDay: (day: string) => void;
  calendarMetric: 'mood' | 'sleep' | 'habits' | 'logged'; onCalendarMetric: (metric: 'mood' | 'sleep' | 'habits' | 'logged') => void; habits: string[]; tagsByDate?: Record<string, string[]>;
}) {
  const [range, setRange] = useState<'7' | '30' | 'all'>('30');
  const [habit, setHabit] = useState('');
  const [query, setQuery] = useState('');
  const [clearFrom, setClearFrom] = useState('');
  const [clearTo, setClearTo] = useState('');
  const [showClear, setShowClear] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const today = new Date();
  const cutoff = new Date(today); cutoff.setDate(cutoff.getDate() - (range === '7' ? 6 : 29));
  const cutoffDay = cutoff.toISOString().slice(0, 10);
  const shown = records.filter((record) => {
    const text = [record.notes, record.exerciseType, record.habits.join(' '), (tagsByDate[record.dateKey] || []).join(' ')].join(' ').toLowerCase();
    return (range === 'all' || record.dateKey >= cutoffDay) && (!habit || record.habits.includes(habit)) && (!query || text.includes(query.toLowerCase()));
  });
  return <section className={card + ' p-4 sm:p-5'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold text-[#0B1D39]">Your records</h2><p className="text-xs text-slate-500">{shown.length} entries</p></div>
      <div role="group" aria-label="Record view" className="flex rounded-lg border border-slate-200 bg-slate-50 p-1">
        <button type="button" onClick={() => onView('records')} aria-pressed={view === 'records'} className={'rounded-md px-3 py-1.5 text-xs ' + (view === 'records' ? 'bg-white font-semibold text-[#0B1D39] shadow-sm' : 'text-slate-500')}>Historical</button>
        <button type="button" onClick={() => onView('calendar')} aria-pressed={view === 'calendar'} className={'rounded-md px-3 py-1.5 text-xs ' + (view === 'calendar' ? 'bg-white font-semibold text-[#0B1D39] shadow-sm' : 'text-slate-500')}>Calendar</button>
      </div>
    </div>
    {view === 'calendar' ? <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_260px]"><CalendarView records={records} metric={calendarMetric} onMetric={onCalendarMetric} selectedDay={selectedDay} onSelectDay={onSelectDay} /><aside className={card + ' bg-slate-50 p-4'}><p className="text-xs font-semibold text-slate-500">{selectedDay}</p><h3 className="mt-2 font-semibold text-[#0B1D39]">{records.some((record) => record.dateKey === selectedDay) ? 'Entry for this day' : 'Nothing logged yet'}</h3><p className="mt-2 text-sm text-slate-600">{records.find((record) => record.dateKey === selectedDay)?.notes || 'Choose this date in the date picker to create or edit its entry.'}</p><button type="button" onClick={() => { const record = records.find((item) => item.dateKey === selectedDay); if (record) onEdit(record); }} className="mt-4 text-xs font-semibold text-sky-700">Edit entry</button></aside></div> : <>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <select aria-label="Record date filter" value={range} onChange={(event) => setRange(event.target.value as typeof range)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option></select>
        <select aria-label="Filter by habit" value={habit} onChange={(event) => setHabit(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs"><option value="">All habits</option>{habits.map((item) => <option key={item}>{item}</option>)}</select>
        <label className="relative"><Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" /><input aria-label="Search notes and tags" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search notes or tags" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs" /></label>
        <div className="flex gap-1"><button type="button" onClick={onExportCsv} className="flex-1 rounded-lg border border-slate-200 px-2 py-2 text-xs hover:bg-slate-50"><FileDown className="mr-1 inline h-3.5 w-3.5" />CSV</button><button type="button" onClick={onExportJson} className="flex-1 rounded-lg border border-slate-200 px-2 py-2 text-xs hover:bg-slate-50">JSON</button><button type="button" onClick={() => fileRef.current?.click()} className="flex-1 rounded-lg border border-slate-200 px-2 py-2 text-xs hover:bg-slate-50"><FileUp className="mr-1 inline h-3.5 w-3.5" />Import</button><input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImportCsv(file); event.target.value = ''; }} /></div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {selectedIds.length > 0 && <button type="button" onClick={onDeleteSelected} className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"><Trash2 className="mr-1 inline h-3.5 w-3.5" />Delete selected ({selectedIds.length})</button>}
        <button type="button" onClick={() => setShowClear(!showClear)} className="ml-auto text-xs text-slate-500 underline">Clear date range</button>
      </div>
      {showClear && <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-rose-100 bg-rose-50/60 p-3"><label className="text-xs text-slate-600">From<input type="date" value={clearFrom} onChange={(event) => setClearFrom(event.target.value)} className="mt-1 block rounded border border-slate-200 px-2 py-1" /></label><label className="text-xs text-slate-600">To<input type="date" value={clearTo} onChange={(event) => setClearTo(event.target.value)} className="mt-1 block rounded border border-slate-200 px-2 py-1" /></label><button type="button" onClick={() => { onClearRange(clearFrom, clearTo); setShowClear(false); }} disabled={!clearFrom || !clearTo || clearTo < clearFrom} className="rounded bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Clear entries</button></div>}
      <div className="mt-4 max-h-[620px] space-y-2.5 overflow-y-auto pr-1">
        {shown.length === 0 ? <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">No entries match these filters yet.</div> : shown.map((record) => <article key={record.id} className="rounded-xl border border-slate-200 p-4 hover:border-slate-300">
          <div className="flex items-start gap-2"><input aria-label={'Select entry ' + record.dateKey} type="checkbox" checked={selectedIds.includes(record.id)} onChange={() => onToggle(record.id)} className="mt-1 accent-[#0B1D39]" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold text-[#0B1D39]">{new Date(record.dateKey + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</h3><p className="text-[11px] text-slate-400">{record.isDemo ? 'Demo data' : record.sourceDevice || 'Manual entry'}</p></div><div className="flex gap-1"><button type="button" aria-label="Edit entry" onClick={() => onEdit(record)} className="rounded p-2 text-slate-500 hover:bg-slate-50 hover:text-sky-700"><Edit2 className="h-4 w-4" /></button><button type="button" aria-label="Delete entry" onClick={() => onDelete(record)} className="rounded p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="h-4 w-4" /></button></div></div>
            <div className="mt-3 flex flex-wrap gap-1.5">{[['Sleep', record.sleepHours === null ? '' : record.sleepHours + 'h'], ['Mood', record.moodScore === null ? '' : record.moodScore + '/10'], ['Energy', record.energyScore === null ? '' : record.energyScore + '/10'], ['Steps', record.steps === null ? '' : record.steps.toLocaleString()], ['Exercise', record.exerciseMinutes === null ? '' : record.exerciseMinutes + ' min'], ['Water', record.waterLiters === null ? '' : record.waterLiters + ' L']].filter((item) => item[1]).map((item) => <span key={item[0]} className="rounded-full bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600">{item[0]} · {item[1]}</span>)}</div>
            {record.habits.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{record.habits.map((item) => <span key={item} className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] text-emerald-800">✓ {item}</span>)}</div>}
            {tagsByDate[record.dateKey]?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{tagsByDate[record.dateKey].map((tag) => <span key={tag} className="rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-600">#{tag}</span>)}</div>}
            {record.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{record.notes}</p>}
          </div></div>
        </article>)}
      </div>
    </>}
  </section>;
}

export function TrendChart({ data }: { data: Array<{ date: string; sleepHours: number | null; moodScore: number | null; energyScore: number | null }> }) {
  const [visible, setVisible] = useState({ sleepHours: true, moodScore: true, energyScore: true });
  return <section className={card + ' p-4 sm:p-5'}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold text-[#0B1D39]">30-day wellbeing trends</h2><p className="mt-1 text-xs text-slate-500">Daily sleep, mood, and energy entries</p></div><div className="flex gap-3 text-xs">{[['sleepHours','Sleep'],['moodScore','Mood'],['energyScore','Energy']].map(([key,label]) => <label key={key} className="flex items-center gap-1.5"><input type="checkbox" checked={visible[key as keyof typeof visible]} onChange={() => setVisible((old) => ({ ...old, [key]: !old[key as keyof typeof old] }))} className="accent-[#0B1D39]" />{label}</label>)}</div></div>
    <div className="mt-4 h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ left: -18, right: 8, top: 5 }}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="date" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Line dataKey="sleepHours" name="Sleep hours" stroke="#0B1D39" strokeWidth={2} dot={false} connectNulls={false} hide={!visible.sleepHours} isAnimationActive={false} /><Line dataKey="moodScore" name="Mood /10" stroke="#0284C7" strokeWidth={2} dot={false} connectNulls={false} hide={!visible.moodScore} isAnimationActive={false} /><Line dataKey="energyScore" name="Energy /10" stroke="#059669" strokeWidth={2} dot={false} connectNulls={false} hide={!visible.energyScore} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>
  </section>;
}

export function AnalyticsCards({ exercise, correlation, weekly, streaks, goals, onGoalChange, currentValues = {} }: {
  exercise: Array<{ week: string; minutes: number }>;
  correlation: { restedMood: number | null; shorterMood: number | null; restedDays: number; shorterDays: number };
  weekly: { current: Record<string, number | null>; previous: Record<string, number | null> };
  streaks: Array<{ habit: string; current: number; best: number }>;
  goals: GoalTargets; onGoalChange: (goals: GoalTargets) => void; currentValues?: Partial<GoalTargets>;
}) {
  const labels: Array<[keyof GoalTargets, string, string]> = [['sleepHours','Sleep','h'],['steps','Steps','steps'],['waterLiters','Water','L'],['exerciseMinutes','Exercise','min']];
  return <div className="space-y-4">
    <section className={card + ' p-4 sm:p-5'}>
      <h2 className="font-semibold text-[#0B1D39]">Weekly exercise</h2><p className="mt-1 text-xs text-slate-500">Minutes recorded each week</p>
      <div className="mt-3 h-48"><ResponsiveContainer width="100%" height="100%"><BarChart data={exercise}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="week" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="minutes" name="Exercise minutes" fill="#0B1D39" radius={[5,5,0,0]} isAnimationActive={false} /></BarChart></ResponsiveContainer></div>
    </section>
    <section className={card + ' p-4 sm:p-5'}><h2 className="font-semibold text-[#0B1D39]">This week at a glance</h2><div className="mt-3 grid grid-cols-2 gap-3">{[['Sleep','sleepHours','h'],['Exercise','exerciseMinutes','min'],['Mood','moodScore','/10'],['Water','waterLiters','L']].map(([label,key,unit]) => { const now=weekly.current[key]; const before=weekly.previous[key]; const delta=now!==null&&before!==null?Number((now-before).toFixed(1)):null; return <div key={key} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-semibold tabular-nums text-[#0B1D39]">{now===null?'—':now+' '+unit}</p><p className="mt-0.5 text-[11px] text-slate-500">{delta===null?'Add entries to compare':(delta>0?'+':'')+delta+' vs prior week'}</p></div>; })}</div></section>
    <section className={card + ' p-4 sm:p-5'}><h2 className="font-semibold text-[#0B1D39]">Habit streaks</h2>{streaks.length? <div className="mt-3 space-y-2">{streaks.map((item) => <div key={item.habit} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="truncate text-slate-700">{item.habit}</span><span className="ml-2 flex shrink-0 items-center gap-2 text-slate-500"><span><Flame className="mr-1 inline h-3.5 w-3.5 text-amber-600" />{item.current} current</span><span>{item.best} best</span></span></div>)}</div> : <p className="mt-3 text-xs text-slate-500">Complete a habit on multiple days to start tracking streaks.</p>}</section>
    <section className={card + ' p-4 sm:p-5'}><h2 className="font-semibold text-[#0B1D39]">Sleep and mood pattern</h2><p className="mt-2 text-sm text-slate-600">{correlation.restedMood===null||correlation.shorterMood===null?'Log at least one 7+ hour night and one shorter night with a mood rating to compare.':'On 7+ hour nights, average mood was '+correlation.restedMood+' versus '+correlation.shorterMood+' on shorter nights.'}</p><p className="mt-1 text-[11px] text-slate-400">{correlation.restedDays} rested days · {correlation.shorterDays} shorter-sleep days · simple local comparison</p></section>
    <section className={card + ' p-4 sm:p-5'}><h2 className="font-semibold text-[#0B1D39]">Your goals</h2><p className="mt-1 text-xs text-slate-500">Targets stay in this browser.</p><div className="mt-3 grid grid-cols-2 gap-3">{labels.map(([key,label,unit]) => <label key={key} className="text-xs text-slate-600">{label} target<input type="number" min="0" step={key==='steps'?'100':'0.5'} value={goals[key]} onChange={(event) => onGoalChange({ ...goals, [key]: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm tabular-nums" /><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600" style={{width:Math.min(100,Math.round(((currentValues[key]||0)/Math.max(1,goals[key]))*100))+'%'}} /></div><span className="mt-1 block text-[10px] text-slate-500">{Math.min(100,Math.round(((currentValues[key]||0)/Math.max(1,goals[key]))*100))}% of today’s goal</span></label>)}</div></section>
  </div>;
}
