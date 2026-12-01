import type { FullAppState } from '../context/LifeTwinContext';
import type {
  AvatarPreferences,
  ConnectedDevice,
  HealthMeasurement,
  UserProfile,
} from '../types/lifetwin';

const LOCAL_ACCOUNTS_KEY = 'lifetwin_local_accounts_v1';
const DEMO_EMAIL = 'demo@lifetwin.ai';
const DEMO_PASSWORD = 'LifeTwinDemo2026!';

interface StoredLocalAccount {
  email: string;
  password: string;
  resetCode?: string;
  state: FullAppState;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function buildDemoMeasurements(userId: string): HealthMeasurement[] {
  const now = new Date();
  const exerciseTypes = ['Brisk Walk', 'Running', 'Cycling', 'Strength Training', 'Yoga', 'Rest Day'];
  const list: HealthMeasurement[] = [];

  for (let offset = 29; offset >= 0; offset -= 1) {
    if (offset === 11) continue;
    const d = new Date(now);
    d.setDate(d.getDate() - offset);
    const dateKey = d.toISOString().slice(0, 10);
    const recordedAt = new Date(d.setHours(9, 15, 0, 0)).toISOString();

    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
    const wave = Math.sin(offset * 0.45);
    const lateScreenDay = offset % 5 === 2;
    const activeWorkoutDay = offset % 2 === 0 || isWeekend;

    const screenTime = lateScreenDay ? 115 + (offset % 25) : 45 + (offset % 30);
    const sleepHours = Number((lateScreenDay ? 6.0 + (offset % 3) * 0.2 : 7.4 + wave * 0.45).toFixed(1));
    const sleepStart = lateScreenDay ? '00:25' : '22:55';
    const sleepEnd = lateScreenDay ? '06:35' : '06:30';
    const sleepConsistency = lateScreenDay ? 62 : Math.round(86 + wave * 7);

    const restingHr = Math.round(61 + (lateScreenDay ? 4 : 0) - (activeWorkoutDay ? 2 : 0) + wave * 2);
    const heartRate = Math.round(restingHr + 11 + Math.abs(wave) * 8);
    const spo2 = Number((97.4 + (offset % 4) * 0.4).toFixed(1));

    const steps = activeWorkoutDay
      ? Math.round(8400 + wave * 1800 + (offset % 5) * 320)
      : Math.round(5200 + (offset % 4) * 450);
    const exerciseMin = activeWorkoutDay ? 35 + (offset % 3) * 10 : 10;
    const activeMin = exerciseMin + Math.round(steps / 280);
    const exerciseType = activeWorkoutDay ? exerciseTypes[offset % 5] : 'Rest Day';

    const energy = Number(
      Math.min(9.5, Math.max(4.2, sleepHours * 1.02 - (lateScreenDay ? 1.1 : 0) + (activeWorkoutDay ? 0.5 : 0))).toFixed(1)
    );
    const mood = Number(Math.min(9.4, Math.max(4.8, energy * 0.85 + 1.3 + (isWeekend ? 0.5 : 0))).toFixed(1));
    const focus = Number(Math.min(9.5, Math.max(4.5, energy * 0.92 + (lateScreenDay ? -0.6 : 0.4))).toFixed(1));
    const waterLiters = Number((1.9 + (offset % 4) * 0.25).toFixed(2));

    const useEsp = offset % 3 === 0;
    const sourceDevice = useEsp ? 'LifeTwin ESP32 + MAX30102 (Demo)' : 'Wearable Sync Bridge (Demo)';
    const habits = ['Hydration Goal'];
    if (!lateScreenDay) habits.push('Consistent Bedtime');
    if (activeWorkoutDay) habits.push('Daily Movement');
    if (offset % 2 === 0) habits.push('Evening Reflection');

    list.push({
      id: `demo-m-${offset}`,
      userId,
      recordedAt,
      dateKey,
      heartRateBpm: heartRate,
      restingHrBpm: restingHr,
      spo2Pct: spo2,
      isExperimentalSpo2: useEsp,
      sleepHours,
      sleepStart,
      sleepEnd,
      sleepConsistencyScore: sleepConsistency,
      steps,
      activeMinutes: activeMin,
      exerciseMinutes: exerciseMin,
      exerciseType,
      moodScore: mood,
      energyScore: energy,
      focusScore: focus,
      waterLiters,
      screenTimeMinutes: screenTime,
      habits,
      notes: lateScreenDay
        ? 'Worked late on screen; woke up slightly groggy.'
        : activeWorkoutDay
        ? `Completed ${exerciseType.toLowerCase()} session with steady pacing.`
        : 'Balanced recovery day.',
      sourceDevice,
      sourceType: 'demo',
      signalQualityScore: useEsp ? 91 : 97,
      qualityFlags: useEsp ? ['MAX30102 Experimental Optical Estimate'] : [],
      isRejected: false,
      isDemo: true,
    });
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  list.push({
    id: 'demo-m-rejected-1',
    userId,
    recordedAt: new Date(yesterday.setHours(14, 22, 0, 0)).toISOString(),
    dateKey: yesterday.toISOString().slice(0, 10),
    heartRateBpm: 158,
    restingHrBpm: null,
    spo2Pct: 84.2,
    isExperimentalSpo2: true,
    sleepHours: null,
    sleepStart: null,
    sleepEnd: null,
    sleepConsistencyScore: null,
    steps: null,
    activeMinutes: null,
    exerciseMinutes: null,
    exerciseType: null,
    moodScore: null,
    energyScore: null,
    focusScore: null,
    waterLiters: null,
    screenTimeMinutes: null,
    habits: [],
    notes: 'Motion artifact detected during finger repositioning on MAX30102.',
    sourceDevice: 'LifeTwin ESP32 + MAX30102 (Demo)',
    sourceType: 'esp32',
    signalQualityScore: 34,
    qualityFlags: ['Poor finger contact detected', 'Motion artifact spike', 'Excluded from AI baseline'],
    isRejected: true,
    isDemo: true,
  });

  return list;
}

function buildStarterWorkspaceState(
  userId: string,
  email: string,
  profile: UserProfile,
  avatar: AvatarPreferences,
  isDemo: boolean,
  includeSampleHistory: boolean
): FullAppState {
  const now = new Date();
  const todayIso = now.toISOString();

  const expCheckins = Array.from({ length: 4 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (3 - i));
    return {
      day: i + 1,
      dateKey: d.toISOString().slice(0, 10),
      adhered: i !== 1,
      metricValue: i !== 1 ? Number((7.8 + i * 0.2).toFixed(1)) : 6.1,
      note: i !== 1 ? 'Asleep before 23:10' : 'Delayed bedtime by 55m',
    };
  });

  const challengeCheckins = Array.from({ length: 5 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (4 - i));
    return { dateKey: d.toISOString().slice(0, 10), completed: i !== 2 };
  });

