import React, { useEffect, useMemo, useState } from 'react';
import {
  ArchiveRestore,
  Bell,
  Check,
  ChevronDown,
  CircleCheck,
  Cloud,
  CloudUpload,
  Database,
  Download,
  FileStack,
  FolderOpen,
  HardDriveDownload,
  HeartPulse,
  Info,
  Keyboard,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Upload,
  UserRound,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { AppSettings, BackupInfo, HealthRules, IntegrityResult, ProjectTemplateData, SystemInfo, TaskTemplateData, Template } from '@shared/types';
import {
  ACCENTS,
  CURRENCIES,
  DEFAULT_HEALTH_RULES,
  DEFAULT_PRODUCTIVITY_WEIGHTS,
  PROGRESS_MODES,
} from '@shared/constants';
import { formatDateTime, formatMinutes } from '@shared/date';
import {
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Pill,
  Spinner,
  Tabs,
  Toggle,
  cx,
} from '../components/ui';
import { AccountPanel } from '../components/AccountPanel';
import { TeraBoxPanel } from '../components/TeraBoxPanel';

type SettingsTab = 'appearance' | 'general' | 'progress' | 'productivity' | 'notifications' | 'account' | 'terabox' | 'backups' | 'profiles' | 'templates' | 'about';

const TABS: { id: SettingsTab; label: string; icon: LucideIcon }[] = [
  { id: 'appearance', label: 'Apparence', icon: Palette },
  { id: 'general', label: 'Général & formats', icon: SlidersHorizontal },
  { id: 'progress', label: 'Progression & santé', icon: HeartPulse },
  { id: 'productivity', label: 'Productivité', icon: Zap },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'account', label: 'Compte & synchro', icon: Cloud },
  { id: 'terabox', label: 'TeraBox', icon: CloudUpload },
  { id: 'backups', label: 'Sauvegardes & système', icon: Database },
  { id: 'profiles', label: 'Profils', icon: UserRound },
  { id: 'templates', label: 'Modèles', icon: FileStack },
  { id: 'about', label: 'À propos & aide', icon: Info },
];

const VALID_TABS: SettingsTab[] = ['appearance', 'general', 'progress', 'productivity', 'notifications', 'account', 'terabox', 'backups', 'profiles', 'templates', 'about'];
const MAIN_TAB_IDS: SettingsTab[] = ['appearance', 'general', 'account', 'terabox', 'backups', 'about'];
const ADVANCED_TAB_IDS: SettingsTab[] = ['progress', 'productivity', 'notifications', 'profiles', 'templates'];

