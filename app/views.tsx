// Écrans : connexion, Inbox, Planifier, Aujourd'hui, Réglages.
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Task, Busy, DAY_SHORT, addDays, startOfWeek, startOfDay, sameDay, weekLabel, busyFor, freeSlots, shortSlot, hoursOf, fmtDur, pc, COLORS, COLOR_NAMES, api, isoDay, longDate, ALERTS, alertLabel, DAY_ALERTS, dayAlertLabel } from './lib';
import { useStore, set, get, loadWeek, login, createTask, deleteTask, scheduleTask, goWeek, updateTask, saveProject, saveRule, deleteRule, saveSettings, logout, busyException, toast, fail } from './store';
import { Icon, Logo, TaskTitle, TaskMeta, ProjectPicker, ProjectFilters, matchFilter, SwipeCard, useMedia, useNow } from './ui';
import { Grid } from './grid';
import { SlotSheet, BusyEditor, seriesText } from './panels';
import { supported, standalone, isIOS, currentSub, enablePush, disablePush } from './push';

export function Login() {
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await login(pw); } catch (err: any) { setError(err.message || 'Erreur'); } finally { setBusy(false); }
  };
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px' }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: '340px', display: 'flex', flexDirection: 'column', gap: '14px', alignItems: 'stretch' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
          <Logo size={56} />
          <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 700 }}>Efficace</h1>
        </div>
        <label class="field">Mot de passe
          <input class="input" type="password" autoComplete="current-password" autoFocus value={pw} onInput={(e: any) => setPw(e.target.value)} style={{ height: '44px', fontSize: '15px' }} />
        </label>
        {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: '13px' }}>{error}</div>}
        <button class="btn btn-primary" style={{ height: '44px' }} disabled={busy || !pw}>Entrer</button>
      </form>
    </main>
  );
}

// Ajout rapide
export function QuickAdd({ compact = false, inputRef }: { compact?: boolean; inputRef?: any }) {
  const [title, setTitle] = useState('');
  const [proj, setProj] = useState<string | null>(() => { try { return localStorage.getItem('lastProject') || null; } catch { return null; } });
  const add = () => {
    const t = title.trim(); if (!t) return;
    createTask({ title: t, project_id: proj }); setTitle('');
    try { localStorage.setItem('lastProject', proj || ''); } catch {}
  };
  return (
    <div class={compact ? '' : 'card'} style={{ padding: compact ? 0 : '12px', display: 'flex', flexDirection: 'column', gap: '10px', borderRadius: '14px' }}>
      <label for="quick-add" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>{compact ? 'Ajout rapide' : 'Nouvelle idée ou tâche'}</label>
      <div style={{ display: 'flex', gap: '8px' }}>
        <input id="quick-add" ref={inputRef} class="input" style={compact ? { flex: 1 } : { flex: 1, height: '44px', fontSize: '15px', borderRadius: '10px' }}
          placeholder={compact ? 'Une idée, une tâche…' : 'Ex. : appeler le comptable'} value={title} maxLength={200}
          onInput={(e: any) => setTitle(e.target.value)} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') add(); }} />
        <button type="button" class="btn btn-primary" style={compact ? { width: '38px', padding: 0 } : { height: '44px', borderRadius: '10px' }} onClick={add} aria-label="Ajouter la tâche">
          {compact ? <Icon name="plus" /> : 'Ajouter'}
        </button>
      </div>
      <ProjectPicker value={proj} onChange={setProj} />
    </div>
  );
}

const unplannedList = (tasks: Record<string, Task>, filter: string) =>
  Object.values(tasks).filter(t => !t.start_at && !t.day_date && t.status !== 'done' && matchFilter(filter, t))
    .sort((a, b) => b.priority - a.priority || (a.due_date || '9999').localeCompare(b.due_date || '9999') || b.created_at.localeCompare(a.created_at));

