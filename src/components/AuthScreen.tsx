import React, { useState } from 'react';
import { ArrowRight, Cloud, LockKeyhole, Mail, Server, ShieldCheck, UserRound, WifiOff } from 'lucide-react';
import { BrandLogo } from './Layout';
import { Spinner } from './ui';
import { api, errText } from '../api';
import type { AccountState } from '@shared/types';

export function AuthScreen({ account, onDone }: { account: AccountState; onDone: () => Promise<void> | void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [serverUrl, setServerUrl] = useState(account.serverUrl || '');
  const [error, setError] = useState(account.lastError ?? '');
  const [unreachable, setUnreachable] = useState(false);
  const [busy, setBusy] = useState(false);

  const switchMode = (next: 'login' | 'register') => {
    if (busy || next === mode) return;
    setMode(next);
    setError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const mail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      setError('Saisissez une adresse e-mail valide.');
      return;
    }
    if (password.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (mode === 'register' && password !== confirm) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const url = serverUrl.trim() || undefined;
      const state =
        mode === 'login'
          ? await api['account.login']({ email: mail, password, serverUrl: url })
          : await api['account.register']({ email: mail, password, name: name.trim(), serverUrl: url });
      if (!state?.signedIn) throw new Error(state?.lastError || 'Connexion impossible.');
      await onDone();
    } catch (err) {
      const message = errText(err);
      setError(message);
      setUnreachable(/joindre le serveur de synchronisation|ne répond pas/i.test(message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <section className="auth-presentation">
        <div className="auth-brandline">
          <BrandLogo size={44} />
          <div>
            <b>Pilotis</b>
            <span>Pilotage de projets</span>
          </div>
        </div>
        <h1>Vos projets, partout, depuis votre compte.</h1>
        <p className="auth-lead">
          Créez votre compte Pilotis et retrouvez vos projets, tâches, documents, budgets et rapports sur chacun de vos ordinateurs.
        </p>
        <ul className="auth-points">
          <li>
            <span className="auth-point-icon"><Cloud size={16} /></span>
            <div>
              <b>Synchronisation automatique</b>
              <span>Chaque modification est envoyée vers votre compte et arrive sur vos autres appareils.</span>
            </div>
          </li>
          <li>
            <span className="auth-point-icon"><WifiOff size={16} /></span>
            <div>
              <b>Travail hors ligne</b>
              <span>Continuez à travailler sans connexion : tout est synchronisé dès que le serveur répond.</span>
            </div>
          </li>
          <li>
            <span className="auth-point-icon"><ShieldCheck size={16} /></span>
            <div>
              <b>Un espace rien qu’à vous</b>
              <span>Vos données sont rattachées à votre compte et à lui seul. À la déconnexion, les données locales et les sauvegardes Pilotis sont effacées de l’appareil.</span>
            </div>
          </li>
        </ul>
        <div className="auth-foot">Pilotis · Édition monochrome</div>
      </section>

      <section className="auth-panel">
        <form className="auth-card" onSubmit={submit} noValidate>
          <div className="auth-tabs" role="tablist" aria-label="Accès au compte">
            <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>
              Se connecter
            </button>
            <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => switchMode('register')}>
              Créer un compte
            </button>
          </div>

          <h2>{mode === 'login' ? 'Bon retour.' : 'Bienvenue dans Pilotis.'}</h2>
          <p className="auth-sub">
            {mode === 'login'
              ? 'Connectez-vous pour charger les données de votre compte.'
              : 'Un compte suffit pour retrouver vos données sur tous vos appareils.'}
          </p>

          {mode === 'register' && (
            <label className="auth-field">
              <span><UserRound size={14} /> Nom (facultatif)</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Prénom et nom" autoComplete="name" maxLength={80} />
            </label>
          )}
          <label className="auth-field">
            <span><Mail size={14} /> Adresse e-mail</span>
            <input
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="vous@exemple.fr"
              autoComplete="email"
              autoFocus
              required
            />
          </label>
          <label className="auth-field">
            <span><LockKeyhole size={14} /> Mot de passe</span>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? '8 caractères minimum' : 'Votre mot de passe'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </label>
          {mode === 'register' && (
            <label className="auth-field">
              <span><LockKeyhole size={14} /> Confirmer le mot de passe</span>
              <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
            </label>
          )}

          <details className="auth-server" open={unreachable || undefined}>
            <summary><Server size={13} /> Serveur de synchronisation <code>{serverUrl || 'adresse par défaut'}</code></summary>
            <label className="auth-field">
              <span>Adresse du serveur Pilotis</span>
              <input
                className="input"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://sync.mondomaine.fr"
                spellCheck={false}
              />
            </label>
            <p className="auth-hint">
              {unreachable
                ? 'Aucun serveur ne répond à cette adresse. Hébergez le serveur fourni avec Pilotis (guide : docs/DEPLOIEMENT.md) ou démarrez-le, puis indiquez son adresse ci-dessus.'
                : 'Conservez l’adresse fournie par défaut, sauf si vous utilisez votre propre serveur Pilotis.'}
            </p>
          </details>

          {error && <div className="auth-error" role="alert">{error}</div>}

          <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
            {busy ? (
              <><Spinner /> {mode === 'login' ? 'Connexion…' : 'Création du compte…'}</>
            ) : (
              <>{mode === 'login' ? 'Se connecter' : 'Créer mon compte'} <ArrowRight size={16} /></>
            )}
          </button>

          <p className="auth-note">
            {mode === 'login'
              ? 'Les données d’un autre compte présent sur cet ordinateur sont effacées. Celles de votre compte remplacent le contenu local.'
              : 'Les données déjà présentes sur cet ordinateur (projets, tâches, documents) sont envoyées dans votre nouveau compte.'}
          </p>
        </form>
      </section>
    </div>
  );
}
