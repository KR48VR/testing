import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Play, Plane, MessageSquare, BarChart3, Send, RefreshCcw, Activity, Users, Zap, Brain, Battery, Download, RotateCcw, Upload, Trash2, Smartphone, Cloud, Radio, Lock, Check, AlertCircle } from 'lucide-react';

// --- Storage ---
//
// This app needs no Firebase, no API key and no Google / Gemini sign-in.
// Responses are kept in the browser by default, so the page runs anywhere.
//
// To pool responses across people, point SURVEY_API at any JSON endpoint that
// speaks this two-call contract (see survey-api-worker.js for a ~60 line one):
//   GET  <endpoint>  -> { responses: [ ... ] }   (a bare array also works)
//   POST <endpoint>  -> { response: { ... } }    (body = one response)
// A ?api=https://... query parameter on the page URL overrides it.

const SURVEY_API = null;

const STORAGE_KEY = 'footprint-survey/responses/v1';
const PARTICIPANT_KEY = 'footprint-survey/participant/v1';
const VIEW_KEY = 'footprint-survey/view-key/v1';
const POLL_MS = 5000;

const uid = () => {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch (e) { /* fall through */ }
  return `id-${Math.random().toString(36).slice(2)}-${Date.now()}`;
};

const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

// localStorage throws in private modes and with cookies blocked, so every
// access is guarded and falls back to an in-memory map for the session.
const memoryStore = {};
const safeStorage = {
  available: (() => {
    try {
      window.localStorage.setItem('__fs_probe__', '1');
      window.localStorage.removeItem('__fs_probe__');
      return true;
    } catch (e) { return false; }
  })(),
  get(key) {
    try { if (this.available) return window.localStorage.getItem(key); } catch (e) { /* ignore */ }
    return key in memoryStore ? memoryStore[key] : null;
  },
  set(key, value) {
    try { if (this.available) { window.localStorage.setItem(key, value); return true; } } catch (e) { /* quota */ }
    memoryStore[key] = value;
    return false;
  },
  remove(key) {
    try { if (this.available) window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
    delete memoryStore[key];
  }
};

const normalise = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const streamingHours = toNumber(raw.streamingHours);
  const flightHours = toNumber(raw.flightHours);
  const promptCount = toNumber(raw.promptCount);
  if (streamingHours < 0 || flightHours < 0 || promptCount < 0) return null;

  let timestamp = raw.timestamp;
  // Accept Firestore-shaped timestamps so old exports still import cleanly.
  if (timestamp && typeof timestamp === 'object' && typeof timestamp.seconds === 'number') {
    timestamp = new Date(timestamp.seconds * 1000).toISOString();
  }
  if (typeof timestamp === 'number') timestamp = new Date(timestamp).toISOString();
  if (typeof timestamp !== 'string') timestamp = '';

  return {
    id: String(raw.id || uid()),
    timestamp,
    streamingHours,
    flightHours,
    promptCount,
    participantId: raw.participantId ? String(raw.participantId) : ''
  };
};

const getParticipantId = () => {
  let id = safeStorage.get(PARTICIPANT_KEY);
  if (!id) {
    id = uid();
    safeStorage.set(PARTICIPANT_KEY, id);
  }
  return id;
};

const resolveEndpoint = () => {
  let raw = null;
  try { raw = new URLSearchParams(window.location.search).get('api'); } catch (e) { raw = null; }
  if (!raw) raw = SURVEY_API;
  if (!raw) return null;
  try {
    const url = new URL(raw, window.location.href);
    // https anywhere; plain http only when it is the very host that served this
    // page (a laptop running survey-server.js on the room's Wi-Fi) or a dev
    // machine. That keeps a pasted ?api= link from redirecting submissions.
    const sameOrigin = url.origin === window.location.origin;
    const isLocalhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (sameOrigin || isLocalhost))) return null;
    return url.href.replace(/\/$/, '');
  } catch (e) { return null; }
};

const readLocalResponses = () => {
  const raw = safeStorage.get(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalise).filter(Boolean) : [];
  } catch (e) { return []; }
};

const readResponseList = (payload) => {
  const list = Array.isArray(payload) ? payload : (Array.isArray(payload?.responses) ? payload.responses : []);
  return list.map(normalise).filter(Boolean);
};

const authHeaders = (key) => (key
  ? { Accept: 'application/json', Authorization: `Bearer ${key}` }
  : { Accept: 'application/json' });

