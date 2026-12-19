import React, { useEffect, useState } from 'react';
import { Info, LogOut, Monitor, RefreshCw } from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import { formatDateTime } from '@shared/date';
import type { AccountSession, AccountSessionRevokeInput } from '@shared/types';
import { Pill } from './ui';

function sessionLabel(session: AccountSession): string {
  if (session.label) return session.label;
  return `Appareil ${session.deviceId.slice(0, 8)}`;
}

export function ConnectedDevicesCard({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const { settings, toast, confirm } = useApp();
  const [sessions, setSessions] = useState<AccountSession[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const list = await api['account.sessions']();
      setSessions(list);
      setError('');
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(refreshSignal > 0);
  }, [refreshSignal]);

  const revoke = async (
    key: string,
    input: AccountSessionRevokeInput,
    request: { title: string; message: string; confirmLabel: string },
    successText: string,
    alreadyText: string,
  ) => {
    const ok = await confirm({ ...request, danger: true });
    if (!ok) return;
    setBusy(key);
    try {
      const res = await api['account.revokeSessions'](input);
      if (res.revoked > 0) toast(successText, 'success');
      else toast(alreadyText, 'info');
      await load(true);
    } catch (e) {
      toast(errText(e), 'warning');
      void load(true);
    } finally {
      setBusy(null);
    }
  };

  const revokeDevice = (session: AccountSession) =>
    revoke(
      session.deviceId,
      { deviceId: session.deviceId },
      {
        title: 'Déconnecter cet appareil ?',
        message: `« ${sessionLabel(session)} » perdra l’accès au compte à sa prochaine synchronisation et devra se reconnecter avec votre adresse e-mail et votre mot de passe. Vos données restent dans le compte.`,
        confirmLabel: 'Déconnecter',
      },
      'Appareil déconnecté.',
      'Cet appareil n’était déjà plus connecté.',
    );

  const revokeOthers = () =>
    revoke(
      'others',
      { allOthers: true },
      {
        title: 'Déconnecter les autres appareils ?',
        message:
          'Tous les autres appareils connectés à ce compte devront se reconnecter avec votre adresse e-mail et votre mot de passe. Cet appareil reste connecté.',
        confirmLabel: 'Déconnecter les autres appareils',
      },
      'Autres appareils déconnectés.',
      'Aucun autre appareil connecté.',
    );

  const hasOtherSessions = Boolean(sessions?.some((s) => !s.current || s.sessions > 1));

  return (
    <div className="card">
      <div className="devices-head">
        <div className="card-title">
          <Monitor size={16} /> Appareils connectés
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading || busy !== null}>
          <RefreshCw size={13} className={loading ? 'spin' : undefined} /> {loading ? 'Chargement…' : 'Actualiser'}
        </button>
      </div>
      <p className="muted mb-12 devices-intro">
        Ordinateurs actuellement connectés à votre compte. Si vous n’en reconnaissez pas un, déconnectez-le puis changez votre mot de passe.
      </p>
      {sessions === null && !error ? (
        <div className="muted devices-empty">Chargement des appareils…</div>
      ) : error && sessions === null ? (
        <div className="info-box">
          <Info size={16} />
          <div>Liste des appareils indisponible pour le moment ({error}).</div>
        </div>
      ) : sessions && sessions.length === 0 ? (
        <div className="muted devices-empty">Aucun appareil listé.</div>
      ) : (
        sessions && (
          <div className="stack gap-8">
            {sessions.map((s) => (
              <div key={s.deviceId} className="device-row">
                <div className="device-main">
                  <Monitor size={16} />
                  <div className="device-text">
                    <div className="device-name">
                      {sessionLabel(s)} {s.current && <Pill label="Cet appareil" color="var(--ink)" />}
                    </div>
                    <div className="device-meta">
                      Dernière activité : {s.lastSeenAt ? formatDateTime(s.lastSeenAt, settings.dateFormat) : '—'}
                      {s.sessions > 1 ? ` · ${s.sessions} sessions actives` : ''}
                    </div>
                  </div>
                </div>
                {!s.current && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void revokeDevice(s)} disabled={busy !== null}>
                    <LogOut size={13} /> {busy === s.deviceId ? 'Déconnexion…' : 'Déconnecter'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      )}
      {error && sessions !== null && <p className="widget-note">Dernière actualisation impossible : {error}</p>}
      {hasOtherSessions && (
        <div className="row wrap gap-8 mt-12">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void revokeOthers()} disabled={busy !== null}>
            <LogOut size={13} /> {busy === 'others' ? 'Déconnexion…' : 'Déconnecter les autres appareils'}
          </button>
        </div>
      )}
    </div>
  );
}
