// Panneaux : détail d'une tâche, choix de créneau, modification d'un créneau indisponible.
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Task, Busy, hm, longDate, shortSlot, busyFor, freeSlots, startOfDay, addDays, isoDay, fmtDur, atHour } from './lib';
import { useStore, set, get, updateTask, deleteTask, scheduleTask, busyException, closeTask, plannedMin } from './store';
import { Icon, ProjectPicker, useMedia } from './ui';

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: any }) {
  const desktop = useMedia('(min-width: 900px)');
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const head = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, flex: 1 }}>{title}</h2>
      <button type="button" class="btn btn-icon btn-ghost" aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
    </div>
  );
  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {desktop ? <div class="panel" role="dialog" aria-label={title}>{head}{children}</div>
        : <div class="sheet" role="dialog" aria-label={title}>{head}{children}</div>}
    </div>
  );
}

const ESTIMATES = Array.from({ length: 32 }, (_, i) => (i + 1) * 15); // 15 min à 8 h, par pas de 15

export function TaskDetail({ id }: { id: string }) {
  const s = useStore();
  const t = s.tasks[id];
  const [title, setTitle] = useState(t?.title || '');
  const [notes, setNotes] = useState(t?.notes || '');
  const timer = useRef<any>(null);
  useEffect(() => { setTitle(t?.title || ''); setNotes(t?.notes || ''); }, [id]);
  if (!t) return null;
  const close = () => { flush(); set({ detail: null }); };
  const later = (patch: Partial<Task>) => { clearTimeout(timer.current); timer.current = setTimeout(() => updateTask(id, patch), 1000); };
  const flush = () => {
    clearTimeout(timer.current);
    const cur = get().tasks[id]; if (!cur) return;
    const p: Partial<Task> = {};
    if (title.trim() && title !== cur.title) p.title = title.trim();
    if (notes !== cur.notes) p.notes = notes;
    if (Object.keys(p).length) updateTask(id, p);
  };
  const st = t.start_at ? new Date(t.start_at) : null, en = t.end_at ? new Date(t.end_at) : null;
  return (
    <Shell title="Détail de la tâche" onClose={close}>
      {t.status !== 'done' ? (
        <button type="button" class="btn btn-primary" style={{ height: '44px' }} onClick={() => { flush(); set({ closing: id }); }}>
          <Icon name="check" /> Clôturer la tâche
        </button>
      ) : (
        <div class="card" style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', background: 'var(--bg)' }}>
          <span style={{ color: 'var(--status-done)', display: 'flex' }}><Icon name="check" /></span>
          <span style={{ flex: 1 }}>Clôturée{t.actual_min != null ? ` · ${fmtDur(t.actual_min) || '0 min'} passées` : ''}</span>
          <button type="button" class="btn" onClick={() => set({ closing: id })}>Modifier le temps</button>
          <button type="button" class="btn" onClick={() => updateTask(id, { status: t.start_at ? 'planned' : 'todo' })}>Rouvrir</button>
        </div>
      )}
      <label class="field">Titre
        <input class="input" value={title} maxLength={200} onInput={(e: any) => { setTitle(e.target.value); if (e.target.value.trim()) later({ title: e.target.value.trim() }); }} />
      </label>
      <div class="field" style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Projet
        <ProjectPicker value={t.project_id} onChange={(pid) => updateTask(id, { project_id: pid })} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        <label class="field">Durée
          <select class="input" value={String(t.start_at && t.end_at ? Math.max(15, Math.round((new Date(t.end_at).getTime() - new Date(t.start_at).getTime()) / 900000) * 15) : (t.estimate_min || ''))} onChange={(e: any) => { const m = e.target.value ? Number(e.target.value) : null; const p: Partial<Task> = { estimate_min: m }; if (m && t.start_at) p.end_at = new Date(new Date(t.start_at).getTime() + m * 60000).toISOString(); updateTask(id, p); }}>
            <option value="">Non estimée</option>
            {ESTIMATES.map(m => <option value={String(m)}>{fmtDur(m)}</option>)}
          </select>
        </label>
        <label class="field">Échéance
          <span style={{ display: 'flex', gap: '6px' }}>
            <input class="input" type="date" style={{ flex: 1 }} value={t.due_date || ''} onChange={(e: any) => updateTask(id, { due_date: e.target.value || null })} />
            {t.due_date && <button type="button" class="btn btn-icon" aria-label="Effacer l’échéance" onClick={() => updateTask(id, { due_date: null })}><Icon name="x" /></button>}
          </span>
        </label>
      </div>
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}>
        <input type="checkbox" checked={!!t.priority} onChange={(e: any) => updateTask(id, { priority: e.target.checked ? 1 : 0 })} /> Priorité haute
      </label>
      <label class="field">Statut
        <select class="input" value={t.status} onChange={(e: any) => { if (e.target.value === 'done' && t.status !== 'done') { e.target.value = t.status; set({ closing: id }); } else updateTask(id, { status: e.target.value }); }}>
          {!t.start_at && <option value="todo">À faire</option>}
          {t.start_at && <option value="planned">Planifiée</option>}
          <option value="in_progress">En cours</option>
          <option value="done">Faite</option>
        </select>
      </label>
      <ScheduleEditor t={t} />
      {!!t.carried_over && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
          <span class="tag-carried">Non terminée</span>
          <span class="muted" style={{ flex: 1 }}>{t.carried_over_at ? `revenue le ${new Date(t.carried_over_at).toLocaleDateString('fr-BE')}` : ''}</span>
          <button type="button" class="btn btn-icon btn-ghost" aria-label="Retirer l’étiquette Non terminée" onClick={() => updateTask(id, { carried_over: 0 })}><Icon name="x" /></button>
        </div>
      )}
      <label class="field" style={{ flex: 1 }}>Notes
        <textarea class="input" rows={8} style={{ minHeight: '160px', flex: 1 }} placeholder="Ce qui est fait, ce qui reste, des liens…" value={notes}
          onInput={(e: any) => { setNotes(e.target.value); later({ notes: e.target.value }); }} />
      </label>
      <button type="button" class="btn btn-danger" onClick={() => { flush(); deleteTask(id); }}><Icon name="trash" /> Supprimer la tâche</button>
    </Shell>
  );
}

