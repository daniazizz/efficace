// Vue Mois, façon Google Calendar : 6 semaines, événements, tâches sans heure, tâches à heure précise.
import { h } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Task, Ev, DAY_SHORT, MONTHS, addDays, startOfWeek, isoDay, sameDay, pc } from './lib';
import { useStore, set, get, loadRange, eventsOn } from './store';
import { Icon, projectOf, matchFilter, useNow } from './ui';

const p2 = (n: number) => String(n).padStart(2, '0');
const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const hhmm = (d: Date) => `${d.getHours()}:${p2(d.getMinutes())}`;

export function Month({ desktop, openDay }: { desktop: boolean; openDay: (d: Date) => void }) {
  const s = useStore();
  const now = useNow(60000);
  const m = s.month; // 1er du mois affiché
  const start = startOfWeek(m);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  useEffect(() => { loadRange(start, addDays(start, 42)); }, [m.getTime()]);
  const go = (n: number) => set({ month: new Date(m.getFullYear(), m.getMonth() + n, 1) });

  // Glisser à gauche / à droite pour changer de mois (téléphone).
  const tx = useRef<{ x: number; y: number } | null>(null);
  const onStart = (e: TouchEvent) => { tx.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const onEnd = (e: TouchEvent) => {
    const t0 = tx.current; tx.current = null; if (!t0) return;
    const dx = e.changedTouches[0].clientX - t0.x, dy = e.changedTouches[0].clientY - t0.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  };

  const filter = s.filter === 'carried' ? 'all' : s.filter;
  const tasks = Object.values(s.tasks).filter(t => (t.start_at || t.day_date) && matchFilter(filter, t));
  const max = desktop ? 4 : 3;

  const items = (d: Date) => {
    const di = isoDay(d);
    const evs = eventsOn(s.events, di);
    const allDay = tasks.filter(t => t.day_date === di).sort((a, b) => a.title.localeCompare(b.title));
    const timed = tasks.filter(t => t.start_at && sameDay(new Date(t.start_at), d)).sort((a, b) => a.start_at!.localeCompare(b.start_at!));
    return { evs, list: [...allDay, ...timed] as Task[] };
  };

  return (
    <div class={'month' + (desktop ? '' : ' month-m')} onTouchStart={onStart as any} onTouchEnd={onEnd as any}>
      <div class="month-bar">
        <button type="button" class="btn btn-icon" aria-label="Mois précédent" onClick={() => go(-1)}><Icon name="left" /></button>
        <button type="button" class="btn btn-icon" aria-label="Mois suivant" onClick={() => go(1)}><Icon name="right" /></button>
        <h2 class="month-title">{MONTHS[m.getMonth()].replace(/^./, c => c.toUpperCase())} {m.getFullYear()}</h2>
        <button type="button" class="btn" onClick={() => set({ month: new Date(now.getFullYear(), now.getMonth(), 1) })}>Aujourd’hui</button>
        {desktop && <button type="button" class="btn" onClick={() => set({ eventDialog: {} })}><Icon name="plus" /> Événement</button>}
      </div>
      <div class="month-head">{DAY_SHORT.map(n => <div>{n}</div>)}</div>
      <div class="month-grid">
        {days.map(d => {
          const { evs, list } = items(d);
          const out = d.getMonth() !== m.getMonth(), today = sameDay(d, now);
          const total = evs.length + list.length, cap = total > max ? max - 1 : max; // garder une ligne pour « + N »
          const shownEv = evs.slice(0, cap), room = Math.max(0, cap - shownEv.length);
          const shown = list.slice(0, room), more = evs.length - shownEv.length + list.length - shown.length;
          return (
            <div class={'mcell' + (out ? ' out' : '') + (today ? ' today' : '') + (evs.length ? ' has-ev' : '')}
              onClick={(e) => { if (e.target === e.currentTarget) set({ addHere: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9).toISOString() }); }}>
              <button type="button" class="mnum" onClick={() => openDay(d)} aria-label={`Ouvrir le ${d.getDate()} ${MONTHS[d.getMonth()]}`}>
                {d.getDate() === 1 ? `1 ${SHORT[d.getMonth()]}` : d.getDate()}
              </button>
              {shownEv.map((e: Ev) => <button type="button" class="mchip mev" onClick={() => set({ eventDialog: { ev: e } })}>{e.title}</button>)}
              {shown.map(t => {
                const c = pc(projectOf(s.projects, t.project_id).color);
                const done = t.status === 'done' ? ' done' : '';
                return t.day_date
                  ? <button type="button" class={'mchip mday' + done} style={{ background: c.bg, color: c.fg }} onClick={() => set({ detail: t.id })}>{t.series_id ? '↻ ' : ''}{t.title}</button>
                  : <button type="button" class={'mchip mtimed' + done} onClick={() => set({ detail: t.id })}>
                      <span class="dot" style={{ width: '7px', height: '7px', background: c.dot, flex: 'none' }} />
                      {desktop && <span class="mtime">{hhmm(new Date(t.start_at!))}</span>}
                      <span class="mtt">{t.title}</span>
                    </button>;
              })}
              {more > 0 && <button type="button" class="mmore" onClick={() => openDay(d)}>+ {more} {desktop ? (more > 1 ? 'autres' : 'autre') : ''}</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
