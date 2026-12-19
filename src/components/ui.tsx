import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Info,
  MoreHorizontal,
  Plus,
  X,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { ProjectGlyph } from './ProjectGlyph';
import {
  HEALTH_STATUSES,
  PRIORITIES,
  PROJECT_COLORS,
  PROJECT_ICONS,
  PROJECT_STATUSES,
  TASK_STATUSES,
  healthInfo,
  priorityColor,
  priorityLabel,
  statusColor,
  statusLabel,
  taskStatusColor,
  taskStatusLabel,
} from '@shared/constants';
import { uid } from '@shared/date';
import type { ChecklistItem, HealthInfo, Priority, ProjectStatus, TaskStatus } from '@shared/types';

export function cx(...parts: (string | false | null | undefined | 0)[]): string {
  return parts.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// En-tête de page
// ---------------------------------------------------------------------------
export function PageHeader({
  title,
  subtitle,
  icon: Icon,
  actions,
  eyebrow,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="page-header">
      <div className="page-header-title">
        {Icon && (
          <div className="page-header-icon">
            <Icon size={22} />
          </div>
        )}
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h1>{title}</h1>
          {subtitle && <p className="page-subtitle">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modale
// ---------------------------------------------------------------------------
export function Modal({
  open = true,
  title,
  subtitle,
  icon: Icon,
  onClose,
  children,
  footer,
  size = 'md',
  bodyClassName,
}: {
  open?: boolean;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: LucideIcon;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  bodyClassName?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        className={cx('modal', `modal-${size}`)}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 460, damping: 36, mass: 0.8 }}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            {Icon && (
              <div className="modal-icon">
                <Icon size={19} />
              </div>
            )}
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <div className={cx('modal-body', bodyClassName)}>{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </motion.div>
    </motion.div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Confirmation (contrôlée par l'App)
// ---------------------------------------------------------------------------
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      icon={danger ? AlertTriangle : Info}
      onClose={onCancel}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={cx('btn', danger ? 'btn-danger' : 'btn-primary')} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="confirm-message">{message}</p>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Badges & pastilles
// ---------------------------------------------------------------------------
export function Pill({
  label,
  color,
  icon: Icon,
  soft = true,
  className,
  title,
}: {
  label: React.ReactNode;
  color: string;
  icon?: LucideIcon;
  soft?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={cx('pill', soft && 'pill-soft', className)}
      title={title}
      style={soft ? { color, backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`, borderColor: `color-mix(in srgb, ${color} 24%, transparent)` } : { backgroundColor: color, color: 'var(--paper)', borderColor: color }}
    >
      {Icon && <Icon size={12} />}
      {label}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <Pill label={statusLabel(status)} color={statusColor(status)} />;
}

export function PriorityBadge({ priority, dotOnly = false }: { priority: string; dotOnly?: boolean }) {
  if (dotOnly) {
    return <span className="priority-dot" title={`Priorité ${priorityLabel(priority).toLowerCase()}`} style={{ backgroundColor: priorityColor(priority) }} />;
  }
  return <Pill label={priorityLabel(priority)} color={priorityColor(priority)} />;
}

export function TaskStatusBadge({ status }: { status: string }) {
  return <Pill label={taskStatusLabel(status)} color={taskStatusColor(status)} />;
}

export function HealthBadge({ health, showScore = true }: { health: HealthInfo; showScore?: boolean }) {
  const info = healthInfo(health.status);
  return (
    <span className="pill pill-soft health-badge" style={{ color: info.color, backgroundColor: info.bg, borderColor: `${info.color}3a` }} title={health.reasons.map((r) => `${r.label} (${r.penalty})`).join('\n') || 'Aucun pénalité'}>
      <span className="pulse-dot" style={{ backgroundColor: info.color }} />
      {info.label}
      {showScore && <b>{health.score}</b>}
    </span>
  );
}

export function Tag({ children, color = '#94a3b8' }: { children: React.ReactNode; color?: string }) {
  return (
    <span className="tag" style={{ color, borderColor: `${color}35`, backgroundColor: `${color}14` }}>
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Progression
// ---------------------------------------------------------------------------
export function ProgressBar({
  value,
  color = 'var(--accent)',
  height = 8,
  showLabel = false,
  className,
  label,
}: {
  value: number;
  color?: string;
  height?: number;
  showLabel?: boolean;
  className?: string;
  label?: string;
}) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className={cx('progress-wrap', className)}>
      <div className="progress-bar" style={{ height }}>
        <div className="progress-fill" style={{ width: `${v}%`, background: color }} />
      </div>
      {showLabel && (
        <span className="progress-label">
          {label ?? `${Math.round(v)} %`}
        </span>
      )}
    </div>
  );
}

export function ProgressRing({
  value,
  size = 148,
  stroke = 12,
  color = 'var(--accent)',
  label,
  sublabel,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  label?: React.ReactNode;
  sublabel?: React.ReactNode;
}) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (v / 100) * c;
  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="ring-value"
        />
      </svg>
      <div className="ring-center">
        <div className="ring-label">{label ?? `${Math.round(v)} %`}</div>
        {sublabel && <div className="ring-sublabel">{sublabel}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Champs de formulaire
// ---------------------------------------------------------------------------
export function Field({
  label,
  hint,
  required,
  children,
  className,
  htmlFor,
}: {
  label?: string;
  hint?: React.ReactNode;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <label className={cx('field', className)} htmlFor={htmlFor}>
      {label && (
        <span className="field-label">
          {label}
          {required && <em>*</em>}
        </span>
      )}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function TagInput({ value, onChange, placeholder = 'Ajouter un tag puis Entrée' }: { value: string[]; onChange: (tags: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const cleaned = text.trim().replace(/^#/, '');
    if (cleaned && !value.includes(cleaned)) onChange([...value, cleaned]);
    setText('');
  };
  return (
    <div className="tag-input">
      {value.map((t) => (
        <span key={t} className="tag-chip">
          {t}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Retirer ${t}`}>
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && !text && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={add}
        placeholder={value.length === 0 ? placeholder : ''}
      />
    </div>
  );
}

export function ChecklistEditor({ items, onChange }: { items: ChecklistItem[]; onChange: (items: ChecklistItem[]) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    if (!text.trim()) return;
    onChange([...items, { id: uid('chk'), text: text.trim(), done: false }]);
    setText('');
  };
  const done = items.filter((i) => i.done).length;
  return (
    <div className="checklist-editor">
      {items.length > 0 && (
        <div className="checklist-head">
          <span>
            {done}/{items.length} élément(s) coché(s)
          </span>
          <ProgressBar value={items.length ? (done / items.length) * 100 : 0} height={4} />
        </div>
      )}
      <div className="checklist-items">
        {items.map((item) => (
          <div key={item.id} className={cx('checklist-item', item.done && 'is-done')}>
            <button type="button" className={cx('check-box', item.done && 'checked')} onClick={() => onChange(items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)))} aria-label="Cocher">
              {item.done && <Check size={12} />}
            </button>
            <input
              value={item.text}
              onChange={(e) => onChange(items.map((i) => (i.id === item.id ? { ...i, text: e.target.value } : i)))}
              aria-label="Élément de checklist"
            />
            <button type="button" className="icon-btn subtle" onClick={() => onChange(items.filter((i) => i.id !== item.id))} aria-label="Supprimer l’élément">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
      <div className="checklist-add">
        <input
          className="input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Ajouter une étape…"
        />
        <button type="button" className="btn btn-secondary btn-sm" onClick={add}>
          <Plus size={14} /> Ajouter
        </button>
      </div>
    </div>
  );
}

export function ColorSwatches({ value, onChange, colors = PROJECT_COLORS }: { value: string; onChange: (color: string) => void; colors?: string[] }) {
  return (
    <div className="swatches">
      {colors.map((c) => (
        <button key={c} type="button" className={cx('swatch', value === c && 'active')} style={{ backgroundColor: c }} onClick={() => onChange(c)} aria-label={`Couleur ${c}`}>
          {value === c && <Check size={13} />}
        </button>
      ))}
    </div>
  );
}

export function EmojiPicker({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  return (
    <div className="emoji-grid" role="listbox" aria-label="Icône du projet">
      {PROJECT_ICONS.map((emoji, index) => (
        <button
          key={emoji}
          type="button"
          role="option"
          aria-selected={value === emoji}
          aria-label={`Icône ${index + 1}`}
          className={cx('emoji-btn', value === emoji && 'active')}
          onClick={() => onChange(emoji)}
        >
          <ProjectGlyph icon={emoji} size={18} bare />
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Onglets, menus, états vides
// ---------------------------------------------------------------------------
export function Tabs({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: { id: string; label: string; icon?: LucideIcon; count?: number | string }[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div className={cx('tabs', className)} role="tablist">
      {tabs.map((t) => {
        const Icon = t.icon;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={active === t.id} className={cx('tab', active === t.id && 'active')} onClick={() => onChange(t.id)}>
            {Icon && <Icon size={15} />}
            <span>{t.label}</span>
            {t.count !== undefined && <span className="tab-count">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
}

export function ActionMenu({ items, trigger, ariaLabel = 'Actions' }: { items: MenuItem[]; trigger?: React.ReactNode; ariaLabel?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="icon-btn" aria-label={ariaLabel} onClick={() => setOpen((v) => !v)}>
        {trigger ?? <MoreHorizontal size={17} />}
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          {items.map((item, idx) => {
            const Icon = item.icon;
            if (item.divider) return <div key={`d-${idx}`} className="menu-divider" />;
            return (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                className={cx('menu-item', item.danger && 'danger')}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
              >
                {Icon && <Icon size={15} />}
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
  compact,
}: {
  icon: LucideIcon;
  title: string;
  text?: string;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx('empty-state', compact && 'compact')}>
      <div className="empty-icon">
        <Icon size={24} />
      </div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'accent',
  onClick,
  compact,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: LucideIcon;
  tone?: 'accent' | 'blue' | 'violet' | 'amber' | 'red' | 'green' | 'slate' | 'pink';
  onClick?: () => void;
  compact?: boolean;
}) {
  return (
    <div className={cx('kpi-card', `tone-${tone}`, onClick && 'clickable', compact && 'compact')} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={(e) => onClick && e.key === 'Enter' && onClick()}>
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        {Icon && (
          <span className="kpi-icon">
            <Icon size={17} />
          </span>
        )}
      </div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <label className={cx('toggle-wrap', disabled && 'disabled')}>
      <button type="button" role="switch" aria-checked={checked} className={cx('toggle', checked && 'on')} onClick={() => !disabled && onChange(!checked)}>
        <span />
      </button>
      {label && <span>{label}</span>}
    </label>
  );
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
  className,
  disabled,
  id,
}: {
  value: string | number;
  onChange: (value: string) => void;
  options: { value: string | number; label: string }[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <span className={cx('select-wrap', className)}>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="select-chevron" />
    </span>
  );
}

export function ToastHost({ toasts, onDismiss }: { toasts: { id: number; message: string; kind: string }[]; onDismiss: (id: number) => void }) {
  const icons: Record<string, LucideIcon> = { success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info };
  return createPortal(
    <div className="toast-host">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = icons[t.kind] ?? Info;
          return (
            <motion.div
              key={t.id}
              layout
              className={cx('toast', `toast-${t.kind}`)}
              role="status"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 28, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 500, damping: 38, mass: 0.7 }}
            >
              <Icon size={17} />
              <span>{t.message}</span>
              <button type="button" className="icon-btn subtle" onClick={() => onDismiss(t.id)} aria-label="Fermer">
                <X size={14} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap">
      <span className="spinner" />
      {label && <span>{label}</span>}
    </div>
  );
}

export const STATUS_OPTIONS = PROJECT_STATUSES.map((s) => ({ value: s.value, label: s.label }));
export const PRIORITY_OPTIONS = PRIORITIES.map((p) => ({ value: p.value, label: p.label }));
export const TASK_STATUS_OPTIONS = TASK_STATUSES.map((s) => ({ value: s.value, label: s.label }));
export { HEALTH_STATUSES };
export type { Priority, ProjectStatus, TaskStatus };
