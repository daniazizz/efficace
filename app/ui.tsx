// Petits composants partagés : icônes, logo, étiquettes, carte de tâche, toast.
import { h, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Task, Project, pc, fmtDur, dueInfo } from './lib';
import { useStore, set, toast } from './store';

const P: Record<string, string> = {
  sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  cal: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  plus: 'M12 5v14M5 12h14',
  left: 'm15 18-6-6 6-6', right: 'm9 18 6-6-6-6',
  gear: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  x: 'M18 6 6 18M6 6l12 12',
  note: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8',
  trash: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  week: 'M3 4h18v16H3zM9 4v16M15 4v16',
  check: 'M20 6 9 17l-5-5',
  down: 'm6 9 6 6 6-6',
  pin: 'M12 22s-7-7.5-7-12a7 7 0 0 1 14 0c0 4.5-7 12-7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  nav: 'M3 11 22 2l-9 19-2-8z',
  chart: 'M3 3v18h18M7 16v-4M12 16V8M17 16v-7',
};
export function Icon({ name, size = 16, label }: { name: string; size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>
      <path d={P[name]} />
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect x="1" y="1" width="26" height="26" rx="8" fill="#4F46E5" />
      <path d="M8 10h12M8 14h8M8 18h10" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

export const GENERAL: Project = { id: '', name: 'Général', color: 'gray', position: 0, archived_at: null };
export function projectOf(projects: Project[], id: string | null) { return projects.find(p => p.id === id) || GENERAL; }

export function ProjectTag({ project }: { project: Project }) {
  const c = pc(project.color);
  return <span class="ptag" style={{ background: c.bg, color: c.fg }}>{project.name}</span>;
}

export function TaskMeta({ t, projects, showProject = true }: { t: Task; projects: Project[]; showProject?: boolean }) {
  const due = dueInfo(t.due_date);
  return (
    <span class="meta">
      {showProject && <ProjectTag project={projectOf(projects, t.project_id)} />}
      {t.estimate_min ? <span>{fmtDur(t.estimate_min)}</span> : null}
      {due && <span class={'due ' + due.cls}>· {due.text}</span>}
      {t.carried_over ? <span class="tag-carried">Non terminée</span> : null}
    </span>
  );
}

export function TaskTitle({ t }: { t: Task }) {
  return (
    <span class="t">
      {t.priority ? <span class="sr">Priorité haute :</span> : null}
      {t.priority ? <span aria-hidden="true" style={{ color: 'var(--danger)', fontWeight: 700 }}>!</span> : null}
      <span style={{ flex: 1 }}>{t.title}</span>
      {t.notes ? <span class="muted" title="Cette tâche a des notes"><Icon name="note" size={14} label="Notes" /></span> : null}
    </span>
  );
}

// Filtres par projet (Tous, Général, projets, Non terminées)
export function ProjectFilters({ withCarried = false }: { withCarried?: boolean }) {
  const s = useStore();
  const items = [
    { id: 'all', name: 'Tous', dot: 'var(--accent)' },
    ...s.projects.filter(p => !p.archived_at).map(p => ({ id: p.id, name: p.name, dot: pc(p.color).dot })),
    { id: 'none', name: 'Général', dot: pc('gray').dot },
    ...(withCarried ? [{ id: 'carried', name: 'Non terminées', dot: 'var(--tag-fg)' }] : []),
  ];
  return (
    <>
      {items.map(i => (
        <button type="button" class="chip" aria-pressed={s.filter === i.id} onClick={() => set({ filter: i.id })}>
          <span class="dot" style={{ background: i.dot }} />{i.name}
        </button>
      ))}
    </>
  );
}
export function matchFilter(filter: string, t: Task) {
  if (filter === 'all') return true;
  if (filter === 'none') return !t.project_id;
  if (filter === 'carried') return !!t.carried_over;
  return t.project_id === filter;
}

// Sélecteur de projet en pastilles (ajout rapide)
export function ProjectPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const s = useStore();
  const items = [GENERAL, ...s.projects.filter(p => !p.archived_at)];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }} role="group" aria-label="Projet">
      {items.map(p => {
        const on = (value || '') === p.id, c = pc(p.color);
        return (
          <button type="button" class="chip" aria-pressed={on} onClick={() => onChange(p.id || null)}
            style={on ? { borderColor: c.dot, background: c.bg, color: c.fg } : undefined}>
            <span class="dot" style={{ background: c.dot }} />{p.name}
          </button>
        );
      })}
    </div>
  );
}

export function ToastView() {
  const s = useStore();
  if (!s.toast) return null;
  return (
    <div class={'toast' + (s.toast.error ? ' error' : '')} role="status">
      <span>{s.toast.text}</span>
      {s.toast.undo && <button type="button" onClick={s.toast.undo}>Annuler</button>}
      <button type="button" aria-label="Fermer" onClick={() => toast(null)}><Icon name="x" size={14} /></button>
    </div>
  );
}

// Carte glissable (téléphone) : swipe droite = planifier, gauche = supprimer, appui long = détail.
export function SwipeCard({ onRight, onLeft, onOpen, children }: { onRight: () => void; onLeft: () => void; onOpen: () => void; children: any }) {
  const [dx, setDx] = useState(0);
  const st = useRef<{ x: number; y: number; w: number; active: boolean; moved: boolean; lp: any } | null>(null);
  const down = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    st.current = { x: e.clientX, y: e.clientY, w: el.offsetWidth, active: false, moved: false, lp: setTimeout(() => { if (st.current && !st.current.moved) { st.current = null; onOpen(); } }, 550) };
  };
  const move = (e: PointerEvent) => {
    const c = st.current; if (!c) return;
    const ddx = e.clientX - c.x, ddy = e.clientY - c.y;
    if (!c.active && Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy)) { c.active = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
    if (Math.abs(ddx) > 6 || Math.abs(ddy) > 6) { c.moved = true; clearTimeout(c.lp); }
    if (c.active) setDx(ddx);
  };
  const up = () => {
    const c = st.current; st.current = null; if (!c) return;
    clearTimeout(c.lp);
    if (c.active) {
      if (dx > c.w * 0.35) onRight(); else if (dx < -c.w * 0.35) onLeft();
      setDx(0);
    } else if (!c.moved) onOpen();
  };
  return (
    <div class="mcard">
      <div class="under" style={{ background: dx > 0 ? 'var(--accent)' : 'var(--danger-bg)', color: dx > 0 ? '#fff' : 'var(--danger)', opacity: dx ? 1 : 0 }}>
        <span style={{ display: 'flex', gap: '6px', alignItems: 'center', visibility: dx > 0 ? 'visible' : 'hidden' }}><Icon name="cal" /> Planifier</span>
        <span style={{ display: 'flex', gap: '6px', alignItems: 'center', visibility: dx < 0 ? 'visible' : 'hidden' }}>Supprimer <Icon name="trash" /></span>
      </div>
      <div class="face" style={{ transform: `translateX(${dx}px)`, transition: dx ? 'none' : 'transform .2s ease-out' }}
        onPointerDown={down as any} onPointerMove={move as any} onPointerUp={up} onPointerCancel={() => { if (st.current) clearTimeout(st.current.lp); st.current = null; setDx(0); }}>
        {children}
      </div>
    </div>
  );
}

export function useNow(ms = 60000) {
  const [n, setN] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setN(new Date()), ms); return () => clearInterval(t); }, []);
  return n;
}
export function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mm = matchMedia(q); const f = () => setM(mm.matches); mm.addEventListener('change', f); return () => mm.removeEventListener('change', f); }, [q]);
  return m;
}