  const devices: ConnectedDevice[] = isDemo
    ? [
        {
          id: 'dev-demo-watch-01',
          userId,
          deviceType: 'smartwatch',
          provider: 'Fitbit / Health Connect (Demo)',
          deviceName: 'Wearable Bridge (Demo Profile)',
          deviceIdCode: 'WATCH-DEMO-8842',
          status: 'demo_stream',
          signalQuality: 97,
          lastSyncAt: todayIso,
          permissions: ['heart_rate', 'resting_hr', 'sleep_duration', 'steps', 'exercise_sessions'],
          preferredForHr: false,
          preferredForSleep: true,
          preferredForActivity: true,
          createdAt: todayIso,
        },
        {
          id: 'dev-demo-esp32-01',
          userId,
          deviceType: 'esp32',
          provider: 'LifeTwin Custom IoT',
          deviceName: 'ESP32 DevKit V1 + MAX30102',
          deviceIdCode: 'ESP32-LT-04A9',
          status: 'demo_stream',
          signalQuality: 92,
          lastSyncAt: todayIso,
          permissions: ['heart_rate_bpm', 'experimental_spo2_pct', 'ir_red_signal_quality'],
          preferredForHr: true,
          preferredForSleep: false,
          preferredForActivity: false,
          createdAt: todayIso,
        },
      ]
    : [];

