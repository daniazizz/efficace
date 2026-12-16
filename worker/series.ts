// Tâches récurrentes : une série (titre, projet, jours, heures) crée de vraies tâches
// pour les 3 prochaines semaines. Chaque occurrence se modifie, se clôture ou se supprime seule.
import { Env, now, uid } from './api';
import { validAlert } from './push';
import { localToUTC, todayLocal, addDaysLocal, utcToLocal } from './mcp';

const HORIZON = 21;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function cleanSeries(b: any, partial: boolean) {
  const o: any = {};
  for (const k of ['title', 'notes', 'project_id', 'weekdays', 'start_time', 'end_time', 'alert1_min', 'alert2_min']) if (k in b) o[k] = b[k];
  if (!partial || 'title' in o) { if (typeof o.title !== 'string' || !o.title.trim() || o.title.length > 200) throw new Error('Titre obligatoire.'); o.title = o.title.trim(); }
  if ('notes' in o && typeof o.notes !== 'string') throw new Error('Notes invalides.');
  if (!partial || 'weekdays' in o) if (!/^[1-7](,[1-7])*$/.test(String(o.weekdays || ''))) throw new Error('Jours invalides.');
  if (!partial || 'start_time' in o || 'end_time' in o) {
    if (!HM.test(o.start_time ?? '') || !(HM.test(o.end_time ?? '') || o.end_time === '24:00') || o.end_time <= o.start_time) throw new Error('Heures invalides.');
  }
  for (const k of ['alert1_min', 'alert2_min']) if (k in o && !validAlert(o[k])) throw new Error('Alerte invalide.');
  return o;
}

const weekdayOf = (day: string) => { const [y, m, d] = day.split('-').map(Number); return String(((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1); };
export const slotOf = (s: any, day: string) => ({
  start_at: localToUTC(`${day}T${s.start_time}`).toISOString(),
  end_at: (s.end_time === '24:00' ? localToUTC(addDaysLocal(day, 1)) : localToUTC(`${day}T${s.end_time}`)).toISOString(),
});

// Crée les occurrences manquantes (jamais en double, jamais dans le passé).
export async function generateSeries(env: Env, onlyId?: string) {
  const list = (onlyId ? await env.DB.prepare('SELECT * FROM task_series WHERE id = ?').bind(onlyId).all() : await env.DB.prepare('SELECT * FROM task_series').all()).results as any[];
  const today = todayLocal(), t = now(), stmts: any[] = [];
  for (const s of list) {
    const days = s.weekdays.split(',');
    for (let i = 0; i < HORIZON; i++) {
      const day = addDaysLocal(today, i);
      if (!days.includes(weekdayOf(day))) continue;
      const slot = slotOf(s, day);
      if (slot.end_at <= t) continue;
      stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO tasks (id, title, notes, project_id, status, estimate_min, due_date, start_at, end_at, priority, done_at, position, carried_over, carried_over_at, created_at, updated_at, alert1_min, alert2_min, series_id, series_date)
        VALUES (?, ?, ?, ?, 'planned', NULL, NULL, ?, ?, 0, NULL, 0, 0, NULL, ?, ?, ?, ?, ?, ?)`)
        .bind(uid(), s.title, s.notes || '', s.project_id, slot.start_at, slot.end_at, t, t, s.alert1_min, s.alert2_min, s.id, day));
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
}

// Retire les occurrences à venir non faites (pour régénérer après une modification, ou à la suppression).
export async function dropFuture(env: Env, id: string) {
  await env.DB.prepare("DELETE FROM tasks WHERE series_id = ? AND status != 'done' AND start_at >= ?").bind(id, now()).run();
}

export async function createSeries(env: Env, body: any, fromTask?: string) {
  const s = cleanSeries(body, false);
  const row = { id: uid(), notes: '', project_id: null, alert1_min: null, alert2_min: null, ...s, created_at: now(), updated_at: now() };
  const cols = Object.keys(row);
  await env.DB.prepare(`INSERT INTO task_series (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map(c => (row as any)[c])).run();
  if (fromTask) { // la tâche d'origine devient la première occurrence
    const t: any = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(fromTask).first();
    if (t?.start_at) {
      const day = utcToLocal(t.start_at)!.slice(0, 10);
      await env.DB.prepare('UPDATE tasks SET series_id = ?, series_date = ?, title = ?, project_id = ?, updated_at = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM tasks WHERE series_id = ? AND series_date = ?)')
        .bind(row.id, day, row.title, row.project_id, now(), fromTask, row.id, day).run();
    }
  }
  await generateSeries(env, row.id);
  return row;
}

export async function updateSeries(env: Env, id: string, body: any) {
  const cur: any = await env.DB.prepare('SELECT * FROM task_series WHERE id = ?').bind(id).first();
  if (!cur) throw new Error('Tâche récurrente introuvable.');
  const s = { ...cur, ...cleanSeries({ ...cur, ...body }, false), updated_at: now() };
  await env.DB.prepare('UPDATE task_series SET title = ?, notes = ?, project_id = ?, weekdays = ?, start_time = ?, end_time = ?, alert1_min = ?, alert2_min = ?, updated_at = ? WHERE id = ?')
    .bind(s.title, s.notes || '', s.project_id, s.weekdays, s.start_time, s.end_time, s.alert1_min, s.alert2_min, s.updated_at, id).run();
  await dropFuture(env, id);
  await generateSeries(env, id);
  return s;
}

export async function deleteSeries(env: Env, id: string) {
  await dropFuture(env, id);
  await env.DB.prepare('DELETE FROM task_series WHERE id = ?').bind(id).run();
}
