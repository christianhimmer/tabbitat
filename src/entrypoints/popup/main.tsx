import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';

const root = document.getElementById('root');
if (!root) throw new Error('Falta #root en popup/index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
