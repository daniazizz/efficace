// Panneaux : détail d'une tâche, choix de créneau, modification d'un créneau indisponible.
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Task, Busy, Rule, hm, longDate, shortSlot, busyFor, freeSlots, startOfDay, addDays, isoDay, fmtDur, atHour, ALERTS, alertLabel, wd, DAY_LONG, Series, DAY_ALERTS, dayAlertLabel, wazeUrl, findAddress, api } from './lib';
import { useStore, set, get, updateTask, deleteTask, scheduleTask, busyException, closeTask, plannedMin, saveRule, deleteRule, createTask, saveSeries, removeSeries, saveEvent, removeEvent } from './store';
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
  const [loc, setLoc] = useState(t?.location || '');
  const timer = useRef<any>(null);
  useEffect(() => { setTitle(t?.title || ''); setNotes(t?.notes || ''); setLoc(t?.location || ''); }, [id]);
  if (!t) return null;
  const close = () => { flush(); set({ detail: null }); };
  const later = (patch: Partial<Task>) => { clearTimeout(timer.current); timer.current = setTimeout(() => updateTask(id, patch), 1000); };
  const flush = () => {
    clearTimeout(timer.current);
    const cur = get().tasks[id]; if (!cur) return;
    const p: Partial<Task> = {};
    if (title.trim() && title !== cur.title) p.title = title.trim();
    if (notes !== cur.notes) p.notes = notes;
    if ((loc.trim() || null) !== (cur.location || null)) p.location = loc.trim() || null;
    if (Object.keys(p).length) updateTask(id, p);
  };
  const st = t.start_at ? new Date(t.start_at) : null, en = t.end_at ? new Date(t.end_at) : null;
  const dur = st && en ? Math.round((en.getTime() - st.getTime()) / 60000) : t.estimate_min;
  const dayLabel = (d: Date) => d.toLocaleDateString('fr-BE', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\.(?=\s|$)/g, '');
  const when = t.day_date ? `${dayLabel(new Date(t.day_date + 'T12:00'))} · toute la journée` : st && en ? `${dayLabel(st)} · ${hm(st)} – ${hm(en)}` : 'Pas encore planifiée';
  const STATUS: Record<string, string> = { todo: 'À faire', planned: 'Planifiée', in_progress: 'En cours', done: 'Faite' };
  const details = [STATUS[t.status], dur ? fmtDur(dur) : '', t.due_date ? `échéance ${new Date(t.due_date + 'T12:00').toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' })}` : '', t.priority ? 'priorité haute' : ''].filter(Boolean).join(' · ');
  const found = findAddress(notes);
  return (
    <Shell title="Tâche" onClose={close}>
      <textarea class="title-input" rows={1} value={title} maxLength={200} aria-label="Titre"
        onInput={(e: any) => { setTitle(e.target.value.replace(/\n/g, ' ')); if (e.target.value.trim()) later({ title: e.target.value.trim() }); }} />
      <div class="proj-row"><ProjectPicker value={t.project_id} onChange={(pid) => updateTask(id, { project_id: pid })} /></div>
      {!!t.carried_over && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
          <span class="tag-carried">Non terminée</span>
          <span class="muted" style={{ flex: 1 }}>{t.carried_over_at ? `revenue le ${new Date(t.carried_over_at).toLocaleDateString('fr-BE')}` : ''}</span>
          <button type="button" class="btn btn-icon btn-ghost" aria-label="Retirer l’étiquette Non terminée" onClick={() => updateTask(id, { carried_over: 0 })}><Icon name="x" /></button>
        </div>
      )}
      {t.status !== 'done' ? (
        <button type="button" class="btn btn-primary" style={{ height: '44px' }} onClick={() => { flush(); set({ closing: id }); }}>
          <Icon name="check" /> Clôturer la tâche
        </button>
      ) : (
        <div class="card" style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '14px', background: 'var(--bg)' }}>
          <span style={{ color: 'var(--status-done)', display: 'flex' }}><Icon name="check" /></span>
          <span style={{ flex: '1 1 140px' }}>Clôturée{t.actual_min != null ? ` · ${fmtDur(t.actual_min) || '0 min'} passées` : ''}</span>
          <button type="button" class="btn" onClick={() => set({ closing: id })}>Modifier le temps</button>
          <button type="button" class="btn" onClick={() => updateTask(id, { status: t.start_at || t.day_date ? 'planned' : 'todo' })}>Rouvrir</button>
        </div>
      )}

      <div class="sections">
        <Section k="when" icon="cal" title="Quand" summary={when + (t.series_id ? ' · ↻' : '')}>
          <ScheduleEditor t={t} />
          {(t.start_at || t.day_date) && t.status !== 'done' && <AlertPickers t={t} />}
          {(t.start_at || t.day_date || t.series_id) && <RepeatInfo t={t} />}
        </Section>

        <Section k="where" icon="pin" title="Lieu" summary={loc.trim() || 'Ajouter une adresse'}
          action={loc.trim() ? <a class="btn waze" href={wazeUrl(loc.trim())} target="_blank" rel="noopener" onClick={flush} aria-label={`Ouvrir ${loc.trim()} dans Waze`}><Icon name="nav" /> Waze</a> : null}>
          <AddressInput value={loc} onChange={(v, now) => { setLoc(v); if (now) updateTask(id, { location: v.trim() || null }); else later({ location: v.trim() || null }); }} />
          {found && found !== loc.trim() && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13px' }}>
              <span class="muted" style={{ flex: '1 1 160px', minWidth: 0 }}>Dans les notes : <strong style={{ color: 'var(--text)' }}>{found}</strong></span>
              <button type="button" class="btn" onClick={() => { setLoc(found); updateTask(id, { location: found }); }}>Utiliser</button>
            </div>
          )}
        </Section>

        <Section k="details" icon="note" title="Détails" summary={details}>
          <label class="field">Statut
            <select class="input" value={t.status} onChange={(e: any) => { if (e.target.value === 'done' && t.status !== 'done') { e.target.value = t.status; set({ closing: id }); } else updateTask(id, { status: e.target.value }); }}>
              {!t.start_at && !t.day_date && <option value="todo">À faire</option>}
              {(t.start_at || t.day_date) && <option value="planned">Planifiée</option>}
              <option value="in_progress">En cours</option>
              <option value="done">Faite</option>
            </select>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
            <label class="field">Durée
              <select class="input" value={String(t.start_at && t.end_at ? Math.max(15, Math.round((new Date(t.end_at).getTime() - new Date(t.start_at).getTime()) / 900000) * 15) : (t.estimate_min || ''))} onChange={(e: any) => { const m = e.target.value ? Number(e.target.value) : null; const p: Partial<Task> = { estimate_min: m }; if (m && t.start_at) p.end_at = new Date(new Date(t.start_at).getTime() + m * 60000).toISOString(); updateTask(id, p); }}>
                <option value="">Non estimée</option>
                {ESTIMATES.map(m => <option value={String(m)}>{fmtDur(m)}</option>)}
              </select>
            </label>
            <label class="field">Échéance
              <span style={{ display: 'flex', gap: '6px', minWidth: 0 }}>
                <input class="input" type="date" style={{ flex: 1 }} value={t.due_date || ''} onChange={(e: any) => updateTask(id, { due_date: e.target.value || null })} />
                {t.due_date && <button type="button" class="btn btn-icon" aria-label="Effacer l’échéance" onClick={() => updateTask(id, { due_date: null })}><Icon name="x" /></button>}
              </span>
            </label>
          </div>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px', minHeight: '32px' }}>
            <input type="checkbox" checked={!!t.priority} onChange={(e: any) => updateTask(id, { priority: e.target.checked ? 1 : 0 })} /> Priorité haute
          </label>
        </Section>
      </div>

      <label class="field" style={{ flex: 1 }}>Notes
        <textarea class="input" rows={6} style={{ minHeight: '130px', flex: 1 }} placeholder="Ce qui est fait, ce qui reste, des liens…" value={notes}
          onInput={(e: any) => { setNotes(e.target.value); later({ notes: e.target.value }); }} />
      </label>
      <button type="button" class="btn btn-ghost danger-text" onClick={() => { flush(); deleteTask(id); }}><Icon name="trash" /> Supprimer la tâche</button>
    </Shell>
  );
}