// INBOX
export function Inbox({ desktop }: { desktop: boolean }) {
  const s = useStore();
  const [slotFor, setSlotFor] = useState<string | null>(null);
  const list = unplannedList(s.tasks, s.filter);
  return (
    <div style={{ maxWidth: desktop ? '720px' : undefined, margin: desktop ? '24px auto' : undefined, width: '100%', padding: desktop ? '0 24px' : 0, display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <QuickAdd inputRef={(el: HTMLInputElement) => ((window as any).__quick = el)} />
      <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '2px' }}><ProjectFilters withCarried /></div>
      <h2 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-muted)', margin: '0 4px' }}>Dans l’inbox · {list.length}</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {list.map(t => desktop ? (
          <button type="button" class="tcard" onClick={() => set({ detail: t.id })}><TaskTitle t={t} /><TaskMeta t={t} projects={s.projects} /></button>
        ) : (
          <SwipeCard onRight={() => setSlotFor(t.id)} onLeft={() => deleteTask(t.id)} onOpen={() => set({ detail: t.id })}>
            <div class="row"><span class="dot" style={{ width: '10px', height: '10px', background: pc(s.projects.find(p => p.id === t.project_id)?.color || 'gray').dot }} />
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}><span class="title"><TaskTitle t={t} /></span><TaskMeta t={t} projects={s.projects} showProject={true} /></span>
            </div>
          </SwipeCard>
        ))}
        {!list.length && <p class="muted" style={{ textAlign: 'center', fontSize: '14px' }}>Rien ici. Ajoute une idée ci-dessus.</p>}
      </div>
      {!desktop && list.length > 0 && <p class="muted" style={{ fontSize: '12px', margin: '0 4px' }}>Glisse une tâche vers la droite pour la planifier, vers la gauche pour la supprimer.</p>}
      {slotFor && <SlotSheet id={slotFor} onClose={() => setSlotFor(null)} />}
    </div>
  );
}

