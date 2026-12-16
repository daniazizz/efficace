// Notifications push (Web Push, gratuit) : clés VAPID générées et gardées dans D1,
// chiffrement aes128gcm (RFC 8291) avec WebCrypto, envoi par la tâche planifiée chaque minute.
import { Env, getSetting, setSetting, now } from './api';
import { busyBetween, todayLocal, addDaysLocal, localToUTC, utcToLocal } from './mcp';

const enc = new TextEncoder();
const b64u = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s: string) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

// Alertes : minutes avant le début. NULL = réglage par défaut, -1 = aucune.
export const ALERT_CHOICES = [-1, 0, 5, 10, 15, 30, 60, 120, 1440];
export const validAlert = (v: any) => v === null || (Number.isInteger(v) && v >= -1 && v <= 10080);

export async function vapid(env: Env) {
  let pub = await getSetting(env, 'vapid_public'), priv = await getSetting(env, 'vapid_private');
  if (!pub || !priv) {
    const kp: any = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    pub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey) as ArrayBuffer));
    priv = JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey));
    await setSetting(env, 'vapid_public', pub); await setSetting(env, 'vapid_private', priv);
  }
  return { pub, priv: JSON.parse(priv) };
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}

export async function encryptPayload(p256dh: string, auth: string, payload: string) {
  const ua = unb64u(p256dh), secret = unb64u(auth);
  const eph: any = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as any, eph.privateKey, 256));
  const ikm = await hkdf(secret, shared, cat(enc.encode('WebPush: info\0'), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(payload), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), as, ct); // rs = 4096, idlen = 65
}

async function vapidHeader(env: Env, endpoint: string, sub: string) {
  const { pub, priv } = await vapid(env);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub })));
  const key = await crypto.subtle.importKey('jwk', priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`)));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${pub}`;
}

// Envoie à tous les appareils inscrits ; retire ceux que le service push ne connaît plus.
export async function sendAll(env: Env, msg: { title: string; body: string; tag?: string; url?: string }) {
  const subs = (await env.DB.prepare('SELECT * FROM push_subs').all()).results as any[];
  const sub = (await getSetting(env, 'app_origin')) || 'mailto:efficace@example.com';
  let sent = 0;
  for (const s of subs) {
    try {
      const body = await encryptPayload(s.p256dh, s.auth, JSON.stringify(msg));
      const r = await fetch(s.endpoint, { method: 'POST', body, headers: {
        authorization: await vapidHeader(env, s.endpoint, sub), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '3600', urgency: 'high' } });
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(s.endpoint).run();
      else if (r.ok) sent++;
      else console.log('push', r.status, await r.text().catch(() => ''));
    } catch (e: any) { console.log('push error', e?.message); }
  }
  return sent;
}

const label = (min: number) => min === 0 ? 'Maintenant' : min < 60 ? `Dans ${min} min` : min % 1440 === 0 ? (min === 1440 ? 'Demain à cette heure' : `Dans ${min / 1440} jours`) : min % 60 === 0 ? `Dans ${min / 60} h` : `Dans ${Math.floor(min / 60)} h ${min % 60}`;
const hhmm = (iso: string) => utcToLocal(iso)!.slice(11);

// Chaque minute : envoie les alertes dont l'heure est passée depuis moins de 10 minutes, une seule fois.
export async function runAlerts(env: Env) {
  const subs: any = await env.DB.prepare('SELECT count(*) n FROM push_subs').first();
  if (!subs?.n) return 0;
  const d1 = Number((await getSetting(env, 'alert1_default')) ?? 15), d2 = Number((await getSetting(env, 'alert2_default')) ?? -1);
  const t = Date.now(), win = 10 * 60000, horizon = 8 * 24 * 3600000;
  const due: { key: string; slot: number; start: string; msg: any }[] = [];
  const consider = (key: string, start: number, mins: number[], msg: (m: number) => any) => {
    mins.forEach((m, slot) => { if (m < 0) return; const at = start - m * 60000; if (at <= t && at > t - win) due.push({ key, slot, start: new Date(start).toISOString(), msg: msg(m) }); });
  };
  const tasks = (await env.DB.prepare("SELECT t.*, p.name AS pname FROM tasks t LEFT JOIN projects p ON p.id = t.project_id WHERE t.start_at IS NOT NULL AND t.status != 'done' AND t.deleted_at IS NULL AND t.start_at > ? AND t.start_at < ?")
    .bind(new Date(t - win).toISOString(), new Date(t + horizon).toISOString()).all()).results as any[];
  for (const x of tasks) {
    const a1 = x.alert1_min ?? d1, a2 = x.alert2_min ?? d2;
    consider('task:' + x.id, new Date(x.start_at).getTime(), a2 === a1 ? [a1] : [a1, a2], m => ({ title: x.title, body: `${label(m)} · ${hhmm(x.start_at)} – ${hhmm(x.end_at)}${x.pname ? ' · ' + x.pname : ''}`, tag: 'task-' + x.id + '-' + m, url: '/today' }));
  }
  // Tâches pour la journée : alerte ce jour-là à une heure fixe (minutes depuis minuit ; par défaut 10:00).
  const dd = Number((await getSetting(env, 'day_alert_default')) ?? 600);
  const today = todayLocal(), dayTasks = (await env.DB.prepare("SELECT t.*, p.name AS pname FROM tasks t LEFT JOIN projects p ON p.id = t.project_id WHERE t.day_date IN (?, ?) AND t.status != 'done' AND t.deleted_at IS NULL")
    .bind(addDaysLocal(today, -1), today).all()).results as any[];
  for (const x of dayTasks) {
    const at = x.alert1_min ?? dd; if (at < 0) continue;
    const fire = localToUTC(`${x.day_date}T${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`).getTime();
    // start = l'heure de l'alerte, minute 0 → envoi quand l'heure est atteinte
    consider('day:' + x.id + ':' + x.day_date, fire, [0], () => ({ title: x.title, body: `Aujourd’hui${x.pname ? ' · ' + x.pname : ''}`, tag: 'day-' + x.id, url: '/today' }));
  }
  const rules = (await env.DB.prepare('SELECT * FROM busy_rules WHERE alert_min IS NOT NULL AND alert_min >= 0').all()).results as any[];
  if (rules.length) {
    const occ = await busyBetween(env, addDaysLocal(todayLocal(), -1), 3);
    for (const o of occ) {
      const r = rules.find(x => x.id === o.rule_id); if (!r) continue;
      const st = localToUTC(`${o.date}T${o.start}`).getTime();
      consider(`rule:${r.id}:${o.date}`, st, [r.alert_min], m => ({ title: r.label, body: `${label(m)} · ${o.start} – ${o.end}`, tag: `rule-${r.id}-${o.date}`, url: '/today' }));
    }
  }
  let n = 0;
  for (const d of due) {
    const ins = await env.DB.prepare('INSERT OR IGNORE INTO push_sent (item, slot, start_at, sent_at) VALUES (?, ?, ?, ?)').bind(d.key, d.slot, d.start, now()).run();
    if (ins.meta?.changes === 0) continue; // déjà envoyée
    n += await sendAll(env, d.msg);
  }
  if (new Date().getUTCMinutes() === 0) await env.DB.prepare('DELETE FROM push_sent WHERE sent_at < ?').bind(new Date(t - 3 * 24 * 3600000).toISOString()).run();
  return n;
}