const fetchRemoteResponses = async (endpoint, key) => {
  const res = await fetch(endpoint, { headers: authHeaders(key), cache: 'no-store' });
  // 401 is not a broken endpoint — the aggregate is password protected and this
  // viewer has not unlocked it yet.
  if (res.status === 401) return { responses: [], stream: false, locked: true };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = await res.json();
  // "stream": true means the endpoint has a /stream route to subscribe to.
  return { responses: readResponseList(payload), stream: !!payload?.stream, locked: false };
};

// EventSource cannot set headers, so the key rides in the query string.
const streamUrl = (endpoint, key) => `${endpoint}/stream${key ? `?key=${encodeURIComponent(key)}` : ''}`;

// --- Components ---

const Card = ({ children, className = "" }) => (
  <div className={`bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden ${className}`}>
    {children}
  </div>
);

const InputGroup = ({ label, icon: Icon, value, onChange, placeholder, error, suffix, name }) => (
  <div className="space-y-2">
    <label htmlFor={name} className="block text-sm font-medium text-slate-700 flex items-center gap-2">
      <Icon className="w-4 h-4 text-blue-500" />
      {label}
    </label>
    <div className="relative">
      <input
        id={name}
        name={name}
        type="number"
        inputMode="decimal"
        value={value}
        onChange={onChange}
        aria-invalid={error ? "true" : undefined}
        className={`w-full px-4 py-3 bg-slate-50 border rounded-lg focus:ring-2 focus:border-transparent outline-none transition-all ${
          error ? 'border-red-300 focus:ring-red-500' : 'border-slate-200 focus:ring-blue-500'
        }`}
        placeholder={placeholder}
        min="0"
        step="any"
      />
      {suffix && (
        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-medium">
          {suffix}
        </span>
      )}
    </div>
    {error && <p className="text-xs font-medium text-red-500">{error}</p>}
  </div>
);

const StatCard = ({ title, value, unit, icon: Icon, max, colorClass = "bg-blue-500" }) => (
  <div className="p-4 bg-slate-50 rounded-lg border border-slate-100">
    <div className="flex items-center justify-between mb-2">
      <span className="text-slate-500 text-xs font-medium uppercase tracking-wider">{title}</span>
      <Icon className="w-4 h-4 text-slate-400" />
    </div>
    <div className="flex items-baseline gap-1">
      <span className="text-2xl font-bold text-slate-800">{value}</span>
      <span className="text-sm text-slate-500">{unit}</span>
    </div>
    <div className="mt-3">
      <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
        <div
          className={`h-full rounded-full ${colorClass}`}
          style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }}
        />
      </div>
      <p className="text-xs text-slate-400 mt-1.5">
        Highest response: {max.toLocaleString(undefined, { maximumFractionDigits: 1 })} {unit}
      </p>
    </div>
  </div>
);

const ImpactCard = ({ title, value, unit, icon: Icon, description, formula, colorClass = "bg-amber-500" }) => (
  <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
    <div className="p-6">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500 uppercase tracking-wide mb-1">{title}</p>
          <div className="flex items-baseline gap-2">
            <h3 className="text-3xl font-bold text-slate-800">{value}</h3>
            <span className="text-sm font-medium text-slate-500">{unit}</span>
          </div>
        </div>
        <div className={`p-3 rounded-xl ${colorClass} bg-opacity-10`}>
          <Icon className={`w-6 h-6 ${colorClass.replace('bg-', 'text-')}`} />
        </div>
      </div>
      <div className="mt-4 pt-4 border-t border-slate-100">
        <p className="text-sm text-slate-600 mb-2">{description}</p>
        <div className="bg-slate-50 px-3 py-2 rounded text-xs font-mono text-slate-500 break-all">
          {formula}
        </div>
      </div>
    </div>
  </div>
);