// Section repliable du détail : en-tête avec résumé ; ouverte ou fermée selon le dernier choix sur cet appareil.
function Section({ k, icon, title, summary, action, children }: { k: string; icon: string; title: string; summary: string; action?: any; children: any }) {
  const key = 'efficace.section.' + k;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* rien */ } };
  return (
    <section class={'sec' + (open ? ' open' : '')}>
      <div class="sec-head">
        <button type="button" class="sec-btn" aria-expanded={open} onClick={toggle}>
          <span class="sec-ic"><Icon name={icon} /></span>
          <span class="sec-txt"><span class="sec-title">{title}</span><span class="sec-sum">{summary}</span></span>
          <span class="sec-chev"><Icon name="down" /></span>
        </button>
        {action}
      </div>
      {open && <div class="sec-body">{children}</div>}
    </section>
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
      <button type="button" class="btn" onClick={() => { updateTask(id, { day_date: day } as any); onClose(); }}>Ce jour-là, sans heure</button>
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
      <button type="button" class="btn btn-ghost" onClick={() => { onClose(); set({ ruleDialog: { rule: b.rule } }); }}>Modifier ce créneau chaque semaine</button>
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
  const [allDay, setAllDay] = useState(!!t.day_date);
  useEffect(() => { setAllDay(!!t.day_date); if (t.day_date) setDay(t.day_date); }, [t.day_date]);
  useEffect(() => { if (st) { setDay(isoDay(st)); setFrom(hhmm(st)); setTo(isoDay(en!) !== isoDay(st) ? '24:00' : hhmm(en!)); } }, [t.start_at, t.end_at]);
  const apply = (d = day, f = from, e = to) => {
    if (!d || !f || !e) return;
    const [y, mo, dd] = d.split('-').map(Number), [fh, fm] = f.split(':').map(Number), [eh, em] = e === '24:00' ? [24, 0] : e.split(':').map(Number);
    const s0 = new Date(y, mo - 1, dd, fh, fm), e0 = new Date(y, mo - 1, dd, eh, em);
    if (e0 <= s0) { setErr('L’heure de fin doit être après le début.'); return; }
    setErr('');
    updateTask(t.id, { start_at: s0.toISOString(), end_at: e0.toISOString() });
  };
  const live = !!st || !!t.day_date; // déjà planifiée : chaque changement s'enregistre
  const setMode = (ad: boolean) => {
    setAllDay(ad);
    if (!live) return;
    if (ad) updateTask(t.id, { day_date: day } as any); else apply();
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <label class="field">Jour<input class="input" type="date" value={day} onChange={(e: any) => { setDay(e.target.value); if (live && e.target.value) { if (allDay) updateTask(t.id, { day_date: e.target.value } as any); else apply(e.target.value); } }} /></label>
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}>
        <input type="checkbox" checked={allDay} onChange={(e: any) => setMode(e.target.checked)} /> Sans heure (toute la journée)
      </label>
      {!allDay && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        <label class="field">Début<input class="input" type="time" step={900} value={from} onChange={(e: any) => { setFrom(e.target.value); if (live) apply(day, e.target.value); }} /></label>
        <label class="field">Fin<input class="input" type="time" step={900} value={to === '24:00' ? '23:59' : to} onChange={(e: any) => { setTo(e.target.value); if (live) apply(day, from, e.target.value); }} /></label>
      </div>}
      {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: '13px' }}>{err}</div>}
      {live
        ? <button type="button" class="btn" onClick={() => updateTask(t.id, { start_at: null, end_at: null, day_date: null } as any)}>Retirer du calendrier</button>
        : <button type="button" class="btn btn-primary" onClick={() => allDay ? updateTask(t.id, { day_date: day } as any) : apply()}>{allDay ? 'Mettre sur ce jour' : 'Planifier à ce créneau'}</button>}
    </div>
  );
}

