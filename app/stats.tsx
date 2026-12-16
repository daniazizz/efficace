// Analyses : tâches clôturées et temps réellement passé, par semaine ou par mois, et par projet.
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { api, addDays, startOfWeek, startOfDay, weekLabel, fmtDur, pc, MONTHS, DAY_SHORT, wd } from './lib';
import { useStore, fail } from './store';
import { Icon, GENERAL } from './ui';

type Done = { id: string; title: string; project_id: string | null; estimate_min: number | null; actual_min: number | null; start_at: string | null; end_at: string | null; done_at: string };
const spent = (d: Done) => d.actual_min ?? (d.start_at && d.end_at ? Math.round((new Date(d.end_at).getTime() - new Date(d.start_at).getTime()) / 60000) : d.estimate_min ?? 0);
const planned = (d: Done) => (d.start_at && d.end_at ? Math.round((new Date(d.end_at).getTime() - new Date(d.start_at).getTime()) / 60000) : d.estimate_min ?? 0);
const hrs = (min: number) => (min ? fmtDur(Math.round(min)) : '0 h');
const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

function Bars({ items, unit = 'min' }: { items: { label: string; value: number; sub?: string; highlight?: boolean }[]; unit?: string }) {
  const max = Math.max(60, ...items.map(i => i.value));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: '6px', alignItems: 'end', height: '160px' }}>
      {items.map(i => (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', height: '100%', justifyContent: 'flex-end', minWidth: 0 }} title={`${i.label} : ${hrs(i.value)}${i.sub ? ' · ' + i.sub : ''}`}>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{i.value ? hrs(i.value) : ''}</span>
          <div style={{ width: '100%', maxWidth: '44px', height: `${Math.max(i.value ? 4 : 2, (i.value / max) * 110)}px`, borderRadius: '6px 6px 2px 2px', background: i.highlight ? 'var(--accent)' : i.value ? 'var(--accent-border)' : 'var(--grid-line)' }} />
          <span style={{ fontSize: '11px', fontWeight: i.highlight ? 700 : 500, color: i.highlight ? 'var(--text)' : 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{i.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Stats({ desktop }: { desktop: boolean }) {
  const s = useStore();
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(() => startOfWeek(new Date()));
  const [rows, setRows] = useState<Done[] | null>(null);

  const start = mode === 'week' ? startOfWeek(anchor) : monthStart(anchor);
  const end = mode === 'week' ? addDays(start, 7) : addMonths(start, 1);
  const trendStart = mode === 'week' ? addDays(start, -7 * 7) : addMonths(start, -5);
  const prevStart = mode === 'week' ? addDays(start, -7) : addMonths(start, -1);

  useEffect(() => {
    setRows(null);
    api<Done[]>(`/stats?from=${encodeURIComponent(trendStart.toISOString())}&to=${encodeURIComponent(end.toISOString())}`).then(setRows).catch(e => { fail(e); setRows([]); });
  }, [mode, start.getTime(), s.tasks]);

  const inRange = (a: Date, b: Date) => (rows || []).filter(r => { const d = new Date(r.done_at); return d >= a && d < b; });
  const cur = inRange(start, end), prev = inRange(prevStart, start);
  const total = cur.reduce((a, r) => a + spent(r), 0), prevTotal = prev.reduce((a, r) => a + spent(r), 0);
  const plannedTotal = cur.reduce((a, r) => a + planned(r), 0);
  const today = startOfDay(new Date());
  const daysElapsed = Math.max(1, Math.min(Math.round((end.getTime() - start.getTime()) / 86400000), Math.floor((today.getTime() - start.getTime()) / 86400000) + 1));
  const ratio = plannedTotal ? Math.round((total / plannedTotal) * 100) : null;
  const delta = (a: number, b: number) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)} % vs ${mode === 'week' ? 'semaine' : 'mois'} précédent${mode === 'week' ? 'e' : ''}` : '');

  // Répartition dans la période
  const dist = mode === 'week'
    ? Array.from({ length: 7 }, (_, i) => { const d = addDays(start, i); const list = inRange(d, addDays(d, 1)); return { label: DAY_SHORT[i], value: list.reduce((a, r) => a + spent(r), 0), sub: `${list.length} tâche${list.length > 1 ? 's' : ''}`, highlight: d.getTime() === today.getTime() }; })
    : (() => { const out = []; let w = startOfWeek(start); let n = 1; while (w < end) { const a = w < start ? start : w, b = addDays(w, 7) > end ? end : addDays(w, 7); const list = inRange(a, b); out.push({ label: `S${n}`, value: list.reduce((x, r) => x + spent(r), 0), sub: `${a.getDate()}–${addDays(b, -1).getDate()}`, highlight: today >= a && today < b }); w = addDays(w, 7); n++; } return out; })();

  // Tendance
  const trend = mode === 'week'
    ? Array.from({ length: 8 }, (_, i) => { const a = addDays(trendStart, i * 7); const list = inRange(a, addDays(a, 7)); return { label: `${a.getDate()}/${a.getMonth() + 1}`, value: list.reduce((x, r) => x + spent(r), 0), sub: `${list.length} tâches`, highlight: i === 7 }; })
    : Array.from({ length: 6 }, (_, i) => { const a = addMonths(trendStart, i); const list = inRange(a, addMonths(a, 1)); return { label: MONTHS[a.getMonth()].slice(0, 4) + '.', value: list.reduce((x, r) => x + spent(r), 0), sub: `${list.length} tâches`, highlight: i === 5 }; });

  // Par projet
  const byProject = new Map<string, { min: number; n: number }>();
  cur.forEach(r => { const k = r.project_id || ''; const v = byProject.get(k) || { min: 0, n: 0 }; v.min += spent(r); v.n++; byProject.set(k, v); });
  const projRows = [...byProject.entries()].map(([k, v]) => ({ p: s.projects.find(p => p.id === k) || GENERAL, ...v })).sort((a, b) => b.min - a.min);
  const maxProj = Math.max(1, ...projRows.map(r => r.min));

  const label = mode === 'week' ? weekLabel(start) : `${MONTHS[start.getMonth()][0].toUpperCase() + MONTHS[start.getMonth()].slice(1)} ${start.getFullYear()}`;
  const move = (n: number) => setAnchor(mode === 'week' ? addDays(start, 7 * n) : addMonths(start, n));
  const card = (title: string, value: string, sub?: string) => (
    <div class="card" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <span class="muted" style={{ fontSize: '12px' }}>{title}</span>
      <span style={{ fontSize: '22px', fontWeight: 700 }}>{value}</span>
      {sub && <span class="muted" style={{ fontSize: '12px' }}>{sub}</span>}
    </div>
  );
  const section = (title: string, children: any) => (
    <section class="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>{title}</h2>{children}
    </section>
  );

  return (
    <div style={{ maxWidth: desktop ? '920px' : undefined, margin: desktop ? '24px auto' : undefined, width: '100%', padding: desktop ? '0 24px' : 0, display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {desktop && <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 700 }}>Analyses</h1>}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
        <div class="seg">
          <button type="button" aria-current={mode === 'week' ? 'page' : undefined} onClick={() => { setMode('week'); setAnchor(startOfWeek(new Date())); }}>Semaine</button>
          <button type="button" aria-current={mode === 'month' ? 'page' : undefined} onClick={() => { setMode('month'); setAnchor(monthStart(new Date())); }}>Mois</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
          <button type="button" class="btn btn-icon" aria-label="Période précédente" onClick={() => move(-1)}><Icon name="left" /></button>
          <span style={{ fontSize: '14px', fontWeight: 600, minWidth: '150px', textAlign: 'center' }}>{label}</span>
          <button type="button" class="btn btn-icon" aria-label="Période suivante" onClick={() => move(1)}><Icon name="right" /></button>
        </div>
      </div>
      {rows === null ? <p class="muted">Chargement…</p> : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '8px' }}>
          {card('Tâches clôturées', String(cur.length), prev.length ? delta(cur.length, prev.length) : undefined)}
          {card('Temps réellement passé', hrs(total), prevTotal ? delta(total, prevTotal) : undefined)}
          {card('Moyenne par jour', hrs(Math.round(total / daysElapsed / 15) * 15), `sur ${daysElapsed} jour${daysElapsed > 1 ? 's' : ''}`)}
          {card('Réel vs prévu', ratio === null ? '–' : `${ratio} %`, ratio === null ? 'pas encore de données' : ratio > 110 ? 'plus long que prévu' : ratio < 90 ? 'plus rapide que prévu' : 'dans les temps')}
        </div>
        {section(mode === 'week' ? 'Temps passé par jour' : 'Temps passé par semaine', <Bars items={dist} />)}
        {section('Par projet', projRows.length ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {projRows.map(r => (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
                  <span class="dot" style={{ background: pc(r.p.color).dot }} />
                  <span style={{ flex: 1, fontWeight: 500 }}>{r.p.name}</span>
                  <span class="muted" style={{ fontSize: '12px' }}>{r.n} tâche{r.n > 1 ? 's' : ''}</span>
                  <strong style={{ minWidth: '56px', textAlign: 'right' }}>{hrs(r.min)}</strong>
                </div>
                <div style={{ height: '8px', borderRadius: '4px', background: 'var(--grid-line)', overflow: 'hidden' }}>
                  <div style={{ width: `${(r.min / maxProj) * 100}%`, height: '100%', background: pc(r.p.color).dot, borderRadius: '4px' }} />
                </div>
              </div>
            ))}
          </div>
        ) : <p class="muted" style={{ margin: 0, fontSize: '14px' }}>Aucune tâche clôturée sur cette période.</p>)}
        {section(mode === 'week' ? 'Tendance sur 8 semaines' : 'Tendance sur 6 mois', <Bars items={trend} />)}
        {section('Tâches clôturées', cur.length ? (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {cur.map(r => { const p = s.projects.find(x => x.id === r.project_id) || GENERAL; const d = new Date(r.done_at); return (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', borderTop: '1px solid var(--grid-line)', fontSize: '14px' }}>
                <span class="dot" style={{ background: pc(p.color).dot }} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span>
                <span class="muted" style={{ fontSize: '12px', whiteSpace: 'nowrap' }}>{DAY_SHORT[wd(d)]}. {d.getDate()}</span>
                <strong style={{ minWidth: '56px', textAlign: 'right', fontSize: '13px' }}>{hrs(spent(r))}</strong>
              </div>
            ); })}
          </div>
        ) : <p class="muted" style={{ margin: 0, fontSize: '14px' }}>Clôture une tâche avec le bouton « Clôturer » pour la voir ici.</p>)}
      </>}
    </div>
  );
}