// PLANIFIER (ordinateur)
export function PlanDesktop({ onBusy }: { onBusy: (b: Busy) => void }) {
  const s = useStore();
  const list = unplannedList(s.tasks, s.filter);
  const total = list.reduce((a, t) => a + (t.estimate_min || 60), 0);
  const ws = s.week, we = addDays(ws, 7);
  const planned = Object.values(s.tasks).filter(t => t.start_at && new Date(t.start_at) >= ws && new Date(t.start_at) < we);
  const plannedMin = planned.reduce((a, t) => a + (new Date(t.end_at!).getTime() - new Date(t.start_at!).getTime()) / 60000, 0);
  const sel = s.selected ? s.tasks[s.selected] : null;
  const [over, setOver] = useState(false);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', flex: 1, minHeight: 0 }}>
      <aside aria-label="Tâches à planifier" style={{ flex: '1 1 300px', maxWidth: '100%', padding: '20px', background: over ? 'var(--accent-soft-2)' : 'var(--surface)', borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '14px', height: 'calc(100vh - 121px)', overflow: 'auto', position: 'sticky', top: '121px' }}
        onDragOver={(e: DragEvent) => { const id = (window as any).__drag; if (id && (get().tasks[id]?.start_at || get().tasks[id]?.day_date)) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e: DragEvent) => { e.preventDefault(); setOver(false); const id = (window as any).__drag; if (id) updateTask(id, { start_at: null, end_at: null, day_date: null } as any); }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>À planifier</h1>
          <span style={{ fontSize: '12px', fontWeight: 600, background: 'var(--accent-soft)', color: 'var(--accent-strong)', padding: '2px 8px', borderRadius: '999px' }}>{list.length}</span>
          <span class="muted" style={{ marginLeft: 'auto', fontSize: '13px' }}>{fmtDur(total) || '0 h'} au total</span>
        </div>
        <QuickAdd compact inputRef={(el: HTMLInputElement) => ((window as any).__quick = el)} />
        <div style={{ fontSize: '13px', lineHeight: 1.45, padding: '10px 12px', borderRadius: '8px', background: sel ? 'var(--accent-soft)' : 'var(--bg)', color: sel ? 'var(--accent-strong)' : 'var(--text-muted)' }}>
          {sel ? `Clique sur un créneau du calendrier pour placer « ${sel.title} ». Échap pour annuler.` : 'Glisse une tâche dans le calendrier, ou clique-la puis clique un créneau. Glisse un bloc ici pour le retirer du calendrier.'}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {list.map(t => (
            <button type="button" class={'tcard' + (s.selected === t.id ? ' sel' : '')} draggable aria-pressed={s.selected === t.id}
              onDragStart={(e: DragEvent) => { (window as any).__drag = t.id; e.dataTransfer!.setData('text/plain', t.id); e.dataTransfer!.effectAllowed = 'move'; }}
              onDragEnd={() => ((window as any).__drag = undefined)}
              onClick={() => set({ selected: s.selected === t.id ? null : t.id })} onDblClick={() => set({ detail: t.id })}>
              <TaskTitle t={t} /><TaskMeta t={t} projects={s.projects} />
            </button>
          ))}
          {!list.length && <p class="muted" style={{ fontSize: '13px' }}>Tout est planifié.</p>}
        </div>
        <div style={{ marginTop: 'auto', paddingTop: '12px', borderTop: '1px solid var(--border)', fontSize: '13px', display: 'flex', justifyContent: 'space-between' }} class="muted">
          <span>Planifié cette semaine</span><strong style={{ color: 'var(--text)' }}>{fmtDur(Math.round(plannedMin)) || '0 h'}</strong>
        </div>
      </aside>
      <section aria-label="Calendrier de la semaine" style={{ flex: '999 1 560px', minWidth: 0 }}>
        <Grid start={ws} days={7} hourH={44} mode="plan" height="calc(100vh - 121px)" minWidth={760} onBusy={onBusy} />
      </section>
    </div>
  );
}

// PLANIFIER (téléphone)
export function PlanMobile({ onBusy }: { onBusy: (b: Busy) => void }) {
  const s = useStore();
  const [slotFor, setSlotFor] = useState<string | null>(null);
  const [week, setWeek] = useState(false);
  const list = unplannedList(s.tasks, s.filter);
  const busy = busyFor(s.rules, s.excs, startOfDay(new Date()), 14);
  const all = Object.values(s.tasks);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="seg" style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-current={!week ? 'page' : undefined} onClick={() => setWeek(false)}>À planifier</button>
        <button type="button" aria-current={week ? 'page' : undefined} onClick={() => setWeek(true)}>Voir la semaine</button>
      </div>
      {week ? (
        <div class="card" style={{ overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px' }}>
            <button type="button" class="btn btn-icon" aria-label="Semaine précédente" onClick={() => goWeek(addDays(s.week, -7))}><Icon name="left" /></button>
            <span style={{ flex: 1, textAlign: 'center', fontSize: '14px', fontWeight: 600 }}>{weekLabel(s.week)}</span>
            <button type="button" class="btn btn-icon" aria-label="Semaine suivante" onClick={() => goWeek(addDays(s.week, 7))}><Icon name="right" /></button>
          </div>
          <Grid start={s.week} days={7} hourH={40} mode="plan" height="calc(100vh - 290px)" minWidth={760} onBusy={onBusy} />
        </div>
      ) : (
        <>
          <p class="muted" style={{ fontSize: '13px', margin: '0 4px' }}>Choisis un créneau libre pour chaque tâche. Sur ordinateur, tu as la vue semaine complète.</p>
          {list.map(t => {
            const slots = freeSlots(t.estimate_min || 60, busy, all, s.gridStart, s.gridEnd, 3);
            return (
              <SwipeCard onRight={() => setSlotFor(t.id)} onLeft={() => deleteTask(t.id)} onOpen={() => set({ detail: t.id })}>
                <div class="row"><span class="dot" style={{ width: '10px', height: '10px', background: pc(s.projects.find(p => p.id === t.project_id)?.color || 'gray').dot }} />
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}><span class="title"><TaskTitle t={t} /></span><TaskMeta t={t} projects={s.projects} /></span>
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} onPointerDown={(e) => e.stopPropagation()}>
                  {slots.map(d => <button type="button" class="slot" onClick={() => scheduleTask(t.id, d, true)}>{shortSlot(d)}</button>)}
                  <button type="button" class="slot" onClick={() => setSlotFor(t.id)}>Autre…</button>
                </div>
              </SwipeCard>
            );
          })}
          {!list.length && <p class="muted" style={{ textAlign: 'center', fontSize: '14px' }}>Tout est planifié.</p>}
        </>
      )}
      {slotFor && <SlotSheet id={slotFor} onClose={() => setSlotFor(null)} />}
    </div>
  );
}

