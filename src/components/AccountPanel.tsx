import React, { useState } from 'react';
import { Cloud, Info, KeyRound, LogOut, RefreshCw, Server, ShieldCheck, Trash2 } from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import { accountInitial, accountName, syncPhaseColor, syncPhaseLabel } from '../lib/account';
import { formatDateTime } from '@shared/date';
import { ConnectedDevicesCard } from './ConnectedDevicesCard';
import { Modal, Pill, cx } from './ui';

export function AccountPanel({ onLogout }: { onLogout: () => Promise<void> | void }) {
  const { boot, settings, toast, confirm } = useApp();
  const account = boot.account;
  const [busy, setBusy] = useState<'sync' | 'logout' | null>(null);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdConfirm, setPwdConfirm] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  const [delOpen, setDelOpen] = useState(false);
  const [delPassword, setDelPassword] = useState('');
  const [delError, setDelError] = useState('');
  const [delBusy, setDelBusy] = useState(false);
  const [devicesRefresh, setDevicesRefresh] = useState(0);

  const syncNow = async () => {
    setBusy('sync');
    try {
      const state = await api['account.syncNow']();
      setDevicesRefresh((n) => n + 1);
      if (state.phase === 'synced') toast('Synchronisation terminée : vos données sont à jour.', 'success');
      else if (state.phase === 'offline' || state.phase === 'error') toast(state.lastError || 'Synchronisation impossible pour le moment.', 'warning');
      else if (state.phase === 'signed_out') toast(state.lastError || 'Reconnectez-vous pour synchroniser.', 'warning');
      else toast('Synchronisation effectuée.', 'info');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const logout = async () => {
    const ok = await confirm({
      title: 'Se déconnecter ?',
      message:
        'Les données locales de cet ordinateur (base, fichiers gérés et sauvegardes Pilotis) seront supprimées. Vos projets restent dans votre compte : reconnectez-vous pour les retrouver, ici ou sur un autre appareil.',
      confirmLabel: 'Se déconnecter',
      danger: true,
    });
    if (!ok) return;
    setBusy('logout');
    try {
      await api['account.logout']();
      await onLogout();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const openPassword = () => {
    setPwdCurrent('');
    setPwdNew('');
    setPwdConfirm('');
    setPwdError('');
    setPwdOpen(true);
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdBusy) return;
    if (!pwdCurrent) {
      setPwdError('Saisissez votre mot de passe actuel.');
      return;
    }
    if (pwdNew.length < 8) {
      setPwdError('Le nouveau mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (pwdNew !== pwdConfirm) {
      setPwdError('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    if (pwdNew === pwdCurrent) {
      setPwdError('Le nouveau mot de passe doit être différent de l’actuel.');
      return;
    }
    setPwdBusy(true);
    setPwdError('');
    try {
      await api['account.changePassword']({ currentPassword: pwdCurrent, newPassword: pwdNew });
      setPwdOpen(false);
      setDevicesRefresh((n) => n + 1);
      toast('Mot de passe modifié. Vos autres appareils devront se reconnecter.', 'success');
    } catch (err) {
      setPwdError(errText(err));
    } finally {
      setPwdBusy(false);
    }
  };

  const openDelete = async () => {
    const ok = await confirm({
      title: 'Supprimer définitivement votre compte ?',
      message:
        'Votre compte, vos projets, vos fichiers et toutes vos données synchronisées seront supprimés du serveur, ainsi que de cet ordinateur (y compris les sauvegardes locales Pilotis). Les autres appareils connectés perdent l’accès au compte et devront effacer leur copie locale en se déconnectant. Cette action est irréversible.',
      confirmLabel: 'Continuer',
      danger: true,
    });
    if (!ok) return;
    setDelPassword('');
    setDelError('');
    setDelOpen(true);
  };

  const submitDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (delBusy) return;
    if (!delPassword) {
      setDelError('Saisissez votre mot de passe pour confirmer.');
      return;
    }
    setDelBusy(true);
    setDelError('');
    try {
      const state = await api['account.deleteAccount']({ password: delPassword });
      setDelOpen(false);
      if (state && !state.signedIn) {
        toast('Votre compte a été supprimé.', 'success');
        await onLogout();
      }
    } catch (err) {
      setDelError(errText(err));
    } finally {
      setDelBusy(false);
    }
  };

  if (!account?.signedIn || !account.user) {
    return (
      <div className="card">
        <div className="info-box">
          <Info size={16} />
          <div>Vous n’êtes pas connecté à un compte Pilotis.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="stack gap-16">
      <div className="card account-hero">
        <div className="account-avatar">{accountInitial(account.user)}</div>
        <div className="grow">
          <div className="eyebrow">Compte Pilotis</div>
          <h2>{accountName(account.user)}</h2>
          <div className="muted" style={{ fontSize: 12.5 }}>{account.user.email}</div>
        </div>
        <Pill label={syncPhaseLabel(account.phase)} color={syncPhaseColor(account.phase)} />
      </div>

      <div className="grid-12">
        <div className="card span-7">
          <div className="card-title mb-12"><Cloud size={16} /> Synchronisation du compte</div>
          <div className="account-facts">
            <div>
              <span className="field-label">État</span>
              <span className="account-state"><span className={cx('sync-dot', `sync-${account.phase}`)} /> {syncPhaseLabel(account.phase)}</span>
            </div>
            <div>
              <span className="field-label">Dernière synchronisation</span>
              <span>{account.lastSyncAt ? formatDateTime(account.lastSyncAt, settings.dateFormat) : 'Pas encore synchronisé'}</span>
            </div>
            <div>
              <span className="field-label">Serveur</span>
              <code>{account.serverUrl}</code>
            </div>
          </div>
          {account.lastError &&
            (account.phase === 'synced' ? (
              <div className="info-box mt-12">{account.lastError}</div>
            ) : (
              <div className="auth-error mt-12">{account.lastError}</div>
            ))}
          <div className="row wrap gap-8 mt-16">
            <button type="button" className="btn btn-primary" onClick={syncNow} disabled={busy !== null}>
              <RefreshCw size={15} className={busy === 'sync' ? 'spin' : undefined} /> {busy === 'sync' ? 'Synchronisation…' : 'Synchroniser maintenant'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={logout} disabled={busy !== null}>
              <LogOut size={15} /> {busy === 'logout' ? 'Déconnexion…' : 'Se déconnecter'}
            </button>
          </div>
          <p className="widget-note">
            La synchronisation est automatique après chaque modification, au retour sur la fenêtre et toutes les 2 minutes. En cas de modification simultanée sur deux appareils, la plus récente est conservée.
          </p>
        </div>

        <div className="card span-5">
          <div className="card-title mb-12"><ShieldCheck size={16} /> Ce qui est synchronisé</div>
          <ul className="about-list">
            <li>Projets, phases, tâches, sous-tâches, dépendances, jalons et objectifs.</li>
            <li>Suivi du temps, transactions, budgets et justificatifs.</li>
            <li>Documents, notes, risques, modèles et automatisations.</li>
            <li>Notifications, historique et préférences (thème, Cockpit, profils).</li>
          </ul>
          <div className="info-box mt-12">
            <Server size={16} />
            <div>
              Chaque appareil garde une copie locale pour fonctionner hors ligne. Elle est supprimée à la déconnexion (avec les sauvegardes locales créées par Pilotis) et remplacée par celle du compte à la connexion. Les fichiers de plus de 100 Mo ne sont pas synchronisés.
            </div>
          </div>
        </div>
      </div>

      <ConnectedDevicesCard refreshSignal={devicesRefresh} />

      <div className="card">
        <div className="card-title mb-8"><KeyRound size={16} /> Sécurité du compte</div>
        <p className="muted mb-12" style={{ fontSize: 12.5 }}>
          Modifiez votre mot de passe (vos autres appareils devront alors se reconnecter) ou supprimez définitivement votre compte et toutes ses données.
        </p>
        <div className="row wrap gap-8">
          <button type="button" className="btn btn-secondary" onClick={openPassword} disabled={busy !== null}>
            <KeyRound size={15} /> Changer le mot de passe
          </button>
          <button type="button" className="btn btn-danger" onClick={openDelete} disabled={busy !== null}>
            <Trash2 size={15} /> Supprimer mon compte…
          </button>
        </div>
      </div>

      {pwdOpen && (
        <Modal open title="Changer le mot de passe" icon={KeyRound} size="sm" onClose={() => { if (!pwdBusy) setPwdOpen(false); }}>
          <form onSubmit={submitPassword} className="stack gap-12">
            <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
              Saisissez votre mot de passe actuel, puis le nouveau (8 caractères minimum). Les autres appareils connectés à ce compte devront se reconnecter.
            </p>
            <label className="stack" style={{ gap: 6 }}>
              <span className="field-label">Mot de passe actuel</span>
              <input className="input" type="password" value={pwdCurrent} onChange={(e) => setPwdCurrent(e.target.value)} autoComplete="current-password" autoFocus required />
            </label>
            <label className="stack" style={{ gap: 6 }}>
              <span className="field-label">Nouveau mot de passe</span>
              <input className="input" type="password" value={pwdNew} onChange={(e) => setPwdNew(e.target.value)} autoComplete="new-password" placeholder="8 caractères minimum" required />
            </label>
            <label className="stack" style={{ gap: 6 }}>
              <span className="field-label">Confirmer le nouveau mot de passe</span>
              <input className="input" type="password" value={pwdConfirm} onChange={(e) => setPwdConfirm(e.target.value)} autoComplete="new-password" required />
            </label>
            {pwdError && <div className="auth-error" role="alert">{pwdError}</div>}
            <div className="row gap-8" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setPwdOpen(false)} disabled={pwdBusy}>Annuler</button>
              <button type="submit" className="btn btn-primary" disabled={pwdBusy}>{pwdBusy ? 'Modification…' : 'Modifier le mot de passe'}</button>
            </div>
          </form>
        </Modal>
      )}

      {delOpen && (
        <Modal open title="Supprimer mon compte" icon={Trash2} size="sm" onClose={() => { if (!delBusy) setDelOpen(false); }}>
          <form onSubmit={submitDelete} className="stack gap-12">
            <div className="info-box">
              <Trash2 size={16} />
              <div>
                Cette action est définitive : compte, projets, fichiers et données synchronisées sont supprimés du serveur et de cet ordinateur. Saisissez votre mot de passe pour confirmer.
              </div>
            </div>
            <label className="stack" style={{ gap: 6 }}>
              <span className="field-label">Mot de passe</span>
              <input className="input" type="password" value={delPassword} onChange={(e) => setDelPassword(e.target.value)} autoComplete="current-password" autoFocus required />
            </label>
            {delError && <div className="auth-error" role="alert">{delError}</div>}
            <div className="row gap-8" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setDelOpen(false)} disabled={delBusy}>Annuler</button>
              <button type="submit" className="btn btn-danger" disabled={delBusy}>{delBusy ? 'Suppression…' : 'Supprimer définitivement mon compte'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
