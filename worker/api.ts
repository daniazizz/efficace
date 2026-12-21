// Efficace : API (Cloudflare Pages, mode _worker.js) sur D1.
import { vapid, sendAll, validAlert } from './push';
import { generateSeries, createSeries, updateSeries, deleteSeries } from './series';
import { todayLocal, utcToLocal } from './mcp';
import { createEvent, updateEvent, deleteEvent, listEvents } from './events';
export interface Env { DB: D1Database }
type D1Database = any;

const COOKIE = 'efficace_session';
const YEAR = 365 * 24 * 3600;
const enc = new TextEncoder();

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export const err = (code: string, message: string, status = 400) => json({ error: { code, message } }, status);
export const now = () => new Date().toISOString();
export const uid = () => crypto.randomUUID();

function b64(buf: ArrayBuffer | Uint8Array) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ''; for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64(s: string) {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  const bin = atob(s); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

export async function getSetting(env: Env, key: string): Promise<string | null> {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return r ? (r as any).value : null;
}
export async function setSetting(env: Env, key: string, value: string) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
}

export async function hashPassword(pw: string, saltB?: Uint8Array) {
  const salt = saltB || crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;
}
export async function verifyPassword(pw: string, stored: string) {
  const [, , salt] = stored.split('$');
  const h = await hashPassword(pw, unb64(salt));
  if (h.length !== stored.length) return false;
  let d = 0; for (let i = 0; i < h.length; i++) d |= h.charCodeAt(i) ^ stored.charCodeAt(i);
  return d === 0;
}

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function makeCookie(env: Env) {
  const secret = (await getSetting(env, 'session_secret'))!;
  const v = (await getSetting(env, 'session_version')) || '1';
  const payload = b64(enc.encode(JSON.stringify({ v, exp: Math.floor(Date.now() / 1000) + YEAR })));
  const sig = await hmac(secret, payload);
  return `${COOKIE}=${payload}.${sig}; Path=/; Max-Age=${YEAR}; HttpOnly; Secure; SameSite=Lax`;
}
export async function checkSession(req: Request, env: Env) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [payload, sig] = m[1].split('.');
  const secret = await getSetting(env, 'session_secret');
  if (!secret || !payload || !sig) return false;
  if ((await hmac(secret, payload)) !== sig) return false;
  try {
    const p = JSON.parse(new TextDecoder().decode(unb64(payload)));
    const v = (await getSetting(env, 'session_version')) || '1';
    return p.v === v && p.exp > Date.now() / 1000;
  } catch { return false; }
}

// Minuit à Bruxelles, en UTC ISO.
export function brusselsMidnightUTC(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t: string) => Number(parts.find(p => p.type === t)!.value);
  const localAsUTC = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  const offset = localAsUTC - Math.floor(d.getTime() / 60000) * 60000;
  return new Date(Date.UTC(g('year'), g('month') - 1, g('day')) - offset).toISOString();
}

export async function carryOver(env: Env) {
  const last = Number((await getSetting(env, 'last_carry')) || 0);
  if (Date.now() - last < 3600_000) return;
  await setSetting(env, 'last_carry', String(Date.now()));
  const cutoff = brusselsMidnightUTC();
  const t = now();
  await env.DB.prepare(`UPDATE tasks SET status='todo', start_at=NULL, end_at=NULL, carried_over=1, carried_over_at=?, updated_at=?
    WHERE start_at IS NOT NULL AND end_at < ? AND status != 'done' AND deleted_at IS NULL AND series_id IS NULL`).bind(t, t, cutoff).run();
  await env.DB.prepare(`UPDATE tasks SET status='todo', day_date=NULL, carried_over=1, carried_over_at=?, updated_at=?
    WHERE day_date IS NOT NULL AND day_date < ? AND status != 'done' AND deleted_at IS NULL AND series_id IS NULL`).bind(t, t, todayLocal()).run();
  await generateSeries(env); // occurrences des tâches récurrentes, 3 semaines à l'avance
}