const BarChart = ({ data, categoryKey, colorClass }) => {
  const buckets = useMemo(() => {
    if (!data.length) return [];
    const values = data.map(d => toNumber(d[categoryKey]));
    const max = Math.max(...values, 10);
    const step = max / 5;

    const ranges = Array.from({ length: 5 }, (_, i) => ({
      min: i * step,
      max: (i + 1) * step,
      count: 0,
      label: `${Math.round(i * step)}-${Math.round((i + 1) * step)}`
    }));

    values.forEach(v => {
      const bucketIndex = Math.min(4, Math.floor(v / step));
      if (ranges[bucketIndex]) ranges[bucketIndex].count++;
    });

    const maxCount = Math.max(...ranges.map(r => r.count));
    return ranges.map(r => ({
      ...r,
      height: maxCount ? (r.count / maxCount) * 100 : 0
    }));
  }, [data, categoryKey]);

  return (
    <div className="h-48 flex items-end justify-between gap-2 pt-4">
      {buckets.map((bucket, idx) => (
        <div key={idx} className="flex flex-col items-center gap-2 flex-1 group">
           <div className="relative w-full flex justify-center items-end h-32 bg-slate-100 rounded-t-sm overflow-hidden">
              <div
                className={`w-full ${colorClass} opacity-80 group-hover:opacity-100 transition-all duration-500 ease-out`}
                style={{ height: `${bucket.height}%` }}
              />
              <span className={`absolute bottom-1 text-[10px] font-medium ${bucket.height >= 18 ? 'text-white' : 'text-slate-500'}`}>
                {bucket.count > 0 ? bucket.count : ''}
              </span>
           </div>
           <span className="text-[10px] text-slate-400 text-center leading-tight">
             {bucket.label}
           </span>
        </div>
      ))}
    </div>
  );
};

const EmptyState = ({ message, onStart }) => (
  <Card className="py-12 px-6 text-center">
    <BarChart3 className="w-8 h-8 text-slate-300 mx-auto mb-3" />
    <h3 className="font-semibold text-slate-700 mb-1.5">No responses yet</h3>
    <p className="text-sm text-slate-500 max-w-sm mx-auto mb-5">{message}</p>
    <button onClick={onStart} className="text-sm font-medium text-blue-600 underline underline-offset-2">
      Take the survey
    </button>
  </Card>
);

const LockedPanel = ({ onUnlock }) => {
  // Local state, so a background refresh never wipes a half-typed password.
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!password) { setError('Enter the password.'); return; }
    setBusy(true);
    setError(null);
    try {
      await onUnlock(password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Card className="py-10 px-6 text-center">
      <Lock className="w-8 h-8 text-slate-300 mx-auto mb-3" />
      <h3 className="font-semibold text-slate-700 mb-1.5">Results are locked</h3>
      <p className="text-sm text-slate-500 max-w-md mx-auto mb-5">
        Your response has been counted. Enter the password to see the combined results.
      </p>
      <form onSubmit={submit} className="flex gap-2 max-w-sm mx-auto">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          aria-label="Results password"
          autoComplete="current-password"
          className="flex-1 min-w-0 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        <button
          type="submit"
          disabled={busy}
          className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-4.5 py-2.5 font-medium disabled:opacity-70"
        >
          Show results
        </button>
      </form>
      <p className="text-[13px] font-medium text-red-500 mt-3 min-h-[1rem]" role="alert">{error}</p>
    </Card>
  );
};

const ThanksPanel = ({ onAgain }) => (
  <Card className="py-12 px-6 text-center">
    <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-4">
      <Check className="w-6 h-6 text-emerald-500" />
    </div>
    <h3 className="text-lg font-semibold text-slate-800 mb-2">Thank you — your response is recorded</h3>
    <p className="text-sm text-slate-500 max-w-sm mx-auto mb-6">
      The combined results are shown by whoever is running this survey.
    </p>
    <button
      onClick={onAgain}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 bg-white px-3 py-1.5 rounded-full border border-slate-200 shadow-sm"
    >
      <RotateCcw className="w-3.5 h-3.5" />
      Add another response
    </button>
  </Card>
);

