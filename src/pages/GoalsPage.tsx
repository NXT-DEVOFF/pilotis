import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CircleAlert,
  Flag,
  Layers,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Target,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { Milestone, Objective, Phase, ProjectSummary, Risk } from '@shared/types';
import { RISK_STATUSES, RISK_TYPES, TASK_CATEGORIES } from '@shared/constants';
import { addDays, formatDate, relativeDayLabel, todayStr } from '@shared/date';
import {
  ActionMenu,
  ColorSwatches,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  PageHeader as _PH,
  Pill,
  ProgressBar,
  Spinner,
  Tabs,
  cx,
} from '../components/ui';
import { PHASE_COLORS, riskScoreColor, riskScoreTone } from '../lib/palette';

type TabId = 'milestones' | 'phases' | 'objectives' | 'risks';

interface MilestoneForm {
  id?: number;
  projectId: string;
  name: string;
  description: string;
  targetDate: string;
  importance: number;
  reached: boolean;
}
interface PhaseForm {
  id?: number;
  projectId: string;
  name: string;
  description: string;
  weight: number;
  startDate: string;
  endDate: string;
  color: string;
}
interface RiskForm {
  id?: number;
  projectId: string;
  title: string;
  description: string;
  type: string;
  probability: number;
  impact: number;
  status: string;
  cause: string;
  solution: string;
  dueDate: string;
}

function riskLevel(score: number): string {
  if (score >= 15) return 'Critique';
  if (score >= 9) return 'Élevé';
  if (score >= 4) return 'Modéré';
  return 'Faible';
}
function riskToInput(r: Risk, overrides: Partial<Risk> = {}) {
  const m = { ...r, ...overrides };
  return {
    id: m.id,
    projectId: m.projectId,
    taskId: m.taskId,
    title: m.title,
    description: m.description,
    type: m.type,
    probability: m.probability,
    impact: m.impact,
    status: m.status,
    cause: m.cause,
    solution: m.solution,
    dueDate: m.dueDate,
  };
}

