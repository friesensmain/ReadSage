import React from 'react';
import ReactDOM from 'react-dom/client';
import { Root } from '@/app/Root';
import '@/lib/monaco-setup';
import '@/index.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root was not found in index.html');

ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
