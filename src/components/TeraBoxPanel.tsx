import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudUpload,
  FileDown,
  FileText,
  FileUp,
  Folder,
  FolderOpen,
  FolderUp,
  Info,
  KeyRound,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Unplug,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import { formatDateTime } from '@shared/date';
import type { TeraBoxEntry, TeraBoxListing, TeraBoxLoginStart, TeraBoxState } from '@shared/types';
import { EmptyState, Modal, Pill, Spinner, cx } from './ui';

function sizeText(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} o`;
  const units = ['Ko', 'Mo', 'Go', 'To'];
  let value = bytes;
  let i = -1;
  do {
    value /= 1024;
    i += 1;
  } while (value >= 1024 && i < units.length - 1);
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[i]}`;
}

const TERABOX_DOCS_URL = 'https://www.terabox.com/integrations';

/**
 * Paramètres → TeraBox.
 * Connexion au compte TeraBox via l'API officielle Open Platform : identifiants
 * d'application fournis par TeraBox, autorisation par code QR, consultation et
 * échanges de fichiers dans le dossier réservé à l'application.
 */
export function TeraBoxPanel() {
  const { settings, toast, confirm } = useApp();
  const [state, setState] = useState<TeraBoxState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [credsOpen, setCredsOpen] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [privateSecret, setPrivateSecret] = useState('');
  const [folder, setFolder] = useState('');
  const [login, setLogin] = useState<TeraBoxLoginStart | null>(null);
  const [listing, setListing] = useState<TeraBoxListing | null>(null);
  const [listBusy, setListBusy] = useState(false);
  const aliveRef = useRef(true);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollBusyRef = useRef(false);
  const loginGenRef = useRef(0);

  const stopPolling = useCallback(() => {
    loginGenRef.current += 1;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setLogin(null);
  }, []);

  /** Recharge l'état du service (une session TeraBox expirée est ainsi reflétée dans l'interface). */
  const resyncState = async () => {
    try {
      const s = await api['terabox.status']();
      if (!aliveRef.current) return;
      setState(s);
      if (!s.connected) {
        stopPolling();
        setListing(null);
      }
    } catch {
      /* statut indisponible : l'erreur principale est déjà affichée */
    }
  };

  const loadList = useCallback(
    async (target?: string) => {
      setListBusy(true);
      try {
        const res = await api['terabox.list'](target);
        if (!aliveRef.current) return;
        setListing(res);
        setError('');
      } catch (e) {
        if (!aliveRef.current) return;
        void resyncState();
        setError(errText(e));
        toast(errText(e), 'error');
      } finally {
        if (aliveRef.current) setListBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toast],
  );

  useEffect(() => {
    aliveRef.current = true;
    void (async () => {
      try {
        const s = await api['terabox.status']();
        if (!aliveRef.current) return;
        setState(s);
        setFolder(s.appFolder);
        setClientId(s.clientId || '');
        if (s.connected) {
          const refreshed = await api['terabox.refresh']();
          if (!aliveRef.current) return;
          setState(refreshed);
          setFolder(refreshed.appFolder);
          if (refreshed.connected) await loadList(refreshed.appFolder);
        }
      } catch (e) {
        if (aliveRef.current) setError(errText(e));
      } finally {
        if (aliveRef.current) setLoading(false);
      }
    })();
    return () => {
      aliveRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [loadList]);

  // ------------------------------------------------------------------ Actions
  const saveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!clientId.trim() || !clientSecret.trim() || !privateSecret.trim()) {
      setError('Renseignez les trois identifiants fournis par TeraBox.');
      return;
    }
    setBusy('creds');
    setError('');
    try {
      const s = await api['terabox.saveCredentials']({
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        privateSecret: privateSecret.trim(),
      });
      setState(s);
      setFolder(s.appFolder);
      setClientSecret('');
      setPrivateSecret('');
      setCredsOpen(false);
      setListing(null);
      toast('Identifiants TeraBox enregistrés sur cet ordinateur.', 'success');
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(null);
    }
  };

  const startLogin = async () => {
    if (busy) return;
    setBusy('login');
    setError('');
    try {
      const info = await api['terabox.startLogin']();
      if (!aliveRef.current) return;
      const gen = ++loginGenRef.current;
      setLogin(info);
      const intervalMs = Math.max(1, info.interval) * 1000;
      const deadline = Date.now() + Math.max(30, info.expiresIn) * 1000;
      const tick = async () => {
        if (!aliveRef.current || gen !== loginGenRef.current) return;
        if (pollBusyRef.current) {
          pollTimerRef.current = setTimeout(tick, intervalMs);
          return;
        }
        pollBusyRef.current = true;
        try {
          const res = await api['terabox.pollLogin']();
          pollBusyRef.current = false;
          if (!aliveRef.current || gen !== loginGenRef.current) return;
          if (res.done) {
            pollTimerRef.current = null;
            setLogin(null);
            setState(res.state);
            setFolder(res.state.appFolder);
            setError('');
            toast('Compte TeraBox connecté.', 'success');
            void loadList(res.state.appFolder);
            return;
          }
          if (Date.now() > deadline) {
            pollTimerRef.current = null;
            setLogin(null);
            setError('Le code QR a expiré. Relancez la connexion TeraBox.');
            return;
          }
          pollTimerRef.current = setTimeout(tick, intervalMs);
        } catch (err) {
          pollBusyRef.current = false;
          pollTimerRef.current = null;
          if (!aliveRef.current || gen !== loginGenRef.current) return;
          setLogin(null);
          setError(errText(err));
          toast(errText(err), 'error');
        }
      };
      pollTimerRef.current = setTimeout(tick, intervalMs);
    } catch (err) {
      setError(errText(err));
      toast(errText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const cancelLogin = () => {
    stopPolling();
    setError('');
  };

  const refreshAccount = async () => {
    if (busy) return;
    setBusy('refresh');
    setError('');
    try {
      const s = await api['terabox.refresh']();
      setState(s);
      if (s.lastError) toast(s.lastError, 'warning');
      if (s.connected) await loadList(s.appFolder);
      else setListing(null);
    } catch (err) {
      void resyncState();
      setError(errText(err));
      toast(errText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const saveFolder = async () => {
    if (busy) return;
    setBusy('folder');
    setError('');
    try {
      const s = await api['terabox.setFolder'](folder);
      setState(s);
      setFolder(s.appFolder);
      toast('Dossier TeraBox enregistré.', 'success');
      if (s.connected) await loadList(s.appFolder);
    } catch (err) {
      setError(errText(err));
      toast(errText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    const ok = await confirm({
      title: 'Déconnecter TeraBox ?',
      message:
        'Pilotis oubliera l’autorisation TeraBox sur cet ordinateur. Les identifiants d’application sont conservés pour vous reconnecter ; aucun fichier n’est modifié dans votre compte TeraBox.',
      confirmLabel: 'Déconnecter',
    });
    if (!ok) return;
    stopPolling();
    setBusy('disconnect');
    setError('');
    try {
      const s = await api['terabox.disconnect']();
      setState(s);
      setListing(null);
      toast('Compte TeraBox déconnecté.', 'success');
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(null);
    }
  };

  const resetAll = async () => {
    const ok = await confirm({
      title: 'Supprimer la configuration TeraBox ?',
      message:
        'Les identifiants d’application, les jetons et le dossier TeraBox enregistrés sur cet ordinateur seront supprimés. Aucun fichier n’est supprimé dans votre compte TeraBox.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    stopPolling();
    setBusy('reset');
    setError('');
    try {
      const s = await api['terabox.reset']();
      setState(s);
      setFolder(s.appFolder);
      setClientId('');
      setClientSecret('');
      setPrivateSecret('');
      setListing(null);
      setCredsOpen(false);
      toast('Configuration TeraBox supprimée.', 'success');
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(null);
    }
  };

  const upload = async () => {
    if (!state?.connected || busy) return;
    setBusy('upload');
    setError('');
    try {
      const res = await api['terabox.upload'](listing?.dir || state.appFolder);
      if (res.cancelled) return;
      setState(res.state);
      if (res.entry) toast(`Fichier envoyé vers TeraBox : ${res.entry.name}`, 'success');
      await loadList(listing?.dir || res.state.appFolder);
    } catch (err) {
      void resyncState();
      setError(errText(err));
      toast(errText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const download = async (entry: TeraBoxEntry) => {
    if (busy) return;
    setBusy(`dl:${entry.fsId}`);
    setError('');
    try {
      const res = await api['terabox.download'](entry);
      if (res.saved) toast(`Fichier enregistré : ${res.path}`, 'success');
    } catch (err) {
      void resyncState();
      setError(errText(err));
      toast(errText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (entry: TeraBoxEntry) => {
    const ok = await confirm({
      title: entry.isDir ? 'Supprimer ce dossier de TeraBox ?' : 'Supprimer ce fichier de TeraBox ?',
      message: `« ${entry.name} » sera supprimé du dossier de l’application dans votre compte TeraBox (il reste dans la corbeille TeraBox).`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    setBusy(`del:${entry.fsId}`);
    setError('');
    try {
      const s = await api['terabox.delete'](entry.path);
      setState(s);
      toast('Élément supprimé de TeraBox.', 'success');
      await loadList(listing?.dir || s.appFolder);
    } catch (err) {
      void resyncState();
      setError(errText(err));
      toast(errText(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  // ------------------------------------------------------------------ Rendu
  if (loading || !state) {
    return (
      <div className="card">
        <div className="row gap-8 muted"><Spinner /> Chargement de la configuration TeraBox…</div>
      </div>
    );
  }

  const rootFolder = state.appFolder;
  const currentDir = listing?.dir || rootFolder;
  const canGoUp = Boolean(currentDir && rootFolder && currentDir !== rootFolder && currentDir.startsWith(`${rootFolder}/`));
  const goUp = () => {
    if (!canGoUp) return;
    const parent = currentDir.slice(0, currentDir.lastIndexOf('/')) || '/';
    void loadList(parent);
  };
  const quotaUsed = state.quotaUsed ?? 0;
  const quotaTotal = state.quotaTotal ?? 0;
  const quotaPct = quotaTotal > 0 ? Math.min(100, Math.round((quotaUsed / quotaTotal) * 100)) : 0;
  const showCredsForm = !state.configured || credsOpen;
  const entries = listing?.entries ?? [];

  return (
    <div className="stack gap-16">
      {error && (
        <div className="auth-error" role="alert">
          <TriangleAlert size={15} /> {error}
        </div>
      )}

      <div className="card">
        <div className="row-between wrap gap-12 mb-12">
          <div className="card-title" style={{ marginBottom: 0 }}>
            <CloudUpload size={16} /> TeraBox — connexion et fichiers de l’application
          </div>
          <div className="row gap-8">
            {state.connected ? <Pill label="Connecté" color="#34d399" /> : state.configured ? <Pill label="Non connecté" color="#71717a" /> : <Pill label="À configurer" color="#71717a" />}
          </div>
        </div>

        {!showCredsForm && (
          <>
            {state.connected ? (
              <>
                <div className="account-facts">
                  <div>
                    <span className="field-label">Compte TeraBox</span>
                    <span>{state.userName || '—'}</span>
                  </div>
                  <div>
                    <span className="field-label">Identifiant TeraBox</span>
                    <span>{state.userId || '—'}</span>
                  </div>
                  <div>
                    <span className="field-label">Autorisation valable jusqu’au</span>
                    <span>{state.expiresAt ? formatDateTime(state.expiresAt, settings.dateFormat) : '—'}</span>
                  </div>
                  <div>
                    <span className="field-label">Espace utilisé</span>
                    <span>
                      {quotaTotal > 0 ? `${sizeText(quotaUsed)} sur ${sizeText(quotaTotal)} (${quotaPct} %)` : '—'}
                    </span>
                    {quotaTotal > 0 && (
                      <div className="tb-quota-bar" aria-hidden="true">
                        <div className="tb-quota-fill" style={{ width: `${quotaPct}%` }} />
                      </div>
                    )}
                  </div>
                </div>
                <div className="row wrap gap-8 mt-16">
                  <button type="button" className="btn btn-primary" onClick={refreshAccount} disabled={busy !== null}>
                    <RefreshCw size={15} className={busy === 'refresh' ? 'spin' : undefined} /> {busy === 'refresh' ? 'Actualisation…' : 'Actualiser le compte'}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={disconnect} disabled={busy !== null}>
                    <Unplug size={15} /> Déconnecter TeraBox
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={resetAll} disabled={busy !== null}>
                    <Trash2 size={15} /> Supprimer la configuration
                  </button>
                </div>
                <p className="widget-note">
                  L’autorisation TeraBox dure 30 jours (renouvelée automatiquement pendant cette période). Vos identifiants et jetons TeraBox restent sur cet ordinateur, chiffrés par Windows, et ne sont jamais synchronisés avec votre compte Pilotis.
                </p>
                {state.lastError && <div className="auth-error mt-12" role="alert">{state.lastError}</div>}
                <div className="row wrap gap-8 mt-12" style={{ alignItems: 'flex-end' }}>
                  <label className="stack grow" style={{ gap: 6, maxWidth: 520 }}>
                    <span className="field-label">Dossier TeraBox réservé à l’application</span>
                    <input
                      className="input mono"
                      name="terabox-folder"
                      value={folder}
                      onChange={(e) => setFolder(e.target.value)}
                      placeholder="/From: Other Applications/Pilotis"
                      spellCheck={false}
                    />
                  </label>
                  <button type="button" className="btn btn-secondary" onClick={saveFolder} disabled={busy !== null || folder.trim() === state.appFolder}>
                    Enregistrer le dossier
                  </button>
                </div>
                <p className="widget-note">
                  L’API officielle TeraBox ne donne accès qu’au dossier réservé à l’application dans votre compte (indiqué par TeraBox lors de l’approbation). Toutes les opérations de Pilotis restent dans ce dossier.
                </p>
              </>
            ) : (
              <>
                <div className={cx('info-box mb-12')}>
                  <ShieldCheck size={16} />
                  <div>
                    Identifiants d’application enregistrés (client_id : <code>{state.clientId}</code>). Connectez votre compte TeraBox en scannant un code QR avec l’application TeraBox de votre téléphone, puis validez l’autorisation.
                  </div>
                </div>
                {state.lastError && <div className="auth-error mb-12" role="alert">{state.lastError}</div>}
                <div className="row wrap gap-8">
                  <button type="button" className="btn btn-primary" onClick={startLogin} disabled={busy !== null}>
                    <QrCode size={15} /> {busy === 'login' ? 'Préparation du code QR…' : 'Connecter mon compte TeraBox'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setCredsOpen(true);
                      setClientSecret('');
                      setPrivateSecret('');
                      setError('');
                    }}
                    disabled={busy !== null}
                  >
                    <KeyRound size={15} /> Modifier les identifiants
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={resetAll} disabled={busy !== null}>
                    <Trash2 size={15} /> Supprimer la configuration
                  </button>
                </div>
                <p className="widget-note">
                  L’autorisation TeraBox est valable 30 jours. Passé ce délai, reconnectez-vous en scannant un nouveau code QR. Pilotis accède uniquement au dossier réservé à l’application dans TeraBox.
                </p>
              </>
            )}
          </>
        )}

        {showCredsForm && (
          <form onSubmit={saveCredentials} className="stack gap-12">
            <div className="info-box">
              <Info size={16} />
              <div>
                L’API TeraBox est réservée aux applications approuvées par TeraBox (TeraBox Open Platform). Demandez l’accès depuis la page d’intégration TeraBox ; après acceptation, TeraBox vous remet un <b>client_id</b>, un <b>client_secret</b> et un <b>private_secret</b> à saisir ici.
                <div className="mt-8">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => api['system.openExternal'](TERABOX_DOCS_URL).catch((err) => toast(errText(err), 'error'))}>
                    Ouvrir la page d’intégration TeraBox
                  </button>
                </div>
              </div>
            </div>
            <div className="form-grid-3">
              <label className="stack" style={{ gap: 6 }}>
                <span className="field-label">client_id</span>
                <input
                  className="input mono"
                  name="terabox-client-id"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Identifiant d’application"
                  disabled={busy === 'creds'}
                />
              </label>
              <label className="stack" style={{ gap: 6 }}>
                <span className="field-label">client_secret</span>
                <input
                  className="input mono"
                  name="terabox-client-secret"
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  autoComplete="off"
                  placeholder="Secret de l’application"
                  disabled={busy === 'creds'}
                />
              </label>
              <label className="stack" style={{ gap: 6 }}>
                <span className="field-label">private_secret</span>
                <input
                  className="input mono"
                  name="terabox-private-secret"
                  type="password"
                  value={privateSecret}
                  onChange={(e) => setPrivateSecret(e.target.value)}
                  autoComplete="off"
                  placeholder="Clé privée de signature"
                  disabled={busy === 'creds'}
                />
              </label>
            </div>
            <p className="widget-note" style={{ marginTop: 0 }}>
              Les trois valeurs sont enregistrées uniquement sur cet ordinateur (fichier <span className="mono">terabox.json</span>, secrets chiffrés par Windows). Elles ne sont jamais envoyées au serveur Pilotis. Enregistrer de nouveaux identifiants déconnecte le compte TeraBox actuel.
            </p>
            <div className="row wrap gap-8" style={{ justifyContent: 'flex-end' }}>
              {state.configured && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setCredsOpen(false);
                    setError('');
                    setClientId(state.clientId || '');
                    setClientSecret('');
                    setPrivateSecret('');
                  }}
                  disabled={busy === 'creds'}
                >
                  Annuler
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy === 'creds'}>
                <KeyRound size={15} /> {busy === 'creds' ? 'Enregistrement…' : 'Enregistrer les identifiants'}
              </button>
            </div>
          </form>
        )}
      </div>

      {state.connected && (
        <div className="card">
          <div className="row-between wrap gap-12 mb-12">
            <div>
              <div className="card-title" style={{ marginBottom: 2 }}><FolderOpen size={16} /> Fichiers TeraBox</div>
              <div className="tb-path">
                <FolderOpen size={13} /> <code>{currentDir}</code>
              </div>
            </div>
            <div className="row wrap gap-8">
              <button type="button" className="btn btn-secondary btn-sm" onClick={goUp} disabled={!canGoUp || listBusy}>
                <FolderUp size={14} /> Dossier parent
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={upload} disabled={busy !== null || listBusy}>
                <FileUp size={14} /> {busy === 'upload' ? 'Envoi en cours…' : 'Envoyer un fichier…'}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadList(currentDir)} disabled={listBusy}>
                <RefreshCw size={14} className={listBusy ? 'spin' : undefined} /> Rafraîchir
              </button>
            </div>
          </div>
          {listBusy && !listing ? (
            <div className="row gap-8 muted"><Spinner /> Chargement des fichiers TeraBox…</div>
          ) : entries.length === 0 ? (
            <EmptyState
              compact
              icon={FolderOpen}
              title="Dossier vide"
              text="Aucun fichier dans ce dossier TeraBox. Utilisez « Envoyer un fichier… » pour y déposer un fichier depuis cet ordinateur."
            />
          ) : (
            <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>Nom</th>
                    <th>Taille</th>
                    <th>Modifié le</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={`${entry.fsId}-${entry.path}`}>
                      <td>
                        {entry.isDir ? (
                          <button type="button" className="tb-name-btn" onClick={() => loadList(entry.path)} disabled={listBusy}>
                            <Folder size={15} /> {entry.name}
                          </button>
                        ) : (
                          <span className="row gap-8" style={{ alignItems: 'center' }}>
                            <FileText size={15} /> {entry.name}
                          </span>
                        )}
                      </td>
                      <td className="nowrap">{entry.isDir ? '—' : sizeText(entry.size)}</td>
                      <td className="nowrap">{entry.modifiedAt ? formatDateTime(entry.modifiedAt, settings.dateFormat) : '—'}</td>
                      <td>
                        <div className="tb-actions">
                          {!entry.isDir && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => download(entry)}
                              disabled={busy !== null}
                              title="Télécharger ce fichier sur cet ordinateur"
                            >
                              <FileDown size={14} /> {busy === `dl:${entry.fsId}` ? 'Téléchargement…' : 'Télécharger'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn subtle danger"
                            onClick={() => remove(entry)}
                            disabled={busy !== null}
                            title="Supprimer de TeraBox"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="widget-note">
            Les fichiers envoyés depuis Pilotis sont déposés dans le dossier affiché ci-dessus, dans votre compte TeraBox. Vous pouvez les retrouver dans l’application ou le site TeraBox. Un fichier identique déjà présent n’est pas renvoyé.
          </p>
        </div>
      )}

      {login && (
        <Modal open title="Connecter TeraBox" icon={QrCode} size="sm" onClose={cancelLogin}>
          <div className="stack gap-12">
            <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
              Ouvrez l’application <b>TeraBox</b> sur votre téléphone, scannez ce code QR, puis validez l’autorisation. Le code est valable quelques minutes.
            </p>
            <div className="tb-qr-box">
              <img src={login.qrDataUrl} alt="QR code TeraBox" />
            </div>
            <div className="row gap-8 muted" style={{ alignItems: 'center', fontSize: 12.5 }}>
              <Spinner /> En attente de l’autorisation dans l’application TeraBox…
            </div>
            <div className="row gap-8" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={cancelLogin}>Annuler</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
