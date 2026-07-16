// Renderer entry: mount the dashboard. StrictMode is omitted so effects (the
// initial usage fetch) do not double-invoke against the throttled endpoint.

import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
createRoot(root).render(<App />);