// AUJOURD'HUI
export function Today({ desktop, onBusy }: { desktop: boolean; onBusy: (b: Busy) => void }) {
  const s = useStore();
  const now = useNow();
  const today = startOfDay(now);
  const [day, setDay] = useState(() => { const f = get().focusDay; if (!f) return today; const [y, mo, d] = f.split('-').map(Number); return new Date(y, mo - 1, d); });
  useEffect(() => { const f = get().focusDay; if (f) { set({ focusDay: null }); const [y, mo, d] = f.split('-').map(Number); const dd = new Date(y, mo - 1, d); if (!sameDay(dd, today)) loadWeek(startOfWeek(dd)); } }, []);
  const isToday = sameDay(day, today);
  const pickDay = (d: Date) => { setDay(d); const ws = startOfWeek(d); if (!Object.values(get().tasks).some(t => t.start_at && sameDay(new Date(t.start_at), d))) loadWeek(ws); };
  const strip = Array.from({ length: 14 }, (_, i) => addDays(today, i - 1));
  const todays = Object.values(s.tasks).filter(t => t.start_at && sameDay(new Date(t.start_at), day));
  const done = todays.filter(t => t.status === 'done').length;
  const leftMin = todays.filter(t => t.status !== 'done').reduce((a, t) => a + Math.max(0, (new Date(t.end_at!).getTime() - Math.max(isToday ? now.getTime() : 0, new Date(t.start_at!).getTime())) / 60000), 0);
  const carriedToday = Object.values(s.tasks).filter(t => t.carried_over && t.carried_over_at && sameDay(new Date(t.carried_over_at), today) && !t.start_at);
  return (
    <div class={desktop ? '' : 'today-m'} style={{ maxWidth: desktop ? '760px' : undefined, margin: desktop ? '24px auto' : undefined, width: '100%', padding: desktop ? '0 24px' : 0, display: 'flex', flexDirection: 'column', gap: desktop ? '14px' : '10px' }}>
      {desktop && <div><div class="muted" style={{ fontSize: '13px', fontWeight: 500 }}>{longDate(day)}</div><h1 style={{ margin: '4px 0 0', fontSize: '26px', fontWeight: 700 }}>{isToday ? 'Aujourd’hui' : longDate(day)}</h1></div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <button type="button" class="btn btn-icon" aria-label="Jour précédent" onClick={() => pickDay(addDays(day, -1))}><Icon name="left" /></button>
        <div class="daystrip" role="group" aria-label="Choisir un jour">
          {strip.map(d => {
            const on = sameDay(d, day), isT = sameDay(d, today);
            return (
              <button type="button" class="daychip" aria-pressed={on} onClick={() => pickDay(d)} ref={(el) => { if (el && on) el.scrollIntoView({ block: 'nearest', inline: 'center' }); }}>
                <span class="n">{isT ? 'Auj.' : DAY_SHORT[(d.getDay() + 6) % 7]}</span><span class="d">{d.getDate()}</span>
                {s.events.some(e => e.start_date <= isoDay(d) && e.end_date >= isoDay(d)) && <span class="ev-dot" aria-label="Événement" />}
              </button>
            );
          })}
        </div>
        <button type="button" class="btn btn-icon" aria-label="Jour suivant" onClick={() => pickDay(addDays(day, 1))}><Icon name="right" /></button>
      </div>
      {!isToday && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 'none' }}><span style={{ flex: 1, fontSize: '15px', fontWeight: 600 }}>{longDate(day)}</span><button type="button" class="btn" style={{ minHeight: '36px' }} onClick={() => pickDay(today)}>Aujourd’hui</button></div>}
      {isToday && carriedToday.length > 0 && !s.carriedBannerClosed && (
        <div class="banner" role="status">
          <span style={{ flex: 1 }}>{carriedToday.length === 1 ? '1 tâche non terminée est revenue' : `${carriedToday.length} tâches non terminées sont revenues`} dans l’Inbox.</span>
          <button type="button" onClick={() => { set({ filter: 'carried' }); history.pushState(null, '', '/inbox'); dispatchEvent(new PopStateEvent('popstate')); }}>Voir</button>
          <button type="button" aria-label="Fermer" onClick={() => set({ carriedBannerClosed: true })}><Icon name="x" size={14} /></button>
        </div>
      )}
      {desktop ? (
        <div style={{ display: 'flex', gap: '8px' }}>
          <div class="card" style={{ flex: 1, padding: '10px 12px' }}><div class="muted" style={{ fontSize: '12px' }}>{isToday ? 'Tâches du jour' : 'Tâches prévues'}</div><div style={{ fontSize: '18px', fontWeight: 700 }}>{done} / {todays.length} faites</div></div>
          <div class="card" style={{ flex: 1, padding: '10px 12px' }}><div class="muted" style={{ fontSize: '12px' }}>{isToday ? 'Temps planifié restant' : 'Temps planifié'}</div><div style={{ fontSize: '18px', fontWeight: 700 }}>{fmtDur(Math.round(leftMin / 15) * 15) || '0 h'}</div></div>
        </div>
      ) : (
        <div class="muted" style={{ display: 'flex', gap: '12px', fontSize: '13px', padding: '0 4px', flex: 'none' }}>
          <span><strong style={{ color: 'var(--text)' }}>{done} / {todays.length}</strong> faites</span>
          <span><strong style={{ color: 'var(--text)' }}>{fmtDur(Math.round(leftMin / 15) * 15) || '0 h'}</strong> {isToday ? 'restantes' : 'planifiées'}</span>
        </div>
      )}
      <div class="card" style={desktop ? { overflow: 'hidden' } : { overflow: 'hidden', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <Grid start={day} days={1} hourH={desktop ? 48 : 44} mode="today" showHead={false} height={desktop ? 'calc(100vh - 290px)' : '100%'} onBusy={onBusy} />
      </div>
      {desktop && <p class="muted" style={{ fontSize: '12px', margin: '0 4px' }}>Clique une tâche pour l’ouvrir : statut, heures, clôture.</p>}
    </div>
  );
}

// RÉGLAGES
export function Settings({ theme, setTheme }: { theme: string; setTheme: (t: string) => void }) {
  const s = useStore();
  const [newProj, setNewProj] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const section = (title: string, children: any) => (
    <section class="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>{title}</h2>{children}
    </section>
  );
  const hoursOpts = Array.from({ length: 25 }, (_, i) => i);
  const skipped = s.excs.filter(e => e.date >= isoDay(new Date()));
  return (
    <div style={{ maxWidth: '720px', margin: '0 auto', width: '100%', padding: '16px 0', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {section('Affichage', <>
        <label class="field">Thème
          <select class="input" value={theme} onChange={(e: any) => setTheme(e.target.value)}>
            <option value="dark">Sombre</option><option value="light">Clair</option><option value="system">Comme l’appareil</option>
          </select>
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
          <label class="field">Début de la grille
            <select class="input" value={String(s.gridStart)} onChange={(e: any) => saveSettings({ grid_start: Number(e.target.value) })}>
              {hoursOpts.filter(h => h < s.gridEnd).map(h => <option value={String(h)}>{h}:00</option>)}
            </select>
          </label>
          <label class="field">Fin de la grille
            <select class="input" value={String(s.gridEnd)} onChange={(e: any) => saveSettings({ grid_end: Number(e.target.value) })}>
              {hoursOpts.filter(h => h > s.gridStart).map(h => <option value={String(h)}>{h === 24 ? 'minuit' : h + ':00'}</option>)}
            </select>
          </label>
        </div>
      </>)}

      {section('Notifications', <Notifications />)}

      {section('Événements', <>
        <p class="muted" style={{ margin: 0, fontSize: '13px' }}>Vacances, jours fériés… Un ou plusieurs jours, mis en évidence dans l’agenda. Par défaut, le travail est retiré ces jours-là.</p>
        {s.events.filter(e => e.end_date >= isoDay(new Date())).map(e => (
          <button type="button" class="card" style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px', textAlign: 'left', background: 'var(--bg)', font: 'inherit', color: 'inherit', cursor: 'pointer' }} onClick={() => set({ eventDialog: { ev: e } })}>
            <span class="dot" style={{ width: '10px', height: '10px', background: '#F59E0B' }} />
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ fontWeight: 600 }}>{e.title}</span><span class="muted" style={{ display: 'block', fontSize: '13px' }}>{evRange(e.start_date, e.end_date)}{e.skip_work ? ' · sans travail' : ''}</span></span>
            <Icon name="right" />
          </button>
        ))}
        <button type="button" class="btn" onClick={() => set({ eventDialog: {} })}><Icon name="plus" /> Ajouter un événement</button>
      </>)}

      {section('Tâches récurrentes', <>
        <p class="muted" style={{ margin: 0, fontSize: '13px' }}>Des tâches normales, avec leur projet, recréées chaque semaine ou chaque mois : coiffeur, facturation… Sur téléphone, tu peux aussi toucher une case vide de l’agenda.</p>
        {s.series.map(se => {
          const pr = s.projects.find(p => p.id === se.project_id);
          return <button type="button" class="card" style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px', textAlign: 'left', background: 'var(--bg)', font: 'inherit', color: 'inherit', cursor: 'pointer' }} onClick={() => set({ seriesDialog: { series: se } })}>
            <span class="dot" style={{ width: '10px', height: '10px', background: pc(pr?.color || 'gray').dot }} />
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ fontWeight: 600 }}>{se.title}</span><span class="muted" style={{ display: 'block', fontSize: '13px' }}>{pr?.name || 'Général'} · {seriesText(se)}</span></span>
            <Icon name="right" />
          </button>;
        })}
        <button type="button" class="btn" onClick={() => set({ seriesDialog: {} })}><Icon name="plus" /> Ajouter une tâche récurrente</button>
      </>)}

      {section('Créneaux indisponibles', <>
        <p class="muted" style={{ margin: 0, fontSize: '13px' }}>Ce qui bloque l’agenda chaque semaine, comme le travail. Pour un jour précis, touche le bloc gris dans le calendrier.</p>
        {s.rules.map(r => <RuleEditor key={r.id} r={r} />)}
        <button type="button" class="btn" onClick={() => set({ ruleDialog: {} })}><Icon name="plus" /> Ajouter un créneau</button>
        {skipped.length > 0 && <>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Jours modifiés à venir</div>
          {skipped.map(e => {
            const r = s.rules.find(x => x.id === e.rule_id); const [y, m, d] = e.date.split('-').map(Number);
            return <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
              <span style={{ flex: 1 }}>{r?.label} · {longDate(new Date(y, m - 1, d))} · {e.kind === 'skip' ? 'supprimé' : `${e.start_time} – ${e.end_time}`}</span>
              <button type="button" class="btn" onClick={() => busyException(e.rule_id, { date: e.date, kind: 'reset' })}>Rétablir</button>
            </div>;
          })}
        </>}
      </>)}

      {section('Projets', <>
        {s.projects.map(p => (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '8px', alignItems: 'center', opacity: p.archived_at ? 0.6 : 1, paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
            <span style={{ display: 'flex', gap: '8px', alignItems: 'center', gridColumn: '1 / -1' }}><span class="dot" style={{ width: '12px', height: '12px', background: pc(p.color).dot }} />
            <input class="input" style={{ flex: 1 }} value={p.name} aria-label="Nom du projet" onChange={(e: any) => e.target.value.trim() && saveProject(p.id, { name: e.target.value })} /></span>
            <select class="input" value={p.color} aria-label="Couleur" onChange={(e: any) => saveProject(p.id, { color: e.target.value })}>
              {COLORS.map(c => <option value={c}>{COLOR_NAMES[c]}</option>)}
            </select>
            <button type="button" class="btn" onClick={() => saveProject(p.id, { archived: !p.archived_at })}>{p.archived_at ? 'Restaurer' : 'Archiver'}</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: '8px' }}>
          <input class="input" style={{ flex: 1 }} placeholder="Nouveau projet" value={newProj} onInput={(e: any) => setNewProj(e.target.value)} />
          <button type="button" class="btn btn-primary" onClick={() => { if (newProj.trim()) { saveProject(null, { name: newProj.trim(), color: COLORS[(s.projects.length) % COLORS.length] }); setNewProj(''); } }}>Ajouter</button>
        </div>
      </>)}

      {section('Compte', <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '10px' }}>
          <label class="field">Mot de passe actuel<input class="input" type="password" autoComplete="current-password" value={pw.current} onInput={(e: any) => setPw({ ...pw, current: e.target.value })} /></label>
          <label class="field">Nouveau mot de passe (12 caractères min.)<input class="input" type="password" autoComplete="new-password" value={pw.next} onInput={(e: any) => setPw({ ...pw, next: e.target.value })} /></label>
        </div>
        <button type="button" class="btn" disabled={!pw.current || pw.next.length < 12} onClick={async () => { try { await api('/password', { method: 'POST', body: pw }); setPw({ current: '', next: '' }); toast({ text: 'Mot de passe changé.' }); } catch (e) { fail(e); } }}>Changer le mot de passe</button>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" class="btn" onClick={() => logout(false)}>Se déconnecter</button>
          <button type="button" class="btn btn-danger" onClick={() => { if (confirm('Déconnecter tous les appareils ?')) logout(true); }}>Déconnecter tous les appareils</button>
        </div>
      </>)}
    </div>
  );
}

