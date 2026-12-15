import { Toaster } from '@vini-ds/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { StoreProvider } from './store.tsx';
import App from './App.tsx';
import { AppearanceProvider } from './theme.ts';

createRoot(document.getElementById('root')!).render(<StrictMode><AppearanceProvider><Toaster viewportProps={{'aria-label': 'Уведомления'}}><StoreProvider><App /></StoreProvider></Toaster></AppearanceProvider></StrictMode>);

import './dashboard-shell.css';
