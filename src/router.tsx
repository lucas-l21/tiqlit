import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
window.addEventListener('popstate', notify);

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname);

let depth = 0;
export function navigate(to: string, replace = false) {
  if (replace) history.replaceState(null, '', to);
  else { history.pushState(null, '', to); depth++; }
  window.scrollTo(0, 0);
  notify();
}

/** Vuelve atrás dentro de la app; si se entró directamente por un enlace, va a `fallback`. */
export function goBack(fallback: string) {
  if (depth > 0) { depth--; history.back(); } else navigate(fallback, true);
}

// Los enlaces internos no recargan la página.
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest?.('a');
  if (!a || a.origin !== location.origin || a.target || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(a.pathname + a.search);
});
