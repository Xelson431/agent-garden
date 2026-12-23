import '@fontsource-variable/outfit';
import '@fontsource-variable/pixelify-sans';
import './styles.css';
import { createRoot } from 'react-dom/client';
import App from './App';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing #root element');

createRoot(rootEl).render(<App />);
