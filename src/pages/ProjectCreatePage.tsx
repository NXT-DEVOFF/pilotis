import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  Check,
  FileStack,
  FolderPlus,
  Layers,
  Plus,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { ProjectInput, ProjectStatus, ProjectTemplateData, Template } from '@shared/types';
import { PRIORITIES, PROGRESS_MODES, PROJECT_ICONS, PROJECT_STATUSES, TASK_CATEGORIES } from '@shared/constants';
import { addDays, formatDate, formatMinutes, todayStr } from '@shared/date';
import {
  ColorSwatches,
  EmojiPicker,
  Field,
  PageHeader,
  Spinner,
  TagInput,
  cx,
} from '../components/ui';

const CATEGORY_SUGGESTIONS = ['Web', 'Mobile', 'Marketing', 'Formation', 'Design', 'Produit', 'Interne', 'Client', 'Recherche', 'Événement'];
const TYPE_SUGGESTIONS = ['Site web', 'Application mobile', 'Application web', 'Campagne', 'Formation', 'Identité visuelle', 'Étude', 'Autre'];

export function ProjectCreatePage() {
  const { navigate, refresh, openProject, toast, settings } = useApp();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('🚀');
  const [color, setColor] = useState('#2dd4bf');
  const [category, setCategory] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('to_plan');
  const [priority, setPriority] = useState('normal');
  const [startPlanned, setStartPlanned] = useState(todayStr());
  const [startActual, setStartActual] = useState('');
  const [endPlanned, setEndPlanned] = useState(addDays(todayStr(), 30));
  const [endActual, setEndActual] = useState('');
  const [budgetInitial, setBudgetInitial] = useState(0);
  const [budgetPlanned, setBudgetPlanned] = useState(0);
  const [objective, setObjective] = useState('');
  const [expectedResult, setExpectedResult] = useState('');
  const [difficulty, setDifficulty] = useState(3);
  const [timeEstimatedH, setTimeEstimatedH] = useState(0);
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [progressMode, setProgressMode] = useState(settings.defaultProgressMode);
  const [manualProgress, setManualProgress] = useState(0);
  const [progressWeight, setProgressWeight] = useState(1);
  const [customFields, setCustomFields] = useState<{ key: string; value: string }[]>([]);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [templateStartDate, setTemplateStartDate] = useState(todayStr());

  useEffect(() => {
    api['templates.list']('project')
      .then(setTemplates)
      .catch((e) => toast(errText(e), 'error'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedTemplate = useMemo(() => templates.find((t) => t.id === templateId) ?? null, [templates, templateId]);
  const tplData = selectedTemplate?.data as ProjectTemplateData | undefined;

  const chooseTemplate = (tpl: Template | null) => {
    setTemplateId(tpl?.id ?? null);
    if (!tpl) return;
    const d = tpl.data as ProjectTemplateData;
    if (!name) setName('');
    if (d.category) setCategory(d.category);
    if (d.type) setType(d.type);
    if (d.priority) setPriority(d.priority);
    if (d.difficulty) setDifficulty(d.difficulty);
    if (d.objective) setObjective(d.objective);
    if (d.expectedResult) setExpectedResult(d.expectedResult);
    if (d.notes) setNotes(d.notes);
    if (d.tags?.length) setTags(d.tags);
    // Durée indicative du modèle : fin de phase la plus lointaine.
    let maxEnd = 30;
    for (const ph of d.phases ?? []) {
      if (ph.tasks) for (const t of ph.tasks) maxEnd = Math.max(maxEnd, t.dueOffset ?? 0, t.startOffset ?? 0);
      if (ph.milestones) for (const m of ph.milestones) maxEnd = Math.max(maxEnd, m.targetOffset ?? 0);
      maxEnd = Math.max(maxEnd, ph.endOffset ?? 0);
    }
    setEndPlanned(addDays(templateStartDate, maxEnd || 30));
    toast(`Modèle « ${tpl.name} » sélectionné : ${d.phases?.length ?? 0} phase(s), ${d.phases?.reduce((s, p) => s + (p.tasks?.length ?? 0), 0) ?? 0} tâche(s).`, 'info');
  };

  const submit = async () => {
    setError('');
    if (!name.trim()) {
      setError('Le nom du projet est obligatoire.');
      return;
    }
    if (startPlanned && endPlanned && endPlanned < startPlanned) {
      setError('La date de fin prévue ne peut pas précéder la date de démarrage prévue.');
      return;
    }
    const fields: Record<string, string> = {};
    for (const f of customFields) {
      if (f.key.trim()) fields[f.key.trim()] = f.value.trim();
    }
    const input: ProjectInput = {
      name: name.trim(),
      description,
      icon,
      color,
      category,
      type,
      status,
      priority: priority as ProjectInput['priority'],
      startPlanned: startPlanned || null,
      startActual: startActual || null,
      endPlanned: endPlanned || null,
      endActual: endActual || null,
      budgetInitial: Number(budgetInitial) || 0,
      budgetPlanned: Number(budgetPlanned) || 0,
      objective,
      expectedResult,
      difficulty,
      timeEstimatedMin: Math.round((Number(timeEstimatedH) || 0) * 60),
      notes,
      tags,
      customFields: fields,
      progressionMode: progressMode,
      manualProgress,
      progressWeight: Math.max(0.1, Number(progressWeight) || 1),
      templateId: templateId ?? undefined,
      templateStartDate: templateId ? templateStartDate : undefined,
    };
    setSaving(true);
    try {
      const created = await api['projects.create'](input);
      await refresh();
      toast(templateId ? 'Projet créé à partir du modèle.' : 'Projet créé.', 'success');
      openProject(created.id);
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="page-container"><Spinner label="Chargement des modèles…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Nouveau projet"
        title="Création de projet"
        subtitle="Définissez le cadre de votre projet. Vous pourrez ensuite ajouter des tâches, phases, jalons, un budget, des documents et suivre son avancement."
        icon={FolderPlus}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('settings', { tab: 'templates' })}><Settings size={15} /> Gérer les modèles</button>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('projects')}>Retour aux projets</button>
          </>
        }
      />

      {error && <div className="danger-box mb-16">{error}</div>}

      <div className="stack gap-18">
        <div className="card">
          <div className="card-title mb-4"><Sparkles size={16} /> Partez d’un modèle ou de zéro</div>
          <p className="muted mb-12" style={{ fontSize: 13 }}>Les modèles créent automatiquement les phases, tâches, sous-tâches, checklists et jalons avec des échéances calculées à partir de la date de démarrage.</p>
          <div className="template-grid">
            <button type="button" className={cx('template-card', templateId === null && 'active')} onClick={() => chooseTemplate(null)}>
              <div className="template-card-icon"><FileStack size={20} /></div>
              <b>Projet vierge</b>
              <span className="muted">Démarrez avec une fiche vide et construisez votre propre structure.</span>
            </button>
            {templates.map((tpl) => {
              const d = tpl.data as ProjectTemplateData;
              const taskCount = (d.phases ?? []).reduce((s, p) => s + (p.tasks?.length ?? 0), 0);
              const milestoneCount = (d.phases ?? []).reduce((s, p) => s + (p.milestones?.length ?? 0), 0);
              return (
                <button key={tpl.id} type="button" className={cx('template-card', templateId === tpl.id && 'active')} onClick={() => chooseTemplate(tpl)}>
                  <div className="template-card-icon"><Layers size={20} /></div>
                  <b>{tpl.name}</b>
                  <span className="muted clamp-2">{tpl.description || `Modèle prêt à l’emploi`}</span>
                  <span className="template-card-meta">
                    <span>{d.phases?.length ?? 0} phase(s)</span>
                    <span>{taskCount} tâche(s)</span>
                    {milestoneCount > 0 && <span>{milestoneCount} jalon(s)</span>}
                  </span>
                  {templateId === tpl.id && <span className="template-check"><Check size={12} /></span>}
                </button>
              );
            })}
          </div>
          {selectedTemplate && (
            <div className="template-preview mt-16">
              <div className="row wrap gap-12" style={{ alignItems: 'flex-end' }}>
                <Field label="Date de démarrage du modèle" hint="Toutes les échéances du modèle seront calculées à partir de cette date.">
                  <input className="input" type="date" value={templateStartDate} onChange={(e) => { setTemplateStartDate(e.target.value); setStartPlanned(e.target.value); }} />
                </Field>
                {tplData?.phases && tplData.phases.length > 0 && (
                  <div className="row wrap gap-6" style={{ paddingBottom: 6 }}>
                    {tplData.phases.map((ph, i) => (
                      <span key={i} className="pill pill-soft" style={{ color: ph.color || 'var(--accent)', backgroundColor: `${ph.color || '#2dd4bf'}18`, borderColor: `${ph.color || '#2dd4bf'}30` }}>
                        {ph.name} · {ph.tasks?.length ?? 0} tâche(s){ph.milestones?.length ? ` · ${ph.milestones.length} jalon(s)` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <p className="widget-note">Les éléments du modèle seront créés dès la validation. Vous pourrez les modifier ou les supprimer dans la fiche du projet.</p>
            </div>
          )}
        </div>

        <div className="card">
          <div className="form-section-title"><FolderPlus size={16} /> Identité du projet</div>
          <div className="form-grid">
            <Field label="Nom du projet" required className="full">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Refonte du site web, Lancement de la boutique…" />
            </Field>
            <Field label="Catégorie">
              <input className="input" list="project-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Ex. Web, Marketing…" />
              <datalist id="project-categories">
                {Array.from(new Set([...CATEGORY_SUGGESTIONS, ...TASK_CATEGORIES])).map((c) => <option key={c} value={c} />)}
              </datalist>
            </Field>
            <Field label="Type de projet">
              <input className="input" list="project-types" value={type} onChange={(e) => setType(e.target.value)} placeholder="Ex. Application web" />
              <datalist id="project-types">
                {TYPE_SUGGESTIONS.map((c) => <option key={c} value={c} />)}
              </datalist>
            </Field>
            <Field label="Icône">
              <details className="picker-details">
                <summary><ProjectGlyph icon={icon} size={18} bare /> Changer l’icône</summary>
                <div className="picker-details-body"><EmojiPicker value={icon} onChange={setIcon} /></div>
              </details>
            </Field>
            <Field label="Couleur du projet">
              <ColorSwatches value={color} onChange={setColor} />
            </Field>
            <Field label="Description" className="full">
              <textarea className="textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Contexte, périmètre, public visé…" />
            </Field>
            <Field label="Objectif principal" className="full" hint="Ce que ce projet doit accomplir. Affiché dans le Cockpit et la fiche projet.">
              <input className="input" value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="Ex. Augmenter les demandes de devis de 30 % en 3 mois" />
            </Field>
            <Field label="Résultat attendu" className="full">
              <textarea className="textarea" rows={2} value={expectedResult} onChange={(e) => setExpectedResult(e.target.value)} placeholder="Livrables concrets, critères de réussite…" />
            </Field>
          </div>
        </div>

        <div className="grid-12">
          <div className="card span-7">
            <div className="form-section-title"><CalendarRange size={16} /> Statut, priorité et planification</div>
            <div className="form-grid">
              <Field label="Statut">
                <select className="select" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)}>
                  {PROJECT_STATUSES.filter((s) => !['archived'].includes(s.value)).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </Field>
              <Field label="Priorité">
                <select className="select" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </Field>
              <Field label="Date de démarrage prévue">
                <input className="input" type="date" value={startPlanned} onChange={(e) => setStartPlanned(e.target.value)} />
              </Field>
              <Field label="Date de démarrage réelle">
                <input className="input" type="date" value={startActual} onChange={(e) => setStartActual(e.target.value)} />
              </Field>
              <Field label="Date de fin prévue">
                <input className="input" type="date" value={endPlanned} onChange={(e) => setEndPlanned(e.target.value)} />
              </Field>
              <Field label="Date de fin réelle">
                <input className="input" type="date" value={endActual} onChange={(e) => setEndActual(e.target.value)} />
              </Field>
            </div>
            <div className="form-grid-3 mt-16">
              <Field label="Budget initial" hint={settings.currency}>
                <input className="input" type="number" min={0} step={10} value={budgetInitial} onChange={(e) => setBudgetInitial(Number(e.target.value) || 0)} />
              </Field>
              <Field label="Budget prévisionnel" hint={settings.currency}>
                <input className="input" type="number" min={0} step={10} value={budgetPlanned} onChange={(e) => setBudgetPlanned(Number(e.target.value) || 0)} />
              </Field>
              <Field label="Temps estimé (heures)" hint={Number(timeEstimatedH) > 0 ? formatMinutes(Number(timeEstimatedH) * 60) : 'Heures nécessaires au total'}>
                <input className="input" type="number" min={0} step={0.5} value={timeEstimatedH} onChange={(e) => setTimeEstimatedH(Number(e.target.value) || 0)} />
              </Field>
            </div>
            <div className="form-grid mt-16">
              <Field label={`Niveau de difficulté : ${difficulty}/5`}>
                <div className="range-row">
                  <input type="range" min={1} max={5} step={1} value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value))} />
                  <span className="range-value">{['Très simple', 'Simple', 'Moyen', 'Difficile', 'Très difficile'][difficulty - 1]}</span>
                </div>
              </Field>
              <Field label="Notes">
                <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes libres sur le projet" />
              </Field>
            </div>
          </div>

          <div className="card span-5">
            <div className="form-section-title"><Layers size={16} /> Progression & pilotage</div>
            <div className="form-grid">
              <Field label="Mode de calcul de la progression" className="full" hint={PROGRESS_MODES.find((m) => m.value === progressMode)?.help}>
                <select className="select" value={progressMode} onChange={(e) => setProgressMode(e.target.value as typeof progressMode)}>
                  {PROGRESS_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </Field>
              {progressMode === 'manual' && (
                <Field label={`Avancement manuel : ${manualProgress} %`} className="full">
                  <div className="range-row"><input type="range" min={0} max={100} step={5} value={manualProgress} onChange={(e) => setManualProgress(Number(e.target.value))} /><span className="range-value">{manualProgress} %</span></div>
                </Field>
              )}
              <Field label="Poids du projet" className="full" hint="Utilisé dans la progression globale du Cockpit (1 = poids standard).">
                <input className="input" type="number" min={0.1} step={0.1} value={progressWeight} onChange={(e) => setProgressWeight(Number(e.target.value) || 1)} />
              </Field>
              <Field label="Tags" className="full">
                <TagInput value={tags} onChange={setTags} />
              </Field>
            </div>
            <div className="divider" />
            <div className="row-between mb-8">
              <span className="field-label" style={{ margin: 0 }}>Champs personnalisés</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCustomFields((f) => [...f, { key: '', value: '' }])}><Plus size={13} /> Ajouter</button>
            </div>
            {customFields.length === 0 && <p className="muted" style={{ fontSize: 12 }}>Ajoutez vos propres informations : client, référence, plateforme, contrat…</p>}
            <div className="stack gap-8">
              {customFields.map((f, idx) => (
                <div key={idx} className="row gap-6">
                  <input className="input input-sm" placeholder="Nom du champ" value={f.key} onChange={(e) => setCustomFields((arr) => arr.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))} />
                  <input className="input input-sm" placeholder="Valeur" value={f.value} onChange={(e) => setCustomFields((arr) => arr.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))} />
                  <button type="button" className="icon-btn subtle" onClick={() => setCustomFields((arr) => arr.filter((_, i) => i !== idx))} aria-label="Supprimer le champ"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="row-between card create-footer">
          <div className="muted" style={{ fontSize: 12.5 }}>
            {selectedTemplate ? <>Modèle <b className="soft">{selectedTemplate.name}</b> · démarrage le {formatDate(templateStartDate, settings.dateFormat)}</> : 'Création vierge — vous ajouterez tâches et phases après la création.'}
          </div>
          <div className="row gap-8">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('projects')}>Annuler</button>
            <button type="button" className="btn btn-primary" onClick={submit} disabled={saving}>
              {saving ? 'Création en cours…' : <><Check size={15} /> Créer le projet</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
