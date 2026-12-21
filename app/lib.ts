// Outils partagés : API, dates, couleurs, créneaux libres.
export type Task = {
  id: string; title: string; notes: string; project_id: string | null; status: 'todo' | 'planned' | 'in_progress' | 'done';
  estimate_min: number | null; due_date: string | null; start_at: string | null; end_at: string | null;
  priority: number; done_at: string | null; position: number; carried_over: number; carried_over_at: string | null; actual_min?: number | null; alert1_min?: number | null; alert2_min?: number | null; series_id?: string | null; series_date?: string | null; day_date?: string | null; location?: string | null;
  created_at: string; updated_at: string;
};
export type Project = { id: string; name: string; color: string; position: number; archived_at: string | null };
export type Rule = { id: string; label: string; weekdays: string; start_time: string; end_time: string; alert_min?: number | null };
export type Exc = { id: string; rule_id: string; date: string; kind: 'skip' | 'override'; start_time: string | null; end_time: string | null };
export type Series = { id: string; title: string; notes: string; location?: string | null; project_id: string | null; freq: 'weekly' | 'monthly'; month_day: number | null; weekdays: string; start_time: string; end_time: string; alert1_min: number | null; alert2_min: number | null };
export type Ev = { id: string; title: string; notes: string; start_date: string; end_date: string; skip_work: number };
export type Busy = { rule: Rule; date: string; start: Date; end: Date; exception: boolean };

export class ApiError extends Error { status: number; constructor(m: string, s: number) { super(m); this.status = s; } }
export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  const r = await fetch('/api' + path, {
    method: opts.method || 'GET', credentials: 'same-origin',
    headers: opts.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data?.error?.message || 'Erreur réseau', r.status);
  return data as T;
}

// Dates (heure locale de l'appareil)
export const DAY_SHORT = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
export const DAY_LONG = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const wd = (d: Date) => (d.getDay() + 6) % 7; // 0 = lundi
export const startOfWeek = (d: Date) => addDays(startOfDay(d), -wd(d));
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const hm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
export const hoursOf = (d: Date) => d.getHours() + d.getMinutes() / 60;
export function fmtDur(min: number | null) {
  if (!min) return '';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}