// Alertes d'une tâche planifiée (par défaut : celles des Réglages).
function AlertPickers({ t }: { t: Task }) {
  const s = useStore();
  if (t.day_date) return (
    <label class="field">Alerte ce jour-là
      <select class="input" value={t.alert1_min == null ? 'd' : String(t.alert1_min)} onChange={(e: any) => updateTask(t.id, { alert1_min: e.target.value === 'd' ? null : Number(e.target.value) } as any)}>
        <option value="d">Défaut ({dayAlertLabel(s.dayAlertDefault).toLowerCase()})</option>
        {(t.alert1_min != null && !DAY_ALERTS.includes(t.alert1_min) ? [...DAY_ALERTS, t.alert1_min].sort((a, b) => a - b) : DAY_ALERTS).map(m => <option value={String(m)}>{dayAlertLabel(m)}</option>)}
      </select>
    </label>
  );
  const pick = (k: 'alert1_min' | 'alert2_min', def: number, label: string) => (
    <label class="field">{label}
      <select class="input" value={t[k] == null ? 'd' : String(t[k])} onChange={(e: any) => updateTask(t.id, { [k]: e.target.value === 'd' ? null : Number(e.target.value) } as any)}>
        <option value="d">Défaut ({def < 0 ? 'aucune' : def === 0 ? 'au début' : def === 1440 ? 'la veille' : alertLabel(def).replace(' avant', '')})</option>
        {ALERTS.map(m => <option value={String(m)}>{alertLabel(m)}</option>)}
      </select>
    </label>
  );
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
      {pick('alert1_min', s.alert1Default, 'Alerte')}
      {pick('alert2_min', s.alert2Default, '2e alerte')}
    </div>
  );
}

