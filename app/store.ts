// État global minimal + actions avec mise à jour optimiste.
import { useEffect, useState } from 'preact/hooks';
import { api, Task, Project, Rule, Exc, Series, Ev, startOfWeek, addDays, isoDay, ApiError } from './lib';

export type Toast = { text: string; undo?: () => void; error?: boolean } | null;
export type State = {
  authed: boolean | null;
  projects: Project[];
  tasks: Record<string, Task>;
  rules: Rule[]; excs: Exc[];
  gridStart: number; gridEnd: number;
  week: Date;
  filter: string; // 'all' | 'none' (Général) | id de projet | 'carried'
  selected: string | null;
  detail: string | null;
  toast: Toast;
  carriedBannerClosed: boolean;
  offline: boolean;
  closing: string | null;
  alert1Default: number; alert2Default: number; dayAlertDefault: number;
  ruleDialog: { rule?: Rule; weekday?: number; start?: string; end?: string } | null;
  series: Series[];
  events: Ev[];
  month: Date; // 1er du mois affiché dans la vue Mois
  focusDay: string | null; // jour à ouvrir dans la vue Aujourd'hui
  eventDialog: { ev?: Ev; date?: string } | null;
  seriesDialog: { series?: Series; task?: Task; weekday?: number; start?: string; end?: string } | null;
  addHere: string | null; // début (ISO) d'un créneau vide touché dans la grille
};

let state: State = {
  authed: null, projects: [], tasks: {}, rules: [], excs: [], gridStart: 5, gridEnd: 24,
  week: startOfWeek(new Date()), filter: 'all', selected: null, detail: null, toast: null,
  carriedBannerClosed: false, offline: !navigator.onLine, closing: null,
  alert1Default: 15, alert2Default: -1, dayAlertDefault: 600, ruleDialog: null, addHere: null, series: [], seriesDialog: null, events: [], eventDialog: null, month: new Date(new Date().getFullYear(), new Date().getMonth(), 1), focusDay: null,
};
const subs = new Set<() => void>();
export const get = () => state;
export function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  subs.forEach(f => f());
}
export function useStore() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(x => x + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return state;
}
window.addEventListener('online', () => set({ offline: false }));
window.addEventListener('offline', () => set({ offline: true }));

let toastTimer: any;
export function toast(t: Toast, ms = 5000) {
  clearTimeout(toastTimer); set({ toast: t });
  if (t) toastTimer = setTimeout(() => set({ toast: null }), ms);
}
function fail(e: any) {
  if (e instanceof ApiError && e.status === 401) { set({ authed: false }); return; }
  toast({ text: e?.message || 'Erreur', error: true });
}

const mergeTasks = (list: Task[]) => set(s => { const t = { ...s.tasks }; list.forEach(x => (t[x.id] = x)); return { tasks: t }; });

export async function checkSession() {
  try { await api('/session'); set({ authed: true }); await loadAll(); }
  catch { set({ authed: false }); }
}
export async function login(password: string) {
  await api('/login', { method: 'POST', body: { password } });
  set({ authed: true }); await loadAll();
}
export async function logout(all = false) {
  await api(all ? '/logout-all' : '/logout', { method: 'POST' }).catch(() => {});
  set({ authed: false, tasks: {} });
}

export async function loadAll() {
  try {
    const [projects, unplanned, rb, settings, series, events] = await Promise.all([
      api<Project[]>('/projects?archived=1'), api<Task[]>('/tasks?unplanned=1'),
      api<{ rules: Rule[]; exceptions: Exc[] }>('/busy-rules'), api<{ grid_start: number; grid_end: number; alert1_default: number; alert2_default: number; day_alert_default: number }>('/settings'),
      api<Series[]>('/series'), api<Ev[]>('/events'),
    ]);
    // Les tâches non planifiées font foi : on retire celles qui ne le sont plus.
    set(s => { const t: Record<string, Task> = {}; Object.values(s.tasks).forEach(x => { if (x.start_at || x.day_date) t[x.id] = x; }); unplanned.forEach(x => (t[x.id] = x)); return { tasks: t }; });
    set({ projects, series, events, rules: rb.rules, excs: rb.exceptions, gridStart: settings.grid_start, gridEnd: settings.grid_end, alert1Default: settings.alert1_default, alert2Default: settings.alert2_default, dayAlertDefault: settings.day_alert_default ?? 600 });
    await loadWeek(get().week);
    const today = startOfWeek(new Date());
    if (today.getTime() !== get().week.getTime()) await loadWeek(today);
  } catch (e) { fail(e); }
}
export async function loadWeek(ws: Date) {
  try {
    const list = await api<Task[]>(`/tasks?from=${encodeURIComponent(ws.toISOString())}&to=${encodeURIComponent(addDays(ws, 7).toISOString())}`);
    const inWeek = (x: Task) => x.start_at ? new Date(x.start_at) >= ws && new Date(x.start_at) < addDays(ws, 7) : !!x.day_date && x.day_date >= isoDay(ws) && x.day_date < isoDay(addDays(ws, 7));
    set(s => { const t = { ...s.tasks }; Object.values(t).forEach(x => { if (inWeek(x)) delete t[x.id]; }); list.forEach(x => (t[x.id] = x)); return { tasks: t }; });
  } catch (e) { fail(e); }
}
// Charge les tâches planifiées d'une période (vue Mois : 6 semaines).
export async function loadRange(from: Date, to: Date) {
  try {
    const list = await api<Task[]>(`/tasks?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`);
    const inR = (x: Task) => x.start_at ? new Date(x.start_at) >= from && new Date(x.start_at) < to : !!x.day_date && x.day_date >= isoDay(from) && x.day_date < isoDay(to);
    set(s => { const t = { ...s.tasks }; Object.values(t).forEach(x => { if (inR(x)) delete t[x.id]; }); list.forEach(x => (t[x.id] = x)); return { tasks: t }; });
  } catch (e) { fail(e); }
}
export function goWeek(ws: Date) { set({ week: ws }); loadWeek(ws); }