export function GoalsPage() {
  const { dataVersion, refresh, projectsLite, toast, confirm, openProject, params, settings } = useApp();
  const [tab, setTab] = useState<TabId>('milestones');
  const [loading, setLoading] = useState(true);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [phases, setPhases] = useState<(Phase & { projectName?: string; projectColor?: string })[]>([]);
  const [objectives, setObjectives] = useState<Objective[]>([]);
  const [risks, setRisks] = useState<Risk[]>([]);
  const [projectFilter, setProjectFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [highlightId, setHighlightId] = useState<number | null>(null);

  // Filtres spécifiques
  const [msFilter, setMsFilter] = useState('all');
  const [objPeriod, setObjPeriod] = useState('all');
  const [riskType, setRiskType] = useState('all');
  const [riskStatus, setRiskStatus] = useState('open_all');
  const [matrixCell, setMatrixCell] = useState<{ p: number; i: number } | null>(null);

  // Formulaires
  const [msModal, setMsModal] = useState<MilestoneForm | null>(null);
  const [phaseModal, setPhaseModal] = useState<PhaseForm | null>(null);
  const [riskModal, setRiskModal] = useState<RiskForm | null>(null);
  const [objTitle, setObjTitle] = useState('');
  const [objPeriodNew, setObjPeriodNew] = useState<'day' | 'week'>('day');
  const [objDate, setObjDate] = useState(todayStr());
  const [objProject, setObjProject] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [m, ph, o, r] = await Promise.all([api['milestones.list'](), api['phases.listAll'](), api['objectives.list'](), api['risks.list']()]);
      setMilestones(m);
      setPhases(ph);
      setObjectives(o);
      setRisks(r);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(milestones.length === 0 && phases.length === 0 && risks.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  useEffect(() => {
    const f = params.filter ?? '';
    if (params.projectId != null) setProjectFilter(String(params.projectId));
    if (f.startsWith('goal:')) {
      const id = Number(f.slice(5));
      setHighlightId(id);
      const ms = milestones.find((m) => m.id === id);
      if (ms) setTab('milestones');
      else if (objectives.some((o) => o.id === id)) setTab('objectives');
      window.setTimeout(() => document.getElementById(`goal-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.filter, params.projectId, milestones.length, objectives.length]);

  const projectName = (id: number | null | undefined) => projectsLite.find((p) => p.id === id)?.name ?? 'Projet archivé';

  // ------------------------------------------------------------------ Jalons
  const filteredMilestones = useMemo(() => {
    const q = search.trim().toLowerCase();
    return milestones
      .filter((m) => {
        if (projectFilter !== 'all' && m.projectId !== Number(projectFilter)) return false;
        if (q && !`${m.name} ${m.description} ${m.projectName ?? ''}`.toLowerCase().includes(q)) return false;
        if (msFilter === 'reached' && m.status !== 'reached') return false;
        if (msFilter === 'pending' && (m.status === 'reached' || m.isLate)) return false;
        if (msFilter === 'late' && !(m.isLate && m.status !== 'reached')) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'reached' ? 1 : -1;
        return (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999');
      });
  }, [milestones, projectFilter, search, msFilter]);

  const saveMilestone = async () => {
    if (!msModal || !msModal.name.trim() || !msModal.projectId) return;
    setSaving(true);
    try {
      await api['milestones.save']({
        id: msModal.id,
        projectId: Number(msModal.projectId),
        name: msModal.name.trim(),
        description: msModal.description,
        targetDate: msModal.targetDate || null,
        importance: msModal.importance,
        status: msModal.reached ? 'reached' : 'pending',
      });
      await refresh();
      await load();
      setMsModal(null);
      toast(msModal.id ? 'Jalon mis à jour.' : 'Jalon créé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleMilestone = async (m: Milestone) => {
    try {
      await api['milestones.setReached'](m.id, m.status !== 'reached');
      await refresh();
      await load();
      toast(m.status === 'reached' ? 'Jalon rouvert.' : 'Jalon atteint — félicitations !', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteMilestone = async (m: Milestone) => {
    const ok = await confirm({ title: 'Supprimer ce jalon ?', message: `Le jalon « ${m.name} » sera supprimé définitivement.`, confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    try {
      await api['milestones.delete'](m.id);
      await refresh();
      await load();
      toast('Jalon supprimé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  // ------------------------------------------------------------------ Phases
  const filteredPhases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return phases
      .filter((p) => projectFilter === 'all' || p.projectId === Number(projectFilter))
      .filter((p) => !q || `${p.name} ${p.description} ${p.projectName ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => (a.projectName ?? '').localeCompare(b.projectName ?? '') || a.position - b.position);
  }, [phases, projectFilter, search]);

  const savePhase = async () => {
    if (!phaseModal || !phaseModal.name.trim() || !phaseModal.projectId) return;
    if (phaseModal.startDate && phaseModal.endDate && phaseModal.endDate < phaseModal.startDate) {
      toast('La date de fin de phase ne peut pas précéder sa date de début.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api['phases.save']({
        id: phaseModal.id,
        projectId: Number(phaseModal.projectId),
        name: phaseModal.name.trim(),
        description: phaseModal.description,
        weight: Number(phaseModal.weight) || 1,
        startDate: phaseModal.startDate || null,
        endDate: phaseModal.endDate || null,
        color: phaseModal.color,
      });
      await refresh();
      await load();
      setPhaseModal(null);
      toast(phaseModal.id ? 'Phase mise à jour.' : 'Phase créée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const deletePhase = async (p: Phase) => {
    const ok = await confirm({
      title: 'Supprimer cette phase ?',
      message: `La phase « ${p.name} » sera supprimée. Les tâches rattachées ne sont pas supprimées : elles passent « Sans phase ». La progression du projet est recalculée.`,
      confirmLabel: 'Supprimer la phase',
      danger: true,
    });
    if (!ok) return;
    try {
      await api['phases.delete'](p.id);
      await refresh();
      await load();
      toast('Phase supprimée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  // ------------------------------------------------------------------ Objectifs
  const filteredObjectives = useMemo(() => {
    const q = search.trim().toLowerCase();
    return objectives
      .filter((o) => projectFilter === 'all' || o.projectId === Number(projectFilter))
      .filter((o) => objPeriod === 'all' || o.period === objPeriod)
      .filter((o) => !q || `${o.title} ${o.description} ${o.projectName ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => b.dateRef.localeCompare(a.dateRef) || b.id - a.id);
  }, [objectives, projectFilter, objPeriod, search]);

  const objGroups = useMemo(() => {
    const map = new Map<string, Objective[]>();
    for (const o of filteredObjectives) {
      const arr = map.get(o.dateRef) ?? [];
      arr.push(o);
      map.set(o.dateRef, arr);
    }
    return Array.from(map.entries());
  }, [filteredObjectives]);

  const addObjective = async () => {
    if (!objTitle.trim()) return;
    try {
      await api['objectives.save']({
        title: objTitle.trim(),
        period: objPeriodNew,
        dateRef: objDate,
        projectId: objProject ? Number(objProject) : null,
        completed: 0,
      });
      setObjTitle('');
      await refresh();
      await load();
      toast('Objectif ajouté.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const toggleObjective = async (o: Objective) => {
    try {
      await api['objectives.toggle'](o.id, !o.completed);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteObjective = async (o: Objective) => {
    const ok = await confirm({ title: 'Supprimer cet objectif ?', message: `« ${o.title} » sera supprimé définitivement.`, confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    try {
      await api['objectives.delete'](o.id);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  // ------------------------------------------------------------------ Risques
  const openRisks = useMemo(() => risks.filter((r) => r.status !== 'resolved'), [risks]);
  const matrixRisks = useMemo(
    () => openRisks.filter((r) => projectFilter === 'all' || r.projectId === Number(projectFilter)),
    [openRisks, projectFilter],
  );

  const filteredRisks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return risks
      .filter((r) => {
        if (projectFilter !== 'all' && r.projectId !== Number(projectFilter)) return false;
        if (riskType !== 'all' && r.type !== riskType) return false;
        if (riskStatus === 'open_all' && r.status === 'resolved') return false;
        if (riskStatus !== 'all' && riskStatus !== 'open_all' && r.status !== riskStatus) return false;
        if (matrixCell && !(r.probability === matrixCell.p && r.impact === matrixCell.i && r.status !== 'resolved')) return false;
        if (q && !`${r.title} ${r.description} ${r.cause} ${r.solution} ${r.projectName ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if ((a.status === 'resolved') !== (b.status === 'resolved')) return a.status === 'resolved' ? 1 : -1;
        return b.probability * b.impact - a.probability * a.impact;
      });
  }, [risks, projectFilter, riskType, riskStatus, matrixCell, search]);

  const saveRisk = async () => {
    if (!riskModal || !riskModal.title.trim() || !riskModal.projectId) return;
    setSaving(true);
    try {
      await api['risks.save']({
        id: riskModal.id,
        projectId: Number(riskModal.projectId),
        title: riskModal.title.trim(),
        description: riskModal.description,
        type: riskModal.type,
        probability: riskModal.probability,
        impact: riskModal.impact,
        status: riskModal.status,
        cause: riskModal.cause,
        solution: riskModal.solution,
        dueDate: riskModal.dueDate || null,
      });
      await refresh();
      await load();
      setRiskModal(null);
      toast(riskModal.id ? 'Risque mis à jour.' : 'Risque enregistré.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const updateRiskStatus = async (r: Risk, status: Risk['status']) => {
    try {
      await api['risks.save'](riskToInput(r, { status }));
      await refresh();
      await load();
      toast(status === 'resolved' ? 'Problème résolu.' : 'Statut mis à jour.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteRisk = async (r: Risk) => {
    const ok = await confirm({ title: 'Supprimer ce risque ?', message: `« ${r.title} » sera supprimé définitivement.`, confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    try {
      await api['risks.delete'](r.id);
      await refresh();
      await load();
      toast('Risque supprimé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const counts = { reached: milestones.filter((m) => m.status === 'reached').length, late: milestones.filter((m) => m.isLate && m.status !== 'reached').length, upcoming: milestones.filter((m) => m.status !== 'reached' && !m.isLate).length };
  const firstProjectId = projectsLite[0]?.id;

  if (loading && milestones.length === 0 && phases.length === 0 && risks.length === 0) {
    return <div className="page-container"><Spinner label="Chargement des objectifs, jalons et risques…" /></div>;
  }

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Pilotage"
        title="Objectifs et jalons"
        subtitle="Phases, jalons, objectifs quotidiens et hebdomadaires, risques et points bloquants : tous les repères qui structurent et sécurisent vos projets."
        icon={Target}
      />

      <Tabs
        className="mb-16"
        active={tab}
        onChange={(id) => { setTab(id as TabId); setMatrixCell(null); }}
        tabs={[
          { id: 'milestones', label: 'Jalons', icon: Flag, count: milestones.length },
          { id: 'phases', label: 'Phases', icon: Layers, count: phases.length },
          { id: 'objectives', label: 'Objectifs', icon: Target, count: objectives.length },
          { id: 'risks', label: 'Risques & blocages', icon: ShieldAlert, count: openRisks.length },
        ]}
      />

      {tab !== 'objectives' && (
        <div className="card mb-16">
          <div className="toolbar wrap">
            <div className="search-box" style={{ flex: '1 1 220px', maxWidth: 320 }}>
              <Search size={15} />
              <input className="input" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="select" style={{ width: 210 }} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
              <option value="all">Tous les projets</option>
              {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {tab === 'milestones' && (
              <select className="select" style={{ width: 175 }} value={msFilter} onChange={(e) => setMsFilter(e.target.value)}>
                <option value="all">Tous les jalons</option>
                <option value="pending">À venir</option>
                <option value="late">En retard</option>
                <option value="reached">Atteints</option>
              </select>
            )}
            {tab === 'risks' && (
              <>
                <select className="select" style={{ width: 170 }} value={riskType} onChange={(e) => setRiskType(e.target.value)}>
                  <option value="all">Tous les types</option>
                  {RISK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <select className="select" style={{ width: 170 }} value={riskStatus} onChange={(e) => setRiskStatus(e.target.value)}>
                  <option value="open_all">Ouverts & surveillés</option>
                  <option value="all">Tous les statuts</option>
                  {RISK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </>
            )}
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginLeft: 'auto' }}
              onClick={() => {
                if (tab === 'milestones') setMsModal({ projectId: projectFilter !== 'all' ? projectFilter : firstProjectId ? String(firstProjectId) : '', name: '', description: '', targetDate: addDays(todayStr(), 14), importance: 3, reached: false });
                else if (tab === 'phases') setPhaseModal({ projectId: projectFilter !== 'all' ? projectFilter : firstProjectId ? String(firstProjectId) : '', name: '', description: '', weight: 1, startDate: '', endDate: '', color: PHASE_COLORS[0] });
                else setRiskModal({ projectId: projectFilter !== 'all' ? projectFilter : firstProjectId ? String(firstProjectId) : '', title: '', description: '', type: 'risk', probability: 3, impact: 3, status: 'open', cause: '', solution: '', dueDate: '' });
              }}
              disabled={projectsLite.length === 0}
            >
              <Plus size={15} /> {tab === 'milestones' ? 'Nouveau jalon' : tab === 'phases' ? 'Nouvelle phase' : 'Nouveau risque'}
            </button>
          </div>
          {tab === 'milestones' && (
            <div className="row wrap gap-8 mt-12">
              <span className="pill pill-soft" style={{ color: '#34d399', backgroundColor: 'rgba(52,211,153,.12)', borderColor: 'rgba(52,211,153,.3)' }}>{counts.reached} atteint(s)</span>
              <span className="pill pill-soft" style={{ color: '#60a5fa', backgroundColor: 'rgba(96,165,250,.12)', borderColor: 'rgba(96,165,250,.3)' }}>{counts.upcoming} à venir</span>
              <span className="pill pill-soft" style={{ color: counts.late > 0 ? '#fb7185' : '#94a3b8', backgroundColor: counts.late > 0 ? 'rgba(251,113,133,.12)' : 'var(--surface-2)', borderColor: 'transparent' }}>{counts.late} en retard</span>
            </div>
          )}
        </div>
      )}

      {projectsLite.length === 0 && tab !== 'objectives' && (
        <div className="card"><EmptyState icon={Flag} title="Créez d’abord un projet" text="Les jalons, phases et risques sont rattachés à un projet. Commencez par créer votre premier projet." /></div>
      )}

      {/* ----------------------------------------------------------- Jalons */}
      {tab === 'milestones' && projectsLite.length > 0 && (
        filteredMilestones.length === 0 ? (
          <div className="card"><EmptyState icon={Flag} title="Aucun jalon" text="Ajoutez des jalons pour marquer les étapes clés de vos projets (livraison, validation, lancement…)." action={<button type="button" className="btn btn-primary" onClick={() => setMsModal({ projectId: projectFilter !== 'all' ? projectFilter : String(firstProjectId), name: '', description: '', targetDate: addDays(todayStr(), 14), importance: 3, reached: false })}><Plus size={15} /> Nouveau jalon</button>} /></div>
        ) : (
          <div className="milestone-list">
            {filteredMilestones.map((m) => {
              const late = m.isLate && m.status !== 'reached';
              return (
                <div key={m.id} id={`goal-${m.id}`} className={cx('card milestone-card', m.status === 'reached' && 'is-reached', late && 'is-late', highlightId === m.id && 'is-highlighted')}>
                  <button type="button" className={cx('check-box', m.status === 'reached' && 'checked')} onClick={() => toggleMilestone(m)} title={m.status === 'reached' ? 'Rouvrir le jalon' : 'Marquer comme atteint'}>
                    {m.status === 'reached' && <Check size={13} />}
                  </button>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row wrap gap-8">
                      <b className="milestone-title">{m.name}</b>
                      <Pill label={m.status === 'reached' ? 'Atteint' : late ? 'En retard' : 'À venir'} color={m.status === 'reached' ? '#34d399' : late ? '#ef4444' : '#60a5fa'} icon={late ? TriangleAlert : Flag} />
                      <span className="muted" style={{ fontSize: 11.5 }}>Importance {m.importance}/5</span>
                    </div>
                    {m.description && <p className="muted clamp-2" style={{ fontSize: 13, marginTop: 4 }}>{m.description}</p>}
                    <div className="row wrap gap-8 mt-8" style={{ fontSize: 12 }}>
                      <button type="button" className="row-link" onClick={() => openProject(m.projectId)}>
                        <span className="project-dot" style={{ backgroundColor: m.projectColor ?? '#64748b' }} /> {m.projectName ?? projectName(m.projectId)}
                      </button>
                      <span className="muted">·</span>
                      <span className={late ? 'danger' : 'muted'}>{m.targetDate ? `${formatDate(m.targetDate, settings.dateFormat)} (${relativeDayLabel(m.targetDate)})` : 'Sans date cible'}</span>
                      {m.reachedAt && <span className="muted">· atteint le {formatDate(m.reachedAt.slice(0, 10), settings.dateFormat)}</span>}
                    </div>
                  </div>
                  <ActionMenu
                    items={[
                      { label: 'Modifier', icon: Pencil, onClick: () => setMsModal({ id: m.id, projectId: String(m.projectId), name: m.name, description: m.description, targetDate: m.targetDate ?? '', importance: m.importance, reached: m.status === 'reached' }) },
                      { label: m.status === 'reached' ? 'Rouvrir' : 'Marquer atteint', icon: Check, onClick: () => toggleMilestone(m) },
                      { label: 'Supprimer', icon: Trash2, danger: true, onClick: () => deleteMilestone(m) },
                    ]}
                  />
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ----------------------------------------------------------- Phases */}
      {tab === 'phases' && projectsLite.length > 0 && (
        filteredPhases.length === 0 ? (
          <div className="card"><EmptyState icon={Layers} title="Aucune phase" text="Structurez vos projets en grandes phases (Préparation, Conception, Développement, Tests, Livraison…) pour piloter l’avancement par étapes." action={<button type="button" className="btn btn-primary" onClick={() => setPhaseModal({ projectId: projectFilter !== 'all' ? projectFilter : String(firstProjectId), name: '', description: '', weight: 1, startDate: '', endDate: '', color: PHASE_COLORS[0] })}><Plus size={15} /> Nouvelle phase</button>} /></div>
        ) : (
          <div className="phase-grid">
            {filteredPhases.map((p) => (
              <div key={p.id} className="card phase-card">
                <div className="row-between">
                  <div className="row gap-8">
                    <span className="phase-color" style={{ backgroundColor: p.color }} />
                    <div>
                      <b>{p.name}</b>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        <button type="button" className="row-link" onClick={() => openProject(p.projectId)}>{p.projectName ?? projectName(p.projectId)}</button> · poids {p.weight}
                      </div>
                    </div>
                  </div>
                  <ActionMenu
                    items={[
                      { label: 'Modifier', icon: Pencil, onClick: () => setPhaseModal({ id: p.id, projectId: String(p.projectId), name: p.name, description: p.description, weight: p.weight, startDate: p.startDate ?? '', endDate: p.endDate ?? '', color: p.color }) },
                      { label: 'Ouvrir le projet', icon: Layers, onClick: () => openProject(p.projectId, 'phases') },
                      { label: 'Supprimer', icon: Trash2, danger: true, onClick: () => deletePhase(p) },
                    ]}
                  />
                </div>
                {p.description && <p className="muted clamp-2" style={{ fontSize: 12.5 }}>{p.description}</p>}
                <div>
                  <div className="row-between" style={{ fontSize: 12 }}>
                    <span className="muted">{p.doneCount ?? 0}/{p.taskCount ?? 0} tâche(s) terminée(s)</span>
                    <b>{Math.round(p.progress ?? 0)} %</b>
                  </div>
                  <ProgressBar value={p.progress ?? 0} color={p.color} height={7} />
                </div>
                <div className="row wrap gap-8 muted" style={{ fontSize: 11.5 }}>
                  {p.startDate && <span>Début : {formatDate(p.startDate, settings.dateFormat)}</span>}
                  {p.endDate && <span>Fin : {formatDate(p.endDate, settings.dateFormat)}</span>}
                  {!p.startDate && !p.endDate && <span>Aucune borne de dates</span>}
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* ----------------------------------------------------------- Objectifs */}
      {tab === 'objectives' && (
        <>
          <div className="card mb-16">
            <div className="card-title mb-4"><Target size={16} /> Ajouter un objectif</div>
            <p className="muted mb-12" style={{ fontSize: 12.5 }}>Les objectifs du jour et de la semaine alimentent le Cockpit, les bilans quotidiens/hebdomadaires et l’indicateur de productivité.</p>
            <div className="row wrap gap-8">
              <div className="search-box grow" style={{ minWidth: 240 }}>
                <Target size={15} />
                <input className="input" placeholder="Ex. Finaliser la page d’accueil, Livrer la version bêta…" value={objTitle} onChange={(e) => setObjTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addObjective()} />
              </div>
              <select className="select" style={{ width: 130 }} value={objPeriodNew} onChange={(e) => setObjPeriodNew(e.target.value as 'day' | 'week')}>
                <option value="day">Quotidien</option>
                <option value="week">Hebdomadaire</option>
              </select>
              <input className="input" type="date" style={{ width: 150 }} value={objDate} onChange={(e) => setObjDate(e.target.value)} />
              <select className="select" style={{ width: 190 }} value={objProject} onChange={(e) => setObjProject(e.target.value)}>
                <option value="">Sans projet</option>
                {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" className="btn btn-primary" onClick={addObjective} disabled={!objTitle.trim()}><Plus size={15} /> Ajouter</button>
            </div>
            <div className="row wrap gap-8 mt-12">
              <button type="button" className={cx('chip-filter', objPeriod === 'all' && 'active')} onClick={() => setObjPeriod('all')}>Tous</button>
              <button type="button" className={cx('chip-filter', objPeriod === 'day' && 'active')} onClick={() => setObjPeriod('day')}>Quotidiens</button>
              <button type="button" className={cx('chip-filter', objPeriod === 'week' && 'active')} onClick={() => setObjPeriod('week')}>Hebdomadaires</button>
              <div className="search-box" style={{ width: 200, marginLeft: 'auto' }}>
                <Search size={13} /><input className="input input-sm" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <select className="select input-sm" style={{ width: 170 }} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
                <option value="all">Tous les projets</option>
                {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>
          {objGroups.length === 0 ? (
            <div className="card"><EmptyState icon={Target} title="Aucun objectif" text="Définissez des objectifs quotidiens ou hebdomadaires pour orienter votre travail et mesurer votre productivité." /></div>
          ) : (
            <div className="stack gap-14">
              {objGroups.map(([dateRef, list]) => (
                <div key={dateRef} className="card">
                  <div className="row-between mb-8">
                    <div className="card-title"><Target size={15} /> {list[0].period === 'day' ? 'Journée' : 'Semaine'} du {formatDate(dateRef, settings.dateFormat)} <span className="muted" style={{ fontWeight: 500 }}>· {dateRef === todayStr() ? 'Aujourd’hui' : relativeDayLabel(dateRef)}</span></div>
                    <span className="muted" style={{ fontSize: 12 }}>{list.filter((o) => o.completed).length}/{list.length} atteint(s)</span>
                  </div>
                  <div className="objective-list">
                    {list.map((o) => (
                      <div key={o.id} id={`goal-${o.id}`} className={cx('objective-row', o.completed && 'is-done', highlightId === o.id && 'is-highlighted')}>
                        <button type="button" className={cx('check-box', o.completed && 'checked')} onClick={() => toggleObjective(o)}>{o.completed && <Check size={12} />}</button>
                        <span className="grow">
                          <span>{o.title}</span>
                          {o.description && <span className="muted clamp-2" style={{ display: 'block', fontSize: 12 }}>{o.description}</span>}
                        </span>
                        <Pill label={o.period === 'day' ? 'Jour' : 'Semaine'} color={o.period === 'day' ? '#60a5fa' : '#a78bfa'} />
                        {o.projectId != null && (
                          <button type="button" className="row-link" onClick={() => openProject(o.projectId!)} style={{ fontSize: 12 }}>
                            <span className="project-dot" style={{ backgroundColor: o.projectColor ?? '#64748b' }} /> {o.projectName ?? projectName(o.projectId)}
                          </button>
                        )}
                        <button type="button" className="icon-btn subtle" onClick={() => deleteObjective(o)} aria-label="Supprimer l’objectif"><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ----------------------------------------------------------- Risques */}
      {tab === 'risks' && projectsLite.length > 0 && (
        <>
          <div className="grid-12 mb-16">
            <div className="card span-5">
              <div className="card-title mb-4"><ShieldAlert size={16} /> Matrice probabilité / impact</div>
              <p className="muted mb-12" style={{ fontSize: 12 }}>Cliquez sur une case pour filtrer les risques correspondants. Les risques résolus ne sont pas comptés.</p>
              <div className="risk-matrix-wrap">
                <div className="risk-matrix-y">Impact →</div>
                <div className="risk-matrix">
                  {[5, 4, 3, 2, 1].map((p) => (
                    <React.Fragment key={p}>
                      <div className="risk-axis-label">{p}</div>
                      {[1, 2, 3, 4, 5].map((i) => {
                        const count = matrixRisks.filter((r) => r.probability === p && r.impact === i).length;
                        const score = p * i;
                        const active = matrixCell?.p === p && matrixCell?.i === i;
                        return (
                          <button
                            key={i}
                            type="button"
                            className={cx('risk-cell', active && 'active', count > 0 && 'has-risk')}
                            title={`Probabilité ${p} × Impact ${i} = ${score} (${riskLevel(score)}) — ${count} risque(s)`}
                            onClick={() => setMatrixCell(active ? null : { p, i })}
                          >
                            {count > 0 ? <b>{count}</b> : <span className="risk-cell-score">{score}</span>}
                          </button>
                        );
                      })}
                    </React.Fragment>
                  ))}
                  <div />
                  {[1, 2, 3, 4, 5].map((i) => <div key={i} className="risk-axis-label bottom">{i}</div>)}
                </div>
              </div>
              <div className="risk-matrix-x">Probabilité →</div>
              <div className="row wrap gap-8 mt-8" style={{ fontSize: 11 }}>
                <span className="row gap-4"><i className="risk-legend-dot" style={{ background: '#34d399' }} /> Faible</span>
                <span className="row gap-4"><i className="risk-legend-dot" style={{ background: '#fbbf24' }} /> Modéré</span>
                <span className="row gap-4"><i className="risk-legend-dot" style={{ background: '#fb923c' }} /> Élevé</span>
                <span className="row gap-4"><i className="risk-legend-dot" style={{ background: '#ef4444' }} /> Critique</span>
              </div>
              {matrixCell && (
                <button type="button" className="btn btn-ghost btn-sm mt-8" onClick={() => setMatrixCell(null)}>Effacer le filtre de matrice (P{matrixCell.p} × I{matrixCell.i})</button>
              )}
            </div>
            <div className="span-7">
              <div className="grid-kpi" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                <div className="card kpi-compact"><span className="kpi-label">Risques ouverts</span><div className="kpi-value">{openRisks.length}</div></div>
                <div className="card kpi-compact"><span className="kpi-label">Critiques (≥ 15)</span><div className="kpi-value danger">{openRisks.filter((r) => r.probability * r.impact >= 15).length}</div></div>
                <div className="card kpi-compact"><span className="kpi-label">Résolus</span><div className="kpi-value success">{risks.filter((r) => r.status === 'resolved').length}</div></div>
              </div>
              <div className="card mt-12">
                <div className="card-title mb-8"><CircleAlert size={15} /> Points bloquants & tâches bloquées</div>
                <p className="muted" style={{ fontSize: 12.5 }}>
                  Les tâches au statut « Bloquée » ou dont les dépendances ne sont pas terminées apparaissent dans le Cockpit et la fiche du projet. Enregistrez ici les problèmes rencontrés (type « Point bloquant ») pour suivre leur cause, la solution envisagée et leur résolution.
                </p>
              </div>
            </div>
          </div>

          {filteredRisks.length === 0 ? (
            <div className="card"><EmptyState icon={ShieldAlert} title="Aucun risque enregistré" text="Identifiez les risques potentiels, les problèmes rencontrés et les points bloquants de vos projets pour les traiter avant qu’ils ne bloquent vos échéances." action={<button type="button" className="btn btn-primary" onClick={() => setRiskModal({ projectId: projectFilter !== 'all' ? projectFilter : String(firstProjectId), title: '', description: '', type: 'risk', probability: 3, impact: 3, status: 'open', cause: '', solution: '', dueDate: '' })}><Plus size={15} /> Nouveau risque</button>} /></div>
          ) : (
            <div className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Risque / problème</th><th>Projet</th><th>Type</th><th>P × I</th><th>Gravité</th><th>Statut</th><th>Échéance</th><th /></tr>
                  </thead>
                  <tbody>
                    {filteredRisks.map((r) => {
                      const score = r.probability * r.impact;
                      return (
                        <tr key={r.id} className={cx(r.status === 'resolved' && 'row-muted')}>
                          <td>
                            <div className="cell-main">{r.title}</div>
                            {r.description && <div className="muted clamp-2" style={{ fontSize: 12 }}>{r.description}</div>}
                            {r.solution && <div style={{ fontSize: 11.5 }} className="muted">Solution : {r.solution}</div>}
                          </td>
                          <td><button type="button" className="row-link" onClick={() => openProject(r.projectId)}><span className="project-dot" style={{ backgroundColor: r.projectColor ?? '#64748b' }} /> {r.projectName ?? projectName(r.projectId)}</button></td>
                          <td>{RISK_TYPES.find((x) => x.value === r.type)?.label ?? r.type}</td>
                          <td className="num">{r.probability} × {r.impact} = <b>{score}</b></td>
                          <td><Pill label={riskLevel(score)} color={riskScoreColor(score)} /></td>
                          <td><Pill label={RISK_STATUSES.find((s) => s.value === r.status)?.label ?? r.status} color={r.status === 'resolved' ? '#34d399' : r.status === 'monitoring' ? '#fbbf24' : '#fb7185'} /></td>
                          <td className={cx('nowrap', r.status !== 'resolved' && r.dueDate && r.dueDate < todayStr() && 'danger')}>{r.dueDate ? formatDate(r.dueDate, settings.dateFormat) : '—'}</td>
                          <td>
                            <ActionMenu
                              items={[
                                { label: 'Modifier', icon: Pencil, onClick: () => setRiskModal({ id: r.id, projectId: String(r.projectId), title: r.title, description: r.description, type: r.type, probability: r.probability, impact: r.impact, status: r.status, cause: r.cause, solution: r.solution, dueDate: r.dueDate ?? '' }) },
                                ...(r.status !== 'resolved' ? [{ label: 'Marquer résolu', icon: Check, onClick: () => updateRiskStatus(r, 'resolved') }] : []),
                                ...(r.status !== 'monitoring' && r.status !== 'resolved' ? [{ label: 'Mettre sous surveillance', icon: ShieldAlert, onClick: () => updateRiskStatus(r, 'monitoring') }] : []),
                                ...(r.status !== 'open' ? [{ label: 'Rouvrir', icon: CircleAlert, onClick: () => updateRiskStatus(r, 'open') }] : []),
                                { label: 'Supprimer', icon: Trash2, danger: true, onClick: () => deleteRisk(r), divider: true },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ----------------------------------------------------------- Modales */}
      {msModal && (
        <Modal
          title={msModal.id ? 'Modifier le jalon' : 'Nouveau jalon'}
          icon={Flag}
          size="md"
          onClose={() => setMsModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setMsModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={saveMilestone} disabled={saving || !msModal.name.trim() || !msModal.projectId}>{saving ? 'Enregistrement…' : msModal.id ? 'Enregistrer' : 'Créer le jalon'}</button>
            </>
          }
        >
          <div className="stack gap-14">
            <div className="form-grid">
              <Field label="Projet" required>
                <select className="select" value={msModal.projectId} onChange={(e) => setMsModal({ ...msModal, projectId: e.target.value })}>
                  <option value="">Sélectionner un projet…</option>
                  {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Date cible">
                <input className="input" type="date" value={msModal.targetDate} onChange={(e) => setMsModal({ ...msModal, targetDate: e.target.value })} />
              </Field>
              <Field label="Nom du jalon" required className="full">
                <input className="input" value={msModal.name} onChange={(e) => setMsModal({ ...msModal, name: e.target.value })} placeholder="Ex. Validation de la maquette, Mise en ligne…" autoFocus />
              </Field>
              <Field label="Description" className="full">
                <textarea className="textarea" rows={3} value={msModal.description} onChange={(e) => setMsModal({ ...msModal, description: e.target.value })} placeholder="Contexte, livrable attendu, critères de validation…" />
              </Field>
              <Field label={`Importance : ${msModal.importance}/5`}>
                <div className="range-row">
                  <input type="range" min={1} max={5} step={1} value={msModal.importance} onChange={(e) => setMsModal({ ...msModal, importance: Number(e.target.value) })} />
                  <span className="range-value">{msModal.importance}/5</span>
                </div>
              </Field>
              <Field label="Statut">
                <label className="checkbox-row" style={{ height: 38 }}>
                  <input type="checkbox" checked={msModal.reached} onChange={(e) => setMsModal({ ...msModal, reached: e.target.checked })} /> Jalon atteint
                </label>
              </Field>
            </div>
            <p className="widget-note">Les jalons en retard et non atteints pénalisent l’indicateur de santé du projet. Les atteindre déclenche les automatisations actives.</p>
          </div>
        </Modal>
      )}

      {phaseModal && (
        <Modal
          title={phaseModal.id ? 'Modifier la phase' : 'Nouvelle phase'}
          icon={Layers}
          size="md"
          onClose={() => setPhaseModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setPhaseModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={savePhase} disabled={saving || !phaseModal.name.trim() || !phaseModal.projectId}>{saving ? 'Enregistrement…' : phaseModal.id ? 'Enregistrer' : 'Créer la phase'}</button>
            </>
          }
        >
          <div className="stack gap-14">
            <div className="form-grid">
              <Field label="Projet" required>
                <select className="select" value={phaseModal.projectId} onChange={(e) => setPhaseModal({ ...phaseModal, projectId: e.target.value })}>
                  <option value="">Sélectionner un projet…</option>
                  {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Poids de la phase" hint="Utilisé quand la progression du projet est calculée « Par phases ».">
                <input className="input" type="number" min={0.1} step={0.1} value={phaseModal.weight} onChange={(e) => setPhaseModal({ ...phaseModal, weight: Number(e.target.value) || 1 })} />
              </Field>
              <Field label="Nom de la phase" required className="full">
                <input className="input" value={phaseModal.name} onChange={(e) => setPhaseModal({ ...phaseModal, name: e.target.value })} placeholder="Ex. Préparation, Conception, Développement, Tests, Livraison…" autoFocus />
              </Field>
              <Field label="Description" className="full">
                <textarea className="textarea" rows={2} value={phaseModal.description} onChange={(e) => setPhaseModal({ ...phaseModal, description: e.target.value })} />
              </Field>
              <Field label="Début de la phase">
                <input className="input" type="date" value={phaseModal.startDate} onChange={(e) => setPhaseModal({ ...phaseModal, startDate: e.target.value })} />
              </Field>
              <Field label="Fin de la phase">
                <input className="input" type="date" value={phaseModal.endDate} onChange={(e) => setPhaseModal({ ...phaseModal, endDate: e.target.value })} />
              </Field>
              <Field label="Couleur" className="full">
                <ColorSwatches value={phaseModal.color} onChange={(color) => setPhaseModal({ ...phaseModal, color })} colors={PHASE_COLORS} />
              </Field>
            </div>
            <p className="widget-note">La position de la phase dans le projet est déterminée par son ordre de création. Vous pouvez réorganiser les phases depuis la fiche du projet.</p>
          </div>
        </Modal>
      )}

      {riskModal && (
        <Modal
          title={riskModal.id ? 'Modifier le risque' : 'Nouveau risque ou problème'}
          icon={ShieldAlert}
          size="lg"
          onClose={() => setRiskModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setRiskModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={saveRisk} disabled={saving || !riskModal.title.trim() || !riskModal.projectId}>{saving ? 'Enregistrement…' : riskModal.id ? 'Enregistrer' : 'Enregistrer le risque'}</button>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Projet" required>
              <select className="select" value={riskModal.projectId} onChange={(e) => setRiskModal({ ...riskModal, projectId: e.target.value })}>
                <option value="">Sélectionner un projet…</option>
                {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Type">
              <select className="select" value={riskModal.type} onChange={(e) => setRiskModal({ ...riskModal, type: e.target.value })}>
                {RISK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Intitulé" required className="full">
              <input className="input" value={riskModal.title} onChange={(e) => setRiskModal({ ...riskModal, title: e.target.value })} placeholder="Ex. Retard de livraison du prestataire, Indisponibilité du serveur…" autoFocus />
            </Field>
            <Field label="Description" className="full">
              <textarea className="textarea" rows={2} value={riskModal.description} onChange={(e) => setRiskModal({ ...riskModal, description: e.target.value })} />
            </Field>
            <Field label={`Probabilité : ${riskModal.probability}/5`}>
              <div className="range-row"><input type="range" min={1} max={5} step={1} value={riskModal.probability} onChange={(e) => setRiskModal({ ...riskModal, probability: Number(e.target.value) })} /><span className="range-value">{riskModal.probability}/5</span></div>
            </Field>
            <Field label={`Impact : ${riskModal.impact}/5`}>
              <div className="range-row"><input type="range" min={1} max={5} step={1} value={riskModal.impact} onChange={(e) => setRiskModal({ ...riskModal, impact: Number(e.target.value) })} /><span className="range-value">{riskModal.impact}/5</span></div>
            </Field>
            <div className="full risk-score-preview" style={riskScoreTone(riskModal.probability * riskModal.impact)}>
              Criticité : <b>{riskModal.probability * riskModal.impact} / 25 — {riskLevel(riskModal.probability * riskModal.impact)}</b>
            </div>
            <Field label="Cause">
              <input className="input" value={riskModal.cause} onChange={(e) => setRiskModal({ ...riskModal, cause: e.target.value })} placeholder="Origine du risque ou du problème" />
            </Field>
            <Field label="Solution envisagée">
              <input className="input" value={riskModal.solution} onChange={(e) => setRiskModal({ ...riskModal, solution: e.target.value })} placeholder="Action de prévention ou de résolution" />
            </Field>
            <Field label="Statut">
              <select className="select" value={riskModal.status} onChange={(e) => setRiskModal({ ...riskModal, status: e.target.value })}>
                {RISK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </Field>
            <Field label="Échéance de traitement">
              <input className="input" type="date" value={riskModal.dueDate} onChange={(e) => setRiskModal({ ...riskModal, dueDate: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

void TASK_CATEGORIES;
void _PH;
void ProgressBar;
void EmptyState;
