import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@spiel/ui-kit/styles.css';
import './styles/layout.css';
import './styles/responsive.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