export async function createTask(fields: Partial<Task> & { title: string }) {
  const tmp = 'tmp-' + Math.random().toString(36).slice(2);
  const nowIso = new Date().toISOString();
  const optimistic: Task = { id: tmp, notes: '', project_id: null, status: fields.start_at ? 'planned' : 'todo', estimate_min: null, due_date: null, start_at: null, end_at: null, priority: 0, done_at: null, position: 0, carried_over: 0, carried_over_at: null, created_at: nowIso, updated_at: nowIso, ...fields };
  mergeTasks([optimistic]);
  try {
    const row = await api<Task>('/tasks', { method: 'POST', body: fields });
    set(s => { const t = { ...s.tasks }; delete t[tmp]; t[row.id] = row; return { tasks: t, detail: s.detail === tmp ? row.id : s.detail }; });
    return row;
  } catch (e) { set(s => { const t = { ...s.tasks }; delete t[tmp]; return { tasks: t }; }); fail(e); return null; }
}

export async function updateTask(id: string, patch: Partial<Task>) {
  const prev = get().tasks[id];
  if (!prev || id.startsWith('tmp-')) return;
  const next: Task = { ...prev, ...patch };
  if (patch.day_date) { next.start_at = null; next.end_at = null; } else if (patch.start_at) next.day_date = null;
  if (('start_at' in patch || 'day_date' in patch) && !('status' in patch)) next.status = next.start_at || next.day_date ? (prev.status === 'todo' ? 'planned' : prev.status) : 'todo';
  if (next.status === 'done') next.carried_over = 0;
  mergeTasks([next]);
  try { const row = await api<Task>(`/tasks/${id}`, { method: 'PATCH', body: patch }); mergeTasks([row]); return row; }
  catch (e) { mergeTasks([prev]); fail(e); }
}

export async function deleteTask(id: string) {
  const prev = get().tasks[id]; if (!prev) return;
  set(s => { const t = { ...s.tasks }; delete t[id]; return { tasks: t, detail: s.detail === id ? null : s.detail, selected: s.selected === id ? null : s.selected }; });
  let undone = false;
  toast({ text: `« ${prev.title} » supprimée`, undo: () => { undone = true; mergeTasks([prev]); toast(null); } });
  setTimeout(async () => {
    if (undone) return;
    try { await api(`/tasks/${id}`, { method: 'DELETE' }); } catch (e) { mergeTasks([prev]); fail(e); }
  }, 5000);
}

export function nextStatus(t: Task) {
  const order: Task['status'][] = ['planned', 'in_progress', 'done'];
  const i = order.indexOf(t.status === 'todo' ? 'planned' : t.status);
  return order[(i + 1) % 3];
}

export async function scheduleTask(id: string, start: Date, undoable = false) {
  const t = get().tasks[id]; if (!t) return;
  const min = t.estimate_min || 60;
  const end = new Date(start.getTime() + min * 60000);
  const prev = { start_at: t.start_at, end_at: t.end_at, status: t.status };
  await updateTask(id, { start_at: start.toISOString(), end_at: end.toISOString() });
  if (undoable) toast({ text: `« ${t.title} » planifiée ${['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'][start.getDay()]}. ${start.getHours()}:${String(start.getMinutes()).padStart(2, '0')}`, undo: () => { updateTask(id, prev as any); toast(null); } });
}

