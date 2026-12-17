import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// Theme: follows prefers-color-scheme, overridable, saved in localStorage `ld.theme`.
const saved = localStorage.getItem('ld.theme');
document.documentElement.classList.toggle('dark', saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
