import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {registerMediaServiceWorker} from './lib/mediaCache';
import {
  isBundledCapacitorOrigin,
  isNativeMobileApp,
  syncNativeRootClasses,
  syncUiScaleAttribute,
} from './lib/mobileRuntime';

syncNativeRootClasses();
syncUiScaleAttribute();

if (isNativeMobileApp() && isBundledCapacitorOrigin()) {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
} else if (import.meta.env.PROD) {
  registerMediaServiceWorker();
}

createRoot(document.getElementById('root')!).render(<App />);
