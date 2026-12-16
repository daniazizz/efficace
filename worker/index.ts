// Point d'entrée : API sous /api, sinon les fichiers de l'app (embarqués au build).
import { handleApi, Env, carryOver } from './api';
import { handleOAuth, handleMcp } from './mcp';
import { runAlerts } from './push';
// @ts-ignore généré par scripts/build.mjs
import { ASSETS } from './assets.generated';

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/mcp') return handleMcp(req, env, url);
    if (url.pathname.startsWith('/oauth/') || url.pathname.startsWith('/.well-known/')) {
      const r = await handleOAuth(req, env, url);
      if (r) return r;
    }
    if (url.pathname.startsWith('/api/')) return handleApi(req, env);
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const a = ASSETS[path] || (!path.includes('.') ? ASSETS['/index.html'] : null);
    if (!a) return new Response('Introuvable', { status: 404 });
    const body = a.b64 ? Uint8Array.from(atob(a.body), c => c.charCodeAt(0)) : a.body;
    const cache = path === '/index.html' || path === '/sw.js' || path === '/manifest.webmanifest' ? 'no-cache' : 'public, max-age=86400';
    return new Response(body, { headers: { 'content-type': a.type, 'cache-control': cache, ...SECURITY } });
  },
  async scheduled(_ev: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(carryOver(env).then(() => runAlerts(env)).catch(e => console.log('cron', e?.message)));
  },
};