const StorageNotice = ({ mode, endpoint, error, live, locked }) => {
  const Icon = error ? AlertCircle : (locked ? Lock : (mode === 'shared' ? (live ? Radio : Cloud) : Smartphone));
  const tone = error
    ? 'bg-red-50 border-red-200 text-red-700'
    : 'bg-white border-slate-200 text-slate-500';
  const heading = error
    ? 'Shared endpoint unreachable'
    : locked
    ? 'Results are password protected'
    : (mode === 'shared'
        ? (live ? 'Live — shared with everyone on this link' : 'Shared with everyone on this link')
        : (safeStorage.available ? 'Saved in this browser' : 'Saved for this session only'));
  const detail = error
    ? `${error} — responses you submit now are not being saved.`
    : locked
    ? 'Anyone can add a response. The combined results are shown by whoever is running this survey.'
    : (mode === 'shared'
        ? (live
            ? 'New responses appear here the moment anyone submits. Still no account and no sign-in.'
            : 'Responses go to the endpoint below and refresh every few seconds. Still no account and no sign-in.')
        : (safeStorage.available
            ? 'Responses stay on this device. Nothing is uploaded and no sign-in is needed. Use Download CSV or Import Data to combine devices.'
            : 'This browser is blocking local storage, so responses last until you close the tab. Download your CSV before leaving.'));

  return (
    <div className={`flex gap-3 items-start px-4 py-3 rounded-lg border shadow-sm text-[13px] ${tone}`} role="status">
      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${error ? 'text-red-500' : (locked ? 'text-slate-400' : (mode === 'shared' ? 'text-emerald-500' : 'text-slate-400'))}`} />
      <div>
        <strong className={`font-semibold ${error ? 'text-red-800' : 'text-slate-700'}`}>{heading}</strong>{' '}
        <span>{detail}</span>
        {mode === 'shared' && !error && !locked && (
          <code className="ml-1 font-mono text-xs text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded break-all">{endpoint}</code>
        )}
      </div>
    </div>
  );
};

export default function App() {
  const endpoint = useMemo(() => resolveEndpoint(), []);
  const mode = endpoint ? 'shared' : 'local';

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [view, setView] = useState('form'); // 'form', 'results', 'impact'
  const [responses, setResponses] = useState([]);
  const [syncError, setSyncError] = useState(null);
  const [live, setLive] = useState(false);
  const [locked, setLocked] = useState(false);
  const [viewKey, setViewKey] = useState(() => safeStorage.get(VIEW_KEY) || '');
  const [formError, setFormError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [notice, setNotice] = useState(null);

  const [formData, setFormData] = useState({
    streamingHours: '',
    flightHours: '',
    promptCount: ''
  });

  const showNotice = useCallback((message) => {
    setNotice(message);
    setTimeout(() => setNotice(current => (current === message ? null : current)), 3200);
  }, []);

  const persistLocal = useCallback((next) => {
    const ok = safeStorage.set(STORAGE_KEY, JSON.stringify(next));
    if (!ok && safeStorage.available) showNotice('Storage is full — export your data.');
  }, [showNotice]);

  // --- 1. Load responses (no authentication step at all) ---
  useEffect(() => {
    let cancelled = false;

    if (!endpoint) {
      setResponses(readLocalResponses());
      setLoading(false);
      // Keep other tabs of the same browser in sync.
      const onStorage = (e) => {
        if (e.key === STORAGE_KEY) setResponses(readLocalResponses());
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    }

    let source = null;
    let timer = null;
    let streamTried = false;

    const startPolling = () => {
      if (timer || cancelled) return;
      timer = setInterval(() => { if (!document.hidden) sync(); }, POLL_MS);
    };
    const stopPolling = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    // Servers with a /stream route push every change over Server-Sent Events,
    // so the room sees a submission land immediately instead of on the next poll.
    const openStream = () => {
      if (typeof EventSource === 'undefined' || cancelled) return;
      streamTried = true;
      let everOpened = false;
      try { source = new EventSource(streamUrl(endpoint, viewKey)); } catch (e) { return; }

      source.onopen = () => {
        everOpened = true;
        if (cancelled) return;
        setLive(true);
        stopPolling();
      };
      source.onmessage = (event) => {
        if (cancelled) return;
        let payload;
        try { payload = JSON.parse(event.data); } catch (e) { return; }
        setResponses(readResponseList(payload));
        setSyncError(null);
      };
      source.onerror = () => {
        if (cancelled) return;
        setLive(false);
        startPolling();
        // Never opened: stop before EventSource retries the route forever.
        // It had opened: let EventSource reconnect, with polling as backstop.
        if (!everOpened && source) { source.close(); source = null; }
      };
    };

    const sync = async () => {
      try {
        const remote = await fetchRemoteResponses(endpoint, viewKey);
        if (cancelled) return;
        setLocked(remote.locked);
        setResponses(remote.responses);
        setSyncError(null);
        if (remote.stream && !source && !streamTried) openStream();
      } catch (err) {
        if (!cancelled) setSyncError(`Could not reach the shared endpoint (${err.message})`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    sync();
    startPolling();
    return () => {
      cancelled = true;
      stopPolling();
      if (source) source.close();
    };
  }, [endpoint, viewKey]);

  // Prove the password by using it: a request that comes back 200 was right.
  // Setting viewKey re-runs the sync effect, which reopens the stream with it.
  const handleUnlock = async (password) => {
    const result = await fetchRemoteResponses(endpoint, password);
    if (result.locked) throw new Error('That is not the password.');
    safeStorage.set(VIEW_KEY, password);
    setResponses(result.responses);
    setLocked(false);
    setViewKey(password);
  };

  // --- 2. Handlers ---
  const validate = () => {
    const errors = {};
    ['streamingHours', 'flightHours', 'promptCount'].forEach((key) => {
      const raw = String(formData[key]).trim();
      if (raw === '') { errors[key] = 'Required — enter 0 if none.'; return; }
      const n = Number(raw);
      if (!Number.isFinite(n)) { errors[key] = 'Enter a number.'; return; }
      if (n < 0) errors[key] = 'Cannot be negative.';
    });
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !validate()) return;

    setSubmitting(true);
    setFormError(null);

    const entry = {
      id: uid(),
      timestamp: new Date().toISOString(),
      streamingHours: Number(formData.streamingHours),
      flightHours: Number(formData.flightHours),
      promptCount: Number(formData.promptCount),
      participantId: getParticipantId()
    };

    try {
      if (endpoint) {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(entry)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json().catch(() => null);
        const saved = normalise(payload?.response ?? entry) || entry;
        setResponses(prev => [...prev, saved]);
        setSyncError(null);
      } else {
        setResponses(prev => {
          const next = [...prev, entry];
          persistLocal(next);
          return next;
        });
      }

      setFormData({ streamingHours: '', flightHours: '', promptCount: '' });
      setFieldErrors({});
      setView(locked ? 'thanks' : 'results');
      showNotice('Response recorded. Thank you!');
    } catch (error) {
      setFormError(`Could not save your response: ${error.message}. Nothing was lost — try again.`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestart = () => {
    setFormData({ streamingHours: '', flightHours: '', promptCount: '' });
    setFieldErrors({});
    setFormError(null);
    setView('form');
  };

  const handleImport = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = (await file.text()).replace(/^\uFEFF/, '');
      let records;
      // Sniff the content rather than trusting the file name — exported files
      // get renamed, and browsers hand back extension-less temp copies.
      if (/^\s*[{[]/.test(text)) {
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.responses) ? parsed.responses : []);
        records = list.map(normalise).filter(Boolean);
      } else {
        records = parseCsv(text);
      }
      if (!records.length) { showNotice('No usable responses found in that file.'); return; }

      const seen = new Set(responses.map(r => r.id));
      const fresh = records.filter(r => !seen.has(r.id));
      if (!fresh.length) { showNotice('Those responses were already here.'); return; }

      if (endpoint) {
        for (const record of fresh) {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(record)
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
        }
        setResponses((await fetchRemoteResponses(endpoint, viewKey)).responses);
      } else {
        setResponses(prev => {
          const next = [...prev, ...fresh];
          persistLocal(next);
          return next;
        });
      }
      showNotice(`Imported ${fresh.length} response${fresh.length === 1 ? '' : 's'}.`);
      setView('results');
    } catch (error) {
      showNotice(`Import failed: ${error.message}`);
    }
  };

  const handleClear = () => {
    if (!responses.length) { showNotice('There is nothing stored yet.'); return; }
    const confirmed = window.confirm(
      `Delete all ${responses.length} responses stored in this browser? Download the CSV first if you want to keep them.`
    );
    if (!confirmed) return;
    safeStorage.remove(STORAGE_KEY);
    setResponses([]);
    setView('form');
    showNotice('Local responses cleared.');
  };

  const handleDownload = () => {
    if (!responses.length) return;

    // Headers with calculated fields
    const headers = [
      "ID,Timestamp,Streaming Hours,Flight Hours,Prompt Count,Streaming Energy (kWh),Prompt Energy (kWh),GPT-4 Equivalents"
    ];

    const rows = responses.map(r => {
      // Calculate row-specific metrics
      const streaming = toNumber(r.streamingHours);
      const flights = toNumber(r.flightHours);
      const prompts = toNumber(r.promptCount);

      // Formulas must match the Impact view
      const streamEnergy = ((streaming * 3600) / 10) * 0.0003;
      const promptEnergy = prompts * 0.0003;
      const gpt4 = flights / 18;

      return [r.id, r.timestamp, streaming, flights, prompts,
        streamEnergy.toFixed(6), promptEnergy.toFixed(6), gpt4.toFixed(4)].map(csvCell).join(',');
    });

    const csvContent = headers.concat(rows).join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "footprint_survey_full_impact.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const stats = useMemo(() => {
    if (!responses.length) return {
      avg: { streaming: 0, flight: 0, prompt: 0 },
      total: { streaming: 0, flight: 0, prompt: 0 },
      max: { streaming: 0, flight: 0, prompt: 0 }
    };

    const sum = responses.reduce((acc, curr) => ({
      streaming: acc.streaming + toNumber(curr.streamingHours),
      flight: acc.flight + toNumber(curr.flightHours),
      prompt: acc.prompt + toNumber(curr.promptCount),
    }), { streaming: 0, flight: 0, prompt: 0 });

    return {
      total: sum,
      max: {
        streaming: Math.max(...responses.map(r => toNumber(r.streamingHours))),
        flight: Math.max(...responses.map(r => toNumber(r.flightHours))),
        prompt: Math.max(...responses.map(r => toNumber(r.promptCount))),
      },
      avg: {
        streaming: Math.round(sum.streaming / responses.length),
        flight: Math.round(sum.flight / responses.length),
        prompt: Math.round(sum.prompt / responses.length),
      }
    };
  }, [responses]);

  // --- 3. Impact Calculations (unchanged formulas) ---
  const impactData = useMemo(() => {
    const { total } = stats;
    return {
      // Formula A: (Total Streaming * 3600 / 10) * 0.0003
      streamingEnergy: ((total.streaming * 3600) / 10) * 0.0003,

      // Formula B: Total Prompts * 0.0003
      promptEnergy: total.prompt * 0.0003,

      // Formula C: Total Flight Hours / 18
      gpt4Models: total.flight / 18
    };
  }, [stats]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 text-slate-400">
        <div className="animate-spin mr-2">
          <RefreshCcw className="w-5 h-5" />
        </div>
        Loading Survey...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 p-4 md:p-8 font-sans text-slate-900">
      <div className="max-w-2xl mx-auto space-y-6">

        {/* Header */}
        <div className="text-center space-y-2 mb-8">
          <div className="inline-flex items-center justify-center p-3 bg-blue-600 rounded-2xl shadow-lg shadow-blue-200 mb-2">
            <Activity className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-800">Digital &amp; Physical Footprint</h1>
          <p className="text-slate-500">Anonymous Monthly Consumption Survey</p>
        </div>

        <StorageNotice mode={mode} endpoint={endpoint} error={syncError} live={live} locked={locked} />

        {/* Navigation & Actions */}
        <div className="flex flex-col items-center gap-4 mb-6">
          <div className="bg-white p-1 rounded-lg border border-slate-200 shadow-sm inline-flex flex-wrap justify-center">
            <button
              onClick={() => setView('form')}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${
                view === 'form'
                  ? 'bg-blue-50 text-blue-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Take Survey
            </button>
            <button
              onClick={() => setView('results')}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${
                view === 'results'
                  ? 'bg-blue-50 text-blue-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Results{' '}
              {locked ? <Lock className="w-3.5 h-3.5 inline opacity-55 align-[-1px]" /> : `(${responses.length})`}
            </button>
            <button
              onClick={() => setView('impact')}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-all flex items-center gap-2 ${
                view === 'impact'
                  ? 'bg-amber-50 text-amber-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Zap className="w-4 h-4" />
              Energy Impact
              {locked && <Lock className="w-3.5 h-3.5 opacity-55" />}
            </button>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
             <button
               onClick={handleRestart}
               className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 transition-colors bg-white px-3 py-1.5 rounded-full border border-slate-200 hover:border-blue-200 shadow-sm"
             >
               <RotateCcw className="w-3.5 h-3.5" />
               New Entry
             </button>

             <button
               onClick={handleDownload}
               disabled={!responses.length}
               className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 transition-colors bg-white px-3 py-1.5 rounded-full border border-slate-200 hover:border-blue-200 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
             >
               <Download className="w-3.5 h-3.5" />
               Download CSV
             </button>

             <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 transition-colors bg-white px-3 py-1.5 rounded-full border border-slate-200 hover:border-blue-200 shadow-sm cursor-pointer">
               <Upload className="w-3.5 h-3.5" />
               Import Data
               <input type="file" accept=".json,.csv,application/json,text/csv" className="hidden" onChange={handleImport} />
             </label>

             {mode === 'local' && (
               <button
                 onClick={handleClear}
                 className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-red-500 transition-colors bg-white px-3 py-1.5 rounded-full border border-slate-200 hover:border-red-200 shadow-sm"
               >
                 <Trash2 className="w-3.5 h-3.5" />
                 Clear Data
               </button>
             )}
          </div>
        </div>

        {/* --- Form View --- */}
        {view === 'form' && (
          <Card className="p-6 md:p-8">
            <form onSubmit={handleSubmit} className="space-y-6" noValidate>
              {formError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-[13px] px-4 py-3 rounded-lg" role="alert">
                  {formError}
                </div>
              )}

              <div className="space-y-6">
                <InputGroup
                  name="streamingHours"
                  label="Monthly Streaming Hours"
                  icon={Play}
                  value={formData.streamingHours}
                  onChange={(e) => setFormData({...formData, streamingHours: e.target.value})}
                  placeholder="e.g. 45"
                  suffix="hours"
                  error={fieldErrors.streamingHours}
                />

                <InputGroup
                  name="flightHours"
                  label="Monthly Flight Hours"
                  icon={Plane}
                  value={formData.flightHours}
                  onChange={(e) => setFormData({...formData, flightHours: e.target.value})}
                  placeholder="e.g. 2 (average if needed)"
                  suffix="hours"
                  error={fieldErrors.flightHours}
                />

                <InputGroup
                  name="promptCount"
                  label="Monthly AI Prompts"
                  icon={MessageSquare}
                  value={formData.promptCount}
                  onChange={(e) => setFormData({...formData, promptCount: e.target.value})}
                  placeholder="e.g. 150"
                  suffix="prompts"
                  error={fieldErrors.promptCount}
                />
              </div>

              <div className="pt-4">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white py-3.5 px-6 rounded-lg font-medium transition-all transform hover:scale-[1.01] active:scale-[0.99] shadow-lg shadow-blue-200 disabled:opacity-70 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <RefreshCcw className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <span>Submit Response</span>
                      <Send className="w-4 h-4" />
                    </>
                  )}
                </button>
                <p className="text-center text-xs text-slate-400 mt-4">
                  {mode === 'shared'
                    ? 'Your response is added anonymously to the shared dataset for this link.'
                    : 'Your response is stored anonymously in this browser only.'}
                </p>
              </div>
            </form>
          </Card>
        )}

        {/* --- Thank-you (shown after submitting when results are locked) --- */}
        {view === 'thanks' && <ThanksPanel onAgain={() => setView('form')} />}

        {/* --- Results View --- */}
        {view === 'results' && (
          locked ? (
            <LockedPanel onUnlock={handleUnlock} />
          ) : responses.length === 0 ? (
            <EmptyState
              onStart={() => setView('form')}
              message={mode === 'shared'
                ? 'Nobody has answered on this link yet. Be the first, or import an existing CSV.'
                : 'Answer the survey on this device, or import a CSV exported from another device.'}
            />
          ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <StatCard
                title="Avg Streaming"
                value={stats.avg.streaming}
                unit="hrs"
                icon={Play}
                max={stats.max.streaming}
                colorClass="bg-indigo-500"
              />
              <StatCard
                title="Avg Flights"
                value={stats.avg.flight}
                unit="hrs"
                icon={Plane}
                max={stats.max.flight}
                colorClass="bg-sky-500"
              />
              <StatCard
                title="Avg Prompts"
                value={stats.avg.prompt}
                unit="req"
                icon={MessageSquare}
                max={stats.max.prompt}
                colorClass="bg-emerald-500"
              />
            </div>

            <Card className="p-6">
              <div className="flex items-center gap-2 mb-6">
                <BarChart3 className="w-5 h-5 text-blue-600" />
                <h3 className="font-semibold text-slate-800">Response Distribution</h3>
              </div>

              <div className="space-y-8">
                <div>
                  <h4 className="text-sm font-medium text-slate-600 mb-2 flex items-center gap-2">
                    <Play className="w-4 h-4 text-indigo-500" /> Streaming Hours / Month
                  </h4>
                  <BarChart
                    data={responses}
                    categoryKey="streamingHours"
                    colorClass="bg-indigo-500"
                  />
                </div>

                <div className="w-full h-px bg-slate-100" />

                <div>
                  <h4 className="text-sm font-medium text-slate-600 mb-2 flex items-center gap-2">
                    <Plane className="w-4 h-4 text-sky-500" /> Flight Hours / Month
                  </h4>
                  <BarChart
                    data={responses}
                    categoryKey="flightHours"
                    colorClass="bg-sky-500"
                  />
                </div>

                <div className="w-full h-px bg-slate-100" />

                <div>
                  <h4 className="text-sm font-medium text-slate-600 mb-2 flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-500" /> AI Prompts / Month
                  </h4>
                  <BarChart
                    data={responses}
                    categoryKey="promptCount"
                    colorClass="bg-emerald-500"
                  />
                </div>
              </div>
            </Card>

            <div className="text-center">
               <div className="inline-flex items-center gap-2 text-slate-400 bg-white px-4 py-2 rounded-full border border-slate-200 shadow-sm text-sm">
                 <Users className="w-4 h-4" />
                 <span>Total Participants: <strong>{responses.length}</strong></span>
               </div>
            </div>
          </div>
          )
        )}

        {/* --- Impact View --- */}
        {view === 'impact' && (
          locked ? (
            <LockedPanel onUnlock={handleUnlock} />
          ) : responses.length === 0 ? (
            <EmptyState
              onStart={() => setView('form')}
              message="Energy impact is calculated from submitted responses. Add one to see the numbers."
            />
          ) : (
          <div className="space-y-4">
             <div className="p-4 bg-amber-50 rounded-lg border border-amber-100 mb-4 flex gap-3">
               <Zap className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
               <div>
                  <h3 className="text-sm font-bold text-amber-900">Total Community Footprint</h3>
                  <p className="text-sm text-amber-700 mt-1">
                    Calculations based on the aggregated data of all {responses.length} participant{responses.length === 1 ? '' : 's'}.
                  </p>
               </div>
             </div>

             <ImpactCard
               title="Streaming Energy Impact"
               value={impactData.streamingEnergy.toLocaleString(undefined, { maximumFractionDigits: 2 })}
               unit="kWh"
               icon={Battery}
               description="Total energy consumed by community streaming habits."
               formula="(Total Hours × 3600 ÷ 10) × 0.0003 kWh"
               colorClass="bg-red-500"
             />

             <ImpactCard
               title="AI Prompt Energy Impact"
               value={impactData.promptEnergy.toLocaleString(undefined, { maximumFractionDigits: 2 })}
               unit="kWh"
               icon={Zap}
               description="Total energy consumed by community AI usage."
               formula="Total Prompts × 0.0003 kWh"
               colorClass="bg-orange-500"
             />

             <ImpactCard
               title="Total Monthly Flight Hours"
               value={stats.total.flight.toLocaleString(undefined, { maximumFractionDigits: 1 })}
               unit="hours"
               icon={Plane}
               description="Total time spent flying by the community each month."
               formula="Sum of all Flight Hours"
               colorClass="bg-sky-500"
             />

             <ImpactCard
               title="You Could Have Trained GPT-4 Model Equivalents"
               value={impactData.gpt4Models.toLocaleString(undefined, { maximumFractionDigits: 1 })}
               unit="Models"
               icon={Brain}
               description="Equivalent number of GPT-4 sized models that could have been trained with the flight energy."
               formula="Total Flight Hours ÷ 18"
               colorClass="bg-purple-600"
             />
          </div>
          )
        )}

      </div>

      {notice && (
        <div className="fixed left-1/2 bottom-5 -translate-x-1/2 bg-slate-800 text-white text-[13px] font-medium px-4 py-2.5 rounded-full shadow-lg z-50" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}

// --- CSV helpers ---

const csvCell = (value) => {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Minimal RFC-4180 reader, so a CSV exported from this app (or a spreadsheet)
// can be imported back and merged.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  if (!rows.length) return [];

  const header = rows[0].map(h => h.trim().toLowerCase());
  const col = (...names) => {
    for (const name of names) {
      const idx = header.indexOf(name);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const cId = col('id');
  const cTs = col('timestamp', 'time', 'date');
  const cS = col('streaming hours', 'streaminghours');
  const cF = col('flight hours', 'flighthours');
  const cP = col('prompt count', 'promptcount', 'prompts');
  if (cS === -1 || cF === -1 || cP === -1) throw new Error('missing Streaming/Flight/Prompt columns');

  return rows.slice(1).map(r => normalise({
    id: cId !== -1 ? r[cId] : '',
    timestamp: cTs !== -1 ? r[cTs] : '',
    streamingHours: r[cS],
    flightHours: r[cF],
    promptCount: r[cP]
  })).filter(Boolean);
}