// Créer ou modifier un événement récurrent (chaque semaine), qui bloque l'agenda.
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
export function RuleDialog() {
  const s = useStore();
  const d = s.ruleDialog!;
  const r = d.rule;
  const [label, setLabel] = useState(r?.label || '');
  const [days, setDays] = useState<string[]>(r ? r.weekdays.split(',') : [String(d.weekday || 1)]);
  const [st, setSt] = useState(r?.start_time || d.start || '17:00');
  const [en, setEn] = useState(r?.end_time || d.end || '18:00');
  const [alert, setAlert] = useState(r?.alert_min ?? -1);
  const [err, setErr] = useState('');
  const close = () => set({ ruleDialog: null });
  const toggle = (x: string) => setDays(days.includes(x) ? days.filter(y => y !== x) : [...days, x].sort());
  const save = async () => {
    if (!label.trim()) return setErr('Donne-lui un nom.');
    if (!days.length) return setErr('Choisis au moins un jour.');
    if (!(en > st)) return setErr('L’heure de fin doit être après le début.');
    await saveRule(r?.id || null, { label: label.trim(), weekdays: days.join(','), start_time: st, end_time: en, alert_min: alert < 0 ? null : alert });
    close();
  };
  return (
    <Shell title={r ? 'Créneau indisponible' : 'Nouveau créneau indisponible'} onClose={close}>
      <div class="muted" style={{ fontSize: '13px' }}>Bloque ce créneau chaque semaine, comme le travail. Pour un seul jour, touche ensuite le bloc gris dans le calendrier.</div>
      <label class="field">Nom<input class="input" value={label} placeholder="Travail, cours…" maxLength={80} onInput={(e: any) => setLabel(e.target.value)} /></label>
      <div class="field" style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Jours
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} role="group" aria-label="Jours">
          {DAYS.map((n, i) => <button type="button" class="chip" aria-pressed={days.includes(String(i + 1))} onClick={() => toggle(String(i + 1))}>{n}</button>)}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        <label class="field">Début<input class="input" type="time" step={900} value={st} onChange={(e: any) => setSt(e.target.value)} /></label>
        <label class="field">Fin<input class="input" type="time" step={900} value={en} onChange={(e: any) => setEn(e.target.value)} /></label>
      </div>
      <label class="field">Alerte
        <select class="input" value={String(alert)} onChange={(e: any) => setAlert(Number(e.target.value))}>
          {ALERTS.map(m => <option value={String(m)}>{alertLabel(m)}</option>)}
        </select>
      </label>
      {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: '13px' }}>{err}</div>}
      <button type="button" class="btn btn-primary" onClick={save}>Enregistrer</button>
      {r && <button type="button" class="btn btn-danger" onClick={async () => { if (confirm(`Supprimer « ${r.label} » toutes les semaines ?`)) { await deleteRule(r.id); close(); } }}><Icon name="trash" /> Supprimer le créneau</button>}
    </Shell>
  );
}

