import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './styles.css';
import './pages.css';
import { App } from './App';
import { readCachedTheme } from './api';

// Applique le dernier thème connu avant le premier rendu (clair par défaut) : aucun flash au démarrage.
const cachedTheme = readCachedTheme();
const rootEl = document.documentElement;
if (!rootEl.dataset.theme) {
  rootEl.dataset.theme = cachedTheme?.theme ?? 'light';
  rootEl.dataset.accent = cachedTheme?.accent ?? 'teal';
  rootEl.dataset.density = cachedTheme?.density ?? 'comfortable';
}

const container = document.getElementById('root');
if (!container) throw new Error('Élément racine introuvable.');

createRoot(container).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