// Choix d'un créneau (téléphone : swipe ou bouton Autre…)
export function SlotSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useStore();
  const t = s.tasks[id];
  const [day, setDay] = useState(isoDay(new Date()));
  const [time, setTime] = useState('18:00');
  if (!t) return null;
  const min = t.estimate_min || 60;
  const busy = busyFor(s.rules, s.excs, startOfDay(new Date()), 14);
  const slots = freeSlots(min, busy, Object.values(s.tasks), s.gridStart, s.gridEnd, 3);
  const pick = (d: Date) => { scheduleTask(id, d, true); onClose(); };
  return (
    <Shell title="Planifier" onClose={onClose}>
      <div style={{ fontSize: '15px', fontWeight: 500 }}>{t.title} <span class="muted" style={{ fontSize: '13px' }}>· {fmtDur(min)}</span></div>
      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Prochains créneaux libres</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {slots.length ? slots.map(d => <button type="button" class="slot" onClick={() => pick(d)}>{shortSlot(d)}</button>) : <span class="muted">Aucun créneau libre sur 14 jours.</span>}
      </div>
      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Autre…</div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <input class="input" type="date" aria-label="Jour" value={day} onChange={(e: any) => setDay(e.target.value)} style={{ flex: 1 }} />
        <input class="input" type="time" aria-label="Heure" step={900} value={time} onChange={(e: any) => setTime(e.target.value)} style={{ width: '110px' }} />
      </div>
      <button type="button" class="btn btn-primary" onClick={() => { const [y, m, d] = day.split('-').map(Number); const [hh, mi] = time.split(':').map(Number); pick(new Date(y, m - 1, d, hh, mi)); }}>Planifier à cette heure</button>
    </Shell>
  );
}

// Modifier un créneau indisponible pour un jour précis.
export function BusyEditor({ b, onClose }: { b: Busy; onClose: () => void }) {
  const [st, setSt] = useState(hm(b.start).padStart(5, '0'));
  const [en, setEn] = useState(b.end.getHours() === 0 && b.end.getMinutes() === 0 ? '23:59' : hm(b.end).padStart(5, '0'));
  const save = async () => { await busyException(b.rule.id, { date: b.date, kind: 'override', start_time: st, end_time: en }); onClose(); };
  const [y, m, d] = b.date.split('-').map(Number);
  return (
    <Shell title={b.rule.label} onClose={onClose}>
      <div class="muted" style={{ fontSize: '13px' }}>{longDate(new Date(y, m - 1, d))} · habituellement {b.rule.start_time} – {b.rule.end_time}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        <label class="field">Début<input class="input" type="time" step={900} value={st} onChange={(e: any) => setSt(e.target.value)} /></label>
        <label class="field">Fin<input class="input" type="time" step={900} value={en} onChange={(e: any) => setEn(e.target.value)} /></label>
      </div>
      <button type="button" class="btn btn-primary" onClick={save}>Enregistrer pour ce jour</button>
      <button type="button" class="btn" onClick={async () => { await busyException(b.rule.id, { date: b.date, kind: 'skip' }); onClose(); }}>Supprimer ce jour (congé)</button>
      {b.exception && <button type="button" class="btn" onClick={async () => { await busyException(b.rule.id, { date: b.date, kind: 'reset' }); onClose(); }}>Revenir aux heures habituelles</button>}
      <button type="button" class="btn btn-ghost" onClick={() => { onClose(); history.pushState(null, '', '/settings'); dispatchEvent(new PopStateEvent('popstate')); }}>Modifier la règle dans Réglages</button>
    </Shell>
  );
}

