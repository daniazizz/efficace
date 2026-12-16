// Grille horaire : semaine (planifier) ou jour (aujourd'hui).
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, sameDay, hoursOf, hm, DAY_SHORT, DAY_LONG, roundQ, atHour, busyFor, lanes, pc, Task, Busy, isoDay } from './lib';
import { useStore, get, set, updateTask, createTask, nextStatus, busyException, eventsOn } from './store';
import { projectOf, useNow, matchFilter, useMedia } from './ui';

type Props = {
  start: Date; days: number; hourH: number; mode: 'plan' | 'today';
  height?: string; minWidth?: number; showHead?: boolean;
  onBusy: (b: Busy) => void;
};

const STATUS_LABEL: Record<string, string> = { todo: 'À faire', planned: 'Planifiée', in_progress: 'En cours', done: 'Faite' };
const STATUS_COLOR: Record<string, string> = { todo: 'var(--text-muted)', planned: 'var(--text-muted)', in_progress: 'var(--status-progress)', done: 'var(--status-done)' };

export function Grid({ start, days, hourH, mode, height, minWidth, showHead = true, onBusy }: Props) {
  const s = useStore();
  const now = useNow();
  const touch = useMedia('(hover: none), (pointer: coarse)'); // téléphone : pas de glisser dans la grille
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ day: number; h: number; dur: number } | null>(null);
  const gs = s.gridStart, ge = Math.max(s.gridEnd, gs + 1);
  const hours = Array.from({ length: ge - gs }, (_, i) => gs + i);
  const dayList = Array.from({ length: days }, (_, i) => addDays(start, i));
  const busy = busyFor(s.rules, s.excs, start, days);
  const tasks = Object.values(s.tasks).filter(t => t.start_at && (mode === 'today' || matchFilter(s.filter === 'carried' ? 'all' : s.filter, t)));
  // Tâches pour la journée (sans heure) : petite bande sous l'en-tête de chaque jour.
  const dayIso = dayList.map(isoDay);
  const allDay = Object.values(s.tasks).filter(t => t.day_date && dayIso.includes(t.day_date) && (mode === 'today' || matchFilter(s.filter === 'carried' ? 'all' : s.filter, t)))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.title.localeCompare(b.title));
  const evDays = dayIso.map(di => eventsOn(s.events, di));

  // Défile jusqu'à l'heure actuelle (ou 7:00) à l'ouverture.
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const target = dayList.some(d => sameDay(d, new Date())) ? hoursOf(new Date()) - 1.5 : 7;
    el.scrollTop = Math.max(0, (target - gs) * hourH);
  }, [start.getTime(), gs]);

  const yToH = (e: DragEvent | MouseEvent, col: HTMLElement) => {
    const r = col.getBoundingClientRect();
    return Math.min(ge - 0.25, Math.max(gs, roundQ(gs + (e.clientY - r.top) / hourH - 0.125)));
  };

  const onDragOver = (i: number) => (e: DragEvent) => {
    e.preventDefault();
    const id = (window as any).__drag as string | undefined;
    const t = id ? get().tasks[id] : null;
    const dur = t ? (t.start_at ? (new Date(t.end_at!).getTime() - new Date(t.start_at).getTime()) / 3600000 : (t.estimate_min || 60) / 60) : 1;
    const hh = yToH(e, e.currentTarget as HTMLElement);
    if (!hover || hover.day !== i || hover.h !== hh) setHover({ day: i, h: hh, dur });
  };
  const onDrop = (i: number) => (e: DragEvent) => {
    e.preventDefault(); setHover(null);
    const id = e.dataTransfer?.getData('text/plain') || (window as any).__drag;
    const t = id && get().tasks[id]; if (!t) return;
    const startD = atHour(dayList[i], yToH(e, e.currentTarget as HTMLElement));
    const dur = t.start_at ? new Date(t.end_at!).getTime() - new Date(t.start_at).getTime() : (t.estimate_min || 60) * 60000;
    updateTask(id, { start_at: startD.toISOString(), end_at: new Date(startD.getTime() + dur).toISOString() });
    set({ selected: null });
  };
  const clickCell = (i: number, hh: number) => {
    const sel = get().selected;
    if (sel) {
      const t = get().tasks[sel]; if (!t) return;
      const st = atHour(dayList[i], hh);
      updateTask(sel, { start_at: st.toISOString(), end_at: new Date(st.getTime() + (t.estimate_min || 60) * 60000).toISOString() });
      set({ selected: null });
    } else if (touch) set({ addHere: atHour(dayList[i], hh).toISOString() });
  };
  const dblCell = async (i: number, hh: number) => {
    if (mode !== 'plan') return;
    const st = atHour(dayList[i], hh);
    const pid = get().filter !== 'all' && get().filter !== 'none' && get().filter !== 'carried' ? get().filter : null;
    const row = await createTask({ title: 'Nouvelle tâche', project_id: pid, start_at: st.toISOString(), end_at: new Date(st.getTime() + 3600000).toISOString() });
    if (row) set({ detail: row.id });
  };

  // Redimensionner en tirant le bord haut ou bas (souris ou doigt), par pas de 15 minutes.
  const [rz, setRz] = useState<{ key: string; s: number; e: number } | null>(null);
  const justResized = useRef(false);
  const edge = (key: string, s0: number, e0: number, side: 'top' | 'bot', day: Date, commit: (s: number, e: number) => void) => (ev: PointerEvent) => {
    ev.stopPropagation(); ev.preventDefault(); clearTimeout(lp.current);
    const el = ev.currentTarget as HTMLElement; el.setPointerCapture(ev.pointerId);
    const y0 = ev.clientY, Q = 900000, q = (x: number) => Math.round(x / Q) * Q;
    const minS = atHour(day, gs).getTime(), maxE = atHour(day, 0).getTime() + ge * 3600000;
    let cur = { s: s0, e: e0 };
    const mv = (m: PointerEvent) => {
      const d = ((m.clientY - y0) / hourH) * 3600000;
      cur = side === 'top' ? { s: Math.min(e0 - Q, Math.max(minS, q(s0 + d))), e: e0 } : { s: s0, e: Math.max(s0 + Q, Math.min(maxE, q(e0 + d))) };
      setRz({ key, ...cur });
    };
    const up = () => {
      el.removeEventListener('pointermove', mv as any); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      setRz(null); justResized.current = true; setTimeout(() => (justResized.current = false), 350);
      if (cur.s !== s0 || cur.e !== e0) commit(cur.s, cur.e);
    };
    el.addEventListener('pointermove', mv as any); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  const hhmm = (ms: number, day: Date) => { const m = Math.round((ms - atHour(day, 0).getTime()) / 60000); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const handles = (key: string, s0: number, e0: number, day: Date, commit: (s: number, e: number) => void, tall: boolean) => touch ? null : <>
    {tall && <span class="rz rz-t" aria-hidden="true" onPointerDown={edge(key, s0, e0, 'top', day, commit) as any} onClick={(e) => e.stopPropagation()} />}
    <span class="rz rz-b" aria-hidden="true" onPointerDown={edge(key, s0, e0, 'bot', day, commit) as any} onClick={(e) => e.stopPropagation()} />
  </>;

  // Appui long (aujourd'hui) = détail ; toucher = statut suivant.
  const lp = useRef<any>(null), lpFired = useRef(false);
  const pressStart = (t: Task) => () => { lpFired.current = false; lp.current = setTimeout(() => { lpFired.current = true; set({ detail: t.id }); }, 550); };
  const pressEnd = () => clearTimeout(lp.current);
  const tapTask = (t: Task) => () => {
    if (justResized.current) return;
    if (lpFired.current) { lpFired.current = false; return; }
    set({ detail: t.id });
  };

  const top = (d: Date) => (hoursOf(d) - gs) * hourH;
  const cols = `${mode === 'today' ? 48 : 56}px repeat(${days}, minmax(0, 1fr))`;

  return (
    <div class="grid-wrap" ref={wrap} style={{ height: height || 'auto' }}>
      <div style={{ minWidth: minWidth ? minWidth + 'px' : undefined }}>
        <div class="grid-top">
        {showHead && (
          <div class="wk-head" style={{ gridTemplateColumns: cols }}>
            <div />
            {dayList.map(d => (
              <div class={'dayhead' + (sameDay(d, now) ? ' is-today' : '') + (eventsOn(s.events, isoDay(d)).length ? ' is-event' : '')}>
                <span class="n">{DAY_SHORT[(d.getDay() + 6) % 7]}</span>
                <span class={'d' + (sameDay(d, now) ? ' today' : '')}>{d.getDate()}</span>
              </div>
            ))}
          </div>
        )}
        {(allDay.length > 0 || evDays.some(x => x.length)) && (
          <div class="allday" style={{ gridTemplateColumns: cols }}>
            <div class="allday-l">Journée</div>
            {dayIso.map((di, i) => (
              <div class={'allday-c' + (mode === 'plan' && di === isoDay(now) ? ' is-today' : '') + (evDays[i].length ? ' is-event' : '')}>
                {evDays[i].map(e => <button type="button" class="ev-event" onClick={() => set({ eventDialog: { ev: e } })} aria-label={`Événement : ${e.title}`}>{e.title}</button>)}
                {allDay.filter(t => t.day_date === di).map(t => {
                  const c = pc(projectOf(s.projects, t.project_id).color);
                  return <button type="button" class={'ev-day' + (t.status === 'done' ? ' done' : '')} style={{ background: c.bg, color: c.fg }}
                    onClick={() => set({ detail: t.id })} aria-label={`${t.title}, toute la journée`}>{t.series_id ? '↻ ' : ''}{t.title}</button>;
                })}
              </div>
            ))}
          </div>
        )}
        </div>
        <div class="wk-body" style={{ gridTemplateColumns: cols }}>
          <div class="hours">{hours.map(hh => <div class="h" style={{ height: hourH + 'px' }}>{hh}:00</div>)}</div>
          {dayList.map((d, i) => {
            const dayBusy = busy.filter(b => b.date === isoDay(d));
            const dayTasks = tasks.filter(t => sameDay(new Date(t.start_at!), d));
            const laid = lanes(dayTasks.map(t => ({ t, s: new Date(t.start_at!).getTime(), e: new Date(t.end_at!).getTime() })));
            const we = (d.getDay() + 6) % 7 >= 5;
            return (
              <div class={'daycol' + (we ? ' we' : '') + (hover?.day === i ? ' over' : '') + (mode === 'plan' && sameDay(d, now) ? ' is-today' : '') + (eventsOn(s.events, isoDay(d)).length ? ' is-event' : '')}
                onDragOver={onDragOver(i) as any} onDragLeave={() => setHover(null)} onDrop={onDrop(i) as any}>
                {hours.map(hh => (
                  <button type="button" class="cell" style={{ height: hourH + 'px' }} tabIndex={-1}
                    aria-label={`${DAY_LONG[(d.getDay() + 6) % 7]} ${hh}:00`}
                    onClick={() => clickCell(i, hh)} onDblClick={() => dblCell(i, hh)} />
                ))}
                {dayBusy.map(b => {
                  const key = 'b' + b.rule.id + b.date, pv = rz?.key === key ? rz : null;
                  const bs = pv ? new Date(pv.s) : b.start, be = pv ? new Date(pv.e) : b.end;
                  const bh = Math.max(18, ((be.getTime() - bs.getTime()) / 3600000) * hourH - 2);
                  return (
                    <button type="button" class={'busy' + (pv ? ' resizing' : '')} style={{ top: top(bs) + 1 + 'px', height: bh + 'px', left: '3px', right: '3px' }}
                      onClick={() => { if (!justResized.current) onBusy(b); }} aria-label={`${b.rule.label}, indisponible de ${hm(bs)} à ${hm(be)}. Modifier`}>
                      {b.rule.label} · {mode === 'today' || pv ? `${hm(bs)} – ${hm(be)}` : 'indisponible'}
                      {handles(key, b.start.getTime(), b.end.getTime(), d, (ns, ne) => busyException(b.rule.id, { date: b.date, kind: 'override', start_time: hhmm(ns, d), end_time: hhmm(ne, d) }), bh >= 30)}
                    </button>
                  );
                })}
                {laid.map(({ t, lane, lanes: n }) => {
                  const pv = rz?.key === 't' + t.id ? rz : null;
                  const st = new Date(pv ? pv.s : t.start_at!), en = new Date(pv ? pv.e : t.end_at!);
                  const c = pc(projectOf(s.projects, t.project_id).color);
                  const hgt = Math.max(16, ((en.getTime() - st.getTime()) / 3600000) * hourH - 2);
                  const warn = dayBusy.some(b => b.start < en && b.end > st);
                  const w = 100 / n;
                  return (
                    <button type="button" class={'ev' + (t.status === 'done' ? ' done' : '') + (warn ? ' warn' : '') + (pv ? ' resizing' : '')}
                      draggable={mode === 'plan' && !touch}
                      onDragStart={(e: DragEvent) => { (window as any).__drag = t.id; e.dataTransfer!.setData('text/plain', t.id); e.dataTransfer!.effectAllowed = 'move'; }}
                      onDragEnd={() => { (window as any).__drag = undefined; setHover(null); }}
                      onClick={tapTask(t)}
                      aria-label={`${t.title}, ${DAY_LONG[(st.getDay() + 6) % 7]} ${hm(st)} à ${hm(en)}, ${STATUS_LABEL[t.status]}`}
                      style={{ top: top(st) + 1 + 'px', height: hgt + 'px', left: `calc(${lane * w}% + 3px)`, width: `calc(${w}% - 6px)`, background: c.bg, color: c.fg, flexDirection: mode === 'today' ? 'row' : 'column', alignItems: mode === 'today' ? 'center' : 'stretch' }}>
                      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span class="tt" style={{ whiteSpace: hgt < 56 ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.series_id ? '↻ ' : ''}{t.title}</span>
                        {(pv || hgt >= 56 || (mode === 'today' && hgt >= 36)) && <span class="tm">{hm(st)} – {hm(en)}</span>}
                      </span>
                      {mode === 'today' && <span class="statuspill" style={{ color: STATUS_COLOR[t.status] }}>{STATUS_LABEL[t.status]}</span>}
                      {handles('t' + t.id, new Date(t.start_at!).getTime(), new Date(t.end_at!).getTime(), d, (ns, ne) => updateTask(t.id, { start_at: new Date(ns).toISOString(), end_at: new Date(ne).toISOString() }), hgt >= 30)}
                    </button>
                  );
                })}
                {hover?.day === i && (
                  <div style={{ position: 'absolute', left: '3px', right: '3px', top: (hover.h - gs) * hourH + 'px', height: hover.dur * hourH + 'px', border: '2px dashed var(--accent-hover-border)', borderRadius: '8px', pointerEvents: 'none', fontSize: '11px', fontWeight: 600, padding: '4px 8px', color: 'var(--accent-strong)', zIndex: 3 }}>
                    {hm(atHour(d, hover.h))} – {hm(new Date(atHour(d, hover.h).getTime() + hover.dur * 3600000))}
                  </div>
                )}
                {sameDay(d, now) && hoursOf(now) >= gs && hoursOf(now) < ge && <div class="nowline" style={{ top: top(now) + 'px' }} aria-hidden="true" />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
