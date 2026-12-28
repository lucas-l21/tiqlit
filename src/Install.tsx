import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';

type InstallEvent = Event & { prompt: () => Promise<unknown> };
let pending: InstallEvent | null = null;
const changed = new EventTarget();

// Android avisa muy pronto, antes de que React pinte: se guarda aquí.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  pending = e as InstallEvent;
  changed.dispatchEvent(new Event('change'));
});
window.addEventListener('appinstalled', () => { pending = null; changed.dispatchEvent(new Event('change')); });

const installed = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/.test(navigator.userAgent);

export function Install() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const update = () => refresh((n) => n + 1);
    changed.addEventListener('change', update);
    return () => changed.removeEventListener('change', update);
  }, []);

  if (installed()) return null;
  if (pending) {
    return <button className="button" onClick={() => { void pending?.prompt(); pending = null; refresh((n) => n + 1); }}><Download />Instalar tiqlit como app</button>;
  }
  if (!isApple() && !isAndroid()) return null;
  return (
    <details className="card fold">
      <summary>Instalar tiqlit como app</summary>
      {isApple() ? (
        <ol><li>Abre esta página en Safari.</li><li>Toca el botón Compartir.</li><li>Elige «Añadir a pantalla de inicio».</li></ol>
      ) : (
        <ol><li>Abre el menú del navegador.</li><li>Elige «Instalar aplicación» o «Añadir a pantalla de inicio».</li></ol>
      )}
    </details>
  );
}
