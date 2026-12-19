import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CircleDollarSign,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { ProjectSummary, Transaction } from '@shared/types';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '@shared/constants';
import { addMonths, formatDate, formatMoney, monthShort, startOfMonth, todayStr } from '@shared/date';
import { BarSeriesChart, ChartLegend, DonutChart, PALETTE } from '../components/charts';
import {
  ActionMenu,
  EmptyState,
  Field,
  KpiCard,
  Modal,
  PageHeader,
  Pill,
  ProgressBar,
  Spinner,
  cx,
} from '../components/ui';

interface TxForm {
  id?: number;
  projectId: string;
  type: 'expense' | 'income';
  category: string;
  label: string;
  amount: number;
  date: string;
  notes: string;
  attachmentName?: string | null;
}

export function BudgetPage() {
  const { dataVersion, refresh, params, projectsLite, toast, confirm, openProject, settings } = useApp();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProject, setSelectedProject] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<TxForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [p, t] = await Promise.all([api['projects.list']({ archived: 'all' }), api['transactions.list']()]);
      setProjects(p.filter((x) => !x.deletedAt));
      setTransactions(t);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(projects.length === 0 && transactions.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  useEffect(() => {
    const f = params.filter ?? '';
    if (params.projectId != null) setSelectedProject(String(params.projectId));
    if (f.startsWith('tx:')) {
      const id = Number(f.slice(3));
      setHighlightId(id);
      window.setTimeout(() => document.getElementById(`tx-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
    }
  }, [params.filter, params.projectId, transactions.length]);

  const selectableProjects = projects.filter((p) => !p.archived || String(p.id) === selectedProject);

  const scoped = useMemo(() => {
    return transactions.filter((t) => {
      if (selectedProject !== 'all' && t.projectId !== Number(selectedProject)) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      const q = search.trim().toLowerCase();
      if (q && !`${t.label} ${t.category} ${t.notes} ${t.projectName ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [transactions, selectedProject, typeFilter, categoryFilter, search]);

  const categories = useMemo(() => Array.from(new Set(transactions.map((t) => t.category).filter(Boolean))).sort(), [transactions]);

  const totals = useMemo(() => {
    if (selectedProject === 'all') {
      const active = projects.filter((p) => !p.archived);
      const initial = active.reduce((s, p) => s + p.budget.initial, 0);
      const planned = active.reduce((s, p) => s + p.budget.planned, 0);
      const expenses = active.reduce((s, p) => s + p.budget.expenses, 0);
      const incomes = active.reduce((s, p) => s + p.budget.incomes, 0);
      return { initial, planned, expenses, incomes, available: planned - expenses, percent: planned > 0 ? (expenses / planned) * 100 : 0, over: expenses > planned && planned > 0, warning: planned > 0 && expenses / planned >= 0.9 && expenses <= planned };
    }
    const p = projects.find((x) => x.id === Number(selectedProject));
    if (!p) return { initial: 0, planned: 0, expenses: 0, incomes: 0, available: 0, percent: 0, over: false, warning: false };
    return { initial: p.budget.initial, planned: p.budget.planned, expenses: p.budget.expenses, incomes: p.budget.incomes, available: p.budget.planned - p.budget.expenses, percent: p.budget.percent, over: p.budget.overBudget, warning: p.budget.warning };
  }, [projects, selectedProject]);

  const categoryData = useMemo(() => {
    const list = transactions.filter((t) => t.type === 'expense' && (selectedProject === 'all' || t.projectId === Number(selectedProject)));
    const map = new Map<string, number>();
    for (const t of list) map.set(t.category || 'Divers', (map.get(t.category || 'Divers') ?? 0) + t.amount);
    const arr = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    const top = arr.slice(0, 6).map(([name, value], i) => ({ name, value: Math.round(value * 100) / 100, color: PALETTE[i % PALETTE.length] }));
    if (arr.length > 6) top.push({ name: 'Autres', value: Math.round(arr.slice(6).reduce((s, x) => s + x[1], 0) * 100) / 100, color: '#64748b' });
    return top;
  }, [transactions, selectedProject]);

  const monthlyData = useMemo(() => {
    const base = startOfMonth(todayStr());
    const months = Array.from({ length: 6 }, (_, i) => addMonths(base, i - 5));
    return months.map((mStr) => {
      const key = mStr.slice(0, 7);
      let dep = 0, rev = 0;
      for (const t of transactions) {
        if ((t.date ?? '').slice(0, 7) !== key) continue;
        if (selectedProject !== 'all' && t.projectId !== Number(selectedProject)) continue;
        if (t.type === 'expense') dep += t.amount;
        else rev += t.amount;
      }
      const d = new Date(`${mStr}T00:00:00`);
      return { month: `${monthShort(d.getMonth())} ${String(d.getFullYear()).slice(2)}`, Dépenses: Math.round(dep * 100) / 100, Revenus: Math.round(rev * 100) / 100 };
    });
  }, [transactions, selectedProject]);

  const alertProjects = useMemo(() => projects.filter((p) => !p.archived && (p.budget.overBudget || p.budget.warning)), [projects]);

  const openNew = (type: 'expense' | 'income' = 'expense') => {
    const pid = selectedProject !== 'all' ? selectedProject : projects.find((p) => !p.archived)?.id;
    if (!pid) {
      toast('Créez d’abord un projet pour enregistrer une transaction.', 'warning');
      return;
    }
    setModal({ projectId: String(pid), type, category: type === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0], label: '', amount: 0, date: todayStr(), notes: '' });
  };

  const openEdit = (t: Transaction) => {
    setModal({ id: t.id, projectId: String(t.projectId), type: t.type, category: t.category, label: t.label, amount: t.amount, date: (t.date ?? todayStr()).slice(0, 10), notes: t.notes ?? '', attachmentName: t.attachmentName });
  };

  const save = async () => {
    if (!modal) return;
    if (!modal.label.trim()) {
      toast('Le libellé est obligatoire.', 'warning');
      return;
    }
    if (!modal.projectId) {
      toast('Sélectionnez un projet.', 'warning');
      return;
    }
    if (!(Number(modal.amount) > 0)) {
      toast('Le montant doit être supérieur à zéro.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api['transactions.save']({
        id: modal.id,
        projectId: Number(modal.projectId),
        type: modal.type,
        category: modal.category,
        label: modal.label.trim(),
        amount: Number(modal.amount),
        date: modal.date || todayStr(),
        notes: modal.notes,
      });
      await refresh();
      await load();
      toast(modal.id ? 'Transaction mise à jour.' : modal.type === 'expense' ? 'Dépense enregistrée.' : 'Revenu enregistré.', 'success');
      setModal(null);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (t: Transaction) => {
    const ok = await confirm({
      title: 'Supprimer cette transaction ?',
      message: `« ${t.label} » (${formatMoney(t.amount, settings.currency)})${t.attachmentName ? ' et son justificatif' : ''} sera placée dans la corbeille. Les totaux du projet seront recalculés.`,
      confirmLabel: 'Mettre à la corbeille',
      danger: true,
    });
    if (!ok) return;
    setBusyId(t.id);
    try {
      await api['transactions.delete'](t.id);
      await refresh();
      await load();
      toast('Transaction placée dans la corbeille.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const attach = async (t: Transaction, inModal = false) => {
    setBusyId(t.id);
    try {
      const updated = await api['transactions.attach'](t.id);
      await load();
      if (inModal && modal && updated) setModal({ ...modal, attachmentName: updated.attachmentName });
      if (updated?.attachmentName) toast('Justificatif joint.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openAttachment = async (t: Transaction) => {
    try {
      await api['transactions.openAttachment'](t.id);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const removeAttachment = async (t: Transaction, inModal = false) => {
    const ok = await confirm({ title: 'Retirer le justificatif ?', message: 'Le fichier copié dans le dossier de données sera supprimé. La transaction est conservée.', confirmLabel: 'Retirer le justificatif', danger: true });
    if (!ok) return;
    try {
      await api['transactions.removeAttachment'](t.id);
      await load();
      if (inModal && modal) setModal({ ...modal, attachmentName: null });
      toast('Justificatif retiré.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const modalTx = modal?.id ? transactions.find((t) => t.id === modal.id) : null;

  if (loading && projects.length === 0 && transactions.length === 0) return <div className="page-container"><Spinner label="Chargement des finances…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Finances"
        title="Budget et finances"
        subtitle="Suivez budgets prévisionnels, dépenses, revenus et justificatifs de chaque projet. Recevez des alertes dès que le plafond budgétaire approche."
        icon={Wallet}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => openNew('income')}><ArrowUpRight size={15} /> Nouveau revenu</button>
            <button type="button" className="btn btn-primary" onClick={() => openNew('expense')}><Plus size={15} /> Nouvelle dépense</button>
          </>
        }
      />

      {alertProjects.length > 0 && (
        <div className="alert-stack mb-16">
          {alertProjects.map((p) => (
            <div key={p.id} className={cx('budget-alert', p.budget.overBudget ? 'danger' : 'warning')}>
              <TriangleAlert size={16} />
              <div className="grow">
                <b>{p.budget.overBudget ? 'Budget dépassé' : 'Budget presque épuisé'} — {p.name}</b>
                <span> {Math.round(p.budget.percent)} % consommé ({formatMoney(p.budget.expenses, settings.currency)} sur {formatMoney(p.budget.planned, settings.currency)}{p.budget.overBudget ? `, dépassement de ${formatMoney(p.budget.expenses - p.budget.planned, settings.currency)}` : ''}).</span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedProject(String(p.id))}>Voir le détail</button>
            </div>
          ))}
        </div>
      )}

      <div className="card mb-16">
        <div className="toolbar wrap">
          <div className="row gap-8">
            <span className="field-label" style={{ margin: 0 }}>Périmètre</span>
            <select className="select" style={{ width: 270 }} value={selectedProject} onChange={(e) => setSelectedProject(e.target.value)}>
              <option value="all">Tous les projets</option>
              {selectableProjects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.archived ? ' (archivé)' : ''}</option>)}
            </select>
          </div>
          {selectedProject !== 'all' && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openProject(Number(selectedProject), 'budget')}>Ouvrir la fiche projet</button>
          )}
          <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>{scoped.length} transaction(s) affichée(s) sur {transactions.filter((t) => selectedProject === 'all' || t.projectId === Number(selectedProject)).length}</span>
        </div>
      </div>

      {projects.length === 0 ? (
        <div className="card"><EmptyState icon={Wallet} title="Aucun projet" text="Créez un projet pour définir un budget et enregistrer vos dépenses et revenus." /></div>
      ) : (
        <>
          <div className="grid-kpi-lg mb-16">
            <KpiCard label="Budget initial" value={formatMoney(totals.initial, settings.currency)} sub={selectedProject === 'all' ? 'Somme des projets actifs' : 'Montant de départ'} icon={CircleDollarSign} tone="slate" />
            <KpiCard label="Budget prévisionnel" value={formatMoney(totals.planned, settings.currency)} sub="Plafond alloué" icon={Wallet} tone="blue" />
            <KpiCard label="Dépenses" value={formatMoney(totals.expenses, settings.currency)} sub={totals.planned > 0 ? `${Math.round(totals.percent)} % du budget prévisionnel` : 'Aucun plafond défini'} icon={ArrowDownRight} tone={totals.over ? 'red' : totals.warning ? 'amber' : 'amber'} />
            <KpiCard label="Revenus" value={formatMoney(totals.incomes, settings.currency)} sub="Encaissements enregistrés" icon={ArrowUpRight} tone="green" />
            <KpiCard label="Solde prévisionnel" value={formatMoney(totals.available, settings.currency)} sub={totals.available < 0 ? 'Dépassement du budget prévu' : 'Reste à engager'} icon={TriangleAlert} tone={totals.available < 0 ? 'red' : 'accent'} />
            <KpiCard label="Taux de consommation" value={`${Math.round(totals.percent)} %`} sub={totals.planned > 0 ? `${formatMoney(Math.max(0, totals.available), settings.currency)} disponibles` : '—'} icon={Receipt} tone={totals.over ? 'red' : totals.warning ? 'amber' : 'green'} />
          </div>

          <div className="card mb-16">
            <div className="row-between mb-8">
              <div>
                <div className="card-title">Consommation du budget</div>
                <div className="card-subtitle">Dépenses engagées par rapport au budget prévisionnel{totals.planned > 0 ? ` — ${formatMoney(totals.expenses, settings.currency)} / ${formatMoney(totals.planned, settings.currency)}` : ''}.</div>
              </div>
              {totals.over && <Pill label="Plafond dépassé" color="#ef4444" icon={TriangleAlert} />}
              {!totals.over && totals.warning && <Pill label="Seuil d’alerte atteint (≥ 90 %)" color="#fbbf24" icon={TriangleAlert} />}
            </div>
            <ProgressBar value={Math.min(100, totals.percent)} height={12} color={totals.over ? '#ef4444' : totals.warning ? '#fbbf24' : 'var(--accent)'} />
            <div className="row-between mt-6 muted" style={{ fontSize: 11.5 }}>
              <span>0</span>
              <span>Seuil d’alerte : {settings.notificationBudgetWarn ?? 90} %</span>
              <span>{formatMoney(totals.planned, settings.currency)}</span>
            </div>
          </div>

          <div className="grid-12 mb-16">
            <div className="card span-7">
              <div className="card-title mb-4">Dépenses et revenus — 6 derniers mois</div>
              <div className="card-subtitle mb-8">{selectedProject === 'all' ? 'Tous les projets' : 'Projet sélectionné'}.</div>
              <ChartLegend items={[{ label: 'Dépenses', color: '#fbbf24' }, { label: 'Revenus', color: '#34d399' }]} />
              <BarSeriesChart
                data={monthlyData}
                xKey="month"
                series={[{ key: 'Dépenses', label: 'Dépenses', color: '#fbbf24' }, { key: 'Revenus', label: 'Revenus', color: '#34d399' }]}
                height={240}
                valueFormatter={(v) => formatMoney(v, settings.currency)}
                xTickFormatter={(v) => String(v)}
              />
            </div>
            <div className="card span-5">
              <div className="card-title mb-4">Répartition des dépenses par catégorie</div>
              <div className="card-subtitle mb-8">Sur l’ensemble des dépenses enregistrées.</div>
              <DonutChart
                data={categoryData}
                height={200}
                centerLabel={formatMoney(categoryData.reduce((s, c) => s + c.value, 0), settings.currency)}
                centerSub="dépenses"
                valueFormatter={(v) => formatMoney(v, settings.currency)}
              />
            </div>
          </div>

          {selectedProject === 'all' && (
            <div className="card mb-16">
              <div className="card-title mb-12">Synthèse par projet</div>
              <div className="table-wrap">
                <table className="table table-compact">
                  <thead><tr><th>Projet</th><th>Budget initial</th><th>Budget prévu</th><th>Dépenses</th><th>Revenus</th><th>Disponible</th><th>Utilisation</th><th></th></tr></thead>
                  <tbody>
                    {projects.filter((p) => !p.archived && (p.budget.planned > 0 || p.budget.expenses > 0 || p.budget.incomes > 0)).map((p) => (
                      <tr key={p.id} className="clickable-row" onClick={() => setSelectedProject(String(p.id))}>
                        <td><span className="row gap-8"><ProjectGlyph icon={p.icon} bare /><span className="cell-main">{p.name}</span></span></td>
                        <td className="num">{formatMoney(p.budget.initial, settings.currency)}</td>
                        <td className="num">{formatMoney(p.budget.planned, settings.currency)}</td>
                        <td className={cx('num', p.budget.overBudget && 'danger')}>{formatMoney(p.budget.expenses, settings.currency)}</td>
                        <td className="num success">{formatMoney(p.budget.incomes, settings.currency)}</td>
                        <td className={cx('num', p.budget.available < 0 && 'danger')}>{formatMoney(p.budget.available, settings.currency)}</td>
                        <td style={{ minWidth: 140 }}>
                          {p.budget.planned > 0 ? <ProgressBar value={Math.min(100, p.budget.percent)} height={6} showLabel color={p.budget.overBudget ? '#ef4444' : p.budget.warning ? '#fbbf24' : 'var(--accent)'} /> : <span className="muted">—</span>}
                        </td>
                        <td>{p.budget.overBudget ? <Pill label="Dépassé" color="#ef4444" /> : p.budget.warning ? <Pill label="Alerte" color="#fbbf24" /> : null}</td>
                      </tr>
                    ))}
                    {projects.filter((p) => !p.archived && (p.budget.planned > 0 || p.budget.expenses > 0 || p.budget.incomes > 0)).length === 0 && (
                      <tr><td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 20 }}>Aucun budget ni transaction enregistré pour l’instant.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <div className="row-between wrap gap-12 mb-12">
              <div>
                <div className="card-title">Historique des transactions</div>
                <div className="card-subtitle">Chaque transaction est rattachée à un projet et peut recevoir un justificatif (facture, reçu, devis…).</div>
              </div>
              <div className="row wrap gap-8">
                <div className="search-box" style={{ width: 200 }}>
                  <Search size={13} />
                  <input className="input input-sm" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                <select className="select input-sm" style={{ width: 130 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                  <option value="all">Tous types</option>
                  <option value="expense">Dépenses</option>
                  <option value="income">Revenus</option>
                </select>
                <select className="select input-sm" style={{ width: 180 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                  <option value="all">Toutes catégories</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>
            {scoped.length === 0 ? (
              <EmptyState icon={Receipt} title="Aucune transaction" text="Enregistrez une dépense ou un revenu pour suivre la santé financière de vos projets." action={<button type="button" className="btn btn-primary" onClick={() => openNew('expense')}><Plus size={15} /> Nouvelle dépense</button>} />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Date</th><th>Projet</th><th>Type</th><th>Catégorie</th><th>Libellé</th><th>Montant</th><th>Justificatif</th><th /></tr></thead>
                  <tbody>
                    {scoped.map((t) => (
                      <tr key={t.id} id={`tx-${t.id}`} className={cx(busyId === t.id && 'row-muted', highlightId === t.id && 'row-highlighted')}>
                        <td className="nowrap">{formatDate(t.date, settings.dateFormat)}</td>
                        <td>
                          <button type="button" className="row-link" onClick={() => openProject(t.projectId)}>
                            <span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} /> {t.projectName ?? 'Projet'}
                          </button>
                        </td>
                        <td><Pill label={t.type === 'expense' ? 'Dépense' : 'Revenu'} color={t.type === 'expense' ? '#fb923c' : '#34d399'} icon={t.type === 'expense' ? ArrowDownRight : ArrowUpRight} /></td>
                        <td>{t.category}</td>
                        <td>
                          <div className="cell-main">{t.label}</div>
                          {t.notes && <div className="muted clamp-2" style={{ fontSize: 12 }}>{t.notes}</div>}
                        </td>
                        <td className={cx('num nowrap', t.type === 'expense' ? 'danger' : 'success')}><b>{t.type === 'expense' ? '−' : '+'} {formatMoney(t.amount, settings.currency)}</b></td>
                        <td>
                          {t.attachmentName ? (
                            <div className="row gap-6">
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => openAttachment(t)} title="Ouvrir le justificatif"><Paperclip size={13} /> <span className="truncate" style={{ maxWidth: 110 }}>{t.attachmentName}</span></button>
                            </div>
                          ) : (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => attach(t)}>\n                              <Paperclip size={13} /> Joindre
                            </button>
                          )}
                        </td>
                        <td>
                          <ActionMenu
                            items={[
                              { label: 'Modifier', icon: Pencil, onClick: () => openEdit(t) },
                              { label: t.attachmentName ? 'Remplacer le justificatif' : 'Joindre un justificatif', icon: Paperclip, onClick: () => attach(t) },
                              ...(t.attachmentName ? [{ label: 'Ouvrir le justificatif', icon: Paperclip, onClick: () => openAttachment(t) }, { label: 'Retirer le justificatif', icon: Trash2, onClick: () => removeAttachment(t) }] : []),
                              { label: 'Supprimer (corbeille)', icon: Trash2, danger: true, onClick: () => remove(t), divider: true },
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {modal && (
        <Modal
          title={modal.id ? 'Modifier la transaction' : modal.type === 'expense' ? 'Nouvelle dépense' : 'Nouveau revenu'}
          icon={CircleDollarSign}
          size="md"
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : modal.id ? 'Enregistrer' : 'Ajouter la transaction'}</button>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Type" className="full">
              <div className="segmented" style={{ width: 'fit-content' }}>
                <button type="button" className={cx(modal.type === 'expense' && 'active')} onClick={() => setModal({ ...modal, type: 'expense', category: EXPENSE_CATEGORIES[0] })}><ArrowDownRight size={14} /> Dépense</button>
                <button type="button" className={cx(modal.type === 'income' && 'active')} onClick={() => setModal({ ...modal, type: 'income', category: INCOME_CATEGORIES[0] })}><ArrowUpRight size={14} /> Revenu</button>
              </div>
            </Field>
            <Field label="Projet" required>
              <select className="select" value={modal.projectId} onChange={(e) => setModal({ ...modal, projectId: e.target.value })}>
                <option value="">Sélectionner un projet…</option>
                {projects.filter((p) => !p.archived || String(p.id) === modal.projectId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Date" required>
              <input className="input" type="date" value={modal.date} onChange={(e) => setModal({ ...modal, date: e.target.value })} />
            </Field>
            <Field label="Libellé" required className="full">
              <input className="input" value={modal.label} onChange={(e) => setModal({ ...modal, label: e.target.value })} placeholder="Ex. Abonnement hébergement, Facture client n°2026-014…" autoFocus />
            </Field>
            <Field label={`Montant (${settings.currency})`} required>
              <input className="input" type="number" min={0} step={0.01} value={modal.amount} onChange={(e) => setModal({ ...modal, amount: Number(e.target.value) || 0 })} />
            </Field>
            <Field label="Catégorie">
              <input className="input" list="tx-categories" value={modal.category} onChange={(e) => setModal({ ...modal, category: e.target.value })} />
              <datalist id="tx-categories">
                {(modal.type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => <option key={c} value={c} />)}
              </datalist>
            </Field>
            <Field label="Notes" className="full">
              <textarea className="textarea" rows={2} value={modal.notes} onChange={(e) => setModal({ ...modal, notes: e.target.value })} placeholder="Référence, mode de paiement, mention TVA…" />
            </Field>
            {modal.id && (
              <div className="full">
                <span className="field-label">Justificatif</span>
                {modal.attachmentName ? (
                  <div className="attachment-box">
                    <Paperclip size={15} />
                    <span className="grow truncate">{modal.attachmentName}</span>
                    {modalTx && <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAttachment(modalTx)}>Ouvrir</button>}
                    {modalTx && <button type="button" className="btn btn-secondary btn-sm" onClick={() => attach(modalTx, true)}>Remplacer</button>}
                    {modalTx && <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => removeAttachment(modalTx, true)}>Retirer</button>}
                  </div>
                ) : (
                  <div className="attachment-box empty">
                    <Paperclip size={15} />
                    <span className="grow muted">Aucun justificatif joint.</span>
                    {modalTx && <button type="button" className="btn btn-secondary btn-sm" onClick={() => attach(modalTx, true)}>Joindre un fichier</button>}
                  </div>
                )}
              </div>
            )}
            {!modal.id && <p className="widget-note full">Après l’enregistrement, ajoutez un justificatif (PDF, image, reçu…) depuis la liste des transactions ou en modifiant la transaction.</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}

void ChartLegend;