export function weekLabel(ws: Date) {
  const we = addDays(ws, 6);
  if (ws.getMonth() === we.getMonth()) return `${ws.getDate()} – ${we.getDate()} ${MONTHS[we.getMonth()]} ${we.getFullYear()}`;
  return `${ws.getDate()} ${MONTHS[ws.getMonth()]} – ${we.getDate()} ${MONTHS[we.getMonth()]} ${we.getFullYear()}`;
}
export const longDate = (d: Date) => { const s = `${DAY_LONG[wd(d)]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; return s[0].toUpperCase() + s.slice(1); };
export const shortSlot = (d: Date) => `${DAY_SHORT[wd(d)]}. ${hm(d)}`;
export function dueInfo(due: string | null) {
  if (!due) return null;
  const today = startOfDay(new Date());
  const [y, m, dd] = due.split('-').map(Number);
  const d = new Date(y, m - 1, dd);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff < 0) return { text: 'échéance dépassée', cls: 'late' };
  const label = diff === 0 ? "aujourd'hui" : diff === 1 ? 'demain' : `${DAY_SHORT[wd(d)].toLowerCase()}. ${d.getDate()}`;
  return { text: `échéance ${label}`, cls: diff <= 2 ? 'soon' : '' };
}
export const roundQ = (h: number) => Math.round(h * 4) / 4;
export const atHour = (day: Date, h: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(h), Math.round((h % 1) * 60));

// Couleurs de projet
export const COLORS = ['orange', 'blue', 'green', 'violet', 'pink', 'teal'];
export const COLOR_NAMES: Record<string, string> = { orange: 'Orange', blue: 'Bleu', green: 'Vert', violet: 'Violet', pink: 'Rose', teal: 'Turquoise' };
export const pc = (color: string) => ({ fg: `var(--p-${color}-fg)`, bg: `var(--p-${color}-bg)`, dot: `var(--p-${color}-dot)` });

// Créneaux indisponibles sur une plage de jours
export function busyFor(rules: Rule[], excs: Exc[], from: Date, days: number): Busy[] {
  const out: Busy[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i), date = isoDay(day), w = String(wd(day) + 1);
    for (const r of rules) {
      if (!r.weekdays.split(',').includes(w)) continue;
      const ex = excs.find(e => e.rule_id === r.id && e.date === date);
      if (ex?.kind === 'skip') continue;
      const s = ex?.kind === 'override' ? ex.start_time! : r.start_time;
      const e = ex?.kind === 'override' ? ex.end_time! : r.end_time;
      const [sh, sm] = s.split(':').map(Number), [eh, em] = e.split(':').map(Number);
      out.push({ rule: r, date, start: new Date(day.getFullYear(), day.getMonth(), day.getDate(), sh, sm), end: new Date(day.getFullYear(), day.getMonth(), day.getDate(), eh, em), exception: !!ex });
    }
  }
  return out;
}

// Prochains créneaux libres
export function freeSlots(minutes: number, busy: Busy[], planned: Task[], gridStart: number, gridEnd: number, count = 3): Date[] {
  const res: Date[] = [];
  const nowMs = Math.ceil(Date.now() / 900000) * 900000;
  const occupied = [...busy.map(b => [b.start.getTime(), b.end.getTime()]), ...planned.filter(p => p.start_at).map(p => [new Date(p.start_at!).getTime(), new Date(p.end_at!).getTime()])];
  const today = startOfDay(new Date());
  for (let i = 0; i < 14 && res.length < count; i++) {
    const day = addDays(today, i);
    const dayEnd = atHour(day, gridEnd >= 24 ? 23.99 : gridEnd).getTime() + (gridEnd >= 24 ? 60000 : 0);
    let t = Math.max(atHour(day, Math.max(gridStart, 7)).getTime(), nowMs);
    while (t + minutes * 60000 <= dayEnd) {
      const e = t + minutes * 60000;
      const clash = occupied.find(([s, en]) => s < e && en > t);
      if (!clash) { res.push(new Date(t)); break; } // un créneau par jour au plus
      t = Math.ceil(clash[1] / 900000) * 900000;
    }
  }
  return res;
}

// Colonnes pour les tâches qui se chevauchent
export function lanes<T extends { s: number; e: number }>(items: T[]): (T & { lane: number; lanes: number })[] {
  const sorted = [...items].sort((a, b) => a.s - b.s);
  const out: (T & { lane: number; lanes: number })[] = [];
  let group: (T & { lane: number; lanes: number })[] = [], groupEnd = -1;
  const flush = () => { const n = Math.max(1, ...group.map(g => g.lane + 1)); group.forEach(g => (g.lanes = n)); out.push(...group); group = []; };
  for (const it of sorted) {
    if (it.s >= groupEnd && group.length) flush();
    const used = group.filter(g => g.e > it.s).map(g => g.lane);
    let lane = 0; while (used.includes(lane)) lane++;
    group.push({ ...it, lane, lanes: 1 }); groupEnd = Math.max(groupEnd, it.e);
  }
  if (group.length) flush();
  return out;
}

// Alertes push : minutes avant le début ; -1 = aucune.
export const ALERTS = [-1, 0, 5, 10, 15, 30, 60, 120, 1440];
// Lien universel Waze : ouvre l'app si elle est installée, sinon le site.
export const wazeUrl = (address: string) => `https://waze.com/ul?q=${encodeURIComponent(address)}&navigate=yes`;
export const DAY_ALERTS = [-1, 420, 480, 540, 600, 660, 720, 840, 1020, 1200];
export const dayAlertLabel = (m: number) => m < 0 ? 'Aucune' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
export const alertLabel = (m: number) => m < 0 ? 'Aucune' : m === 0 ? 'Au début' : m === 1440 ? 'La veille (1 jour avant)' : m >= 60 ? `${m / 60} h avant` : `${m} min avant`;

// Repère une adresse belge dans un texte : « Rue X 12, 1170 Commune » (rue, numéro, code postal à 4 chiffres, commune).
export function findAddress(text: string): string | null {
  const re = /([A-ZÀ-Ýa-zà-ÿ][A-Za-zÀ-ÿ'’.\- ]{2,60}?\s\d{1,4}[A-Za-z]?(?:\s*(?:\/|bte|boîte|bus)\s*\w{1,4})?)\s*,?\s+(\d{4})\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ'’\- ]{1,40}?)(?=[\n,.;)]|$| {2})/m;
  for (const line of text.split('\n')) {
    const m = line.match(re);
    if (m) return `${m[1].trim()}, ${m[2]} ${m[3].trim()}`;
  }
  return null;
}
