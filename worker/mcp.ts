// Efficace : serveur MCP (Streamable HTTP, sans état) + OAuth 2.1 (PKCE, enregistrement dynamique).
// Claude s'y connecte comme connecteur personnalisé : https://<app>/mcp
import { createSeries, updateSeries, deleteSeries } from './series';
import { createEvent, updateEvent, deleteEvent, listEvents } from './events';
import { Env, json, now, uid, getSetting, verifyPassword, carryOver, cleanTask, COLORS } from './api';

const TZ = 'Europe/Brussels';
const enc = new TextEncoder();
const ACCESS_TTL = 30 * 24 * 3600, REFRESH_TTL = 365 * 24 * 3600;

// ---------- utilitaires ----------
const b64url = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-expose-headers': 'www-authenticate, mcp-session-id' };
const jsonC = (d: unknown, status = 200, h: Record<string, string> = {}) => json(d, status, { ...cors, ...h });

// Heure de Bruxelles <-> UTC
function parts(d: Date) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' }).formatToParts(d);
  const g = (t: string) => p.find(x => x.type === t)!.value;
  return { y: +g('year'), mo: +g('month'), d: +g('day'), h: +g('hour') % 24, mi: +g('minute'), wd: g('weekday') };
}
const offsetMs = (d: Date) => { const p = parts(d); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) - Math.floor(d.getTime() / 60000) * 60000; };
export function localToUTC(s: string): Date {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?$/);
  if (!m) throw new Error(`Date invalide « ${s} » : utiliser AAAA-MM-JJ ou AAAA-MM-JJTHH:MM (heure de Bruxelles).`);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  return new Date(guess - offsetMs(new Date(guess)));
}
const pad = (n: number) => String(n).padStart(2, '0');
export function utcToLocal(iso: string | null) {
  if (!iso) return null;
  const p = parts(new Date(iso));
  return `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`;
}
export const todayLocal = () => { const p = parts(new Date()); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; };
export const addDaysLocal = (day: string, n: number) => { const [y, m, d] = day.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
const mondayOf = (day: string) => { const [y, m, d] = day.split('-').map(Number); const w = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; return addDaysLocal(day, -w); };

// ---------- OAuth ----------
function metadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['efficace'],
  };
}