  return {
    user: { id: userId, email, isDemo, createdAt: todayIso },
    profile,
    avatar,
    devices,
    measurements: includeSampleHistory ? buildDemoMeasurements(userId) : [],
    memories: [
      {
        id: makeId('mem'),
        userId,
        title: 'Consistent Sleep & Next-Day Energy',
        observation:
          'Your recorded energy levels were noticeably higher during weeks when bedtime stayed within a 35-minute window.',
        category: 'energy',
        dateRange: 'Last 30 days',
        sampleSize: 18,
        confidence: 'high',
        userApproved: true,
        createdAt: todayIso,
      },
      {
        id: makeId('mem'),
        userId,
        title: 'Evening Screen Time & Sleep Latency',
        observation:
          'Shorter sleep duration and elevated evening screen time (>90 min) occurred together on 5 recorded days.',
        category: 'sleep',
        dateRange: 'Last 21 days',
        sampleSize: 21,
        confidence: 'moderate',
        userApproved: true,
        createdAt: todayIso,
      },
      {
        id: makeId('mem'),
        userId,
        title: 'Post-Lunch Walk Recovery Pattern',
        observation:
          'Afternoon energy ratings improved by +1.4 points on days that included at least 20 minutes of light walking.',
        category: 'activity',
        dateRange: 'Last 30 days',
        sampleSize: 14,
        confidence: 'moderate',
        userApproved: true,
        createdAt: todayIso,
      },
    ],
    experiments: [
      {
        id: makeId('exp'),
        userId,
        title: 'Consistent 23:00 Bedtime Window',
        hypothesis:
          'Keeping bedtime between 22:45 and 23:15 for 7 days will raise average next-day energy above baseline.',
        metricTarget: 'energy',
        durationDays: 7,
        baselineSummary: 'Baseline avg energy: 6.4/10 · Baseline sleep: 6.8 hrs',
        status: 'active',
        startDate: expCheckins[0].dateKey,
        endDate: null,
        checkins: expCheckins,
        resultSummary: 'In progress (Day 4 of 7). Adherent days average 8.0/10 energy vs 6.1/10 on off-schedule day.',
        createdAt: todayIso,
      },
      {
        id: makeId('exp'),
        userId,
        title: 'Digital Sunset 45 Min Before Sleep',
        hypothesis: 'Reducing evening screen exposure before bed will improve sleep duration and lower morning resting HR.',
        metricTarget: 'sleep',
        durationDays: 7,
        baselineSummary: 'Baseline evening screen time: 82 min · Baseline sleep: 6.9 hrs',
        status: 'suggested',
        startDate: null,
        endDate: null,
        checkins: [],
        resultSummary: '',
        createdAt: todayIso,
      },
    ],
    challenges: [
      {
        id: makeId('ch'),
        userId,
        title: '7-Day Evening Mood & Energy Reflection',
        description:
          'Log mood, energy, and evening wind-down notes for seven consecutive evenings to enrich personal baseline accuracy.',
        targetMetric: 'Journal & Mood Consistency',
        durationDays: 7,
        status: 'active',
        checkins: challengeCheckins,
        baselineValue: '2 entries/week',
        outcomeValue: '4 of 5 days logged',
        createdAt: todayIso,
      },
      {
        id: makeId('ch'),
        userId,
        title: 'Midday Movement Reset',
        description: 'Take a 15-minute walk after prolonged desk sessions (>2 hours) on 5 days this week.',
        targetMetric: 'Active Minutes & Afternoon Focus',
        durationDays: 7,
        status: 'suggested',
        checkins: [],
        baselineValue: '32 active min/day',
        outcomeValue: 'Pending start',
        createdAt: todayIso,
      },
    ],
    goals: [
      {
        id: makeId('goal'),
        userId,
        title: 'Test a Consistent Sleep Schedule This Week',
        rationale:
          'Observed +1.5 pt energy lift on mornings after 7.3+ hrs sleep with <30m bedtime drift across 14 recorded days.',
        scheduleText: 'Daily 23:00 wind-down · Review results Sunday 18:00',
        status: 'pending_approval',
        progressPct: 0,
        checkins: [],
        createdAt: todayIso,
      },
      {
        id: makeId('goal'),
        userId,
        title: '3x Weekly Zone-2 Cardio Sessions',
        rationale: 'Your resting heart rate trended 3 BPM lower during weeks with 3+ moderate aerobic sessions.',
        scheduleText: 'Mon / Wed / Sat · 35 min moderate cycling or brisk walk',
        status: 'approved',
        progressPct: 67,
        checkins: [
          {
            dateKey: new Date(now.getTime() - 4 * 86400000).toISOString().slice(0, 10),
            note: '38 min outdoor brisk walk',
            status: 'completed',
          },
          {
            dateKey: new Date(now.getTime() - 2 * 86400000).toISOString().slice(0, 10),
            note: '35 min stationary cycling',
            status: 'completed',
          },
        ],
        createdAt: todayIso,
      },
    ],
    privacy: {
      userId,
      localFirstMode: false,
      aiCloudConsent: true,
      wearableSyncConsent: true,
      esp32CloudConsent: true,
      shareAnonymizedSummaries: false,
      updatedAt: todayIso,
    },
    chatHistory: [],
    capabilities: {
      geminiConfigured: false,
      supabaseConfigured: false,
      fitbitOAuthConfigured: false,
      garminOAuthConfigured: false,
    },
  };
}

