import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  Flag,
  Settings,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { NotificationItem } from '@shared/types';
import { formatDateTime, relativeDayLabel } from '@shared/date';
import {
  EmptyState,
  PageHeader,
  Pill,
  Spinner,
  cx,
} from '../components/ui';

const TYPE_ICONS: Record<string, LucideIcon> = {
  due_soon: Clock,
  task_overdue: TriangleAlert,
  project_overdue: TriangleAlert,
  task_blocked: CircleAlert,
  budget_overrun: Wallet,
  budget_near_limit: Wallet,
  project_inactive: Clock,
  milestone_reached: Flag,
  task_completed: Check,
  project_completed: CheckCheck,
};
const SEVERITY_COLORS: Record<string, string> = { info: '#60a5fa', success: '#34d399', warning: '#fbbf24', danger: '#fb7185' };
const SEVERITY_LABELS: Record<string, string> = { info: 'Information', success: 'Succès', warning: 'Avertissement', danger: 'Critique' };

export function NotificationsPage() {
  const { dataVersion, refresh, params, toast, confirm, navigate, openProject, openTaskModal } = useApp();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>(params.filter === 'unread' ? 'unread' : 'all');
  const [severity, setSeverity] = useState('all');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      setItems(await api['notifications.list']());
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(items.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const filtered = useMemo(() => {
    return items.filter((n) => {
      if (filter === 'unread' && n.isRead) return false;
      if (filter === 'read' && !n.isRead) return false;
      if (severity !== 'all' && n.severity !== severity) return false;
      return true;
    });
  }, [items, filter, severity]);

  const unread = items.filter((n) => !n.isRead).length;
  const read = items.filter((n) => n.isRead).length;

  const markRead = async (n: NotificationItem) => {
    if (n.isRead) return;
    setBusyId(n.id);
    try {
      await api['notifications.markRead'](n.id);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    try {
      await api['notifications.markAllRead']();
      await refresh();
      await load();
      toast('Toutes les notifications sont marquées comme lues.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const remove = async (n: NotificationItem) => {
    setBusyId(n.id);
    try {
      await api['notifications.delete'](n.id);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const clearRead = async () => {
    const ok = await confirm({ title: 'Supprimer les notifications lues ?', message: `${read} notification(s) déjà lue(s) seront supprimées définitivement. Les notifications non lues sont conservées.`, confirmLabel: 'Supprimer les notifications lues', danger: true });
    if (!ok) return;
    try {
      await api['notifications.clearRead']();
      await refresh();
      await load();
      toast('Notifications lues supprimées.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const openItem = async (n: NotificationItem) => {
    if (!n.isRead) await markRead(n);
    if (n.taskId != null) openTaskModal(n.taskId);
    else if (n.projectId != null) openProject(n.projectId);
  };

  if (loading && items.length === 0) return <div className="page-container"><Spinner label="Chargement des notifications…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Centre d’alertes"
        title="Notifications"
        subtitle="Échéances proches, retards, blocages, dépassements de budget, projets inactifs, jalons et objectifs atteints : toutes les alertes générées par vos automatisations."
        icon={Bell}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('settings', { tab: 'notifications' })}><Settings size={15} /> Paramètres des alertes</button>
            <button type="button" className="btn btn-secondary" onClick={markAll} disabled={unread === 0}><CheckCheck size={15} /> Tout marquer comme lu</button>
            <button type="button" className="btn btn-ghost danger" onClick={clearRead} disabled={read === 0}><Trash2 size={15} /> Supprimer les lues</button>
          </>
        }
      />

      <div className="card mb-16">
        <div className="toolbar wrap">
          <div className="segmented">
            <button type="button" className={cx(filter === 'all' && 'active')} onClick={() => setFilter('all')}>Toutes ({items.length})</button>
            <button type="button" className={cx(filter === 'unread' && 'active')} onClick={() => setFilter('unread')}>Non lues ({unread})</button>
            <button type="button" className={cx(filter === 'read' && 'active')} onClick={() => setFilter('read')}>Lues ({read})</button>
          </div>
          <select className="select" style={{ width: 180 }} value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="all">Toutes gravités</option>
            {Object.entries(SEVERITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>{filtered.length} notification(s) affichée(s)</span>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Bell}
            title="Aucune notification"
            text="Vos alertes apparaîtront ici dès qu’une règle d’automatisation se déclenchera (échéance proche, retard, budget, inactivité, jalon atteint…). Vous pouvez lancer une analyse immédiate depuis les Automatisations."
            action={<button type="button" className="btn btn-secondary" onClick={() => navigate('automations')}>Ouvrir les automatisations</button>}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card"><EmptyState icon={Bell} title="Aucune notification dans ce filtre" text="Changez de filtre ou de gravité pour afficher d’autres alertes." action={<button type="button" className="btn btn-secondary" onClick={() => { setFilter('all'); setSeverity('all'); }}>Afficher toutes les notifications</button>} /></div>
      ) : (
        <div className="stack gap-8">
          {filtered.map((n) => {
            const Icon = TYPE_ICONS[n.type] ?? Bell;
            const color = SEVERITY_COLORS[n.severity] ?? SEVERITY_COLORS.info;
            return (
              <div key={n.id} className={cx('card notification-card', !n.isRead && 'is-unread', busyId === n.id && 'row-muted')}>
                <div className="notification-icon" style={{ background: `${color}1c`, color, borderColor: `${color}3a` }}>
                  <Icon size={18} />
                </div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row wrap gap-8">
                    {!n.isRead && <span className="unread-dot" />}
                    <button type="button" className="notification-title" onClick={() => openItem(n)}>{n.title}</button>
                    <Pill label={SEVERITY_LABELS[n.severity] ?? n.severity} color={color} />
                    {n.projectName && <span className="muted" style={{ fontSize: 11.5 }}>· {n.projectName}</span>}
                  </div>
                  <p className="notification-message">{n.message}</p>
                  <div className="row wrap gap-8 muted" style={{ fontSize: 11.5 }}>
                    <span>{formatDateTime(n.createdAt)}</span>
                    <span>· {relativeDayLabel(n.createdAt.slice(0, 10))}</span>
                    {n.projectId != null && <button type="button" className="row-link" onClick={() => openProject(n.projectId!)} style={{ fontSize: 11.5 }}>Ouvrir le projet</button>}
                    {n.taskId != null && <button type="button" className="row-link" onClick={() => openTaskModal(n.taskId!)} style={{ fontSize: 11.5 }}>Ouvrir la tâche</button>}
                  </div>
                </div>
                <div className="row gap-4">
                  {!n.isRead && <button type="button" className="icon-btn" onClick={() => markRead(n)} title="Marquer comme lue"><Check size={16} /></button>}
                  <button type="button" className="icon-btn subtle danger" onClick={() => remove(n)} title="Supprimer la notification"><Trash2 size={15} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
