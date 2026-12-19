import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  History,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { AutomationLog, AutomationRule } from '@shared/types';
import type { AutomationsData } from '@shared/api';
import { ACTION_OPTIONS, PRIORITIES, TRIGGER_OPTIONS } from '@shared/constants';
import { formatDateTime } from '@shared/date';
import {
  ActionMenu,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Pill,
  Spinner,
  Toggle,
  cx,
} from '../components/ui';

interface RuleForm {
  id?: number;
  name: string;
  description: string;
  triggerType: string;
  triggerParam: number;
  conditionType: string;
  conditionPriority: string;
  conditionProjectId: string;
  actionType: string;
  actionLevel: string;
  enabled: boolean;
}

const LEVELS = [
  { value: 'info', label: 'Information' },
  { value: 'success', label: 'Succès' },
  { value: 'warning', label: 'Avertissement' },
  { value: 'danger', label: 'Critique' },
];

function ruleToForm(r: AutomationRule): RuleForm {
  const trig = TRIGGER_OPTIONS.find((t) => t.value === r.triggerType);
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? '',
    triggerType: r.triggerType,
    triggerParam: trig?.param ? Number(r.triggerConfig?.[trig.param.key] ?? trig.param.default) : 0,
    conditionType: r.conditionType || 'always',
    conditionPriority: String(r.conditionConfig?.priority ?? ''),
    conditionProjectId: r.conditionConfig?.projectId != null ? String(r.conditionConfig.projectId) : '',
    actionType: r.actionType,
    actionLevel: String(r.actionConfig?.level ?? 'warning'),
    enabled: Boolean(r.enabled),
  };
}