// Créneau vide touché dans la grille (téléphone) : une tâche ou un événement récurrent à cette heure.
export function AddHere() {
  const s = useStore();
  const start = new Date(s.addHere!);
  const [title, setTitle] = useState('');
  const close = () => set({ addHere: null });
  const p2 = (n: number) => String(n).padStart(2, '0');
  const t0 = `${p2(start.getHours())}:${p2(start.getMinutes())}`;
  const e1 = new Date(start.getTime() + 3600000);
  const t1 = e1.getDate() !== start.getDate() ? '24:00' : `${p2(e1.getHours())}:${p2(e1.getMinutes())}`;
  const add = async () => {
    const pid = s.filter !== 'all' && s.filter !== 'none' && s.filter !== 'carried' ? s.filter : null;
    const row = await createTask({ title: title.trim() || 'Nouvelle tâche', project_id: pid, start_at: start.toISOString(), end_at: e1.toISOString() });
    close(); if (row && !title.trim()) set({ detail: row.id });
  };
  return (
    <Shell title={`${longDate(start)} · ${hm(start)}`} onClose={close}>
      <label class="field">Nouvelle tâche à cette heure
        <input class="input" value={title} placeholder="Titre" maxLength={200} onInput={(e: any) => setTitle(e.target.value)} onKeyDown={(e: any) => { if (e.key === 'Enter') add(); }} />
      </label>
      <button type="button" class="btn btn-primary" onClick={add}><Icon name="plus" /> Ajouter la tâche (1 h)</button>
      <button type="button" class="btn" onClick={async () => { const pid = s.filter !== 'all' && s.filter !== 'none' && s.filter !== 'carried' ? s.filter : null; const row = await createTask({ title: title.trim() || 'Nouvelle tâche', project_id: pid, day_date: isoDay(start) } as any); close(); if (row && !title.trim()) set({ detail: row.id }); }}>Ajouter pour la journée (sans heure)</button>
      <button type="button" class="btn" onClick={() => set({ addHere: null, eventDialog: { date: isoDay(start) } })}><Icon name="sun" /> Événement (vacances, jour férié…)</button>
      <button type="button" class="btn" onClick={() => set({ addHere: null, seriesDialog: { weekday: wd(start) + 1, start: t0, end: t1 } })}>
        <Icon name="cal" /> Tâche récurrente chaque {DAY_LONG[wd(start)]}
      </button>
    </Shell>
  );
}

const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const daysText = (w: string) => { const d = w.split(','); return d.length === 7 ? 'tous les jours' : d.join(',') === '1,2,3,4,5' ? 'du lundi au vendredi' : 'chaque ' + d.map(x => DAY_NAMES[Number(x) - 1]).join(', '); };
export const seriesText = (se: Series) => (se.freq === 'monthly' ? (se.month_day === -1 ? 'le dernier jour du mois' : `le ${se.month_day === 1 ? '1er' : se.month_day} de chaque mois`) : daysText(se.weekdays))
  + (se.start_time ? ` · ${se.start_time} – ${se.end_time}` : ' · sans horaire');

// Dans le détail d'une tâche planifiée : sa répétition, ou la rendre récurrente.
function RepeatInfo({ t }: { t: Task }) {
  const s = useStore();
  const se = t.series_id ? s.series.find(x => x.id === t.series_id) : null;
  if (t.series_id && !se) return null;
  return se ? (
    <div class="card" style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', background: 'var(--bg)' }}>
      <Icon name="cal" />
      <span style={{ flex: 1 }}>Se répète {seriesText(se)}</span>
      <button type="button" class="btn" onClick={() => set({ detail: null, seriesDialog: { series: se } })}>Modifier</button>
    </div>
  ) : (
    <button type="button" class="btn" onClick={() => set({ detail: null, seriesDialog: { task: t } })}><Icon name="cal" /> Répéter chaque semaine</button>
  );
}

