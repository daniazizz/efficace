// Coquille de l'app : navigation, thème, raccourcis, PWA.
import { h, render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './styles.css';
import { Busy, addDays, startOfWeek, weekLabel, longDate } from './lib';
import { useStore, set, get, checkSession, goWeek, loadAll } from './store';
import { Icon, Logo, ToastView, ProjectFilters, useMedia } from './ui';
import { Login, Inbox, PlanDesktop, PlanMobile, Today, Settings } from './views';
import { TaskDetail, BusyEditor, CloseDialog, RuleDialog, AddHere, SeriesDialog, EventDialog } from './panels';
import { Stats } from './stats';
import { Month } from './month';
import { isoDay } from './lib';

type Route = 'inbox' | 'plan' | 'month' | 'today' | 'stats' | 'settings';
const TITLES: Record<Route, string> = { inbox: 'Inbox', plan: 'Planifier', month: 'Mois', today: 'Aujourd’hui', stats: 'Analyses', settings: 'Réglages' };

function readRoute(desktop: boolean): Route {
  const p = location.pathname.replace(/^\//, '') as Route;
  return (['inbox', 'plan', 'month', 'today', 'stats', 'settings'] as Route[]).includes(p) ? p : desktop ? 'plan' : 'today';
}

function applyTheme(t: string) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111113' : '#F7F7F5');
}

function App() {
  const s = useStore();
  const desktop = useMedia('(min-width: 900px)');
  const [route, setRoute] = useState<Route>(() => readRoute(matchMedia('(min-width: 900px)').matches));
  const [busyEdit, setBusyEdit] = useState<Busy | null>(null);
  const [theme, setThemeS] = useState(() => { try { return localStorage.getItem('theme') || 'dark'; } catch { return 'dark'; } });
  const setTheme = (t: string) => { setThemeS(t); try { localStorage.setItem('theme', t); } catch {} applyTheme(t); };

  useEffect(() => { checkSession(); }, []);
  useEffect(() => { applyTheme(theme); }, []);
  useEffect(() => { const f = () => setRoute(readRoute(desktop)); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, [desktop]);
  useEffect(() => { document.title = `${TITLES[route]} · Efficace`; }, [route]);
  // Recharge quand l'app revient au premier plan (téléphone).
  useEffect(() => { const f = () => { if (document.visibilityState === 'visible' && get().authed) loadAll(); }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, []);

  const go = (r: Route) => { if (r !== route) history.pushState(null, '', '/' + r); setRoute(r); };
  const openAdd = () => { go('inbox'); setTimeout(() => (window as any).__quick?.focus(), 50); };

  // Raccourcis clavier (ordinateur)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); if (route === 'plan' || route === 'inbox') (window as any).__quick?.focus(); else openAdd(); }
      else if (e.key === '1') go('inbox'); else if (e.key === '2') go('plan'); else if (e.key === '3') go('today'); else if (e.key === '4') go('stats'); else if (e.key === 'm' || e.key === 'M') go('month');
      else if (e.key === 'ArrowLeft' && route === 'plan') goWeek(addDays(get().week, -7));
      else if (e.key === 'ArrowRight' && route === 'plan') goWeek(addDays(get().week, 7));
      else if (e.key === 't' || e.key === 'T') goWeek(startOfWeek(new Date()));
      else if (e.key === 'Escape') set({ selected: null });
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [route]);

  if (s.authed === null) return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}><Logo size={48} /></div>;
  if (!s.authed) return <><Login /><ToastView /></>;

  const tabs: Route[] = desktop ? ['inbox', 'plan', 'month', 'today', 'stats'] : ['today', 'inbox', 'plan', 'month', 'stats'];
  const icons: Record<string, string> = { today: 'sun', inbox: 'inbox', plan: 'week', month: 'cal', stats: 'chart' };
  const openDay = (d: Date) => { set({ focusDay: isoDay(d) }); go('today'); };
  const offline = s.offline && <div class="banner" style={{ margin: '8px 16px', background: 'var(--danger-bg)', color: 'var(--danger)' }}>Hors ligne : les modifications ne sont pas possibles.</div>;
  const panels = <>
    {s.detail && <TaskDetail id={s.detail} />}
    {busyEdit && <BusyEditor b={busyEdit} onClose={() => setBusyEdit(null)} />}
    {s.closing && <CloseDialog id={s.closing} />}
    {s.addHere && <AddHere />}
    {s.ruleDialog && <RuleDialog key={JSON.stringify(s.ruleDialog)} />}
    {s.seriesDialog && <SeriesDialog key={JSON.stringify(s.seriesDialog)} />}
    {s.eventDialog && <EventDialog key={JSON.stringify(s.eventDialog)} />}
    <ToastView />
  </>;

  if (desktop) {
    return (
      <div class="app">
        <header class="topbar">
          <div class="brand"><Logo />Efficace</div>
          <nav class="seg" aria-label="Vues">
            {tabs.map(r => <button type="button" aria-current={route === r ? 'page' : undefined} onClick={() => go(r)}>{TITLES[r]}</button>)}
          </nav>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
            {route === 'plan' && <>
              <button type="button" class="btn btn-icon" aria-label="Semaine précédente" onClick={() => goWeek(addDays(s.week, -7))}><Icon name="left" /></button>
              <button type="button" class="btn btn-icon" aria-label="Semaine suivante" onClick={() => goWeek(addDays(s.week, 7))}><Icon name="right" /></button>
              <div style={{ fontSize: '16px', fontWeight: 600, padding: '0 8px' }}>{weekLabel(s.week)}</div>
              <button type="button" class="btn" onClick={() => goWeek(startOfWeek(new Date()))}>Aujourd’hui</button>
              <button type="button" class="btn" onClick={() => set({ eventDialog: {} })}><Icon name="plus" /> Événement</button>
            </>}
            <button type="button" class="btn btn-icon" aria-label="Réglages" aria-current={route === 'settings' ? 'page' : undefined} onClick={() => go('settings')}><Icon name="gear" /></button>
          </div>
        </header>
        {(route === 'plan' || route === 'month') && <div class="filterbar"><span class="muted" style={{ fontSize: '13px', marginRight: '4px' }}>Projet</span><ProjectFilters /></div>}
        {offline}
        <main style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          {route === 'plan' && <PlanDesktop onBusy={setBusyEdit} />}
          {route === 'inbox' && <Inbox desktop />}
          {route === 'month' && <Month desktop openDay={openDay} />}
          {route === 'today' && <Today desktop onBusy={setBusyEdit} />}
          {route === 'stats' && <Stats desktop />}
          {route === 'settings' && <div style={{ padding: '0 24px' }}><h1 style={{ maxWidth: '720px', margin: '24px auto 0', fontSize: '26px' }}>Réglages</h1><Settings theme={theme} setTheme={setTheme} /></div>}
        </main>
        {panels}
      </div>
    );
  }

  return (
    <div class="app app-m">
      <header class="m-header">
        <div>
          <div class="muted" style={{ fontSize: '13px', fontWeight: 500 }}>{longDate(new Date())}</div>
          <h1>{TITLES[route]}</h1>
        </div>
        <button type="button" class="btn btn-icon btn-ghost" aria-label="Réglages" onClick={() => go('settings')} style={{ width: '44px', height: '44px' }}><Icon name="gear" size={22} /></button>
      </header>
      {offline}
      <main class={route === 'today' || route === 'month' ? 'm-main m-fill' : 'm-main'} id="m-main">
        {route === 'today' && <Today desktop={false} onBusy={setBusyEdit} />}
        {route === 'inbox' && <Inbox desktop={false} />}
        {route === 'plan' && <PlanMobile onBusy={setBusyEdit} />}
        {route === 'month' && <Month desktop={false} openDay={openDay} />}
        {route === 'stats' && <Stats desktop={false} />}
        {route === 'settings' && <Settings theme={theme} setTheme={setTheme} />}
      </main>
      {(route === 'today' || route === 'plan' || route === 'month') && <button type="button" class="fab" aria-label="Ajouter une tâche" onClick={openAdd}><Icon name="plus" size={24} /></button>}
      <nav class="bottomnav" aria-label="Navigation">
        {tabs.map(r => (
          <button type="button" aria-current={route === r ? 'page' : undefined} onClick={() => go(r)}>
            <Icon name={icons[r]} size={24} />{TITLES[r]}
          </button>
        ))}
      </nav>
      {panels}
    </div>
  );
}

render(<App />, document.getElementById('app')!);
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