function RuleEditor({ r }: { r: any }) {
  const days = r.weekdays.split(',');
  const toggle = (d: string) => { const n = days.includes(d) ? days.filter((x: string) => x !== d) : [...days, d].sort(); if (n.length) saveRule(r.id, { weekdays: n.join(',') }); };
  return (
    <div class="card" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px', background: 'var(--bg)' }}>
      <div style={{ display: 'flex', gap: '8px' }}>
        <input class="input" style={{ flex: 1 }} value={r.label} aria-label="Nom" onChange={(e: any) => e.target.value.trim() && saveRule(r.id, { label: e.target.value })} />
        <button type="button" class="btn btn-icon btn-danger" aria-label="Supprimer ce créneau" onClick={() => { if (confirm(`Supprimer « ${r.label} » ?`)) deleteRule(r.id); }}><Icon name="trash" /></button>
      </div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} role="group" aria-label="Jours">
        {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((n, i) => <button type="button" class="chip" aria-pressed={days.includes(String(i + 1))} onClick={() => toggle(String(i + 1))}>{n}</button>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        <label class="field">Début<input class="input" type="time" step={900} value={r.start_time} onChange={(e: any) => saveRule(r.id, { start_time: e.target.value })} /></label>
        <label class="field">Fin<input class="input" type="time" step={900} value={r.end_time} onChange={(e: any) => saveRule(r.id, { end_time: e.target.value })} /></label>
      </div>
      <label class="field">Alerte
        <select class="input" value={String(r.alert_min ?? -1)} onChange={(e: any) => { const v = Number(e.target.value); saveRule(r.id, { alert_min: v < 0 ? null : v }); }}>
          {ALERTS.map(m => <option value={String(m)}>{alertLabel(m)}</option>)}
        </select>
      </label>
    </div>
  );
}

function Notifications() {
  const s = useStore();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { currentSub().then(x => setOn(!!x)).catch(() => setOn(false)); }, []);
  const run = async (f: () => Promise<any>, ok: string) => { setBusy(true); try { await f(); toast({ text: ok }); } catch (e: any) { fail(e); } finally { setBusy(false); } };
  const pick = (k: 'alert1_default' | 'alert2_default', v: number, label: string) => (
    <label class="field">{label}
      <select class="input" value={String(v)} onChange={(e: any) => saveSettings({ [k]: Number(e.target.value) })}>
        {ALERTS.map(m => <option value={String(m)}>{alertLabel(m)}</option>)}
      </select>
    </label>
  );
  return <>
    <p class="muted" style={{ margin: 0, fontSize: '13px' }}>Une alerte sur le téléphone avant chaque tâche planifiée, comme les événements du calendrier. Chaque tâche peut avoir ses propres alertes dans son détail.</p>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
      {pick('alert1_default', s.alert1Default, 'Alerte par défaut')}
      {pick('alert2_default', s.alert2Default, '2e alerte par défaut')}
    </div>
    <label class="field">Tâches sans heure : alerte ce jour-là à
      <select class="input" value={String(s.dayAlertDefault)} onChange={(e: any) => saveSettings({ day_alert_default: Number(e.target.value) })}>
        {DAY_ALERTS.map(m => <option value={String(m)}>{dayAlertLabel(m)}</option>)}
      </select>
    </label>
    {isIOS() && !standalone() ? (
      <div class="banner">Sur iPhone, les notifications marchent seulement depuis l’app installée : ouvre Efficace depuis son icône sur l’écran d’accueil, puis reviens ici.</div>
    ) : !supported() ? (
      <div class="banner">Cet appareil ou ce navigateur ne gère pas les notifications push.</div>
    ) : (
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: '14px', flex: '1 1 160px' }}>{on === null ? '…' : on ? 'Activées sur cet appareil' : 'Pas activées sur cet appareil'}</span>
        {on ? <>
          <button type="button" class="btn" disabled={busy} onClick={() => run(() => api('/push/test', { method: 'POST' }), 'Notification de test envoyée.')}>Envoyer un test</button>
          <button type="button" class="btn" disabled={busy} onClick={() => run(async () => { await disablePush(); setOn(false); }, 'Notifications désactivées sur cet appareil.')}>Désactiver</button>
        </> : <button type="button" class="btn btn-primary" disabled={busy || on === null} onClick={() => run(async () => { await enablePush(); setOn(true); }, 'Notifications activées.')}>Activer sur cet appareil</button>}
      </div>
    )}
  </>;
}

const fmtDay = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return longDate(new Date(y, m - 1, dd)); };
export const evRange = (a: string, b: string) => a === b ? fmtDay(a) : `du ${fmtDay(a).toLowerCase()} au ${fmtDay(b).toLowerCase()}`;
