// Événements sur un ou plusieurs jours (vacances, jours fériés…) : affichés et mis en évidence dans l'agenda.
// Option « pas de travail » : ajoute un « supprimé ce jour-là » aux créneaux indisponibles concernés, retiré avec l'événement.
import { Env, now, uid } from './api';
import { addDaysLocal } from './mcp';

const D = /^\d{4}-\d{2}-\d{2}$/;
const weekdayOf = (day: string) => { const [y, m, d] = day.split('-').map(Number); return String(((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1); };

export function cleanEvent(b: any) {
  const title = String(b.title || '').trim();
  if (!title || title.length > 120) throw new Error('Nom obligatoire.');
  if (!D.test(b.start_date || '') || !D.test(b.end_date || b.start_date)) throw new Error('Dates invalides.');
  const end = b.end_date || b.start_date;
  if (end < b.start_date) throw new Error('La fin doit suivre le début.');
  if (addDaysLocal(b.start_date, 366) < end) throw new Error('Un an maximum.');
  return { title, start_date: b.start_date, end_date: end, skip_work: b.skip_work === false || b.skip_work === 0 ? 0 : 1, notes: typeof b.notes === 'string' ? b.notes.slice(0, 2000) : '' };
}

async function applyWork(env: Env, ev: any) {
  await env.DB.prepare('DELETE FROM busy_exceptions WHERE source = ?').bind(ev.id).run();
  if (!ev.skip_work) return;
  const rules = (await env.DB.prepare('SELECT * FROM busy_rules').all()).results as any[];
  const st: any[] = [];
  for (let day = ev.start_date; day <= ev.end_date; day = addDaysLocal(day, 1))
    for (const r of rules) if (r.weekdays.split(',').includes(weekdayOf(day)))
      st.push(env.DB.prepare("INSERT INTO busy_exceptions (id, rule_id, date, kind, start_time, end_time, source) VALUES (?, ?, ?, 'skip', NULL, NULL, ?) ON CONFLICT(rule_id, date) DO NOTHING").bind(uid(), r.id, day, ev.id));
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
}

export async function createEvent(env: Env, b: any) {
  const e = { id: uid(), ...cleanEvent(b), created_at: now(), updated_at: now() };
  await env.DB.prepare('INSERT INTO events (id, title, notes, start_date, end_date, skip_work, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(e.id, e.title, e.notes, e.start_date, e.end_date, e.skip_work, e.created_at, e.updated_at).run();
  await applyWork(env, e);
  return e;
}
export async function updateEvent(env: Env, id: string, b: any) {
  const cur: any = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first();
  if (!cur) throw new Error('Événement introuvable.');
  const e = { ...cur, ...cleanEvent({ ...cur, ...b }), updated_at: now() };
  await env.DB.prepare('UPDATE events SET title = ?, notes = ?, start_date = ?, end_date = ?, skip_work = ?, updated_at = ? WHERE id = ?').bind(e.title, e.notes, e.start_date, e.end_date, e.skip_work, e.updated_at, id).run();
  await applyWork(env, e);
  return e;
}
export async function deleteEvent(env: Env, id: string) {
  await env.DB.batch([env.DB.prepare('DELETE FROM busy_exceptions WHERE source = ?').bind(id), env.DB.prepare('DELETE FROM events WHERE id = ?').bind(id)]);
}
export async function listEvents(env: Env, from?: string | null, to?: string | null) {
  if (from && to) return (await env.DB.prepare('SELECT * FROM events WHERE end_date >= ? AND start_date <= ? ORDER BY start_date').bind(from, to).all()).results as any[];
  return (await env.DB.prepare('SELECT * FROM events ORDER BY start_date').all()).results as any[];
}