// Créer ou modifier une tâche récurrente : une vraie tâche avec un projet, recréée chaque semaine.
export function SeriesDialog() {
  const s = useStore();
  const d = s.seriesDialog!;
  const se = d.series, t = d.task;
  const p2 = (n: number) => String(n).padStart(2, '0');
  const tStart = t?.start_at ? new Date(t.start_at) : null, tEnd = t?.end_at ? new Date(t.end_at) : null;
  const [title, setTitle] = useState(se?.title || t?.title || '');
  const [loc, setLoc] = useState(se?.location || t?.location || '');
  const [pid, setPid] = useState<string | null>(se ? se.project_id : t ? t.project_id : null);
  const [days, setDays] = useState<string[]>(se ? se.weekdays.split(',') : [String(tStart ? wd(tStart) + 1 : d.weekday || 1)]);
  const [st, setSt] = useState(se?.start_time || (tStart ? `${p2(tStart.getHours())}:${p2(tStart.getMinutes())}` : d.start || '17:00'));
  const [en, setEn] = useState(se?.end_time || (tEnd ? `${p2(tEnd.getHours())}:${p2(tEnd.getMinutes())}` : d.end || '18:00'));
  const [a1, setA1] = useState<number | null>(se ? se.alert1_min : t ? t.alert1_min ?? null : null);
  const [freq, setFreq] = useState<'weekly' | 'monthly'>(se?.freq || 'weekly');
  const [mday, setMday] = useState<number>(se?.month_day ?? -1);
  const [timed, setTimed] = useState<boolean>(se ? !!se.start_time : true);
  const [err, setErr] = useState('');
  const close = () => set({ seriesDialog: null });
  const toggle = (x: string) => setDays(days.includes(x) ? days.filter(y => y !== x) : [...days, x].sort());
  const save = async () => {
    if (!title.trim()) return setErr('Donne-lui un titre.');
    if (freq === 'weekly' && !days.length) return setErr('Choisis au moins un jour.');
    if (timed && !(en > st)) return setErr('L’heure de fin doit être après le début.');
    const body: any = { title: title.trim(), location: loc.trim() || null, project_id: pid, freq, weekdays: days.join(','), month_day: freq === 'monthly' ? mday : null, start_time: timed ? st : '', end_time: timed ? en : '', alert1_min: a1 };
    if (!se && t) body.from_task = t.id;
    if (await saveSeries(se?.id || null, body)) close();
  };
  return (
    <Shell title={se ? 'Tâche récurrente' : 'Nouvelle tâche récurrente'} onClose={close}>
      <div class="muted" style={{ fontSize: '13px' }}>Une tâche normale, créée automatiquement chaque semaine ou chaque mois. Chaque occurrence se clôture ou se supprime seule.</div>
      <label class="field">Titre<input class="input" value={title} placeholder="Coiffeur, sport…" maxLength={200} onInput={(e: any) => setTitle(e.target.value)} /></label>
      <div class="field" style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Adresse (facultatif)
        <AddressInput value={loc} onChange={v => setLoc(v)} />
      </div>
      <div class="field" style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Projet
        <ProjectPicker value={pid} onChange={setPid} />
      </div>
      <label class="field">Répétition
        <select class="input" value={freq} onChange={(e: any) => setFreq(e.target.value)}>
          <option value="weekly">Chaque semaine</option><option value="monthly">Chaque mois</option>
        </select>
      </label>
      {freq === 'weekly' ? (
        <div class="field" style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Jours
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} role="group" aria-label="Jours">
            {DAYS.map((n, i) => <button type="button" class="chip" aria-pressed={days.includes(String(i + 1))} onClick={() => toggle(String(i + 1))}>{n}</button>)}
          </div>
        </div>
      ) : (
        <label class="field">Jour du mois
          <select class="input" value={String(mday)} onChange={(e: any) => setMday(Number(e.target.value))}>
            <option value="-1">Dernier jour du mois</option>
            {Array.from({ length: 31 }, (_, i) => <option value={String(i + 1)}>{i === 0 ? '1er' : `Le ${i + 1}`}</option>)}
          </select>
        </label>
      )}
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}>
        <input type="checkbox" checked={timed} onChange={(e: any) => setTimed(e.target.checked)} /> À une heure précise (dans le calendrier)
      </label>
      {timed ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
          <label class="field">Début<input class="input" type="time" step={900} value={st} onChange={(e: any) => setSt(e.target.value)} /></label>
          <label class="field">Fin<input class="input" type="time" step={900} value={en} onChange={(e: any) => setEn(e.target.value)} /></label>
        </div>
      ) : <div class="muted" style={{ fontSize: '13px' }}>Sans horaire : la tâche arrive dans l’Inbox une semaine avant, avec l’échéance ce jour-là.</div>}
      {timed && <label class="field">Alerte
        <select class="input" value={a1 == null ? 'd' : String(a1)} onChange={(e: any) => setA1(e.target.value === 'd' ? null : Number(e.target.value))}>
          <option value="d">Défaut ({s.alert1Default < 0 ? 'aucune' : alertLabel(s.alert1Default).toLowerCase()})</option>
          {ALERTS.map(m => <option value={String(m)}>{alertLabel(m)}</option>)}
        </select>
      </label>}
      {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: '13px' }}>{err}</div>}
      <button type="button" class="btn btn-primary" onClick={save}>Enregistrer</button>
      {se && <div class="muted" style={{ fontSize: '12px' }}>Enregistrer met à jour les occurrences à venir qui ne sont pas encore faites.</div>}
      {se && <button type="button" class="btn btn-danger" onClick={async () => { if (confirm(`Arrêter « ${se.title} » ? Les occurrences à venir seront retirées.`)) { await removeSeries(se.id); close(); } }}><Icon name="trash" /> Arrêter la répétition</button>}
    </Shell>
  );
}