export function createDemoWorkspaceSession(): { token: string; state: FullAppState } {
  const userId = 'demo-user-lifetwin-001';
  const now = new Date().toISOString();
  const profile: UserProfile = {
    userId,
    fullName: 'Alex Rivera',
    age: 26,
    dob: '2000-04-14',
    gender: 'Prefer not to say',
    heightCm: 176,
    weightKg: 70,
    unitSystem: 'metric',
    country: 'Singapore',
    timezone: 'Asia/Singapore',
    sleepTargetHours: 7.5,
    usualBedtime: '23:00',
    usualWakeTime: '06:30',
    activityLevel: 'moderate',
    exerciseFrequency: '4x/week',
    exercisePreferences: ['Running', 'Strength Training', 'Brisk Walking', 'Yoga'],
    dailyRoutine: 'Desk-focused engineering work 09:00–18:00, evening exercise 18:30, wind-down at 22:15.',
    dietaryPreferences: 'Balanced whole-food meals, minimal caffeine after 14:00',
    moodTrackingEnabled: true,
    energyTrackingEnabled: true,
    goals: [
      'Understand personal health patterns',
      'Improve sleep consistency',
      'Improve energy and productivity',
      'Understand heart-rate trends',
    ],
    healthContext: 'Tracking sleep consistency and post-workday recovery.',
    medications: 'None reported',
    wellnessNotes: 'Interested in seeing how late-evening screen time alters next-morning energy.',
    measurementLimitations: 'Optical MAX30102 readings sensitive to cold hands or finger movement.',
    onboardingCompleted: true,
    updatedAt: now,
  };
  const avatar: AvatarPreferences = {
    userId,
    bodyBuild: 'athletic',
    skinTone: '#d8b4a0',
    hairStyle: 'short',
    accentColor: 'cyan',
    postureStyle: 'athletic',
    updatedAt: now,
  };
  return {
    token: 'local-demo-token',
    state: buildStarterWorkspaceState(userId, DEMO_EMAIL, profile, avatar, true, true),
  };
}