function shortPath(p: string): string {
  if (!p) return '';
  return p.length > 58 ? `…${p.slice(-57)}` : p;
}
function sizeLabel(bytes: number): string {
  if (!bytes) return '0 o';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function SettingsPage() {
  const app = useApp();
  const { settings, applySettings, boot, params, toast, confirm, refresh, reloadBootstrap, navigate, openShortcuts, activeTimer, openTaskModal, advancedMode, setAdvancedMode } = app;
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [form, setForm] = useState<AppSettings>(() => ({ ...settings, healthRules: { ...settings.healthRules }, productivityWeights: { ...settings.productivityWeights } }));
  const [saving, setSaving] = useState(false);

  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [integrity, setIntegrity] = useState<IntegrityResult | null>(null);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [profileName, setProfileName] = useState('');

  useEffect(() => {
    setForm({ ...settings, healthRules: { ...settings.healthRules }, productivityWeights: { ...settings.productivityWeights } });
  }, [settings]);

  useEffect(() => {
    const t = params.tab as SettingsTab | undefined;
    if (t && VALID_TABS.includes(t)) setTab(t);
  }, [params.tab]);

  const loadSystem = async () => {
    try {
      const [i, b] = await Promise.all([api['system.info'](), api['system.listBackups']()]);
      setInfo(i);
      setBackups(b);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const loadTemplates = async () => {
    try {
      setTemplates(await api['templates.list']());
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  useEffect(() => {
    void loadSystem();
    void loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const patchSettings = async (patch: Partial<AppSettings>, successMessage?: string) => {
    try {
      const updated = await api['settings.update'](patch);
      applySettings(updated);
      if (successMessage) toast(successMessage, 'success');
      return updated;
    } catch (e) {
      toast(errText(e), 'error');
      return null;
    }
  };

  const saveSection = async (patch: Partial<AppSettings>, message = 'Paramètres enregistrés.') => {
    setSaving(true);
    await patchSettings(patch, message);
    setSaving(false);
  };

  const setRule = (key: keyof HealthRules, value: number) => {
    setForm((f) => ({ ...f, healthRules: { ...f.healthRules, [key]: Math.max(0, Number(value) || 0) } }));
  };
  const setWeight = (key: keyof AppSettings['productivityWeights'], value: number) => {
    setForm((f) => ({ ...f, productivityWeights: { ...f.productivityWeights, [key]: Math.max(0, Number(value) || 0) } }));
  };

  // ---------------------------------------------------------------- Sauvegardes
  const createBackup = async () => {
    setBackupBusy('create');
    try {
      const b = await api['system.createBackup']();
      await loadSystem();
      await refresh();
      toast(`Sauvegarde créée : ${b.fileName}`, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const restoreBackup = async (b: BackupInfo) => {
    const ok = await confirm({
      title: 'Restaurer cette sauvegarde ?',
      message: `Toutes les données actuelles seront remplacées par le contenu de « ${b.fileName} » (${formatDateTime(b.createdAt)}). Une sauvegarde de sécurité automatique de l’état actuel est créée avant la restauration.${boot.account?.signedIn ? ' Votre compte étant connecté, une synchronisation complète est ensuite relancée : pour les éléments déjà présents dans le compte, la version la plus récente est conservée.' : ''}`,
      confirmLabel: 'Restaurer cette sauvegarde',
      danger: true,
    });
    if (!ok) return;
    setBackupBusy(b.fileName);
    try {
      await api['system.restoreBackup'](b.fileName);
      await reloadBootstrap();
      await refresh();
      await loadSystem();
      await loadTemplates();
      toast('Sauvegarde restaurée. Les données ont été rechargées.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const deleteBackup = async (b: BackupInfo) => {
    const ok = await confirm({ title: 'Supprimer cette sauvegarde ?', message: `Le fichier « ${b.fileName} » sera supprimé définitivement du dossier de sauvegarde.`, confirmLabel: 'Supprimer la sauvegarde', danger: true });
    if (!ok) return;
    try {
      await api['system.deleteBackup'](b.fileName);
      await loadSystem();
      toast('Sauvegarde supprimée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const chooseBackupDir = async () => {
    try {
      const res = await api['system.chooseBackupDir']();
      if (res.changed) {
        await reloadBootstrap();
        toast(`Dossier de sauvegarde modifié : ${res.path}`, 'success');
        await loadSystem();
      }
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const chooseDataDir = async () => {
    const ok = await confirm({
      title: 'Déplacer le dossier de données ?',
      message: 'Les données (base SQLite et fichiers gérés) seront copiées dans un dossier vide de votre choix, puis l’application redémarrera automatiquement. Une sauvegarde de sécurité est créée avant le déplacement. Le contenu actuel n’est pas supprimé par Pilotis.',
      confirmLabel: 'Choisir le nouveau dossier…',
    });
    if (!ok) return;
    try {
      const res = await api['system.chooseDataDir']();
      if (res.changed) toast('Déplacement effectué. L’application redémarre…', 'info');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const checkIntegrity = async () => {
    setBackupBusy('integrity');
    try {
      const res = await api['system.checkIntegrity']();
      setIntegrity(res);
      toast(res.ok ? 'Intégrité vérifiée : aucune anomalie détectée.' : 'La vérification a relevé des points à examiner.', res.ok ? 'success' : 'warning');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const exportAll = async () => {
    setBackupBusy('export');
    try {
      const res = await api['system.exportAll']();
      if (res.saved) toast('Archive complète exportée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const importAll = async () => {
    if (boot.account?.signedIn) {
      toast('Déconnectez-vous d’abord : une archive locale ne peut pas être importée pendant que vous êtes connecté à un compte. Importez-la hors connexion, puis créez un compte pour y envoyer ces données.', 'warning');
      return;
    }
    const ok = await confirm({
      title: 'Importer une archive complète ?',
      message: 'Toutes les données actuelles (base et fichiers gérés) seront remplacées par l’archive ZIP choisie, puis l’application redémarrera. Une sauvegarde de sécurité est créée automatiquement avant l’import.',
      confirmLabel: 'Choisir l’archive et importer',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api['system.importAll']();
      if (res.imported) toast('Import effectué. L’application redémarre…', 'info');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const loadDemo = async () => {
    const ok = await confirm({
      title: 'Charger les données de démonstration ?',
      message: 'Cinq projets préfixés « Démo — » (site web, application mobile, campagne, formation, identité visuelle) seront ajoutés avec tâches, temps, budgets et historique. Vos projets personnels ne sont pas modifiés. Vous pourrez supprimer ces projets ou réinitialiser les données plus tard.',
      confirmLabel: 'Charger la démonstration',
    });
    if (!ok) return;
    setBackupBusy('demo');
    try {
      await api['system.loadDemoData']();
      await refresh();
      await reloadBootstrap();
      await loadSystem();
      toast('Données de démonstration chargées. Ouvrez le Cockpit pour les explorer.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const resetData = async () => {
    const ok = await confirm({
      title: 'Réinitialiser toutes les données ?',
      message: `Tous les projets, tâches, phases, jalons, objectifs, temps, transactions, documents, notes et risques seront supprimés. Une sauvegarde de sécurité est créée automatiquement avant l’opération, mais cette action est destructive : vérifiez vos sauvegardes avant de continuer.${boot.account?.signedIn ? ' Ces données étant synchronisées, elles seront aussi supprimées de votre compte et de vos autres appareils.' : ''}`,
      confirmLabel: 'Tout effacer et repartir de zéro',
      danger: true,
    });
    if (!ok) return;
    setBackupBusy('reset');
    try {
      await api['system.resetData']();
      await refresh();
      await reloadBootstrap();
      await loadSystem();
      toast('Données réinitialisées. Une sauvegarde de sécurité a été créée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  // ---------------------------------------------------------------- Profils & modèles
  const saveProfile = async () => {
    if (!profileName.trim()) return;
    try {
      const updated = await api['settings.saveProfile'](profileName.trim());
      applySettings(updated);
      setProfileName('');
      toast(`Profil « ${profileName.trim()} » enregistré.`, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const applyProfile = async (id: string) => {
    try {
      const updated = await api['settings.applyProfile'](id);
      applySettings(updated);
      toast('Profil appliqué : thème, dispositions et préférences sont restaurés.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteProfile = async (id: string, name: string) => {
    const ok = await confirm({ title: 'Supprimer ce profil ?', message: `Le profil de configuration « ${name} » sera supprimé. Vos données de projets ne sont pas affectées.`, confirmLabel: 'Supprimer le profil', danger: true });
    if (!ok) return;
    try {
      const updated = await api['settings.deleteProfile'](id);
      applySettings(updated);
      toast('Profil supprimé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const resetSettings = async () => {
    const ok = await confirm({
      title: 'Restaurer les paramètres par défaut ?',
      message: 'Thème, couleurs, dispositions du Cockpit, règles de santé, pondérations de productivité et préférences seront remis par défaut. Vos projets, tâches et autres données ne sont pas affectés.',
      confirmLabel: 'Restaurer les paramètres par défaut',
      danger: true,
    });
    if (!ok) return;
    try {
      const updated = await api['settings.reset']();
      applySettings(updated);
      setForm({ ...updated, healthRules: { ...updated.healthRules }, productivityWeights: { ...updated.productivityWeights } });
      toast('Paramètres par défaut restaurés.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteTemplate = async (t: Template) => {
    const ok = await confirm({ title: 'Supprimer ce modèle ?', message: `Le modèle « ${t.name} » sera supprimé. Les projets ou tâches déjà créés à partir de ce modèle ne sont pas affectés.`, confirmLabel: 'Supprimer le modèle', danger: true });
    if (!ok) return;
    try {
      await api['templates.delete'](t.id);
      await loadTemplates();
      toast('Modèle supprimé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const weightTotal = Object.values(form.productivityWeights).reduce((s, v) => s + (Number(v) || 0), 0);
  const rules = form.healthRules;

  // Interface simplifiée : seuls les onglets principaux sont affichés ; « Options avancées » active le mode complet.
  const advancedTabActive = ADVANCED_TAB_IDS.includes(tab);
  const showAdvanced = advancedMode || advancedTabActive;
  const visibleTabs = TABS.filter((t) => showAdvanced || MAIN_TAB_IDS.includes(t.id));
  const toggleAdvancedTabs = () => {
    if (showAdvanced) {
      if (advancedTabActive) setTab('appearance');
      if (advancedMode) setAdvancedMode(false);
    } else {
      setAdvancedMode(true);
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Configuration"
        title="Paramètres"
        subtitle="Personnalisez l’apparence, les formats, les règles de calcul, les alertes, les sauvegardes et vos profils de configuration."
        icon={SettingsIcon}
      />

      <div className="settings-tabs-bar">
        <Tabs active={tab} onChange={(id) => setTab(id as SettingsTab)} tabs={visibleTabs.map((t) => ({ id: t.id, label: t.label, icon: t.icon }))} />
        {!advancedMode && (
          <button
            type="button"
            className="btn btn-ghost btn-sm settings-tabs-more"
            aria-expanded={showAdvanced}
            aria-controls="settings-tabs"
            onClick={toggleAdvancedTabs}
            title={showAdvanced ? 'Masquer les onglets avancés' : 'Afficher tous les onglets'}
          >
            <SlidersHorizontal size={14} /> Options avancées <ChevronDown size={14} className={cx('tabs-more-chevron', showAdvanced && 'is-open')} />
          </button>
        )}
      </div>

      {/* ----------------------------------------------------------- Apparence */}
      {tab === 'appearance' && (
        <div className="stack gap-16">
          <div className="card">
            <div className="card-title mb-4"><Monitor size={16} /> Thème de l’interface</div>
            <p className="muted mb-12" style={{ fontSize: 13 }}>Le changement est appliqué immédiatement et mémorisé dans vos paramètres.</p>
            <div className="theme-cards">
              <button type="button" className={cx('theme-card dark', form.theme === 'dark' && 'active')} onClick={() => patchSettings({ theme: 'dark' }, 'Mode sombre activé.')}>
                <div className="theme-preview dark"><span /><span /><span /><span /></div>
                <div className="row-between"><b>Mode sombre</b>{form.theme === 'dark' && <Check size={16} className="accent" />}</div>
                <span className="muted" style={{ fontSize: 12 }}>Noir profond et blanc net, pour les environnements peu éclairés.</span>
              </button>
              <button type="button" className={cx('theme-card light', form.theme === 'light' && 'active')} onClick={() => patchSettings({ theme: 'light' }, 'Mode clair activé.')}>
                <div className="theme-preview light"><span /><span /><span /><span /></div>
                <div className="row-between"><b>Mode clair</b>{form.theme === 'light' && <Check size={16} className="accent" />}</div>
                <span className="muted" style={{ fontSize: 12 }}>Blanc papier et encre noire, lumineux et net en pleine journée.</span>
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-title mb-4"><Palette size={16} /> Nuance d’accent</div>
            <p className="muted mb-12" style={{ fontSize: 13 }}>Choisissez une nuance monochrome pour les états actifs, les liens et les graphiques. Le noir et blanc reste la base de l’interface.</p>
            <div className="accent-grid">
              {ACCENTS.map((a) => {
                const preview =
                  (form.theme === 'dark'
                    ? { teal: '#f4f4f2', blue: '#d4d4d8', violet: '#a1a1aa', amber: '#e4e4e7', rose: '#d1d5db', emerald: '#d6d3d1' }
                    : { teal: '#0b0b0c', blue: '#3f3f46', violet: '#52525b', amber: '#71717a', rose: '#6b6b72', emerald: '#78716c' })[a.value as 'teal'] ?? a.color;
                return (
                  <button key={a.value} type="button" className={cx('accent-card', form.accent === a.value && 'active')} onClick={() => patchSettings({ accent: a.value }, `Thème « ${a.label} » appliqué.`)}>
                    <span className="accent-swatch" style={{ background: preview }}>{form.accent === a.value && <Check size={15} />}</span>
                    <b>{a.label}</b>
                    <span className="muted" style={{ fontSize: 11 }}>{preview}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-title mb-12"><SlidersHorizontal size={16} /> Densité d’affichage</div>
            <div className="row wrap gap-8">
              <button type="button" className={cx('chip-filter', form.density === 'comfortable' && 'active')} onClick={() => patchSettings({ density: 'comfortable' }, 'Densité confortable appliquée.')}>Confortable (par défaut)</button>
              <button type="button" className={cx('chip-filter', form.density === 'compact' && 'active')} onClick={() => patchSettings({ density: 'compact' }, 'Densité compacte appliquée.')}>Compacte (plus d’informations à l’écran)</button>
            </div>
            <p className="widget-note">La densité compacte réduit légèrement la taille du texte. La mise en page s’adapte automatiquement à la taille de votre fenêtre.</p>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------- Général */}
      {tab === 'general' && (
        <div className="stack gap-16">
          <div className="card">
            <div className="card-title mb-12"><SlidersHorizontal size={16} /> Formats et unités</div>
            <div className="form-grid-3">
              <Field label="Symbole monétaire" hint="Utilisé pour les budgets, dépenses et rapports.">
                <select className="select" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as AppSettings['currency'] })}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Format des dates">
                <select className="select" value={form.dateFormat} onChange={(e) => setForm({ ...form, dateFormat: e.target.value as AppSettings['dateFormat'] })}>
                  <option value="dd/MM/yyyy">JJ/MM/AAAA (31/12/2026)</option>
                  <option value="yyyy-MM-dd">AAAA-MM-JJ (2026-12-31)</option>
                  <option value="dd-MM-yyyy">JJ-MM-AAAA (31-12-2026)</option>
                </select>
              </Field>
              <Field label="Premier jour de la semaine">
                <select className="select" value={form.weekStart} onChange={(e) => setForm({ ...form, weekStart: Number(e.target.value) as 0 | 1 })}>
                  <option value={1}>Lundi</option>
                  <option value={0}>Dimanche</option>
                </select>
              </Field>
              <Field label="Mode de progression par défaut" hint="Proposé lors de la création d’un nouveau projet (modifiable projet par projet).">
                <select className="select" value={form.defaultProgressMode} onChange={(e) => setForm({ ...form, defaultProgressMode: e.target.value as AppSettings['defaultProgressMode'] })}>
                  {PROGRESS_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </Field>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => saveSection({ currency: form.currency, dateFormat: form.dateFormat, weekStart: Number(form.weekStart) as 0 | 1, defaultProgressMode: form.defaultProgressMode })}><Save size={15} /> Enregistrer les préférences</button>
            </div>
          </div>
          <div className="info-box">
            <Info size={16} />
            <div>L’interface de Pilotis est entièrement en français. Les montants sont affichés avec le format français (espace comme séparateur de milliers, virgule décimale) et la devise choisie.</div>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------- Progression & santé */}
      {tab === 'progress' && (
        <div className="stack gap-16">
          <div className="card">
            <div className="card-title mb-4"><HeartPulse size={16} /> Seuils de l’indicateur de santé</div>
            <p className="muted mb-12" style={{ fontSize: 13 }}>Chaque projet démarre à 100 points. Des pénalités sont retirées selon les faits constatés (retards, blocages, budget, inactivité, risques, jalons manqués). Le statut dépend du score final :</p>
            <div className="form-grid-4">
              <Field label="Excellent si score ≥"><input className="input" type="number" min={0} max={100} value={rules.excellent} onChange={(e) => setRule('excellent', Number(e.target.value))} /></Field>
              <Field label="Normal si score ≥"><input className="input" type="number" min={0} max={100} value={rules.normal} onChange={(e) => setRule('normal', Number(e.target.value))} /></Field>
              <Field label="À surveiller si score ≥"><input className="input" type="number" min={0} max={100} value={rules.watch} onChange={(e) => setRule('watch', Number(e.target.value))} /></Field>
              <Field label="En difficulté si score ≥"><input className="input" type="number" min={0} max={100} value={rules.difficult} onChange={(e) => setRule('difficult', Number(e.target.value))} /></Field>
            </div>
            <div className="row wrap gap-8 mt-8">
              <Pill label={`Excellent ≥ ${rules.excellent}`} color="#10b981" />
              <Pill label={`Normal ≥ ${rules.normal}`} color="#38bdf8" />
              <Pill label={`À surveiller ≥ ${rules.watch}`} color="#f59e0b" />
              <Pill label={`En difficulté ≥ ${rules.difficult}`} color="#fb7185" />
              <Pill label={`Critique < ${rules.difficult}`} color="#ef4444" />
            </div>
          </div>

          <div className="card">
            <div className="card-title mb-4"><ShieldAlert size={16} /> Pénalités appliquées</div>
            <p className="muted mb-12" style={{ fontSize: 13 }}>Ajustez chaque pénalité (en points) selon la sensibilité de votre pilotage. Les raisons et pénalités exactes sont toujours affichées sur chaque projet.</p>
            <div className="form-grid-4">
              <Field label="Tâche en retard (par tâche)"><input className="input" type="number" min={0} value={rules.lateTaskPenalty} onChange={(e) => setRule('lateTaskPenalty', Number(e.target.value))} /></Field>
              <Field label="Projet en retard"><input className="input" type="number" min={0} value={rules.overdueProjectPenalty} onChange={(e) => setRule('overdueProjectPenalty', Number(e.target.value))} /></Field>
              <Field label="Tâche bloquée (par tâche)"><input className="input" type="number" min={0} value={rules.blockedTaskPenalty} onChange={(e) => setRule('blockedTaskPenalty', Number(e.target.value))} /></Field>
              <Field label="Plafond pénalité blocages"><input className="input" type="number" min={0} value={rules.blockedTaskCap} onChange={(e) => setRule('blockedTaskCap', Number(e.target.value))} /></Field>
              <Field label="Dépassement de budget"><input className="input" type="number" min={0} value={rules.budgetOverrunPenalty} onChange={(e) => setRule('budgetOverrunPenalty', Number(e.target.value))} /></Field>
              <Field label="Seuil alerte budget (%)"><input className="input" type="number" min={1} max={100} value={rules.budgetWarningPercent} onChange={(e) => setRule('budgetWarningPercent', Number(e.target.value))} /></Field>
              <Field label="Budget proche du plafond"><input className="input" type="number" min={0} value={rules.budgetWarningPenalty} onChange={(e) => setRule('budgetWarningPenalty', Number(e.target.value))} /></Field>
              <Field label="Projet inactif"><input className="input" type="number" min={0} value={rules.inactivityPenalty} onChange={(e) => setRule('inactivityPenalty', Number(e.target.value))} /></Field>
              <Field label="Risque ouvert (par risque)"><input className="input" type="number" min={0} value={rules.riskPenalty} onChange={(e) => setRule('riskPenalty', Number(e.target.value))} /></Field>
              <Field label="Jalon manqué"><input className="input" type="number" min={0} value={rules.missedMilestonePenalty} onChange={(e) => setRule('missedMilestonePenalty', Number(e.target.value))} /></Field>
              <Field label="Retard de progression (réel < prévu)"><input className="input" type="number" min={0} value={rules.behindPenalty} onChange={(e) => setRule('behindPenalty', Number(e.target.value))} /></Field>
              <Field label="Inactivité : seuil (jours)" hint="Utilisé par le Cockpit et les alertes d’inactivité."><input className="input" type="number" min={1} max={365} value={Number(form.inactivityDays) || 1} onChange={(e) => setForm({ ...form, inactivityDays: Math.max(1, Number(e.target.value) || 1) })} /></Field>
            </div>
            <div className="row wrap gap-8 mt-16" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setForm((f) => ({ ...f, healthRules: { ...DEFAULT_HEALTH_RULES } }))}><RotateCcw size={15} /> Valeurs par défaut</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => saveSection({ healthRules: form.healthRules, inactivityDays: Number(form.inactivityDays) || 7 }, 'Règles de santé et de progression enregistrées.')}><Save size={15} /> Enregistrer les règles</button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------- Productivité */}
      {tab === 'productivity' && (
        <div className="card">
          <div className="card-title mb-4"><Zap size={16} /> Pondérations de l’indicateur de productivité</div>
          <p className="muted mb-12" style={{ fontSize: 13 }}>
            Le score est calculé sur les 7 derniers jours à partir de données réelles. Chaque critère reçoit une note brute sur 100, multipliée par son poids. Le score final est la moyenne pondérée des seuls critères mesurables (un critère sans données est exclu et son poids est redistribué).
          </p>
          <div className="form-grid">
            {([
              ['tasks', 'Tâches terminées', 'Nombre de tâches terminées sur 7 jours (référence : 10 tâches).'],
              ['objectives', 'Objectifs atteints', 'Part des objectifs quotidiens et hebdomadaires de la période qui sont atteints.'],
              ['timeEfficiency', 'Efficacité du temps', 'Temps réel comparé au temps estimé des tâches terminées (100 si proche ou inférieur à l’estimation).'],
              ['regularity', 'Régularité de l’activité', 'Jours distincts avec activité ou temps pointé sur les 7 derniers jours.'],
              ['deadlines', 'Respect des échéances', 'Part des tâches terminées à temps parmi celles qui avaient une échéance.'],
            ] as [keyof AppSettings['productivityWeights'], string, string][]).map(([key, label, help]) => (
              <Field key={key} label={label} hint={help}>
                <input className="input" type="number" min={0} max={100} step={5} value={form.productivityWeights[key]} onChange={(e) => setWeight(key, Number(e.target.value))} />
              </Field>
            ))}
          </div>
          <div className="row-between wrap gap-12 mt-16">
            <span className="muted" style={{ fontSize: 12.5 }}>Total des poids : <b className={weightTotal <= 0 ? 'danger' : 'soft'}>{weightTotal}</b>{weightTotal <= 0 ? ' — au moins un poids doit être supérieur à 0.' : ' — les poids n’ont pas besoin de totaliser 100.'}</span>
            <div className="row gap-8">
              <button type="button" className="btn btn-ghost" onClick={() => setForm((f) => ({ ...f, productivityWeights: { ...DEFAULT_PRODUCTIVITY_WEIGHTS } }))}><RotateCcw size={15} /> Valeurs par défaut (25/15/20/20/20)</button>
              <button type="button" className="btn btn-primary" disabled={saving || weightTotal <= 0} onClick={() => saveSection({ productivityWeights: form.productivityWeights }, 'Pondérations de productivité enregistrées.')}><Save size={15} /> Enregistrer les pondérations</button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------- Notifications */}
      {tab === 'notifications' && (
        <div className="stack gap-16">
          <div className="card">
            <div className="card-title mb-12"><Bell size={16} /> Alertes et notifications</div>
            <div className="stack gap-14">
              <div className="row-between wrap gap-12">
                <div>
                  <b>Notifications Windows</b>
                  <p className="muted" style={{ fontSize: 12.5 }}>Affiche les alertes importantes sous forme de toast natif Windows lorsque l’application est ouverte. Un clic ouvre le centre de notifications.</p>
                </div>
                <Toggle checked={Boolean(form.windowsNotifications)} onChange={(v) => patchSettings({ windowsNotifications: v }, v ? 'Notifications Windows activées.' : 'Notifications Windows désactivées.')} />
              </div>
              <div className="divider" />
              <div className="form-grid-3">
                <Field label="Échéance « proche » (jours)" hint="Délai par défaut utilisé par les règles d’échéance proche.">
                  <input className="input" type="number" min={1} max={60} value={form.notificationDueDays} onChange={(e) => setForm({ ...form, notificationDueDays: Math.max(1, Number(e.target.value) || 1) })} />
                </Field>
                <Field label="Alerte budget (%)" hint="Seuil par défaut de consommation du budget avant alerte.">
                  <input className="input" type="number" min={1} max={100} value={form.notificationBudgetWarn} onChange={(e) => setForm({ ...form, notificationBudgetWarn: Math.max(1, Math.min(100, Number(e.target.value) || 90)) })} />
                </Field>
                <Field label="Fréquence d’analyse (minutes)" hint="Intervalle entre deux analyses automatiques des règles (échéances, budgets, inactivité).">
                  <input className="input" type="number" min={5} max={1440} value={form.automationIntervalMin} onChange={(e) => setForm({ ...form, automationIntervalMin: Math.max(5, Number(e.target.value) || 15) })} />
                </Field>
              </div>
              <div className="row wrap gap-8" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => navigate('automations')}><Zap size={15} /> Ouvrir les automatisations</button>
                <button type="button" className="btn btn-secondary" onClick={() => navigate('notifications')}><Bell size={15} /> Centre de notifications</button>
                <button type="button" className="btn btn-primary" disabled={saving} onClick={() => saveSection({ notificationDueDays: form.notificationDueDays, notificationBudgetWarn: form.notificationBudgetWarn, automationIntervalMin: form.automationIntervalMin }, 'Préférences de notifications enregistrées.')}><Save size={15} /> Enregistrer</button>
              </div>
            </div>
          </div>
          <div className="info-box">
            <Info size={16} />
            <div>Les notifications sont générées par les règles d’automatisation (intégrées ou personnalisées). Vous pouvez les activer, les désactiver ou les personnaliser dans la page Automatisations. Sans autorisation Windows, les alertes restent disponibles dans le centre de notifications de Pilotis.</div>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------- Compte & synchronisation */}
      {tab === 'account' && (
        <AccountPanel onLogout={async () => { await reloadBootstrap(); }} />
      )}

      {/* ----------------------------------------------------------- TeraBox */}
      {tab === 'terabox' && <TeraBoxPanel />}

      {/* ----------------------------------------------------------- Sauvegardes & système */}
      {tab === 'backups' && (
        <div className="stack gap-16">
          <div className="card">
            <div className="row-between wrap gap-12 mb-12">
              <div>
                <div className="card-title"><HardDriveDownload size={16} /> Sauvegardes automatiques</div>
                <div className="card-subtitle">La base SQLite est copiée à intervalle régulier vers le dossier de sauvegarde. Les sauvegardes de sécurité (avant restauration, import ou réinitialisation) ne sont jamais supprimées automatiquement.</div>
              </div>
              <button type="button" className="btn btn-primary" onClick={createBackup} disabled={backupBusy === 'create'}><Plus size={15} /> {backupBusy === 'create' ? 'Sauvegarde…' : 'Créer une sauvegarde maintenant'}</button>
            </div>
            <div className="form-grid-4">
              <div className="row gap-10" style={{ alignItems: 'center' }}>
                <Toggle checked={Boolean(form.autoBackup)} onChange={(v) => patchSettings({ autoBackup: v }, v ? 'Sauvegarde automatique activée.' : 'Sauvegarde automatique désactivée.')} label="Sauvegarde automatique" />
              </div>
              <Field label="Fréquence (heures)">
                <input className="input" type="number" min={1} max={168} value={form.autoBackupFrequencyHours} onChange={(e) => setForm({ ...form, autoBackupFrequencyHours: Math.max(1, Number(e.target.value) || 24) })} />
              </Field>
              <Field label="Sauvegardes automatiques conservées">
                <input className="input" type="number" min={1} max={100} value={form.autoBackupKeep} onChange={(e) => setForm({ ...form, autoBackupKeep: Math.max(1, Number(e.target.value) || 10) })} />
              </Field>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => saveSection({ autoBackupFrequencyHours: form.autoBackupFrequencyHours, autoBackupKeep: form.autoBackupKeep }, 'Paramètres de sauvegarde enregistrés.')}><Save size={15} /> Enregistrer</button>
              </div>
            </div>
            <p className="widget-note">Dernière sauvegarde : {settings.lastBackupAt ? formatDateTime(settings.lastBackupAt, settings.dateFormat) : 'jamais'}. Les fichiers sont nommés <span className="mono">pilotis-backup-AAAA-MM-JJ_HH-MM-SS.db</span> et <span className="mono">pilotis-avant-….db</span>.</p>
          </div>

          {info && (
            <div className="card">
              <div className="card-title mb-12"><Database size={16} /> Emplacements et stockage</div>
              <div className="path-grid">
                <div><span className="field-label">Dossier de données (base + fichiers gérés)</span><code>{info.dataDir}</code></div>
                <div><span className="field-label">Dossier de sauvegarde</span><code>{info.backupDir}</code></div>
                <div><span className="field-label">Base de données SQLite</span><code>{info.dbPath} · {sizeLabel(info.dbSize)}</code></div>
                <div><span className="field-label">Version · plateforme</span><code>Pilotis {info.version} · {info.platform} · {info.isDev ? 'développement' : 'production'}</code></div>
              </div>
              <div className="row wrap gap-8 mt-12">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => api['system.openDataDir']().catch((e) => toast(errText(e), 'error'))}><FolderOpen size={14} /> Ouvrir le dossier de données</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => api['system.openBackupDir']().catch((e) => toast(errText(e), 'error'))}><FolderOpen size={14} /> Ouvrir le dossier de sauvegarde</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={chooseBackupDir}><FolderOpen size={14} /> Changer le dossier de sauvegarde</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={chooseDataDir}><Database size={14} /> Déplacer le dossier de données…</button>
              </div>
              <p className="widget-note">Les données sont stockées hors du dossier d’installation (par défaut dans %APPDATA%\Pilotis). Sur cet ordinateur, il s’agit du cache local de votre compte, synchronisé automatiquement. Mettre à jour ou réinstaller Pilotis ne supprime pas vos projets.</p>
            </div>
          )}

          <div className="card">
            <div className="row-between wrap gap-12 mb-12">
              <div>
                <div className="card-title"><ArchiveRestore size={16} /> Sauvegardes disponibles</div>
                <div className="card-subtitle">{backups.length} fichier(s) — restauration avec sauvegarde de sécurité automatique.</div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={loadSystem}><RefreshCw size={14} /> Rafraîchir</button>
            </div>
            {backups.length === 0 ? (
              <EmptyState compact icon={Database} title="Aucune sauvegarde" text="Créez une première sauvegarde manuelle ou activez la sauvegarde automatique." action={<button type="button" className="btn btn-primary btn-sm" onClick={createBackup}><Plus size={14} /> Créer une sauvegarde</button>} />
            ) : (
              <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table className="table table-compact">
                  <thead><tr><th>Fichier</th><th>Date</th><th>Taille</th><th>Type</th><th /></tr></thead>
                  <tbody>
                    {backups.map((b) => {
                      const safety = b.fileName.startsWith('pilotis-avant-');
                      return (
                        <tr key={b.fileName} className={cx(backupBusy === b.fileName && 'row-muted')}>
                          <td><span className="cell-main mono" style={{ fontSize: 12 }}>{b.fileName}</span></td>
                          <td className="nowrap">{formatDateTime(b.createdAt, settings.dateFormat)}</td>
                          <td className="nowrap">{sizeLabel(b.size)}</td>
                          <td>{safety ? <Pill label="Sécurité" color="#fbbf24" /> : <Pill label="Sauvegarde" color="#78716c" />}</td>
                          <td>
                            <div className="row gap-6" style={{ justifyContent: 'flex-end' }}>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => restoreBackup(b)} disabled={backupBusy === b.fileName}><RotateCcw size={13} /> Restaurer</button>
                              <button type="button" className="icon-btn subtle danger" onClick={() => deleteBackup(b)} title="Supprimer le fichier de sauvegarde"><Trash2 size={14} /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid-12">
            <div className="card span-6">
              <div className="card-title mb-8"><ShieldCheck size={16} /> Intégrité et archive complète</div>
              <p className="muted mb-12" style={{ fontSize: 12.5 }}>Vérifiez l’intégrité de la base (SQLite, clés étrangères, cohérence des projets) ou déplacez toute l’application vers un autre ordinateur avec une archive ZIP complète (base + fichiers gérés).</p>
              <div className="row wrap gap-8">
                <button type="button" className="btn btn-secondary" onClick={checkIntegrity} disabled={backupBusy === 'integrity'}><ShieldCheck size={15} /> {backupBusy === 'integrity' ? 'Vérification…' : 'Vérifier l’intégrité'}</button>
                <button type="button" className="btn btn-secondary" onClick={exportAll} disabled={backupBusy === 'export'}><Download size={15} /> Exporter tout (ZIP)</button>
                <button type="button" className="btn btn-secondary" onClick={importAll}><Upload size={15} /> Importer une archive complète…</button>
              </div>
              {integrity && (
                <div className={cx('integrity-box mt-12', integrity.ok ? 'ok' : 'warn')}>
                  <div className="row gap-8">
                    {integrity.ok ? <CircleCheck size={17} /> : <TriangleAlert size={17} />}
                    <b>{integrity.ok ? 'Base intègre : aucune anomalie détectée.' : 'Anomalies détectées — consultez les messages.'}</b>
                  </div>
                  {integrity.messages.length > 0 && (
                    <ul style={{ margin: '8px 0 0 18px', padding: 0, fontSize: 12.5 }}>
                      {integrity.messages.map((m, i) => <li key={i}>{m}</li>)}
                    </ul>
                  )}
                  <div className="muted mt-8" style={{ fontSize: 11.5 }}>
                    {Object.entries(integrity.counts).map(([k, v]) => `${v} ${k}`).join(' · ')}
                  </div>
                </div>
              )}
            </div>

            <div className="card span-6 danger-zone-card">
              <div className="card-title mb-8"><TriangleAlert size={16} /> Démonstration et remise à zéro</div>
              <p className="muted mb-12" style={{ fontSize: 12.5 }}>Ces actions sont réservées à la préparation ou au nettoyage complet de l’espace de travail. Une sauvegarde de sécurité est systématiquement créée avant leur exécution, mais elles restent sensibles.</p>
              <div className="row wrap gap-8">
                <button type="button" className="btn btn-secondary" onClick={loadDemo} disabled={backupBusy === 'demo'}><Download size={15} /> {backupBusy === 'demo' ? 'Chargement…' : 'Charger les données de démonstration'}</button>
                <button type="button" className="btn btn-danger" onClick={resetData} disabled={backupBusy === 'reset'}><Trash2 size={15} /> {backupBusy === 'reset' ? 'Réinitialisation…' : 'Réinitialiser toutes les données…'}</button>
              </div>
              {info && (
                <div className="muted mt-12" style={{ fontSize: 11.5 }}>
                  Contenu actuel : {info.counts.projects ?? 0} projet(s), {info.counts.tasks ?? 0} tâche(s), {info.counts.time_entries ?? 0} session(s) de temps, {info.counts.transactions ?? 0} transaction(s).
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------------- Profils */}
      {tab === 'profiles' && (
        <div className="stack gap-16">
          <div className="card">
            <div className="card-title mb-4"><UserRound size={16} /> Profils de configuration</div>
            <p className="muted mb-12" style={{ fontSize: 13 }}>Enregistrez plusieurs configurations (thème, couleur, densité, disposition du Cockpit, règles de santé, pondérations, formats, préférences de notification) et basculez d’un profil à l’autre en un clic. Les profils ne contiennent pas vos données de projets.</p>
            <div className="row wrap gap-8">
              <div className="search-box grow" style={{ maxWidth: 360 }}>
                <UserRound size={15} />
                <input className="input" placeholder="Nom du nouveau profil (ex. Travail, Personnel, Présentation…)" value={profileName} onChange={(e) => setProfileName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveProfile()} />
              </div>
              <button type="button" className="btn btn-primary" onClick={saveProfile} disabled={!profileName.trim()}><Save size={15} /> Enregistrer la configuration actuelle</button>
              <button type="button" className="btn btn-ghost" onClick={resetSettings}><RotateCcw size={15} /> Restaurer les paramètres par défaut</button>
            </div>
          </div>
          {settings.profiles.length === 0 ? (
            <div className="card"><EmptyState icon={UserRound} title="Aucun profil enregistré" text="Personnalisez votre thème, votre Cockpit et vos préférences, puis enregistrez un premier profil pour les retrouver ou les partager." /></div>
          ) : (
            <div className="grid-auto-sm">
              {settings.profiles.map((p) => (
                <div key={p.id} className="card profile-card">
                  <div className="row-between">
                    <div className="row gap-10">
                      <div className="profile-avatar">{p.name.slice(0, 2).toUpperCase()}</div>
                      <div>
                        <b>{p.name}</b>
                        <div className="muted" style={{ fontSize: 11.5 }}>Créé le {formatDateTime(p.createdAt, settings.dateFormat)}</div>
                      </div>
                    </div>
                  </div>
                  <div className="row wrap gap-6">
                    {p.settings.theme && <Pill label={p.settings.theme === 'dark' ? 'Sombre' : 'Clair'} color="#71717a" />}
                    {p.settings.accent && <Pill label={ACCENTS.find((a) => a.value === p.settings.accent)?.label ?? p.settings.accent} color={ACCENTS.find((a) => a.value === p.settings.accent)?.color ?? '#2dd4bf'} />}
                    {p.settings.cockpitLayouts && <Pill label={`${p.settings.cockpitLayouts.length} disposition(s)`} color="#52525b" />}
                    {p.settings.currency && <Pill label={p.settings.currency} color="#78716c" />}
                  </div>
                  <div className="row gap-8 mt-8">
                    <button type="button" className="btn btn-primary btn-sm grow" onClick={() => applyProfile(p.id)}><Check size={14} /> Appliquer ce profil</button>
                    <button type="button" className="icon-btn subtle danger" onClick={() => deleteProfile(p.id, p.name)} title="Supprimer le profil"><Trash2 size={15} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ----------------------------------------------------------- Modèles */}
      {tab === 'templates' && (
        <div className="stack gap-16">
          <div className="info-box">
            <FileStack size={16} />
            <div className="grow">Les modèles permettent de créer un projet complet (phases, tâches, sous-tâches, checklists, jalons avec échéances relatives) ou une tâche (checklist et sous-tâches) en quelques secondes. Enregistrez un projet comme modèle depuis « Mes projets » ou une tâche depuis sa fiche.</div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('project-create')}>Créer un projet depuis un modèle</button>
          </div>
          {templates.length === 0 ? (
            <div className="card"><EmptyState icon={FileStack} title="Aucun modèle" text="Enregistrez un projet ou une tâche existante comme modèle pour le réutiliser." /></div>
          ) : (
            <div className="grid-auto-sm">
              {templates.map((t) => {
                const taskCount = t.kind === 'project' ? ((t.data as ProjectTemplateData).phases ?? []).reduce((s, p) => s + (p.tasks?.length ?? 0), 0) : ((t.data as TaskTemplateData).subtasks?.length ?? 0);
                return (
                  <div key={t.id} className="card template-manage-card">
                    <div className="row-between">
                      <Pill label={t.kind === 'project' ? 'Modèle de projet' : 'Modèle de tâche'} color={t.kind === 'project' ? '#2dd4bf' : '#60a5fa'} />
                      <button type="button" className="icon-btn subtle danger" onClick={() => deleteTemplate(t)} title="Supprimer le modèle"><Trash2 size={15} /></button>
                    </div>
                    <b>{t.name}</b>
                    <p className="muted clamp-2" style={{ fontSize: 12.5 }}>{t.description || 'Sans description'}</p>
                    <div className="row wrap gap-6 muted" style={{ fontSize: 11.5 }}>
                      {t.kind === 'project' && <span>{((t.data as ProjectTemplateData).phases ?? []).length} phase(s)</span>}
                      <span>{taskCount} {t.kind === 'project' ? 'tâche(s)' : 'sous-tâche(s)'}</span>
                      <span>· créé le {formatDateTime(t.createdAt, settings.dateFormat)}</span>
                    </div>
                    {t.kind === 'project' && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('project-create')}><Plus size={14} /> Utiliser pour un nouveau projet</button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ----------------------------------------------------------- À propos */}
      {tab === 'about' && (
        <div className="stack gap-16">
          <div className="card about-hero">
            <img src="./icon.png" alt="" className="about-logo" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
            <div className="grow">
              <div className="eyebrow">Pilotis {boot.config.version}</div>
              <h2>Votre centre de contrôle personnel et professionnel pour tous vos projets.</h2>
              <p className="muted" style={{ fontSize: 13.5, marginTop: 6 }}>
                Pilotis réunit le Cockpit intelligent, la gestion complète des projets et tâches, le planning, le Kanban, le Gantt, le temps, le budget, les documents, les notes, les objectifs, les risques, les automatisations, les rapports et des sauvegardes fiables — avec vos données synchronisées sur votre compte et disponibles hors ligne sur chaque appareil.
              </p>
              <div className="row wrap gap-8 mt-12">
                <button type="button" className="btn btn-primary" onClick={() => api['system.openDocsFolder']().catch((e) => toast(errText(e), 'error'))}><FolderOpen size={15} /> Ouvrir la documentation</button>
                <button type="button" className="btn btn-secondary" onClick={openShortcuts}><Keyboard size={15} /> Raccourcis clavier</button>
                <button type="button" className="btn btn-secondary" onClick={() => openTaskModal(null)}><Plus size={15} /> Nouvelle tâche</button>
              </div>
            </div>
          </div>
          <div className="grid-12">
            <div className="card span-6">
              <div className="card-title mb-12"><Info size={16} /> Documentation fournie</div>
              <ul className="about-list">
                <li><b>Manuel d’utilisation</b> — prise en main, Cockpit, projets, tâches, planning, Kanban, Gantt, temps, budget, documents, notes, objectifs, risques, automatisations, rapports, personnalisation.</li>
                <li><b>Documentation technique</b> — architecture, schéma de base de données, moteur de calcul, sécurité, packaging et compilation.</li>
                <li><b>Guide de sauvegarde et restauration</b> — sauvegardes automatiques/manuelles, restauration, export/import complet, déplacement du dossier de données, intégrité.</li>
                <li><b>Guide de synchronisation</b> — compte Pilotis, fonctionnement de la synchronisation, hébergement du serveur et dépannage.</li>
              </ul>
              <p className="widget-note">Ces documents sont installés avec l’application dans le dossier <span className="mono">docs</span> de ressources. Le bouton « Ouvrir la documentation » les affiche dans l’Explorateur Windows.</p>
            </div>
            <div className="card span-6">
              <div className="card-title mb-12"><Database size={16} /> Votre compte et vos données</div>
              <ul className="about-list">
                <li>Vos données sont rattachées à votre compte Pilotis et synchronisées sur tous vos appareils.</li>
                <li>Cache local SQLite (synchronisé, supprimé à la déconnexion) : <span className="mono">{shortPath(boot.config.dbPath)}</span></li>
                <li>Dossier de données : <span className="mono">{shortPath(boot.config.dataDir)}</span></li>
                <li>Sauvegardes automatiques et manuelles avec rotation, sauvegardes de sécurité avant toute opération sensible.</li>
                <li>Corbeille et restauration : aucune suppression définitive sans confirmation.</li>
              </ul>
              <div className="row wrap gap-8 mt-12">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('account')}><Cloud size={14} /> Compte et synchronisation</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('backups')}><HardDriveDownload size={14} /> Gérer les sauvegardes</button>
                {activeTimer && <span className="pill pill-soft" style={{ color: '#34d399', backgroundColor: 'rgba(52,211,153,.12)', borderColor: 'transparent' }}>Chronomètre actif</span>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

void formatMinutes;
void Modal;
void shortPath;