// Clôturer : demande le temps réellement passé (prérempli avec la durée prévue).
export function CloseDialog({ id }: { id: string }) {
  const s = useStore();
  const t = s.tasks[id];
  const init = t ? (t.actual_min ?? plannedMin(t)) : 60;
  const [hh, setH] = useState(Math.floor(init / 60));
  const [mm, setM] = useState(Math.round((init % 60) / 15) * 15 % 60);
  if (!t) return null;
  const close = () => set({ closing: null });
  return (
    <div class="overlay center" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class="dialog" role="dialog" aria-label="Clôturer la tâche">
        <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>Clôturer la tâche</h2>
        <div style={{ fontSize: '15px', fontWeight: 500 }}>{t.title}</div>
        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Temps réellement passé</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
          <label class="field">Heures
            <select class="input" value={String(hh)} onChange={(e: any) => setH(Number(e.target.value))}>
              {Array.from({ length: 13 }, (_, i) => <option value={String(i)}>{i} h</option>)}
            </select>
          </label>
          <label class="field">Minutes
            <select class="input" value={String(mm)} onChange={(e: any) => setM(Number(e.target.value))}>
              {[0, 15, 30, 45].map(m => <option value={String(m)}>{m} min</option>)}
            </select>
          </label>
        </div>
        <div class="muted" style={{ fontSize: '13px' }}>Prévu : {fmtDur(plannedMin(t))}</div>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" class="btn" onClick={close}>Annuler</button>
          <button type="button" class="btn btn-primary" onClick={() => closeTask(id, hh * 60 + mm)}>Clôturer</button>
        </div>
      </div>
    </div>
  );
}

// Jour, heure de début et heure de fin d'une tâche, modifiables dans le détail.
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function ScheduleEditor({ t }: { t: Task }) {
  const st = t.start_at ? new Date(t.start_at) : null, en = t.end_at ? new Date(t.end_at) : null;
  const [day, setDay] = useState(st ? isoDay(st) : isoDay(new Date()));
  const [from, setFrom] = useState(st ? hhmm(st) : '18:00');
  const [to, setTo] = useState(en ? (isoDay(en) !== isoDay(st!) ? '24:00' : hhmm(en)) : hhmm(new Date(new Date(2000, 0, 1, 18, 0).getTime() + (t.estimate_min || 60) * 60000)));
  const [err, setErr] = useState('');
  useEffect(() => { if (st) { setDay(isoDay(st)); setFrom(hhmm(st)); setTo(isoDay(en!) !== isoDay(st) ? '24:00' : hhmm(en!)); } }, [t.start_at, t.end_at]);
  const apply = (d = day, f = from, e = to) => {
    if (!d || !f || !e) return;
    const [y, mo, dd] = d.split('-').map(Number), [fh, fm] = f.split(':').map(Number), [eh, em] = e === '24:00' ? [24, 0] : e.split(':').map(Number);
    const s0 = new Date(y, mo - 1, dd, fh, fm), e0 = new Date(y, mo - 1, dd, eh, em);
    if (e0 <= s0) { setErr('L’heure de fin doit être après le début.'); return; }
    setErr('');
    updateTask(t.id, { start_at: s0.toISOString(), end_at: e0.toISOString() });
  };
  const live = !!st; // déjà planifiée : chaque changement s'enregistre
  return (
    <div class="card" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px', background: 'var(--bg)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 600 }}><Icon name="cal" />{live ? 'Dans le calendrier' : 'Pas encore planifiée'}</div>
      <label class="field">Jour<input class="input" type="date" value={day} onChange={(e: any) => { setDay(e.target.value); if (live) apply(e.target.value); }} /></label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        <label class="field">Début<input class="input" type="time" step={900} value={from} onChange={(e: any) => { setFrom(e.target.value); if (live) apply(day, e.target.value); }} /></label>
        <label class="field">Fin<input class="input" type="time" step={900} value={to === '24:00' ? '23:59' : to} onChange={(e: any) => { setTo(e.target.value); if (live) apply(day, from, e.target.value); }} /></label>
      </div>
      {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: '13px' }}>{err}</div>}
      {live
        ? <button type="button" class="btn" onClick={() => updateTask(t.id, { start_at: null, end_at: null })}>Retirer du calendrier</button>
        : <button type="button" class="btn btn-primary" onClick={() => apply()}>Planifier à ce créneau</button>}
    </div>
  );
}