function readLocalAccounts(): StoredLocalAccount[] {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalAccounts(accounts: StoredLocalAccount[]) {
  try {
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage quota errors
  }
}

export function localSignIn(email: string, password: string): { ok: true; token: string; state: FullAppState } | { ok: false; error: string } {
  const normalized = email.trim().toLowerCase();
  if (normalized === DEMO_EMAIL && password === DEMO_PASSWORD) {
    return { ok: true, ...createDemoWorkspaceSession() };
  }
  const accounts = readLocalAccounts();
  const match = accounts.find((a) => a.email === normalized);
  if (!match) {
    return {
      ok: false,
      error: 'No local account found for that email. Use "Enter Demo Profile (Alex Rivera)" or Start Personalized Onboarding.',
    };
  }
  if (match.password !== password) {
    return { ok: false, error: 'Incorrect password for this account.' };
  }
  return { ok: true, token: `local-user-${match.state.user?.id || 'session'}`, state: match.state };
}

export function localSignUp(payload: {
  email: string;
  password: string;
  profile: Partial<UserProfile>;
  avatar: Partial<AvatarPreferences>;
  loadSampleHistory: boolean;
}): { ok: true; token: string; state: FullAppState } | { ok: false; error: string } {
  const normalized = payload.email.trim().toLowerCase();
  if (!normalized || !payload.password || payload.password.length < 6) {
    return { ok: false, error: 'Please provide a valid email and a password of at least 6 characters.' };
  }
  const accounts = readLocalAccounts();
  if (normalized === DEMO_EMAIL || accounts.some((a) => a.email === normalized)) {
    return { ok: false, error: 'An account with this email already exists in this browser.' };
  }

  const userId = makeId('user');
  const now = new Date().toISOString();
  const fullProfile: UserProfile = {
    userId,
    fullName: payload.profile.fullName || 'LifeTwin Member',
    age: payload.profile.age ?? 28,
    dob: payload.profile.dob || '',
    gender: payload.profile.gender || 'Prefer not to say',
    heightCm: payload.profile.heightCm ?? 172,
    weightKg: payload.profile.weightKg ?? 68,
    unitSystem: payload.profile.unitSystem || 'metric',
    country: payload.profile.country || '',
    timezone: payload.profile.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    sleepTargetHours: payload.profile.sleepTargetHours ?? 7.5,
    usualBedtime: payload.profile.usualBedtime || '23:00',
    usualWakeTime: payload.profile.usualWakeTime || '06:45',
    activityLevel: payload.profile.activityLevel || 'moderate',
    exerciseFrequency: payload.profile.exerciseFrequency || '3-4x/week',
    exercisePreferences: payload.profile.exercisePreferences || [],
    dailyRoutine: payload.profile.dailyRoutine || '',
    dietaryPreferences: payload.profile.dietaryPreferences || '',
    moodTrackingEnabled: payload.profile.moodTrackingEnabled ?? true,
    energyTrackingEnabled: payload.profile.energyTrackingEnabled ?? true,
    goals: payload.profile.goals || [],
    healthContext: payload.profile.healthContext || '',
    medications: payload.profile.medications || '',
    wellnessNotes: payload.profile.wellnessNotes || '',
    measurementLimitations: payload.profile.measurementLimitations || '',
    onboardingCompleted: true,
    updatedAt: now,
  };
  const fullAvatar: AvatarPreferences = {
    userId,
    bodyBuild: payload.avatar.bodyBuild || 'balanced',
    skinTone: payload.avatar.skinTone || '#d8b4a0',
    hairStyle: payload.avatar.hairStyle || 'short',
    accentColor: payload.avatar.accentColor || 'cyan',
    postureStyle: payload.avatar.postureStyle || 'neutral',
    updatedAt: now,
  };

  const state = buildStarterWorkspaceState(userId, normalized, fullProfile, fullAvatar, false, payload.loadSampleHistory);
  accounts.push({ email: normalized, password: payload.password, state });
  writeLocalAccounts(accounts);
  return { ok: true, token: `local-user-${userId}`, state };
}

export function localForgotPassword(email: string): { ok: true; message: string; previewResetCode: string } | { ok: false; error: string } {
  const normalized = email.trim().toLowerCase();
  const accounts = readLocalAccounts();
  const idx = accounts.findIndex((a) => a.email === normalized);
  if (idx < 0) {
    return {
      ok: false,
      error: 'No account found for that email in this browser. You can enter the Demo Profile or create an account via Onboarding.',
    };
  }
  const code = String(Math.floor(100000 + Math.random() * 900000));
  accounts[idx].resetCode = code;
  writeLocalAccounts(accounts);
  return {
    ok: true,
    message: 'Local verification code generated for browser-stored account.',
    previewResetCode: code,
  };
}

export function localResetPassword(email: string, code: string, newPassword: string): { ok: true; message: string } | { ok: false; error: string } {
  const normalized = email.trim().toLowerCase();
  const accounts = readLocalAccounts();
  const idx = accounts.findIndex((a) => a.email === normalized);
  if (idx < 0 || accounts[idx].resetCode !== code.trim()) {
    return { ok: false, error: 'Invalid email or verification code.' };
  }
  accounts[idx].password = newPassword;
  delete accounts[idx].resetCode;
  writeLocalAccounts(accounts);
  return { ok: true, message: 'Password updated. You can now sign in with your new password.' };
}

function persistIfLocalAccount(state: FullAppState) {
  if (!state.user || state.user.isDemo) return;
  const accounts = readLocalAccounts();
  const idx = accounts.findIndex((a) => a.state.user?.id === state.user?.id);
  if (idx >= 0) {
    accounts[idx].state = state;
    writeLocalAccounts(accounts);
  }
}

export function applyLocalApiAction(
  currentState: FullAppState,
  url: string,
  options: RequestInit = {}
): { state: FullAppState; payload: Record<string, unknown> } {
  const method = (options.method || 'GET').toUpperCase();
  const body = typeof options.body === 'string' && options.body ? (JSON.parse(options.body) as Record<string, unknown>) : {};
  const userId = currentState.user?.id || 'demo-user-lifetwin-001';
  const nowIso = new Date().toISOString();
  let nextState: FullAppState = currentState;
  const payload: Record<string, unknown> = {};

  if (url === '/api/me' && method === 'GET') {
    payload.state = nextState;
    return { state: nextState, payload };
  }

  if (url === '/api/profile' && method === 'PUT' && nextState.profile) {
    nextState = {
      ...nextState,
      profile: { ...nextState.profile, ...(body as Partial<UserProfile>), updatedAt: nowIso },
    };
  } else if (url === '/api/avatar' && method === 'PUT' && nextState.avatar) {
    nextState = {
      ...nextState,
      avatar: { ...nextState.avatar, ...(body as Partial<AvatarPreferences>), updatedAt: nowIso },
    };
  } else if (url === '/api/privacy' && method === 'PUT' && nextState.privacy) {
    nextState = {
      ...nextState,
      privacy: { ...nextState.privacy, ...body, updatedAt: nowIso },
    };
  } else if (url === '/api/devices/connect' && method === 'POST') {
    const device: ConnectedDevice = {
      id: makeId('dev'),
      userId,
      deviceType: (body.deviceType as ConnectedDevice['deviceType']) || 'smartwatch',
      provider: String(body.provider || 'Wearable'),
      deviceName: String(body.deviceName || 'Connected Device'),
      deviceIdCode: String(body.deviceIdCode || 'DEV-01'),
      status: 'connected',
      signalQuality: 96,
      lastSyncAt: nowIso,
      permissions: Array.isArray(body.permissions) ? (body.permissions as string[]) : [],
      preferredForHr: Boolean(body.preferredForHr),
      preferredForSleep: Boolean(body.preferredForSleep),
      preferredForActivity: Boolean(body.preferredForActivity),
      createdAt: nowIso,
    };
    nextState = { ...nextState, devices: [...nextState.devices, device] };
  } else if (url.startsWith('/api/devices/') && url.endsWith('/preferences') && method === 'PATCH') {
    const id = url.slice('/api/devices/'.length, -'/preferences'.length);
    nextState = {
      ...nextState,
      devices: nextState.devices.map((d) => (d.id === id ? { ...d, ...body } : d)),
    };
  } else if (url.startsWith('/api/devices/') && method === 'DELETE') {
    const id = url.slice('/api/devices/'.length);
    nextState = { ...nextState, devices: nextState.devices.filter((d) => d.id !== id) };
  } else if (url === '/api/iot/ingest' && method === 'POST') {
    const fingerDetected = body.fingerDetected !== false;
    const motionVariance = Number(body.motionVariance ?? 0.05);
    const irLevel = Number(body.irSignalLevel ?? 65000);
    const isRejected = !fingerDetected || motionVariance > 0.35 || irLevel < 20000;
    const qualityScore = isRejected ? 34 : 93;
    const measurement: HealthMeasurement = {
      id: makeId('iot'),
      userId,
      recordedAt: nowIso,
      dateKey: nowIso.slice(0, 10),
      heartRateBpm: body.heartRateBpm !== undefined ? Number(body.heartRateBpm) : 74,
      restingHrBpm: null,
      spo2Pct: body.spo2Pct !== undefined ? Number(body.spo2Pct) : 98.1,
      isExperimentalSpo2: true,
      sleepHours: null,
      sleepStart: null,
      sleepEnd: null,
      sleepConsistencyScore: null,
      steps: null,
      activeMinutes: null,
      exerciseMinutes: null,
      exerciseType: null,
      moodScore: null,
      energyScore: null,
      focusScore: null,
      waterLiters: null,
      screenTimeMinutes: null,
      habits: [],
      notes: isRejected ? 'Low signal quality packet quarantined.' : 'MAX30102 optical stream packet.',
      sourceDevice: `ESP32 (${String(body.deviceIdCode || 'ESP32-LT-04A9')})`,
      sourceType: 'esp32',
      signalQualityScore: qualityScore,
      qualityFlags: isRejected
        ? ['Poor finger contact', 'Excluded from baseline']
        : ['MAX30102 Experimental Optical Estimate'],
      isRejected,
      isDemo: Boolean(body.isDemoPacket),
    };
    nextState = { ...nextState, measurements: [...nextState.measurements, measurement] };
  } else if (url === '/api/wearables/import' && method === 'POST') {
    const records = Array.isArray(body.records) ? (body.records as Array<Record<string, unknown>>) : [];
    const provider = String(body.provider || 'Wearable');
    const imported: HealthMeasurement[] = records.map((r) => ({
      id: makeId('wear'),
      userId,
      recordedAt: nowIso,
      dateKey: String(r.dateKey || nowIso.slice(0, 10)),
      heartRateBpm: r.heartRateBpm !== undefined ? Number(r.heartRateBpm) : null,
      restingHrBpm: r.restingHrBpm !== undefined ? Number(r.restingHrBpm) : null,
      spo2Pct: r.spo2Pct !== undefined ? Number(r.spo2Pct) : null,
      isExperimentalSpo2: false,
      sleepHours: r.sleepHours !== undefined ? Number(r.sleepHours) : null,
      sleepStart: null,
      sleepEnd: null,
      sleepConsistencyScore: null,
      steps: r.steps !== undefined ? Number(r.steps) : null,
      activeMinutes: r.activeMinutes !== undefined ? Number(r.activeMinutes) : null,
      exerciseMinutes: r.exerciseMinutes !== undefined ? Number(r.exerciseMinutes) : null,
      exerciseType: r.exerciseType ? String(r.exerciseType) : null,
      moodScore: null,
      energyScore: null,
      focusScore: null,
      waterLiters: null,
      screenTimeMinutes: null,
      habits: [],
      notes: `Imported from ${provider}`,
      sourceDevice: `${provider} Bridge`,
      sourceType: 'smartwatch',
      signalQualityScore: 96,
      qualityFlags: [],
      isRejected: false,
      isDemo: false,
    }));
    nextState = { ...nextState, measurements: [...nextState.measurements, ...imported] };
    payload.imported = imported.length;
    payload.skippedDuplicates = 0;
  } else if (url === '/api/measurements' && method === 'POST') {
    const m: HealthMeasurement = {
      id: makeId('meas'),
      userId,
      recordedAt: nowIso,
      dateKey: String(body.dateKey || nowIso.slice(0, 10)),
      heartRateBpm: (body.heartRateBpm as number | null) ?? null,
      restingHrBpm: (body.restingHrBpm as number | null) ?? null,
      spo2Pct: (body.spo2Pct as number | null) ?? null,
      isExperimentalSpo2: false,
      sleepHours: (body.sleepHours as number | null) ?? null,
      sleepStart: (body.sleepStart as string | null) ?? null,
      sleepEnd: (body.sleepEnd as string | null) ?? null,
      sleepConsistencyScore: (body.sleepConsistencyScore as number | null) ?? null,
      steps: (body.steps as number | null) ?? null,
      activeMinutes: (body.activeMinutes as number | null) ?? null,
      exerciseMinutes: (body.exerciseMinutes as number | null) ?? null,
      exerciseType: (body.exerciseType as string | null) ?? null,
      moodScore: (body.moodScore as number | null) ?? null,
      energyScore: (body.energyScore as number | null) ?? null,
      focusScore: (body.focusScore as number | null) ?? null,
      waterLiters: (body.waterLiters as number | null) ?? null,
      screenTimeMinutes: (body.screenTimeMinutes as number | null) ?? null,
      habits: Array.isArray(body.habits) ? (body.habits as string[]) : [],
      notes: String(body.notes || ''),
      sourceDevice: 'Manual Check-In',
      sourceType: 'manual',
      signalQualityScore: 100,
      qualityFlags: [],
      isRejected: false,
      isDemo: Boolean(currentState.user?.isDemo),
    };
    nextState = { ...nextState, measurements: [...nextState.measurements, m] };
  } else if (url.startsWith('/api/measurements/') && method === 'PUT') {
    const id = url.slice('/api/measurements/'.length);
    nextState = {
      ...nextState,
      measurements: nextState.measurements.map((m) => (m.id === id ? { ...m, ...(body as Partial<HealthMeasurement>) } : m)),
    };
  } else if (url.startsWith('/api/measurements/') && method === 'DELETE') {
    const id = url.slice('/api/measurements/'.length);
    nextState = { ...nextState, measurements: nextState.measurements.filter((m) => m.id !== id) };
  } else if (url === '/api/measurements/seed-demo' && method === 'POST') {
    nextState = { ...nextState, measurements: buildDemoMeasurements(userId) };
  } else if (url === '/api/memory' && method === 'POST') {
    nextState = {
      ...nextState,
      memories: [
        {
          id: makeId('mem'),
          userId,
          title: String(body.title || 'New Health Pattern'),
          observation: String(body.observation || ''),
          category: (body.category as FullAppState['memories'][number]['category']) || 'energy',
          dateRange: String(body.dateRange || 'Recent'),
          sampleSize: Number(body.sampleSize || 1),
          confidence: (body.confidence as FullAppState['memories'][number]['confidence']) || 'moderate',
          userApproved: true,
          createdAt: nowIso,
        },
        ...nextState.memories,
      ],
    };
  } else if (url.startsWith('/api/memory/') && method === 'PATCH') {
    const id = url.slice('/api/memory/'.length);
    nextState = {
      ...nextState,
      memories: nextState.memories.map((m) => (m.id === id ? { ...m, ...body } : m)),
    };
  } else if (url.startsWith('/api/memory/') && method === 'DELETE') {
    const id = url.slice('/api/memory/'.length);
    nextState = { ...nextState, memories: nextState.memories.filter((m) => m.id !== id) };
  } else if (url === '/api/experiments' && method === 'POST') {
    nextState = {
      ...nextState,
      experiments: [
        {
          id: makeId('exp'),
          userId,
          title: String(body.title || 'New Experiment'),
          hypothesis: String(body.hypothesis || ''),
          metricTarget: (body.metricTarget as FullAppState['experiments'][number]['metricTarget']) || 'energy',
          durationDays: Number(body.durationDays || 7),
          baselineSummary: String(body.baselineSummary || 'Personal baseline'),
          status: 'active',
          startDate: nowIso.slice(0, 10),
          endDate: null,
          checkins: [],
          resultSummary: 'Started today.',
          createdAt: nowIso,
        },
        ...nextState.experiments,
      ],
    };
  } else if (url.startsWith('/api/experiments/') && method === 'PATCH') {
    const id = url.slice('/api/experiments/'.length);
    nextState = {
      ...nextState,
      experiments: nextState.experiments.map((exp) => {
        if (exp.id !== id) return exp;
        const checkins = body.checkin
          ? [...exp.checkins, body.checkin as FullAppState['experiments'][number]['checkins'][number]]
          : exp.checkins;
        return { ...exp, ...body, checkins };
      }),
    };
  } else if (url.startsWith('/api/challenges/') && method === 'PATCH') {
    const id = url.slice('/api/challenges/'.length);
    nextState = {
      ...nextState,
      challenges: nextState.challenges.map((ch) => {
        if (ch.id !== id) return ch;
        const checkins = body.checkin
          ? [...ch.checkins, body.checkin as FullAppState['challenges'][number]['checkins'][number]]
          : ch.checkins;
        return { ...ch, ...body, checkins };
      }),
    };
  } else if (url.startsWith('/api/coach/goals/') && method === 'PATCH') {
    const id = url.slice('/api/coach/goals/'.length);
    nextState = {
      ...nextState,
      goals: nextState.goals.map((g) => (g.id === id ? { ...g, ...body } : g)),
    };
  } else if (url === '/api/records' && method === 'DELETE') {
    nextState = { ...nextState, measurements: [], chatHistory: [] };
  } else if (url === '/api/account' && method === 'DELETE') {
    const accounts = readLocalAccounts().filter((a) => a.state.user?.id !== userId);
    writeLocalAccounts(accounts);
    return { state: nextState, payload };
  } else if (url === '/api/ai/chat' && method === 'POST') {
    const prompt = String(body.message || body.prompt || '').trim();
    const accepted = nextState.measurements.filter((m) => !m.isRejected);
    const latest = accepted[accepted.length - 1];
    const userMsg = {
      id: makeId('msg'),
      userId,
      role: 'user' as const,
      content: prompt,
      references: [],
      isDemoResponse: false,
      createdAt: nowIso,
    };
    const replyText = latest
      ? `Based on your ${accepted.length} verified records (latest ${latest.dateKey}): Heart Rate ${latest.heartRateBpm ?? '—'} BPM, Resting HR ${latest.restingHrBpm ?? '—'} BPM, Sleep ${latest.sleepHours ?? '—'} hrs, and Energy ${latest.energyScore ?? '—'}/10. Consistent bedtimes under 23:10 correlate with higher next-day energy.`
      : 'No recorded measurements yet. Add a daily check-in or load demo data to generate personalized insights.';
    const assistantMsg = {
      id: makeId('msg'),
      userId,
      role: 'assistant' as const,
      content: replyText,
      references: [{ label: 'Local Analytical Summary', dateRange: 'Last 30 days' }],
      isDemoResponse: true,
      createdAt: nowIso,
    };
    nextState = { ...nextState, chatHistory: [...nextState.chatHistory, userMsg, assistantMsg] };
    payload.reply = assistantMsg;
  } else if (url === '/api/ai/compare-moments' && method === 'POST') {
    payload.explanation =
      'Comparing these two days shows higher energy and lower resting heart rate following longer, consistent sleep and lower evening screen time.';
  }

  payload.state = nextState;
  persistIfLocalAccount(nextState);
  return { state: nextState, payload };
}