// Créer ou modifier un événement sur un ou plusieurs jours.
export function EventDialog() {
  const s = useStore();
  const d = s.eventDialog!;
  const ev = d.ev;
  const [title, setTitle] = useState(ev?.title || '');
  const [from, setFrom] = useState(ev?.start_date || d.date || isoDay(new Date()));
  const [to, setTo] = useState(ev?.end_date || d.date || isoDay(new Date()));
  const [noWork, setNoWork] = useState(ev ? !!ev.skip_work : true);
  const [err, setErr] = useState('');
  const close = () => set({ eventDialog: null });
  const save = async () => {
    if (!title.trim()) return setErr('Donne-lui un nom.');
    if (to < from) return setErr('La fin doit suivre le début.');
    if (await saveEvent(ev?.id || null, { title: title.trim(), start_date: from, end_date: to, skip_work: noWork })) close();
  };
  return (
    <Shell title={ev ? 'Événement' : 'Nouvel événement'} onClose={close}>
      <label class="field">Nom<input class="input" value={title} placeholder="Vacances, Noël…" maxLength={120} onInput={(e: any) => setTitle(e.target.value)} /></label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        <label class="field">Du<input class="input" type="date" value={from} onChange={(e: any) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} /></label>
        <label class="field">Au<input class="input" type="date" value={to} min={from} onChange={(e: any) => setTo(e.target.value)} /></label>
      </div>
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}>
        <input type="checkbox" checked={noWork} onChange={(e: any) => setNoWork(e.target.checked)} /> Pas de travail ces jours-là
      </label>
      <div class="muted" style={{ fontSize: '13px' }}>{noWork ? 'Les créneaux indisponibles (travail…) sont retirés ces jours-là, et reviennent si tu supprimes l’événement.' : 'Le travail reste dans l’agenda ces jours-là.'}</div>
      {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: '13px' }}>{err}</div>}
      <button type="button" class="btn btn-primary" onClick={save}>Enregistrer</button>
      {ev && <button type="button" class="btn btn-danger" onClick={async () => { if (confirm(`Supprimer « ${ev.title} » ?`)) { await removeEvent(ev.id); close(); } }}><Icon name="trash" /> Supprimer l’événement</button>}
    </Shell>
  );
}

// Champ d'adresse avec suggestions (OpenStreetMap, via le serveur).
function AddressInput({ value, onChange }: { value: string; onChange: (v: string, now?: boolean) => void }) {
  const [sugg, setSugg] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const tm = useRef<any>(null), seq = useRef(0);
  const ask = (q: string) => {
    clearTimeout(tm.current);
    if (q.trim().length < 4) { setSugg([]); return; }
    tm.current = setTimeout(async () => {
      const n = ++seq.current;
      try { const r = await api<string[]>('/geo?q=' + encodeURIComponent(q.trim())); if (n === seq.current) { setSugg(r); setOpen(true); } } catch { /* sans suggestions */ }
    }, 350);
  };
  return (
    <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <input class="input" style={{ width: '100%' }} value={value} placeholder="Rue, numéro, commune" maxLength={300} autoComplete="off" role="combobox" aria-expanded={open && sugg.length > 0} aria-autocomplete="list"
        onInput={(e: any) => { onChange(e.target.value); ask(e.target.value); }}
        onFocus={() => sugg.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e: any) => { if (e.key === 'Escape') setOpen(false); }} />
      {open && sugg.length > 0 && (
        <div class="addr-list" role="listbox">
          {sugg.map(x => <button type="button" role="option" onMouseDown={(e: any) => e.preventDefault()} onClick={() => { onChange(x, true); setSugg([]); setOpen(false); }}><Icon name="pin" /> <span>{x}</span></button>)}
        </div>
      )}
    </div>
  );
}
