// Grille horaire : semaine (planifier) ou jour (aujourd'hui).
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, sameDay, hoursOf, hm, DAY_SHORT, DAY_LONG, roundQ, atHour, busyFor, lanes, pc, Task, Busy, isoDay } from './lib';
import { useStore, get, set, updateTask, createTask, nextStatus } from './store';
import { projectOf, useNow, matchFilter } from './ui';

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
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ day: number; h: number; dur: number } | null>(null);
  const gs = s.gridStart, ge = Math.max(s.gridEnd, gs + 1);
  const hours = Array.from({ length: ge - gs }, (_, i) => gs + i);
  const dayList = Array.from({ length: days }, (_, i) => addDays(start, i));
  const busy = busyFor(s.rules, s.excs, start, days);
  const tasks = Object.values(s.tasks).filter(t => t.start_at && (mode === 'today' || matchFilter(s.filter === 'carried' ? 'all' : s.filter, t)));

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
    }
  };
  const dblCell = async (i: number, hh: number) => {
    if (mode !== 'plan') return;
    const st = atHour(dayList[i], hh);
    const pid = get().filter !== 'all' && get().filter !== 'none' && get().filter !== 'carried' ? get().filter : null;
    const row = await createTask({ title: 'Nouvelle tâche', project_id: pid, start_at: st.toISOString(), end_at: new Date(st.getTime() + 3600000).toISOString() });
    if (row) set({ detail: row.id });
  };

  // Redimensionner (bord bas)
  const startResize = (t: Task) => (e: PointerEvent) => {
    e.stopPropagation(); e.preventDefault();
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const y0 = e.clientY, end0 = new Date(t.end_at!).getTime(), st = new Date(t.start_at!).getTime();
    let last = end0;
    const mv = (ev: PointerEvent) => {
      const ne = Math.max(st + 900000, Math.round((end0 + ((ev.clientY - y0) / hourH) * 3600000) / 900000) * 900000);
      if (ne !== last) { last = ne; set(s2 => ({ tasks: { ...s2.tasks, [t.id]: { ...s2.tasks[t.id], end_at: new Date(ne).toISOString() } } })); }
    };
    const upf = () => { el.removeEventListener('pointermove', mv as any); el.removeEventListener('pointerup', upf); if (last !== end0) updateTask(t.id, { end_at: new Date(last).toISOString() }); };
    el.addEventListener('pointermove', mv as any); el.addEventListener('pointerup', upf);
  };

  // Appui long (aujourd'hui) = détail ; toucher = statut suivant.
  const lp = useRef<any>(null), lpFired = useRef(false);
  const pressStart = (t: Task) => () => { lpFired.current = false; lp.current = setTimeout(() => { lpFired.current = true; set({ detail: t.id }); }, 550); };
  const pressEnd = () => clearTimeout(lp.current);
  const tapTask = (t: Task) => () => {
    if (lpFired.current) { lpFired.current = false; return; }
    if (mode === 'today') updateTask(t.id, { status: nextStatus(t) });
    else set({ detail: t.id });
  };

  const top = (d: Date) => (hoursOf(d) - gs) * hourH;
  const cols = `${mode === 'today' ? 48 : 56}px repeat(${days}, minmax(0, 1fr))`;

  return (
    <div class="grid-wrap" ref={wrap} style={{ height: height || 'auto' }}>
      <div style={{ minWidth: minWidth ? minWidth + 'px' : undefined }}>
        {showHead && (
          <div class="wk-head" style={{ gridTemplateColumns: cols }}>
            <div />
            {dayList.map(d => (
              <div class="dayhead">
                <span class="n">{DAY_SHORT[(d.getDay() + 6) % 7]}</span>
                <span class={'d' + (sameDay(d, now) ? ' today' : '')}>{d.getDate()}</span>
              </div>
            ))}
          </div>
        )}
        <div class="wk-body" style={{ gridTemplateColumns: cols }}>
          <div class="hours">{hours.map(hh => <div class="h" style={{ height: hourH + 'px' }}>{hh}:00</div>)}</div>
          {dayList.map((d, i) => {
            const dayBusy = busy.filter(b => b.date === isoDay(d));
            const dayTasks = tasks.filter(t => sameDay(new Date(t.start_at!), d));
            const laid = lanes(dayTasks.map(t => ({ t, s: new Date(t.start_at!).getTime(), e: new Date(t.end_at!).getTime() })));
            const we = (d.getDay() + 6) % 7 >= 5;
            return (
              <div class={'daycol' + (we ? ' we' : '') + (hover?.day === i ? ' over' : '')}
                onDragOver={onDragOver(i) as any} onDragLeave={() => setHover(null)} onDrop={onDrop(i) as any}>
                {hours.map(hh => (
                  <button type="button" class="cell" style={{ height: hourH + 'px' }} tabIndex={-1}
                    aria-label={`${DAY_LONG[(d.getDay() + 6) % 7]} ${hh}:00`}
                    onClick={() => clickCell(i, hh)} onDblClick={() => dblCell(i, hh)} />
                ))}
                {dayBusy.map(b => (
                  <button type="button" class="busy" style={{ top: top(b.start) + 1 + 'px', height: Math.max(18, ((hoursOf(b.end) || 24) - hoursOf(b.start)) * hourH - 2) + 'px', left: '3px', right: '3px' }}
                    onClick={() => onBusy(b)} aria-label={`${b.rule.label}, indisponible de ${hm(b.start)} à ${hm(b.end)}. Modifier`}>
                    {b.rule.label} · {mode === 'today' ? `${hm(b.start)} – ${hm(b.end)}` : 'indisponible'}
                  </button>
                ))}
                {laid.map(({ t, lane, lanes: n }) => {
                  const st = new Date(t.start_at!), en = new Date(t.end_at!);
                  const c = pc(projectOf(s.projects, t.project_id).color);
                  const hgt = Math.max(16, ((en.getTime() - st.getTime()) / 3600000) * hourH - 2);
                  const warn = dayBusy.some(b => b.start < en && b.end > st);
                  const w = 100 / n;
                  return (
                    <button type="button" class={'ev' + (t.status === 'done' ? ' done' : '') + (warn ? ' warn' : '')}
                      draggable={mode === 'plan'}
                      onDragStart={(e: DragEvent) => { (window as any).__drag = t.id; e.dataTransfer!.setData('text/plain', t.id); e.dataTransfer!.effectAllowed = 'move'; }}
                      onDragEnd={() => { (window as any).__drag = undefined; setHover(null); }}
                      onClick={tapTask(t)} onPointerDown={mode === 'today' ? pressStart(t) : undefined} onPointerUp={pressEnd} onPointerLeave={pressEnd}
                      aria-label={`${t.title}, ${DAY_LONG[(st.getDay() + 6) % 7]} ${hm(st)} à ${hm(en)}, ${STATUS_LABEL[t.status]}`}
                      style={{ top: top(st) + 1 + 'px', height: hgt + 'px', left: `calc(${lane * w}% + 3px)`, width: `calc(${w}% - 6px)`, background: c.bg, color: c.fg, flexDirection: mode === 'today' ? 'row' : 'column', alignItems: mode === 'today' ? 'center' : 'stretch' }}>
                      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span class="tt" style={{ whiteSpace: hgt < 56 ? 'nowrap' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title}</span>
                        {(hgt >= 56 || (mode === 'today' && hgt >= 36)) && <span class="tm">{hm(st)} – {hm(en)}</span>}
                      </span>
                      {mode === 'today' && <span class="statuspill" style={{ color: STATUS_COLOR[t.status] }}>{STATUS_LABEL[t.status]}</span>}
                      {mode === 'plan' && <span class="rz" onPointerDown={startResize(t) as any} aria-hidden="true" />}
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
