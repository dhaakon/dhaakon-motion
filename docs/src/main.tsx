import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DhaakonProvider } from '@dhaakon/ui';
import '@dhaakon/ui/styles.css';
import './docs.css';
import { App } from './App';
import './routes.css';
import icon from './assets/icon.svg';

declare const __MOTION_VERSION__: string;

// The page's icon, set before the load event so the browser never asks for /favicon.ico
// (which does not exist, and would be a 404 on every visit).
const link = document.createElement('link');
link.rel = 'icon';
link.type = 'image/svg+xml';
link.href = icon;
document.head.append(link);

createRoot(document.getElementById('root')!).render(
  <StrictMode><DhaakonProvider theme="light"><App version={__MOTION_VERSION__} /></DhaakonProvider></StrictMode>,
);