const TASK_FIELDS = ['title', 'notes', 'project_id', 'status', 'estimate_min', 'due_date', 'start_at', 'end_at', 'priority', 'position', 'carried_over', 'actual_min', 'alert1_min', 'alert2_min', 'day_date', 'location'];
const STATUSES = ['todo', 'planned', 'in_progress', 'done'];
export const COLORS = ['orange', 'blue', 'green', 'violet', 'pink', 'teal'];

export function cleanTask(input: any, partial: boolean) {
  const out: any = {};
  for (const k of TASK_FIELDS) if (k in input) out[k] = input[k];
  if (!partial || 'title' in out) {
    if (typeof out.title !== 'string' || !out.title.trim() || out.title.length > 200) throw new Error('Titre obligatoire (1 à 200 caractères).');
    out.title = out.title.trim();
  }
  if ('notes' in out && (typeof out.notes !== 'string' || out.notes.length > 10000)) throw new Error('Notes trop longues.');
  if ('location' in out) { if (out.location !== null && (typeof out.location !== 'string' || out.location.length > 300)) throw new Error('Adresse trop longue.'); if (typeof out.location === 'string') out.location = out.location.trim() || null; }
  if ('status' in out && !STATUSES.includes(out.status)) throw new Error('Statut inconnu.');
  if ('actual_min' in out && out.actual_min !== null && !(Number.isInteger(out.actual_min) && out.actual_min >= 0 && out.actual_min <= 24 * 60)) throw new Error('Temps passé invalide.');
  for (const k of ['alert1_min', 'alert2_min']) if (k in out && !validAlert(out[k])) throw new Error('Alerte invalide.');
  if ('day_date' in out && out.day_date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(out.day_date)) throw new Error('Jour invalide.');
  // Une tâche est soit à une heure précise, soit pour la journée.
  if (out.day_date) { out.start_at = null; out.end_at = null; }
  else if (out.start_at) out.day_date = null;
  if ('start_at' in out || 'end_at' in out) {
    const s = out.start_at ?? null, e = out.end_at ?? null;
    if ((s === null) !== (e === null)) throw new Error('Début et fin vont ensemble.');
    if (s && !(new Date(e).getTime() > new Date(s).getTime())) throw new Error('La fin doit suivre le début.');
  }
  return out;
}

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname.replace(/^\/api/, '');
  const m = req.method;
  const body = async () => { try { return await req.json() as any; } catch { return {}; } };

  if (p === '/login' && m === 'POST') {
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    const att: any = await env.DB.prepare('SELECT count, first_at FROM login_attempts WHERE ip = ?').bind(ip).first();
    if (att && att.count >= 5 && Date.now() - att.first_at < 15 * 60_000) return err('too_many', 'Trop d’essais. Réessaie dans 15 minutes.', 429);
    const { password } = await body();
    const stored = await getSetting(env, 'password_hash');
    if (!stored) return err('not_configured', 'Mot de passe pas encore configuré.', 500);
    if (typeof password !== 'string' || !(await verifyPassword(password, stored))) {
      if (!att || Date.now() - att.first_at >= 15 * 60_000) await env.DB.prepare('INSERT OR REPLACE INTO login_attempts (ip, count, first_at) VALUES (?, 1, ?)').bind(ip, Date.now()).run();
      else await env.DB.prepare('UPDATE login_attempts SET count = count + 1 WHERE ip = ?').bind(ip).run();
      return err('bad_password', 'Mot de passe incorrect.', 401);
    }
    await env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
    return json({ ok: true }, 200, { 'set-cookie': await makeCookie(env) });
  }

  if (!(await checkSession(req, env))) return err('unauthorized', 'Connexion requise.', 401);

  // Prolonge la session (glissante).
  const extra: Record<string, string> = {};
  const refresh = async (r: Response) => { r.headers.append('set-cookie', await makeCookie(env)); return r; };

  await carryOver(env);

  if (p === '/session' && m === 'GET') return refresh(json({ ok: true }));
  if (p === '/logout' && m === 'POST') return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
  if (p === '/logout-all' && m === 'POST') {
    const v = Number((await getSetting(env, 'session_version')) || '1') + 1;
    await setSetting(env, 'session_version', String(v));
    return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
  }
  if (p === '/password' && m === 'POST') {
    const { current, next } = await body();
    const stored = (await getSetting(env, 'password_hash'))!;
    if (!(await verifyPassword(String(current || ''), stored))) return err('bad_password', 'Mot de passe actuel incorrect.', 401);
    if (typeof next !== 'string' || next.length < 12) return err('weak', 'Au moins 12 caractères.');
    await setSetting(env, 'password_hash', await hashPassword(next));
    return json({ ok: true });
  }

  // Réglages d’affichage
  if (p === '/settings' && m === 'GET') {
    return json({ grid_start: Number((await getSetting(env, 'grid_start')) || 5), grid_end: Number((await getSetting(env, 'grid_end')) || 24),
      alert1_default: Number((await getSetting(env, 'alert1_default')) ?? 15), alert2_default: Number((await getSetting(env, 'alert2_default')) ?? -1),
      day_alert_default: Number((await getSetting(env, 'day_alert_default')) ?? 600) });
  }
  if (p === '/settings' && m === 'PATCH') {
    const b = await body();
    for (const k of ['grid_start', 'grid_end']) if (k in b) {
      const n = Number(b[k]); if (!(n >= 0 && n <= 24)) return err('invalid', 'Heure invalide.');
      await setSetting(env, k, String(n));
    }
    if ('day_alert_default' in b) {
      const n = b.day_alert_default; if (!(Number.isInteger(n) && n >= -1 && n < 1440)) return err('invalid', 'Heure d’alerte invalide.');
      await setSetting(env, 'day_alert_default', String(n));
    }
    for (const k of ['alert1_default', 'alert2_default']) if (k in b) {
      if (!validAlert(b[k]) || b[k] === null) return err('invalid', 'Alerte invalide.');
      await setSetting(env, k, String(b[k]));
    }
    return json({ ok: true });
  }

  // Événements (vacances, jours fériés…)
  if (p === '/events' && m === 'GET') return json(await listEvents(env, url.searchParams.get('from'), url.searchParams.get('to')));
  if (p === '/events' && m === 'POST') { try { return json(await createEvent(env, await body()), 201); } catch (e: any) { return err('invalid', e.message); } }
  const em = p.match(/^\/events\/([\w-]+)$/);
  if (em && m === 'PATCH') { try { return json(await updateEvent(env, em[1], await body())); } catch (e: any) { return err('invalid', e.message); } }
  if (em && m === 'DELETE') { await deleteEvent(env, em[1]); return json({ ok: true }); }

  // Tâches récurrentes
  // Autocomplétion d'adresses : Photon (OpenStreetMap, gratuit, sans clé), orienté Belgique.
  if (p === '/geo' && m === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
    if (q.length < 3) return json([]);
    try {
      const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lang=fr&limit=6&lat=50.83&lon=4.40`, { headers: { 'user-agent': 'Efficace (planificateur personnel)' } });
      if (!r.ok) return json([]);
      const d: any = await r.json();
      const seen = new Set<string>();
      const out = (d.features || []).map((f: any) => {
        const a = f.properties || {};
        const street = [a.street || (a.type === 'street' ? a.name : ''), a.housenumber].filter(Boolean).join(' ');
        const place = [a.postcode, a.city || a.town || a.village || a.district].filter(Boolean).join(' ');
        const name = a.name && a.name !== a.street && a.type !== 'street' && a.type !== 'house' ? a.name : '';
        const label = [name, street, place, a.country && a.country !== 'Belgique' && a.country !== 'België' ? a.country : ''].filter(Boolean).join(', ');
        return label;
      }).filter((l: string) => l && !seen.has(l) && (seen.add(l), true));
      return json(out);
    } catch { return json([]); }
  }
  if (p === '/series' && m === 'GET') return json((await env.DB.prepare('SELECT * FROM task_series ORDER BY title').all()).results);
  if (p === '/series' && m === 'POST') {
    const b = await body();
    try { return json(await createSeries(env, b, b.from_task), 201); } catch (e: any) { return err('invalid', e.message); }
  }
  const sm = p.match(/^\/series\/([\w-]+)$/);
  if (sm && m === 'PATCH') { try { return json(await updateSeries(env, sm[1], await body())); } catch (e: any) { return err('invalid', e.message); } }
  if (sm && m === 'DELETE') { await deleteSeries(env, sm[1]); return json({ ok: true }); }

  // Notifications push
  if (p === '/push/key' && m === 'GET') return json({ key: (await vapid(env)).pub });
  if (p === '/push/subscribe' && m === 'POST') {
    const b = await body(); const ep = String(b.endpoint || '');
    let u: URL; try { u = new URL(ep); } catch { return err('invalid', 'Abonnement invalide.'); }
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if ((u.protocol !== 'https:' && !(local && u.protocol === 'http:')) || !b.keys?.p256dh || !b.keys?.auth) return err('invalid', 'Abonnement invalide.');
    await env.DB.prepare('INSERT INTO push_subs (endpoint, p256dh, auth, ua, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth')
      .bind(ep, b.keys.p256dh, b.keys.auth, String(req.headers.get('user-agent') || '').slice(0, 200), now()).run();
    await setSetting(env, 'app_origin', url.origin);
    return json({ ok: true });
  }
  if (p === '/push/unsubscribe' && m === 'POST') {
    const b = await body(); await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(String(b.endpoint || '')).run();
    return json({ ok: true });
  }
  if (p === '/push/test' && m === 'POST') {
    const n = await sendAll(env, { title: 'Efficace', body: 'Les notifications fonctionnent.', tag: 'test', url: '/today' });
    return json({ sent: n });
  }

  // Projets
  if (p === '/projects' && m === 'GET') {
    const all = url.searchParams.get('archived') === '1';
    const r = await env.DB.prepare(`SELECT * FROM projects ${all ? '' : 'WHERE archived_at IS NULL'} ORDER BY position, name`).all();
    return json(r.results);
  }
  if (p === '/projects' && m === 'POST') {
    const b = await body();
    const name = String(b.name || '').trim();
    if (!name || name.length > 60) return err('invalid', 'Nom obligatoire (1 à 60 caractères).');
    const color = COLORS.includes(b.color) ? b.color : 'violet';
    const pos: any = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM projects').first();
    const row = { id: uid(), name, color, position: pos.n, archived_at: null, created_at: now(), updated_at: now() };
    await env.DB.prepare('INSERT INTO projects (id, name, color, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(row.id, name, color, row.position, row.created_at, row.updated_at).run();
    return json(row, 201);
  }
  let mm = p.match(/^\/projects\/([\w-]+)$/);
  if (mm && m === 'PATCH') {
    const b = await body(); const sets: string[] = []; const vals: any[] = [];
    if ('name' in b) { const n = String(b.name).trim(); if (!n || n.length > 60) return err('invalid', 'Nom invalide.'); sets.push('name = ?'); vals.push(n); }
    if ('color' in b) { if (!COLORS.includes(b.color)) return err('invalid', 'Couleur inconnue.'); sets.push('color = ?'); vals.push(b.color); }
    if ('position' in b) { sets.push('position = ?'); vals.push(Number(b.position)); }
    if ('archived' in b) { sets.push('archived_at = ?'); vals.push(b.archived ? now() : null); }
    if (!sets.length) return json({ ok: true });
    sets.push('updated_at = ?'); vals.push(now(), mm[1]);
    await env.DB.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
    return json(await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(mm[1]).first());
  }

  // Tâches
  if (p === '/tasks' && m === 'GET') {
    const q = url.searchParams;
    let r;
    if (q.get('unplanned') === '1') r = await env.DB.prepare(`SELECT * FROM tasks WHERE start_at IS NULL AND day_date IS NULL AND status != 'done' AND deleted_at IS NULL ORDER BY priority DESC, (due_date IS NULL), due_date, position, created_at DESC`).all();
    else if (q.get('carried') === '1') r = await env.DB.prepare(`SELECT * FROM tasks WHERE carried_over = 1 AND status != 'done' AND deleted_at IS NULL ORDER BY carried_over_at DESC`).all();
    else if (q.get('from') && q.get('to')) {
      const fd = utcToLocal(q.get('from'))!.slice(0, 10), td = utcToLocal(q.get('to'))!.slice(0, 10);
      r = await env.DB.prepare('SELECT * FROM tasks WHERE deleted_at IS NULL AND ((start_at IS NOT NULL AND start_at < ? AND end_at > ?) OR (day_date IS NOT NULL AND day_date >= ? AND day_date < ?)) ORDER BY start_at').bind(q.get('to'), q.get('from'), fd, td).all();
    }
    else return err('invalid', 'Préciser unplanned, carried ou from/to.');
    return json(r.results);
  }
  if (p === '/tasks' && m === 'POST') {
    let t; try { t = cleanTask(await body(), false); } catch (e: any) { return err('invalid', e.message); }
    const row: any = { id: uid(), notes: '', project_id: null, status: 'todo', estimate_min: null, due_date: null, start_at: null, end_at: null, priority: 0, done_at: null, position: 0, carried_over: 0, carried_over_at: null, created_at: now(), updated_at: now(), ...t };
    if ((row.start_at || row.day_date) && row.status === 'todo') row.status = 'planned';
    const cols = Object.keys(row);
    await env.DB.prepare(`INSERT INTO tasks (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map(c => row[c])).run();
    return json(row, 201);
  }
  mm = p.match(/^\/tasks\/([\w-]+)$/);
  if (mm && m === 'PATCH') {
    const cur: any = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(mm[1]).first();
    if (!cur) return err('not_found', 'Tâche introuvable.', 404);
    let t: any; try { t = cleanTask(await body(), true); } catch (e: any) { return err('invalid', e.message); }
    if ('start_at' in t || 'day_date' in t) {
      const placed = !!(t.start_at || t.day_date) || (!('start_at' in t) && cur.start_at) || (!('day_date' in t) && cur.day_date);
      if (placed && !('status' in t) && cur.status === 'todo') t.status = 'planned';
      if (!placed && !('status' in t)) t.status = 'todo';
      // Passer d'une heure précise à la journée (ou l'inverse) : les alertes n'ont plus le même sens.
      if (((t.day_date && !cur.day_date) || (t.start_at && cur.day_date)) && !('alert1_min' in t)) { t.alert1_min = null; t.alert2_min = null; }
    }
    if ('status' in t) t.done_at = t.status === 'done' ? (cur.done_at || now()) : null;
    // Temps réellement passé : par défaut la durée planifiée, sinon l'estimation.
    if (t.status === 'done' && !('actual_min' in t) && cur.actual_min == null) {
      const s0 = t.start_at ?? cur.start_at, e0 = t.end_at ?? cur.end_at;
      t.actual_min = s0 && e0 ? Math.round((new Date(e0).getTime() - new Date(s0).getTime()) / 60000) : (cur.estimate_min ?? null);
    }
    if ('status' in t && t.status !== 'done') t.actual_min = null;
    if (t.status === 'done') t.carried_over = 0;
    t.updated_at = now();
    const ks = Object.keys(t);
    await env.DB.prepare(`UPDATE tasks SET ${ks.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...ks.map(k => t[k]), mm[1]).run();
    return json(await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(mm[1]).first());
  }
  if (mm && m === 'DELETE') {
    await env.DB.prepare('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(now(), now(), mm[1]).run(); // corbeille
    return json({ ok: true });
  }

  // Analyses : tâches clôturées sur une période (par date de clôture)
  if (p === '/stats' && m === 'GET') {
    const from = url.searchParams.get('from'), to = url.searchParams.get('to');
    if (!from || !to) return err('invalid', 'Préciser from et to.');
    const r = await env.DB.prepare(`SELECT id, title, project_id, estimate_min, actual_min, start_at, end_at, done_at FROM tasks WHERE status = 'done' AND done_at >= ? AND done_at < ? AND deleted_at IS NULL ORDER BY done_at DESC`).bind(from, to).all();
    return json(r.results);
  }

  // Créneaux indisponibles
  if (p === '/busy-rules' && m === 'GET') {
    const rules = await env.DB.prepare('SELECT * FROM busy_rules ORDER BY label').all();
    const ex = await env.DB.prepare('SELECT * FROM busy_exceptions').all();
    return json({ rules: rules.results, exceptions: ex.results });
  }
  const validRule = (b: any) => {
    const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!String(b.label || '').trim()) return 'Nom obligatoire.';
    if (!/^[1-7](,[1-7])*$/.test(String(b.weekdays || ''))) return 'Jours invalides.';
    if (!hm.test(b.start_time) || !(hm.test(b.end_time) || b.end_time === '24:00') || b.end_time <= b.start_time) return 'Heures invalides.';
    if (b.alert_min !== undefined && !validAlert(b.alert_min)) return 'Alerte invalide.';
    return null;
  };
  if (p === '/busy-rules' && m === 'POST') {
    const b = await body(); const e = validRule(b); if (e) return err('invalid', e);
    const id = uid();
    await env.DB.prepare('INSERT INTO busy_rules (id, label, weekdays, start_time, end_time, alert_min) VALUES (?, ?, ?, ?, ?, ?)').bind(id, b.label.trim(), b.weekdays, b.start_time, b.end_time, b.alert_min ?? null).run();
    return json({ id, ...b }, 201);
  }
  mm = p.match(/^\/busy-rules\/([\w-]+)$/);
  if (mm && m === 'PATCH') {
    const cur: any = await env.DB.prepare('SELECT * FROM busy_rules WHERE id = ?').bind(mm[1]).first();
    if (!cur) return err('not_found', 'Règle introuvable.', 404);
    const b = { ...cur, ...(await body()) }; const e = validRule(b); if (e) return err('invalid', e);
    await env.DB.prepare('UPDATE busy_rules SET label = ?, weekdays = ?, start_time = ?, end_time = ?, alert_min = ? WHERE id = ?').bind(b.label.trim(), b.weekdays, b.start_time, b.end_time, b.alert_min ?? null, mm[1]).run();
    return json(b);
  }
  if (mm && m === 'DELETE') {
    await env.DB.batch([env.DB.prepare('DELETE FROM busy_rules WHERE id = ?').bind(mm[1]), env.DB.prepare('DELETE FROM busy_exceptions WHERE rule_id = ?').bind(mm[1])]);
    return json({ ok: true });
  }
  mm = p.match(/^\/busy-rules\/([\w-]+)\/exceptions$/);
  if (mm && m === 'POST') {
    const b = await body();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) return err('invalid', 'Date invalide.');
    if (b.kind === 'reset') { await env.DB.prepare('DELETE FROM busy_exceptions WHERE rule_id = ? AND date = ?').bind(mm[1], b.date).run(); return json({ ok: true }); }
    if (!['skip', 'override'].includes(b.kind)) return err('invalid', 'Type inconnu.');
    if (b.kind === 'override' && !(b.start_time && b.end_time && b.end_time > b.start_time)) return err('invalid', 'Heures invalides.');
    await env.DB.prepare(`INSERT INTO busy_exceptions (id, rule_id, date, kind, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(rule_id, date) DO UPDATE SET kind = excluded.kind, start_time = excluded.start_time, end_time = excluded.end_time`)
      .bind(uid(), mm[1], b.date, b.kind, b.start_time || null, b.end_time || null).run();
    return json({ ok: true });
  }

  return err('not_found', 'Route inconnue.', 404);
}

export async function handleApi(req: Request, env: Env) {
  const url = new URL(req.url);
  try { return await route(req, env, url); }
  catch (e: any) { return err('server', 'Erreur serveur : ' + (e?.message || e), 500); }
}