// Projets
export async function saveProject(id: string | null, patch: any) {
  try {
    if (!id) { const p = await api<Project>('/projects', { method: 'POST', body: patch }); set(s => ({ projects: [...s.projects, p] })); }
    else { const p = await api<Project>(`/projects/${id}`, { method: 'PATCH', body: patch }); set(s => ({ projects: s.projects.map(x => (x.id === id ? p : x)) })); }
  } catch (e) { fail(e); }
}

// Créneaux indisponibles
export async function reloadBusy() { const rb = await api<{ rules: Rule[]; exceptions: Exc[] }>('/busy-rules'); set({ rules: rb.rules, excs: rb.exceptions }); }
export async function saveRule(id: string | null, body: any) {
  try { await api(id ? `/busy-rules/${id}` : '/busy-rules', { method: id ? 'PATCH' : 'POST', body }); await reloadBusy(); } catch (e) { fail(e); }
}
export async function deleteRule(id: string) { try { await api(`/busy-rules/${id}`, { method: 'DELETE' }); await reloadBusy(); } catch (e) { fail(e); } }
export async function busyException(ruleId: string, body: any) {
  try { await api(`/busy-rules/${ruleId}/exceptions`, { method: 'POST', body }); await reloadBusy(); } catch (e) { fail(e); }
}
export async function saveSettings(patch: { grid_start?: number; grid_end?: number; alert1_default?: number; alert2_default?: number; day_alert_default?: number }) {
  set({ ...(patch.grid_start !== undefined ? { gridStart: patch.grid_start } : {}), ...(patch.grid_end !== undefined ? { gridEnd: patch.grid_end } : {}),
    ...(patch.alert1_default !== undefined ? { alert1Default: patch.alert1_default } : {}), ...(patch.alert2_default !== undefined ? { alert2Default: patch.alert2_default } : {}),
    ...(patch.day_alert_default !== undefined ? { dayAlertDefault: patch.day_alert_default } : {}) });
  try { await api('/settings', { method: 'PATCH', body: patch }); } catch (e) { fail(e); }
}
export { fail };

// Clôturer une tâche avec le temps réellement passé (minutes).
export async function closeTask(id: string, actualMin: number) {
  const t = get().tasks[id]; if (!t) return;
  set(st => ({ closing: null, detail: st.detail === id ? null : st.detail }));
  await updateTask(id, { status: 'done', actual_min: actualMin } as any);
  const h = Math.floor(actualMin / 60), m = actualMin % 60;
  toast({ text: `« ${t.title} » clôturée · ${h ? h + ' h' : ''}${h && m ? ' ' : ''}${m ? m + (h ? '' : ' min') : ''}${!h && !m ? '0 min' : ''}`, undo: () => { updateTask(id, { status: t.status } as any); toast(null); } });
}
export function plannedMin(t: Task) {
  if (t.start_at && t.end_at) return Math.max(15, Math.round((new Date(t.end_at).getTime() - new Date(t.start_at).getTime()) / 60000));
  return t.estimate_min || 60;
}

// Tâches récurrentes : la série crée les occurrences côté serveur, on recharge ensuite la semaine.
export async function saveSeries(id: string | null, body: any) {
  try {
    await api(id ? `/series/${id}` : '/series', { method: id ? 'PATCH' : 'POST', body });
    const series = await api<Series[]>('/series'); set({ series });
    await loadWeek(get().week); const cur = startOfWeek(new Date()); if (cur.getTime() !== get().week.getTime()) await loadWeek(cur);
    return true;
  } catch (e) { fail(e); return false; }
}
export async function removeSeries(id: string) {
  try {
    await api(`/series/${id}`, { method: 'DELETE' });
    set(s => { const t = { ...s.tasks }; Object.values(t).forEach(x => { if (x.series_id === id && x.status !== 'done' && x.start_at && new Date(x.start_at) >= new Date()) delete t[x.id]; }); return { tasks: t, series: s.series.filter(x => x.id !== id) }; });
  } catch (e) { fail(e); }
}

// Événements (vacances, jours fériés…) : peuvent retirer le travail ces jours-là, d'où le rechargement des créneaux.
export async function saveEvent(id: string | null, body: any) {
  try {
    await api(id ? `/events/${id}` : '/events', { method: id ? 'PATCH' : 'POST', body });
    set({ events: await api<Ev[]>('/events') }); await reloadBusy(); return true;
  } catch (e) { fail(e); return false; }
}
export async function removeEvent(id: string) {
  try { await api(`/events/${id}`, { method: 'DELETE' }); set(s => ({ events: s.events.filter(x => x.id !== id) })); await reloadBusy(); } catch (e) { fail(e); }
}
export const eventsOn = (events: Ev[], day: string) => events.filter(e => e.start_date <= day && e.end_date >= day);
