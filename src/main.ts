import '@fontsource-variable/bricolage-grotesque/wght.css';
import './themes.css';
import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { App } from './ui/app';

new App(document.getElementById('app')!);

// Cache everything for offline use, and ask the browser not to evict saved data.
registerSW({ immediate: true });
void navigator.storage?.persist?.();
