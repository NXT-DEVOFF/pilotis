import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, normalizeEmail } from './app';

export interface ServerAccountSummary {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  sessions: number;
  devices: number;
  rows: number;
}

export interface ResetPasswordResult {
  email: string;
  name: string;
  revokedSessions: number;
}

function openExistingDb(dataDir: string): DatabaseSync {
  const dir = path.resolve(dataDir);
  const dbPath = path.join(dir, 'pilotis-cloud.db');
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Aucune base de données du serveur dans « ${dir} » (pilotis-cloud.db introuvable). Vérifiez PILOTIS_SERVER_DATA.`);
  }
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('PRAGMA foreign_keys = ON;');
    const hasUsers = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'sync_users'").get();
    if (!hasUsers) throw new Error('La base ne contient pas de table sync_users : ce n’est pas une base Pilotis Cloud.');
    return db;
  } catch (error) {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    throw error;
  }
}

/** Retrouve un compte par son adresse e-mail (sans le modifier) ; sert à valider avant de demander un mot de passe. */
export function findServerAccount(dataDir: string, emailInput: string): { id: string; email: string; name: string } {
  const email = normalizeEmail(emailInput);
  if (!email) throw new Error('Indiquez l’adresse e-mail du compte.');
  const db = openExistingDb(dataDir);
  try {
    const user = db.prepare('SELECT id, email, name FROM sync_users WHERE email = ?').get(email) as
      | { id: string; email: string; name: string }
      | undefined;
    if (!user) throw new Error(`Aucun compte ne correspond à l’adresse « ${email} ».`);
    return { id: user.id, email: user.email, name: user.name || '' };
  } finally {
    db.close();
  }
}

/**
 * Réinitialise le mot de passe d’un compte directement dans la base du serveur
 * (utilisé par la commande `reset-password`, p. ex. mot de passe oublié).
 * Toutes les sessions du compte sont révoquées : chaque appareil devra se reconnecter.
 */
export function resetAccountPassword(dataDir: string, emailInput: string, newPassword: string): ResetPasswordResult {
  const email = normalizeEmail(emailInput);
  if (!email) throw new Error('Indiquez l’adresse e-mail du compte.');
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw new Error('Le nouveau mot de passe doit contenir au moins 8 caractères.');
  }
  if (newPassword.length > 200) throw new Error('Le nouveau mot de passe est trop long.');
  const db = openExistingDb(dataDir);
  try {
    const user = db.prepare('SELECT id, email, name FROM sync_users WHERE email = ?').get(email) as
      | { id: string; email: string; name: string }
      | undefined;
    if (!user) throw new Error(`Aucun compte ne correspond à l’adresse « ${email} ».`);
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(newPassword, salt);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE sync_users SET password_hash = ?, password_salt = ? WHERE id = ?').run(passwordHash, salt, user.id);
      const revoked = Number(db.prepare('DELETE FROM sync_sessions WHERE user_id = ?').run(user.id).changes ?? 0);
      db.exec('COMMIT');
      return { email: user.email, name: user.name || '', revokedSessions: revoked };
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw error;
    }
  } finally {
    db.close();
  }
}

/** Liste les comptes enregistrés sur le serveur avec quelques compteurs (sessions actives, appareils, éléments). */
export function listServerAccounts(dataDir: string): ServerAccountSummary[] {
  const db = openExistingDb(dataDir);
  try {
    const rows = db
      .prepare(
        `SELECT u.id AS id,
                u.email AS email,
                u.name AS name,
                u.created_at AS createdAt,
                (SELECT COUNT(*) FROM sync_sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions,
                (SELECT COUNT(*) FROM sync_devices d WHERE d.user_id = u.id) AS devices,
                (SELECT COUNT(*) FROM sync_rows r WHERE r.user_id = u.id AND r.deleted = 0) AS rows
         FROM sync_users u
         ORDER BY u.created_at ASC, u.email ASC`,
      )
      .all(new Date().toISOString()) as {
      id: string;
      email: string;
      name: string;
      createdAt: string;
      sessions: number;
      devices: number;
      rows: number;
    }[];
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name || '',
      createdAt: r.createdAt,
      sessions: Number(r.sessions),
      devices: Number(r.devices),
      rows: Number(r.rows),
    }));
  } finally {
    db.close();
  }
}
