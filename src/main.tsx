import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {registerMediaServiceWorker} from './lib/mediaCache';
import {isNativeMobileApp} from './lib/mobileRuntime';

if (!isNativeMobileApp()) {
  registerMediaServiceWorker();
}

createRoot(document.getElementById('root')!).render(<App />);
