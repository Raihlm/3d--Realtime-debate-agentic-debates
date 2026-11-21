import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { useDebate } from './store/debateStore';
import { useSettings } from './store/settingsStore';

// Dev-only handle for debugging from the browser console.
if (import.meta.env.DEV) {
  (window as any).__stores = { useDebate, useSettings };
  void Promise.all([import('./llm/ModelRouter'), import('./debate/prompts')]).then(([r, p]) => {
    (window as any).__llm = { modelRouter: r.modelRouter, buildTopicCheck: p.buildTopicCheck };
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