export function AutomationsPage() {
  const { dataVersion, refresh, projectsLite, toast, confirm, navigate, settings } = useApp();
  const [data, setData] = useState<AutomationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<RuleForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const res = await api['automations.data']();
      setData(res);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(data === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const rules = data?.rules ?? [];
  const logs = data?.logs ?? [];
  const enabledCount = rules.filter((r) => r.enabled).length;

  const triggerInfo = (r: AutomationRule) => TRIGGER_OPTIONS.find((t) => t.value === r.triggerType);
  const actionInfo = (r: AutomationRule) => ACTION_OPTIONS.find((a) => a.value === r.actionType);

  const describeTrigger = (r: AutomationRule) => {
    const info = triggerInfo(r);
    if (!info) return r.triggerType;
    if (info.param) {
      const v = r.triggerConfig?.[info.param.key];
      return `${info.label} (${v !== undefined ? v : info.param.default} ${info.param.suffix})`;
    }
    return info.label;
  };
  const describeCondition = (r: AutomationRule) => {
    const cfg = r.conditionConfig ?? {};
    if (r.conditionType === 'priority_is' && cfg.priority) return `Priorité = ${PRIORITIES.find((p) => p.value === cfg.priority)?.label ?? cfg.priority}`;
    if (r.conditionType === 'project_is' && cfg.projectId) return `Projet = ${projectsLite.find((p) => p.id === Number(cfg.projectId))?.name ?? `#${cfg.projectId}`}`;
    if (cfg.priority && r.conditionType === 'always') return `Priorité = ${PRIORITIES.find((p) => p.value === cfg.priority)?.label ?? cfg.priority}`;
    if (cfg.projectId && r.conditionType === 'always') return `Projet = ${projectsLite.find((p) => p.id === Number(cfg.projectId))?.name ?? `#${cfg.projectId}`}`;
    return 'Toujours';
  };
  const describeAction = (r: AutomationRule) => {
    const info = actionInfo(r);
    if (!info) return r.actionType;
    const lvl = LEVELS.find((l) => l.value === r.actionConfig?.level)?.label;
    return `${info.label}${info.needsLevel && lvl ? ` (${lvl})` : ''}`;
  };

  const openNew = () => setModal({ name: '', description: '', triggerType: 'due_soon', triggerParam: 2, conditionType: 'always', conditionPriority: '', conditionProjectId: '', actionType: 'notify', actionLevel: 'warning', enabled: true });

  const save = async () => {
    if (!modal) return;
    if (!modal.name.trim()) {
      toast('Le nom de la règle est obligatoire.', 'warning');
      return;
    }
    const trig = TRIGGER_OPTIONS.find((t) => t.value === modal.triggerType);
    const triggerConfig: Record<string, any> = {};
    if (trig?.param) triggerConfig[trig.param.key] = Number(modal.triggerParam) || trig.param.default;
    const conditionConfig: Record<string, any> = {};
    if (modal.conditionType === 'priority_is' || modal.conditionPriority) {
      if (modal.conditionPriority) conditionConfig.priority = modal.conditionPriority;
    }
    if (modal.conditionType === 'project_is' || modal.conditionProjectId) {
      if (modal.conditionProjectId) conditionConfig.projectId = Number(modal.conditionProjectId);
    }
    if (modal.conditionType === 'priority_is' && !modal.conditionPriority) {
      toast('Choisissez une priorité pour la condition.', 'warning');
      return;
    }
    if (modal.conditionType === 'project_is' && !modal.conditionProjectId) {
      toast('Choisissez un projet pour la condition.', 'warning');
      return;
    }
    const actionConfig: Record<string, any> = {};
    const act = ACTION_OPTIONS.find((a) => a.value === modal.actionType);
    if (act?.needsLevel) actionConfig.level = modal.actionLevel;
    setSaving(true);
    try {
      await api['automations.save']({
        id: modal.id,
        name: modal.name.trim(),
        description: modal.description,
        triggerType: modal.triggerType,
        triggerConfig,
        conditionType: modal.conditionType,
        conditionConfig,
        actionType: modal.actionType,
        actionConfig,
        enabled: modal.enabled ? 1 : 0,
      });
      await refresh();
      await load();
      setModal(null);
      toast(modal.id ? 'Règle mise à jour.' : 'Règle créée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = async (r: AutomationRule, enabled: boolean) => {
    setBusyId(r.id);
    try {
      await api['automations.toggle'](r.id, enabled);
      await load();
      toast(enabled ? `Règle « ${r.name} » activée.` : `Règle « ${r.name} » désactivée.`, 'info');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const removeRule = async (r: AutomationRule) => {
    const ok = await confirm({ title: 'Supprimer cette règle ?', message: `La règle « ${r.name} » sera supprimée définitivement. Les notifications déjà créées ne sont pas affectées.`, confirmLabel: 'Supprimer la règle', danger: true });
    if (!ok) return;
    try {
      await api['automations.delete'](r.id);
      await load();
      toast('Règle supprimée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const runNow = async () => {
    setRunning(true);
    try {
      const res = await api['automations.runNow']();
      await refresh();
      await load();
      toast(res.executed > 0 ? `Analyse terminée : ${res.executed} action(s) déclenchée(s).` : 'Analyse terminée : aucune nouvelle alerte à déclencher.', res.executed > 0 ? 'success' : 'info');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setRunning(false);
    }
  };

  const selectedTrigger = modal ? TRIGGER_OPTIONS.find((t) => t.value === modal.triggerType) : null;
  const selectedAction = modal ? ACTION_OPTIONS.find((a) => a.value === modal.actionType) : null;

  if (loading && !data) return <div className="page-container"><Spinner label="Chargement des automatisations…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Moteur de règles"
        title="Automatisations"
        subtitle="Des règles fiables qui surveillent vos projets et déclenchent alertes et signalements. Les actions sont idempotentes : une même alerte n’est pas répétée le même jour."
        icon={Zap}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('settings', { tab: 'notifications' })}><Settings size={15} /> Réglages des alertes</button>
            <button type="button" className="btn btn-secondary" onClick={runNow} disabled={running}><Play size={15} /> {running ? 'Analyse en cours…' : 'Exécuter maintenant'}</button>
            <button type="button" className="btn btn-primary" onClick={openNew}><Plus size={15} /> Nouvelle règle</button>
          </>
        }
      />

      <div className="grid-12 mb-16">
        <div className="card span-4 kpi-card tone-accent" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="kpi-label">Règles actives</span>
          <div className="kpi-value">{enabledCount} <span className="muted" style={{ fontSize: 15, fontWeight: 500 }}>/ {rules.length}</span></div>
          <span className="kpi-sub">Analyse automatique toutes les {settings.automationIntervalMin} min et à chaque démarrage.</span>
        </div>
        <div className="card span-4 kpi-card tone-blue" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="kpi-label">Déclencheurs disponibles</span>
          <div className="kpi-value">{TRIGGER_OPTIONS.length}</div>
          <span className="kpi-sub">Échéance proche, retard, blocage, budget, inactivité, jalon, projet terminé…</span>
        </div>
        <div className="card span-4 kpi-card tone-green" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="kpi-label">Actions possibles</span>
          <div className="kpi-value">{ACTION_OPTIONS.length}</div>
          <span className="kpi-sub">Notification, signalement du projet, proposition d’archivage, journalisation.</span>
        </div>
      </div>

      <div className="grid-12">
        <div className="span-8 stack gap-12">
          {rules.length === 0 && (
            <div className="card"><EmptyState icon={Zap} title="Aucune règle" text="Créez votre première règle d’automatisation : choisissez un déclencheur, une condition facultative et une action." action={<button type="button" className="btn btn-primary" onClick={openNew}><Plus size={15} /> Nouvelle règle</button>} /></div>
          )}
          {rules.map((r) => {
            const tInfo = triggerInfo(r);
            const aInfo = actionInfo(r);
            return (
              <div key={r.id} className={cx('card automation-card', !r.enabled && 'is-disabled', busyId === r.id && 'row-muted')}>
                <div className="row-between wrap gap-12">
                  <div className="row gap-10" style={{ minWidth: 0 }}>
                    <div className={cx('automation-icon', r.enabled ? 'on' : 'off')}><Zap size={17} /></div>
                    <div style={{ minWidth: 0 }}>
                      <div className="row wrap gap-8">
                        <b className="automation-name">{r.name}</b>
                        {r.builtin === 1 && <Pill label="Intégrée" color="#a78bfa" />}
                        <Pill label={r.enabled ? 'Active' : 'Désactivée'} color={r.enabled ? '#34d399' : '#94a3b8'} />
                      </div>
                      {r.description && <p className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>{r.description}</p>}
                    </div>
                  </div>
                  <div className="row gap-8">
                    <Toggle checked={Boolean(r.enabled)} onChange={(v) => toggleRule(r, v)} />
                    <ActionMenu
                      items={[
                        { label: 'Modifier', icon: Pencil, onClick: () => setModal(ruleToForm(r)) },
                        { label: r.enabled ? 'Désactiver' : 'Activer', icon: r.enabled ? Clock : Check, onClick: () => toggleRule(r, !r.enabled) },
                        ...(!r.builtin ? [{ label: 'Supprimer', icon: Trash2, danger: true, onClick: () => removeRule(r), divider: true }] : []),
                      ]}
                    />
                  </div>
                </div>
                <div className="automation-flow">
                  <div className="automation-step">
                    <span className="automation-step-label">Déclencheur</span>
                    <b>{describeTrigger(r)}</b>
                    {tInfo && <span className="muted">{tInfo.help}</span>}
                  </div>
                  <div className="automation-arrow">→</div>
                  <div className="automation-step">
                    <span className="automation-step-label">Condition</span>
                    <b>{describeCondition(r)}</b>
                    <span className="muted">Filtre facultatif sur la priorité ou le projet concerné.</span>
                  </div>
                  <div className="automation-arrow">→</div>
                  <div className="automation-step">
                    <span className="automation-step-label">Action</span>
                    <b>{describeAction(r)}</b>
                    {aInfo && <span className="muted">{aInfo.help}</span>}
                  </div>
                </div>
                <div className="row-between wrap gap-8 muted" style={{ fontSize: 11.5 }}>
                  <span>Dernière exécution : {r.lastRunAt ? formatDateTime(r.lastRunAt) : 'jamais'}</span>
                  <span>Créée le {formatDateTime(r.createdAt)}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="card span-4">
          <div className="row-between mb-12">
            <div className="card-title"><History size={16} /> Journal d’exécution</div>
            <span className="muted" style={{ fontSize: 12 }}>{logs.length} entrée(s)</span>
          </div>
          {logs.length === 0 ? (
            <EmptyState compact icon={History} title="Aucune exécution journalisée" text="Les déclenchements de règles apparaîtront ici avec leur message et leur date." />
          ) : (
            <div className="automation-logs">
              {logs.map((log: AutomationLog) => (
                <div key={log.id} className="automation-log-row">
                  <span className="history-dot" />
                  <div className="grow">
                    <div style={{ fontSize: 12.5 }}>{log.message}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{log.ruleName ?? 'Règle supprimée'} · {formatDateTime(log.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="info-box mt-12" style={{ fontSize: 12 }}>
            <Bell size={15} />
            <div>Les notifications créées par les règles arrivent dans le centre de notifications et, si activé, en toast Windows.</div>
          </div>
        </div>
      </div>

      {modal && (
        <Modal
          title={modal.id ? 'Modifier la règle' : 'Nouvelle règle d’automatisation'}
          subtitle="Déclencheur → condition facultative → action."
          icon={Zap}
          size="lg"
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !modal.name.trim()}>{saving ? 'Enregistrement…' : modal.id ? 'Enregistrer la règle' : 'Créer la règle'}</button>
            </>
          }
        >
          <div className="stack gap-16">
            <div className="form-grid">
              <Field label="Nom de la règle" required className="full">
                <input className="input" value={modal.name} onChange={(e) => setModal({ ...modal, name: e.target.value })} placeholder="Ex. Alerter pour les tâches urgentes en retard" autoFocus />
              </Field>
              <Field label="Description" className="full">
                <input className="input" value={modal.description} onChange={(e) => setModal({ ...modal, description: e.target.value })} placeholder="À quoi sert cette règle ?" />
              </Field>
            </div>

            <div className="form-section">
              <div className="form-section-title"><Zap size={15} /> 1. Déclencheur</div>
              <div className="form-grid">
                <Field label="Quand ?" hint={selectedTrigger?.help}>
                  <select className="select" value={modal.triggerType} onChange={(e) => { const t = TRIGGER_OPTIONS.find((x) => x.value === e.target.value); setModal({ ...modal, triggerType: e.target.value, triggerParam: t?.param?.default ?? 0 }); }}>
                    {TRIGGER_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </Field>
                {selectedTrigger?.param && (
                  <Field label={selectedTrigger.param.label} hint={`Valeur par défaut : ${selectedTrigger.param.default} ${selectedTrigger.param.suffix}`}>
                    <div className="input-group">
                      <input className="input" type="number" min={0} step={1} value={modal.triggerParam} onChange={(e) => setModal({ ...modal, triggerParam: Math.max(0, Number(e.target.value) || 0) })} />
                      <span className="input-suffix">{selectedTrigger.param.suffix}</span>
                    </div>
                  </Field>
                )}
              </div>
            </div>

            <div className="form-section">
              <div className="form-section-title"><TriangleAlert size={15} /> 2. Condition (facultative)</div>
              <div className="form-grid-3">
                <Field label="Filtre">
                  <select className="select" value={modal.conditionType} onChange={(e) => setModal({ ...modal, conditionType: e.target.value })}>
                    <option value="always">Toujours vrai</option>
                    <option value="priority_is">Si priorité égale…</option>
                    <option value="project_is">Si projet égal…</option>
                  </select>
                </Field>
                {modal.conditionType === 'priority_is' ? (
                  <Field label="Priorité requise">
                    <select className="select" value={modal.conditionPriority} onChange={(e) => setModal({ ...modal, conditionPriority: e.target.value })}>
                      <option value="">Choisir…</option>
                      {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                  </Field>
                ) : modal.conditionType === 'always' ? (
                  <Field label="Priorité (optionnel)">
                    <select className="select" value={modal.conditionPriority} onChange={(e) => setModal({ ...modal, conditionPriority: e.target.value })}>
                      <option value="">Toutes</option>
                      {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                  </Field>
                ) : <div />}
                {modal.conditionType === 'project_is' ? (
                  <Field label="Projet requis">
                    <select className="select" value={modal.conditionProjectId} onChange={(e) => setModal({ ...modal, conditionProjectId: e.target.value })}>
                      <option value="">Choisir…</option>
                      {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                ) : modal.conditionType === 'always' ? (
                  <Field label="Projet (optionnel)">
                    <select className="select" value={modal.conditionProjectId} onChange={(e) => setModal({ ...modal, conditionProjectId: e.target.value })}>
                      <option value="">Tous</option>
                      {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                ) : <div />}
              </div>
              <p className="widget-note">Les filtres optionnels s’appliquent en plus du type de condition choisi. Laissez vides pour ne pas restreindre.</p>
            </div>

            <div className="form-section">
              <div className="form-section-title"><Bell size={15} /> 3. Action</div>
              <div className="form-grid">
                <Field label="Que faire ?" hint={selectedAction?.help}>
                  <select className="select" value={modal.actionType} onChange={(e) => setModal({ ...modal, actionType: e.target.value })}>
                    {ACTION_OPTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                </Field>
                {selectedAction?.needsLevel && (
                  <Field label="Niveau de l’alerte">
                    <select className="select" value={modal.actionLevel} onChange={(e) => setModal({ ...modal, actionLevel: e.target.value })}>
                      {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                    </select>
                  </Field>
                )}
              </div>
            </div>

            <div className="row-between">
              <Toggle checked={modal.enabled} onChange={(v) => setModal({ ...modal, enabled: v })} label="Règle active" />
              <span className="muted" style={{ fontSize: 12 }}>Une règle désactivée conserve sa configuration mais ne s’exécute plus.</span>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

void RefreshCw;
void useMemo;