function authorizePage(q: URLSearchParams, client: any, error = '') {
  const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource'].map(k => q.get(k) !== null ? `<input type="hidden" name="${k}" value="${esc(q.get(k)!)}">` : '').join('');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Autoriser l’accès · Efficace</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#111113;color:#EDEDEF;font-family:Inter,system-ui,sans-serif;padding:24px}
form{width:100%;max-width:360px;display:flex;flex-direction:column;gap:14px}h1{margin:0;font-size:22px}p{margin:0;color:#A1A1AA;font-size:14px;line-height:1.5}
label{display:flex;flex-direction:column;gap:6px;font-size:12px;font-weight:600;color:#A1A1AA}input[type=password]{height:44px;border-radius:10px;border:1px solid #3A3A40;background:#1A1A1D;color:#EDEDEF;padding:0 12px;font-size:16px}
button{height:44px;border:0;border-radius:10px;background:#4F46E5;color:#fff;font-size:15px;font-weight:600}.err{color:#F87171;font-size:13px}</style></head>
<body><form method="post" action="/oauth/authorize">
<svg width="48" height="48" viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="1" width="26" height="26" rx="8" fill="#4F46E5"/><path d="M8 10h12M8 14h8M8 18h10" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>
<h1>Autoriser ${esc(client?.name || 'cette application')}</h1>
<p>${esc(client?.name || 'Cette application')} pourra lire, créer, modifier et supprimer tes tâches, projets et créneaux dans Efficace.</p>
${hidden}<label>Mot de passe Efficace<input type="password" name="password" autocomplete="current-password" autofocus required></label>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}<button>Autoriser</button></form></body></html>`;
  return new Response(html, { status: error ? 401 : 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
}

async function issueTokens(env: Env, clientId: string) {
  const access = rand(), refresh = rand(), t = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO oauth_tokens (hash, kind, client_id, expires, created_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(access), 'access', clientId, t + ACCESS_TTL, now()),
    env.DB.prepare('INSERT INTO oauth_tokens (hash, kind, client_id, expires, created_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(refresh), 'refresh', clientId, t + REFRESH_TTL, now()),
    env.DB.prepare('DELETE FROM oauth_tokens WHERE expires < ?').bind(t),
  ]);
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope: 'efficace' };
}

export async function handleOAuth(req: Request, env: Env, url: URL): Promise<Response | null> {
  const origin = url.origin, p = url.pathname;
  if (req.method === 'OPTIONS' && (p.startsWith('/oauth/') || p.startsWith('/.well-known/') || p === '/mcp')) return new Response(null, { status: 204, headers: cors });
  if (p === '/.well-known/oauth-authorization-server' || p.startsWith('/.well-known/openid-configuration')) return jsonC(metadata(origin));
  if (p.startsWith('/.well-known/oauth-protected-resource')) return jsonC({ resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ['efficace'], bearer_methods_supported: ['header'] });

  if (p === '/oauth/register' && req.method === 'POST') {
    const b: any = await req.json().catch(() => ({}));
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u: any) => typeof u === 'string' && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/)/.test(u)) : [];
    if (!uris.length) return jsonC({ error: 'invalid_redirect_uri', error_description: 'redirect_uris requis (https).' }, 400);
    const id = 'c_' + rand(16);
    await env.DB.prepare('INSERT INTO oauth_clients (client_id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)').bind(id, String(b.client_name || 'Client MCP').slice(0, 80), JSON.stringify(uris), now()).run();
    return jsonC({ client_id: id, client_name: b.client_name || 'Client MCP', redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', client_id_issued_at: Math.floor(Date.now() / 1000) }, 201);
  }

  if (p === '/oauth/authorize') {
    const q = req.method === 'POST' ? new URLSearchParams(await req.text()) : url.searchParams;
    const client: any = await env.DB.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').bind(q.get('client_id') || '').first();
    const redirect = q.get('redirect_uri') || '';
    if (!client || !JSON.parse(client.redirect_uris).includes(redirect)) return new Response('Client ou adresse de retour inconnus.', { status: 400 });
    if (q.get('response_type') && q.get('response_type') !== 'code' && req.method === 'GET') return new Response('response_type non pris en charge.', { status: 400 });
    if (!q.get('code_challenge') || (q.get('code_challenge_method') || 'S256') !== 'S256') return new Response('PKCE S256 requis.', { status: 400 });
    if (req.method === 'GET') return authorizePage(q, client);
    // Vérifie le mot de passe (même limite d'essais que la connexion)
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    const att: any = await env.DB.prepare('SELECT count, first_at FROM login_attempts WHERE ip = ?').bind(ip).first();
    if (att && att.count >= 5 && Date.now() - att.first_at < 15 * 60_000) return authorizePage(q, client, 'Trop d’essais. Réessaie dans 15 minutes.');
    const stored = await getSetting(env, 'password_hash');
    if (!stored || !(await verifyPassword(q.get('password') || '', stored))) {
      if (!att || Date.now() - att.first_at >= 15 * 60_000) await env.DB.prepare('INSERT OR REPLACE INTO login_attempts (ip, count, first_at) VALUES (?, 1, ?)').bind(ip, Date.now()).run();
      else await env.DB.prepare('UPDATE login_attempts SET count = count + 1 WHERE ip = ?').bind(ip).run();
      return authorizePage(q, client, 'Mot de passe incorrect.');
    }
    await env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
    const code = rand();
    await env.DB.prepare('INSERT INTO oauth_codes (code, client_id, redirect_uri, challenge, expires) VALUES (?, ?, ?, ?, ?)').bind(code, client.client_id, redirect, q.get('code_challenge'), Math.floor(Date.now() / 1000) + 300).run();
    const to = new URL(redirect); to.searchParams.set('code', code); if (q.get('state')) to.searchParams.set('state', q.get('state')!);
    return Response.redirect(to.toString(), 302);
  }

  if (p === '/oauth/token' && req.method === 'POST') {
    const ct = req.headers.get('content-type') || '';
    const f: any = ct.includes('json') ? await req.json().catch(() => ({})) : Object.fromEntries(new URLSearchParams(await req.text()));
    const bad = (d: string) => jsonC({ error: 'invalid_grant', error_description: d }, 400);
    if (f.grant_type === 'authorization_code') {
      const c: any = await env.DB.prepare('SELECT * FROM oauth_codes WHERE code = ?').bind(f.code || '').first();
      await env.DB.prepare('DELETE FROM oauth_codes WHERE code = ?').bind(f.code || '').run();
      if (!c || c.expires < Date.now() / 1000) return bad('Code invalide ou expiré.');
      if (c.client_id !== f.client_id || c.redirect_uri !== f.redirect_uri) return bad('Client ou adresse de retour différents.');
      if ((await sha256(f.code_verifier || '')) !== c.challenge) return bad('PKCE invalide.');
      return jsonC(await issueTokens(env, c.client_id), 200, { 'cache-control': 'no-store' });
    }
    if (f.grant_type === 'refresh_token') {
      const h = await sha256(f.refresh_token || '');
      const r: any = await env.DB.prepare("SELECT * FROM oauth_tokens WHERE hash = ? AND kind = 'refresh'").bind(h).first();
      if (!r || r.expires < Date.now() / 1000 || (f.client_id && f.client_id !== r.client_id)) return bad('Jeton de renouvellement invalide.');
      await env.DB.prepare('DELETE FROM oauth_tokens WHERE hash = ?').bind(h).run();
      return jsonC(await issueTokens(env, r.client_id), 200, { 'cache-control': 'no-store' });
    }
    return jsonC({ error: 'unsupported_grant_type' }, 400);
  }
  return null;
}

async function bearerOk(req: Request, env: Env) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  const r: any = await env.DB.prepare("SELECT expires FROM oauth_tokens WHERE hash = ? AND kind = 'access'").bind(await sha256(m[1].trim())).first();
  return !!r && r.expires > Date.now() / 1000;
}

// ---------- outils ----------
type Tool = { name: string; description: string; inputSchema: any; run: (a: any, env: Env) => Promise<any>; readOnly?: boolean; destructive?: boolean };
const str = (description: string) => ({ type: 'string', description });
const int = (description: string) => ({ type: 'integer', description });
const WHEN = 'Heure de Bruxelles, format AAAA-MM-JJTHH:MM (ex. 2026-12-18T19:00).';

async function projects(env: Env) { return ((await env.DB.prepare('SELECT * FROM projects ORDER BY position, name').all()).results as any[]); }
async function resolveProject(env: Env, v: any): Promise<string | null | undefined> {
  if (v === undefined) return undefined;
  if (v === null || v === '' || /^g[ée]n[ée]ral$/i.test(String(v))) return null;
  const all = await projects(env);
  const p = all.find(x => x.id === v) || all.find(x => x.name.toLowerCase() === String(v).toLowerCase());
  if (!p) throw new Error(`Projet inconnu « ${v} ». Projets : ${all.filter(x => !x.archived_at).map(x => x.name).join(', ')}, Général.`);
  return p.id;
}
async function view(env: Env, t: any) {
  if (!t) return null;
  const all = await projects(env);
  return {
    id: t.id, title: t.title, project: all.find(x => x.id === t.project_id)?.name || 'Général', status: t.status,
    start: utcToLocal(t.start_at), end: utcToLocal(t.end_at), ...(t.day_date ? { all_day: t.day_date } : {}), estimate_min: t.estimate_min, actual_min: t.actual_min ?? null,
    due_date: t.due_date, priority: t.priority ? 'haute' : 'normale', unfinished_tag: !!t.carried_over, notes: t.notes || '', ...(t.location ? { address: t.location } : {}),
    alerts: { first: t.alert1_min ?? 'défaut', second: t.alert2_min ?? 'défaut' },
    ...(t.series_id ? { recurring_series_id: t.series_id } : {}),
    ...(t.deleted_at ? { deleted_at: utcToLocal(t.deleted_at) } : {}),
  };
}
async function views(env: Env, rows: any[]) { const out = []; for (const r of rows) out.push(await view(env, r)); return out; }
async function getTask(env: Env, id: string) {
  const t: any = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first();
  if (!t) throw new Error(`Tâche introuvable : ${id}`);
  return t;
}
async function patchTask(env: Env, id: string, patch: any) {
  const cur = await getTask(env, id);
  const t: any = cleanTask(patch, true);
  if ('start_at' in t || 'day_date' in t) {
    const placed = !!(t.start_at || t.day_date) || (!('start_at' in t) && cur.start_at) || (!('day_date' in t) && cur.day_date);
    if (placed && !('status' in t) && cur.status === 'todo') t.status = 'planned';
    if (!placed && !('status' in t)) t.status = 'todo';
    if (((t.day_date && !cur.day_date) || (t.start_at && cur.day_date)) && !('alert1_min' in t)) { t.alert1_min = null; t.alert2_min = null; }
  }
  if ('status' in t) t.done_at = t.status === 'done' ? (cur.done_at || now()) : null;
  if (t.status === 'done') { t.carried_over = 0; if (!('actual_min' in t) && cur.actual_min == null) { const s0 = t.start_at ?? cur.start_at, e0 = t.end_at ?? cur.end_at; t.actual_min = s0 && e0 ? Math.round((new Date(e0).getTime() - new Date(s0).getTime()) / 60000) : cur.estimate_min ?? null; } }
  if ('status' in t && t.status !== 'done') t.actual_min = null;
  t.updated_at = now();
  const ks = Object.keys(t);
  await env.DB.prepare(`UPDATE tasks SET ${ks.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...ks.map(k => t[k]), id).run();
  return view(env, await getTask(env, id));
}
async function tasksBetween(env: Env, fromDay: string, toDayExcl: string) {
  return (await env.DB.prepare('SELECT * FROM tasks WHERE deleted_at IS NULL AND ((start_at IS NOT NULL AND start_at < ? AND end_at > ?) OR (day_date IS NOT NULL AND day_date >= ? AND day_date < ?)) ORDER BY day_date IS NULL, start_at').bind(localToUTC(toDayExcl).toISOString(), localToUTC(fromDay).toISOString(), fromDay, toDayExcl).all()).results as any[];
}
export async function busyBetween(env: Env, fromDay: string, days: number) {
  const rules = (await env.DB.prepare('SELECT * FROM busy_rules').all()).results as any[];
  const exc = (await env.DB.prepare('SELECT * FROM busy_exceptions').all()).results as any[];
  const out: any[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDaysLocal(fromDay, i); const [y, m, d] = day.split('-').map(Number);
    const w = String(((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1);
    for (const r of rules) {
      if (!r.weekdays.split(',').includes(w)) continue;
      const e = exc.find(x => x.rule_id === r.id && x.date === day);
      if (e?.kind === 'skip') continue;
      out.push({ rule_id: r.id, label: r.label, date: day, start: e?.kind === 'override' ? e.start_time : r.start_time, end: e?.kind === 'override' ? e.end_time : r.end_time, modified_this_day: !!e });
    }
  }
  return out;
}
function durationOf(t: any) { return t.start_at && t.end_at ? Math.round((new Date(t.end_at).getTime() - new Date(t.start_at).getTime()) / 60000) : (t.estimate_min || 60); }

const ALERT_DOC = 'Alerte push : minutes avant le début (0 = au début, 1440 = la veille), -1 = aucune, null = réglage par défaut. Pour une tâche pour la journée (sans heure) : heure de l’alerte ce jour-là en minutes depuis minuit (600 = 10:00).';
const TOOLS: Tool[] = [
  { name: 'get_overview', readOnly: true, description: 'Vue d’ensemble d’une journée (aujourd’hui par défaut) : tâches planifiées heure par heure, créneaux indisponibles, nombre de tâches dans l’Inbox et tâches non terminées revenues.',
    inputSchema: { type: 'object', properties: { date: str('Jour AAAA-MM-JJ (par défaut aujourd’hui).') } },
    run: async (a, env) => {
      const day = a.date || todayLocal();
      const planned = await tasksBetween(env, day, addDaysLocal(day, 1));
      const inbox: any = await env.DB.prepare("SELECT count(*) n FROM tasks WHERE start_at IS NULL AND day_date IS NULL AND status != 'done' AND deleted_at IS NULL").first();
      const carried = (await env.DB.prepare("SELECT * FROM tasks WHERE carried_over = 1 AND status != 'done' AND deleted_at IS NULL").all()).results as any[];
      return { date: day, now_brussels: utcToLocal(new Date().toISOString()), events: (await listEvents(env, day, day)).map(e => e.title), planned: await views(env, planned), unavailable: await busyBetween(env, day, 1), inbox_count: inbox.n, unfinished_returned: await views(env, carried) };
    } },
  { name: 'list_tasks', readOnly: true, description: 'Liste des tâches. view = inbox (non planifiées), day (un jour), week (semaine du lundi au dimanche contenant date), unfinished (revenues avec l’étiquette Non terminée), done (clôturées entre from et to), trash (corbeille), search (titre ou notes contenant query).',
    inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['inbox', 'day', 'week', 'unfinished', 'done', 'trash', 'search'] }, date: str('Jour AAAA-MM-JJ pour day et week (par défaut aujourd’hui).'), from: str('Début AAAA-MM-JJ pour done.'), to: str('Fin AAAA-MM-JJ incluse pour done.'), project: str('Filtrer par nom de projet, ou Général.'), query: str('Texte à chercher pour search.') }, required: ['view'] },
    run: async (a, env) => {
      let rows: any[] = [];
      const day = a.date || todayLocal();
      if (a.view === 'inbox') rows = (await env.DB.prepare("SELECT * FROM tasks WHERE start_at IS NULL AND day_date IS NULL AND status != 'done' AND deleted_at IS NULL ORDER BY priority DESC, (due_date IS NULL), due_date, created_at DESC").all()).results as any[];
      else if (a.view === 'day') rows = await tasksBetween(env, day, addDaysLocal(day, 1));
      else if (a.view === 'week') { const mon = mondayOf(day); rows = await tasksBetween(env, mon, addDaysLocal(mon, 7)); }
      else if (a.view === 'unfinished') rows = (await env.DB.prepare("SELECT * FROM tasks WHERE carried_over = 1 AND status != 'done' AND deleted_at IS NULL ORDER BY carried_over_at DESC").all()).results as any[];
      else if (a.view === 'done') { const f = a.from || addDaysLocal(todayLocal(), -7), t = addDaysLocal(a.to || todayLocal(), 1); rows = (await env.DB.prepare("SELECT * FROM tasks WHERE status = 'done' AND deleted_at IS NULL AND done_at >= ? AND done_at < ? ORDER BY done_at DESC").bind(localToUTC(f).toISOString(), localToUTC(t).toISOString()).all()).results as any[]; }
      else if (a.view === 'trash') rows = (await env.DB.prepare('SELECT * FROM tasks WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 100').all()).results as any[];
      else if (a.view === 'search') rows = (await env.DB.prepare("SELECT * FROM tasks WHERE deleted_at IS NULL AND (title LIKE ? OR notes LIKE ?) ORDER BY updated_at DESC LIMIT 50").bind(`%${a.query || ''}%`, `%${a.query || ''}%`).all()).results as any[];
      if (a.project !== undefined) { const pid = await resolveProject(env, a.project); rows = rows.filter(r => (r.project_id || null) === pid); }
      return { count: rows.length, tasks: await views(env, rows) };
    } },
  { name: 'create_task', description: 'Crée une tâche. Sans start ni date, elle va dans l’Inbox. Avec start (et end ou duration_min), elle est planifiée à une heure précise. Avec date seule, c’est une tâche pour la journée, sans heure (affichée en haut du jour, alerte ce jour-là à 10:00 par défaut).',
    inputSchema: { type: 'object', properties: { title: str('Titre.'), address: str('Adresse du lieu (ouvrable dans Waze depuis l’app).'), project: str('Nom du projet (CAWO, EasyPermits, Perso…) ou Général.'), notes: str('Texte libre.'), estimate_min: int('Durée estimée en minutes (multiple de 15).'), due_date: str('Échéance AAAA-MM-JJ.'), priority: { type: 'string', enum: ['normale', 'haute'] }, start: str('Début. ' + WHEN), end: str('Fin. ' + WHEN), duration_min: int('Durée si end absent (par défaut estimate_min, sinon 60).'), date: str('Jour AAAA-MM-JJ pour une tâche pour la journée, sans heure.'), alert1_min: { type: ['integer', 'null'], description: ALERT_DOC }, alert2_min: { type: ['integer', 'null'], description: ALERT_DOC } }, required: ['title'] },
    run: async (a, env) => {
      const pid = await resolveProject(env, a.project);
      const f: any = { title: a.title, notes: a.notes || '', project_id: pid ?? null, estimate_min: a.estimate_min ?? null, due_date: a.due_date ?? null, priority: a.priority === 'haute' ? 1 : 0, location: a.address || null, alert1_min: a.alert1_min ?? null, alert2_min: a.alert2_min ?? null };
      if (a.date && !a.start) f.day_date = a.date;
      if (a.start) { const s0 = localToUTC(a.start); const e0 = a.end ? localToUTC(a.end) : new Date(s0.getTime() + (a.duration_min || a.estimate_min || 60) * 60000); f.start_at = s0.toISOString(); f.end_at = e0.toISOString(); }
      const t = cleanTask(f, false);
      const row: any = { id: uid(), notes: '', project_id: null, status: t.start_at || t.day_date ? 'planned' : 'todo', estimate_min: null, due_date: null, start_at: null, end_at: null, priority: 0, done_at: null, position: 0, carried_over: 0, carried_over_at: null, created_at: now(), updated_at: now(), ...t };
      const cols = Object.keys(row);
      await env.DB.prepare(`INSERT INTO tasks (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map(c => row[c])).run();
      return { created: await view(env, row) };
    } },
  { name: 'update_task', description: 'Modifie une tâche : titre, projet, notes, durée estimée, échéance, priorité, statut (todo, planned, in_progress, done), créneau (start/end), jour sans heure (date) ou retrait de l’étiquette Non terminée. Pour retirer du calendrier : unschedule=true.',
    inputSchema: { type: 'object', properties: { id: str('Identifiant de la tâche.'), title: str(''), address: str('Adresse du lieu ; chaîne vide pour l’effacer.'), project: str('Nom du projet ou Général.'), notes: str('Remplace les notes.'), append_notes: str('Ajoute ce texte à la fin des notes.'), estimate_min: int('Minutes.'), due_date: { type: ['string', 'null'], description: 'AAAA-MM-JJ, ou null pour effacer.' }, priority: { type: 'string', enum: ['normale', 'haute'] }, status: { type: 'string', enum: ['todo', 'planned', 'in_progress', 'done'] }, start: str('Nouveau début. ' + WHEN), end: str('Nouvelle fin. ' + WHEN), date: str('Mettre la tâche sur ce jour, sans heure (AAAA-MM-JJ).'), unschedule: { type: 'boolean' }, clear_unfinished_tag: { type: 'boolean' }, alert1_min: { type: ['integer', 'null'], description: ALERT_DOC }, alert2_min: { type: ['integer', 'null'], description: ALERT_DOC } }, required: ['id'] },
    run: async (a, env) => {
      const cur = await getTask(env, a.id); const p: any = {};
      for (const k of ['title', 'notes', 'estimate_min', 'due_date', 'status', 'alert1_min', 'alert2_min']) if (a[k] !== undefined) p[k] = a[k];
      if (a.address !== undefined) p.location = a.address || null;
      if (a.append_notes) p.notes = (cur.notes ? cur.notes + '\n' : '') + a.append_notes;
      if (a.project !== undefined) p.project_id = await resolveProject(env, a.project);
      if (a.priority) p.priority = a.priority === 'haute' ? 1 : 0;
      if (a.clear_unfinished_tag) p.carried_over = 0;
      if (a.unschedule) { p.start_at = null; p.end_at = null; p.day_date = null; }
      else if (a.date && !a.start) p.day_date = a.date;
      else if (a.start || a.end) {
        const dur = durationOf(cur) * 60000;
        const s0 = a.start ? localToUTC(a.start) : new Date(cur.start_at || Date.now());
        const e0 = a.end ? localToUTC(a.end) : new Date(s0.getTime() + dur);
        p.start_at = s0.toISOString(); p.end_at = e0.toISOString();
      }
      return { updated: await patchTask(env, a.id, p) };
    } },
  { name: 'complete_task', description: 'Clôture une tâche (statut Faite) avec le temps réellement passé, pour les analyses. Par défaut : la durée planifiée, sinon l’estimation.',
    inputSchema: { type: 'object', properties: { id: str('Identifiant.'), actual_min: int('Temps réellement passé en minutes.') }, required: ['id'] },
    run: async (a, env) => ({ completed: await patchTask(env, a.id, { status: 'done', ...(a.actual_min !== undefined ? { actual_min: a.actual_min } : {}) }) }) },
  { name: 'delete_task', destructive: true, description: 'Met une tâche à la corbeille (récupérable avec restore_task).',
    inputSchema: { type: 'object', properties: { id: str('Identifiant.') }, required: ['id'] },
    run: async (a, env) => { const t = await getTask(env, a.id); await env.DB.prepare('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(now(), now(), a.id).run(); return { trashed: t.title, restore_with: 'restore_task' }; } },
  { name: 'restore_task', description: 'Sort une tâche de la corbeille.',
    inputSchema: { type: 'object', properties: { id: str('Identifiant.') }, required: ['id'] },
    run: async (a, env) => { await getTask(env, a.id); await env.DB.prepare('UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?').bind(now(), a.id).run(); return { restored: await view(env, await getTask(env, a.id)) }; } },
  { name: 'find_free_slots', readOnly: true, description: 'Propose les prochains créneaux libres (hors créneaux indisponibles et tâches planifiées) pour une durée donnée, entre 7:00 et la fin de la grille, sur les 14 prochains jours.',
    inputSchema: { type: 'object', properties: { duration_min: int('Durée en minutes.'), count: int('Nombre de créneaux (par défaut 5).'), from_date: str('Chercher à partir de ce jour AAAA-MM-JJ.') }, required: ['duration_min'] },
    run: async (a, env) => {
      const start = a.from_date || todayLocal(); const endH = Number((await getSetting(env, 'grid_end')) || 24);
      const planned = await tasksBetween(env, start, addDaysLocal(start, 15));
      const busy = await busyBetween(env, start, 15);
      const occ = [...planned.map(t => [new Date(t.start_at).getTime(), new Date(t.end_at).getTime()]), ...busy.map(b => [localToUTC(`${b.date}T${b.start}`).getTime(), b.end === '24:00' ? localToUTC(addDaysLocal(b.date, 1)).getTime() : localToUTC(`${b.date}T${b.end}`).getTime()])];
      const res: string[] = []; const nowQ = Math.ceil(Date.now() / 900000) * 900000; const dur = a.duration_min * 60000;
      for (let i = 0; i < 14 && res.length < (a.count || 5); i++) {
        const day = addDaysLocal(start, i);
        let t = Math.max(localToUTC(`${day}T07:00`).getTime(), nowQ);
        const dayEnd = endH >= 24 ? localToUTC(addDaysLocal(day, 1)).getTime() : localToUTC(`${day}T${pad(endH)}:00`).getTime();
        while (t + dur <= dayEnd) { const c = occ.find(([s, e]) => s < t + dur && e > t); if (!c) { res.push(`${utcToLocal(new Date(t).toISOString())} → ${utcToLocal(new Date(t + dur).toISOString())!.slice(11)}`); break; } t = Math.ceil(c[1] / 900000) * 900000; }
      }
      return { duration_min: a.duration_min, slots: res };
    } },
  { name: 'list_projects', readOnly: true, description: 'Liste des projets (avec archivés).', inputSchema: { type: 'object', properties: {} },
    run: async (_a, env) => ({ projects: (await projects(env)).map(p => ({ id: p.id, name: p.name, color: p.color, archived: !!p.archived_at })) }) },
  { name: 'create_project', description: 'Crée un projet.', inputSchema: { type: 'object', properties: { name: str('Nom.'), color: { type: 'string', enum: COLORS } }, required: ['name'] },
    run: async (a, env) => {
      const name = String(a.name).trim(); if (!name) throw new Error('Nom obligatoire.');
      const pos: any = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM projects').first();
      const id = uid(); await env.DB.prepare('INSERT INTO projects (id, name, color, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, name, COLORS.includes(a.color) ? a.color : 'violet', pos.n, now(), now()).run();
      return { created: { id, name } };
    } },
  { name: 'update_project', description: 'Renomme, change la couleur, archive ou restaure un projet (par nom ou id).',
    inputSchema: { type: 'object', properties: { project: str('Nom ou id.'), name: str('Nouveau nom.'), color: { type: 'string', enum: COLORS }, archived: { type: 'boolean' } }, required: ['project'] },
    run: async (a, env) => {
      const id = await resolveProject(env, a.project); if (!id) throw new Error('Général n’est pas un projet modifiable.');
      const sets: string[] = [], vals: any[] = [];
      if (a.name) { sets.push('name = ?'); vals.push(String(a.name).trim()); }
      if (a.color) { sets.push('color = ?'); vals.push(a.color); }
      if (a.archived !== undefined) { sets.push('archived_at = ?'); vals.push(a.archived ? now() : null); }
      if (sets.length) await env.DB.prepare(`UPDATE projects SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, now(), id).run();
      return { updated: (await projects(env)).find(p => p.id === id) };
    } },
  { name: 'list_unavailable', readOnly: true, description: 'Créneaux indisponibles (travail…) qui bloquent l’agenda : règles habituelles et occurrences calculées sur une période.',
    inputSchema: { type: 'object', properties: { from: str('Jour AAAA-MM-JJ (par défaut aujourd’hui).'), days: int('Nombre de jours (par défaut 7).') } },
    run: async (a, env) => ({ rules: (await env.DB.prepare('SELECT id, label, weekdays, start_time, end_time, alert_min FROM busy_rules').all()).results, occurrences: await busyBetween(env, a.from || todayLocal(), a.days || 7), weekdays_legend: '1 = lundi … 7 = dimanche' }) },
  { name: 'set_unavailable_day', description: 'Modifie un créneau indisponible pour un seul jour : nouvelles heures (start/end HH:MM), suppression ce jour-là (skip, ex. congé), ou retour aux heures habituelles (reset).',
    inputSchema: { type: 'object', properties: { rule_id: str('Id de la règle (voir list_unavailable).'), date: str('Jour AAAA-MM-JJ.'), action: { type: 'string', enum: ['override', 'skip', 'reset'] }, start: str('HH:MM pour override.'), end: str('HH:MM pour override.') }, required: ['rule_id', 'date', 'action'] },
    run: async (a, env) => {
      if (a.action === 'reset') await env.DB.prepare('DELETE FROM busy_exceptions WHERE rule_id = ? AND date = ?').bind(a.rule_id, a.date).run();
      else {
        if (a.action === 'override' && !(a.start && a.end && a.end > a.start)) throw new Error('start et end (HH:MM) requis, fin après début.');
        await env.DB.prepare('INSERT INTO busy_exceptions (id, rule_id, date, kind, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(rule_id, date) DO UPDATE SET kind = excluded.kind, start_time = excluded.start_time, end_time = excluded.end_time').bind(uid(), a.rule_id, a.date, a.action, a.start || null, a.end || null).run();
      }
      return { day: (await busyBetween(env, a.date, 1)).filter(b => b.rule_id === a.rule_id) };
    } },
  { name: 'save_unavailable_rule', description: 'Crée ou modifie un créneau indisponible qui bloque l’agenda chaque semaine, comme le travail (ex. Travail du lundi au vendredi 9:00–17:00). Pour une activité récurrente (coiffeur, sport…), utiliser plutôt save_recurring_task. Sans rule_id : création.',
    inputSchema: { type: 'object', properties: { rule_id: str('Id pour modifier.'), label: str('Nom.'), weekdays: str('Jours 1 à 7 séparés par des virgules (1 = lundi).'), start: str('HH:MM'), end: str('HH:MM'), alert_min: { type: ['integer', 'null'], description: 'Alerte push : minutes avant le début, null ou -1 = aucune.' } } },
    run: async (a, env) => {
      if (a.rule_id) {
        const cur: any = await env.DB.prepare('SELECT * FROM busy_rules WHERE id = ?').bind(a.rule_id).first(); if (!cur) throw new Error('Règle introuvable.');
        await env.DB.prepare('UPDATE busy_rules SET label = ?, weekdays = ?, start_time = ?, end_time = ?, alert_min = ? WHERE id = ?').bind(a.label ?? cur.label, a.weekdays ?? cur.weekdays, a.start ?? cur.start_time, a.end ?? cur.end_time, a.alert_min !== undefined ? a.alert_min : cur.alert_min, a.rule_id).run();
        return { updated: a.rule_id };
      }
      if (!a.label || !a.weekdays || !a.start || !a.end) throw new Error('label, weekdays, start et end requis.');
      if (!/^[1-7](,[1-7])*$/.test(a.weekdays) || !(a.end > a.start)) throw new Error('Jours ou heures invalides.');
      const id = uid(); await env.DB.prepare('INSERT INTO busy_rules (id, label, weekdays, start_time, end_time, alert_min) VALUES (?, ?, ?, ?, ?, ?)').bind(id, a.label, a.weekdays, a.start, a.end, a.alert_min ?? null).run();
      return { created: id };
    } },
  { name: 'delete_unavailable_rule', destructive: true, description: 'Supprime une règle de créneau indisponible.', inputSchema: { type: 'object', properties: { rule_id: str('Id.') }, required: ['rule_id'] },
    run: async (a, env) => { await env.DB.batch([env.DB.prepare('DELETE FROM busy_rules WHERE id = ?').bind(a.rule_id), env.DB.prepare('DELETE FROM busy_exceptions WHERE rule_id = ?').bind(a.rule_id)]); return { deleted: a.rule_id }; } },
  { name: 'list_recurring_tasks', readOnly: true, description: 'Tâches récurrentes : chaque série (titre, projet, jours, heures, alertes). Leurs occurrences apparaissent comme des tâches normales dans le calendrier.', inputSchema: { type: 'object', properties: {} },
    run: async (_a, env) => { const all = await projects(env); return { recurring: ((await env.DB.prepare('SELECT * FROM task_series ORDER BY title').all()).results as any[]).map(s => ({ id: s.id, title: s.title, project: all.find(p => p.id === s.project_id)?.name || 'Général', frequency: s.freq, weekdays: s.weekdays || undefined, month_day: s.month_day ?? undefined, start: s.start_time || 'sans horaire', end: s.end_time || undefined, alert1_min: s.alert1_min, alert2_min: s.alert2_min })), weekdays_legend: '1 = lundi … 7 = dimanche' }; } },
  { name: 'save_recurring_task', description: 'Crée ou modifie une tâche récurrente, chaque semaine (weekdays) ou chaque mois (frequency monthly + month_day, -1 = dernier jour du mois). Ex. Coiffeur, Perso, le jeudi 17:00–18:00, alerte 30 min avant ; ou Facturer X le dernier jour du mois, sans horaire. Sans start/end : chaque occurrence est une tâche pour la journée, sans heure. C’est une vraie tâche avec un projet, créée automatiquement chaque semaine dans le calendrier ; chaque occurrence se clôture ou se supprime seule. Sans series_id : création. Une modification remplace les occurrences à venir non faites.',
    inputSchema: { type: 'object', properties: { series_id: str('Id pour modifier.'), title: str('Titre.'), address: str('Adresse recopiée dans chaque occurrence.'), project: str('Nom du projet ou Général.'), notes: str('Notes recopiées dans chaque occurrence.'), frequency: { type: 'string', enum: ['weekly', 'monthly'] }, weekdays: str('Hebdomadaire : jours 1 à 7 séparés par des virgules (1 = lundi).'), month_day: int('Mensuel : jour du mois 1 à 31, ou -1 pour le dernier jour.'), start: str('HH:MM (omettre pour sans horaire).'), end: str('HH:MM'), alert1_min: { type: ['integer', 'null'], description: ALERT_DOC }, alert2_min: { type: ['integer', 'null'], description: ALERT_DOC }, from_task_id: str('Création : tâche planifiée existante qui devient la première occurrence.') } },
    run: async (a, env) => {
      const b: any = {};
      for (const [k, v] of [['title', 'title'], ['notes', 'notes'], ['address', 'location'], ['frequency', 'freq'], ['weekdays', 'weekdays'], ['month_day', 'month_day'], ['start', 'start_time'], ['end', 'end_time'], ['alert1_min', 'alert1_min'], ['alert2_min', 'alert2_min']]) if (a[k] !== undefined) b[v] = a[k];
      if (a.project !== undefined) b.project_id = await resolveProject(env, a.project);
      if (a.series_id) return { updated: await updateSeries(env, a.series_id, b) };
      return { created: await createSeries(env, b, a.from_task_id) };
    } },
  { name: 'delete_recurring_task', destructive: true, description: 'Arrête une tâche récurrente : supprime la série et ses occurrences à venir non faites (les passées et les faites restent).', inputSchema: { type: 'object', properties: { series_id: str('Id.') }, required: ['series_id'] },
    run: async (a, env) => { await deleteSeries(env, a.series_id); return { deleted: a.series_id }; } },
  { name: 'list_events', readOnly: true, description: 'Événements sur un ou plusieurs jours (vacances, jours fériés…), mis en évidence dans l’agenda.', inputSchema: { type: 'object', properties: { from: str('AAAA-MM-JJ (optionnel).'), to: str('AAAA-MM-JJ (optionnel).') } },
    run: async (a, env) => ({ events: (await listEvents(env, a.from, a.to)).map(e => ({ id: e.id, title: e.title, from: e.start_date, to: e.end_date, no_work: !!e.skip_work })) }) },
  { name: 'save_event', description: 'Crée ou modifie un événement sur un ou plusieurs jours (ex. Vacances annuelles du 2026-12-28 au 2026-12-31, Noël le 2026-12-25). no_work (par défaut true) supprime les créneaux indisponibles (le travail) ces jours-là ; ils reviennent si l’événement est supprimé. Sans event_id : création.',
    inputSchema: { type: 'object', properties: { event_id: str('Id pour modifier.'), title: str('Nom.'), from: str('Premier jour AAAA-MM-JJ.'), to: str('Dernier jour AAAA-MM-JJ (par défaut = from).'), no_work: { type: 'boolean' }, notes: str('') } },
    run: async (a, env) => {
      const b: any = {}; if (a.title !== undefined) b.title = a.title; if (a.from) b.start_date = a.from; if (a.to) b.end_date = a.to; if (a.no_work !== undefined) b.skip_work = a.no_work; if (a.notes !== undefined) b.notes = a.notes;
      if (a.event_id) return { updated: await updateEvent(env, a.event_id, b) };
      if (b.start_date && !b.end_date) b.end_date = b.start_date;
      return { created: await createEvent(env, b) };
    } },
  { name: 'delete_event', destructive: true, description: 'Supprime un événement (le travail revient ces jours-là s’il avait été retiré par l’événement).', inputSchema: { type: 'object', properties: { event_id: str('Id.') }, required: ['event_id'] },
    run: async (a, env) => { await deleteEvent(env, a.event_id); return { deleted: a.event_id }; } },
  { name: 'get_stats', readOnly: true, description: 'Analyses sur une période : tâches clôturées, temps réellement passé, réel vs prévu, répartition par projet et par jour. period = week (semaine de date), month (mois de date) ou custom (from/to).',
    inputSchema: { type: 'object', properties: { period: { type: 'string', enum: ['week', 'month', 'custom'] }, date: str('Jour de référence AAAA-MM-JJ.'), from: str('AAAA-MM-JJ (custom).'), to: str('AAAA-MM-JJ inclus (custom).') } },
    run: async (a, env) => {
      const d = a.date || todayLocal(); let f: string, t: string;
      if (a.period === 'custom') { f = a.from; t = addDaysLocal(a.to, 1); }
      else if (a.period === 'month') { f = d.slice(0, 8) + '01'; const [y, m] = d.split('-').map(Number); t = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`; }
      else { f = mondayOf(d); t = addDaysLocal(f, 7); }
      const rows = (await env.DB.prepare("SELECT * FROM tasks WHERE status = 'done' AND deleted_at IS NULL AND done_at >= ? AND done_at < ?").bind(localToUTC(f).toISOString(), localToUTC(t).toISOString()).all()).results as any[];
      const all = await projects(env);
      const spent = (r: any) => r.actual_min ?? durationOf(r);
      const by: Record<string, { minutes: number; tasks: number }> = {}, perDay: Record<string, number> = {};
      let total = 0, plannedTot = 0;
      for (const r of rows) { const n = all.find(x => x.id === r.project_id)?.name || 'Général'; by[n] = by[n] || { minutes: 0, tasks: 0 }; by[n].minutes += spent(r); by[n].tasks++; total += spent(r); plannedTot += durationOf(r); const day = utcToLocal(r.done_at)!.slice(0, 10); perDay[day] = (perDay[day] || 0) + spent(r); }
      return { from: f, to_exclusive: t, tasks_completed: rows.length, minutes_spent: total, hours_spent: Math.round(total / 6) / 10, actual_vs_planned_pct: plannedTot ? Math.round((total / plannedTot) * 100) : null, by_project: by, minutes_per_day: perDay };
    } },
];

// ---------- JSON-RPC ----------
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
async function rpc(msg: any, env: Env): Promise<any | null> {
  const { id, method, params } = msg || {};
  const ok = (result: any) => ({ jsonrpc: '2.0', id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (id === undefined || id === null) return null; // notification
  switch (method) {
    case 'initialize': {
      const v = PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0];
      return ok({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'efficace', title: 'Efficace', version: '1.0.0' },
        instructions: 'Efficace est le planificateur de tâches de Dani. Les heures sont en heure de Bruxelles (AAAA-MM-JJTHH:MM). Les projets sont CAWO, EasyPermits, Perso et Général (sans projet). Pour planifier, chercher d’abord un créneau libre avec find_free_slots. Clôturer une tâche avec complete_task en demandant le temps réellement passé si l’utilisateur le donne. Les suppressions vont à la corbeille. Une activité qui revient chaque semaine (coiffeur, sport…) est une tâche récurrente (save_recurring_task) ; les créneaux indisponibles servent au travail. Les tâches planifiées peuvent avoir des alertes push (alert1_min, alert2_min).' });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive, openWorldHint: false } })) });
    case 'tools/call': {
      const tool = TOOLS.find(t => t.name === params?.name);
      if (!tool) return fail(-32602, `Outil inconnu : ${params?.name}`);
      try {
        await carryOver(env);
        const res = await tool.run(params.arguments || {}, env);
        return ok({ content: [{ type: 'text', text: JSON.stringify(res, null, 1) }], structuredContent: res, isError: false });
      } catch (e: any) { return ok({ content: [{ type: 'text', text: 'Erreur : ' + (e?.message || String(e)) }], isError: true }); }
    }
    case 'resources/list': return ok({ resources: [] });
    case 'prompts/list': return ok({ prompts: [] });
    default: return fail(-32601, `Méthode inconnue : ${method}`);
  }
}

export async function handleMcp(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (!(await bearerOk(req, env))) {
    return jsonC({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Authentification requise.' } }, 401, { 'www-authenticate': `Bearer realm="efficace", resource_metadata="${url.origin}/.well-known/oauth-protected-resource"` });
  }
  if (req.method === 'GET') return new Response('Flux SSE non pris en charge.', { status: 405, headers: { ...cors, allow: 'POST' } });
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: cors });
  let body: any;
  try { body = await req.json(); } catch { return jsonC({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide.' } }, 400); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(m => rpc(m, env)))).filter(Boolean);
    return out.length ? jsonC(out) : new Response(null, { status: 202, headers: cors });
  }
  const r = await rpc(body, env);
  return r ? jsonC(r) : new Response(null, { status: 202, headers: cors });
}
