import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/dm-mono/400.css';
import '@fontsource/dm-mono/500.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountPage } from './AccountPage.tsx';
import { BillPage } from './BillPage.tsx';
import { InvitePage } from './InvitePage.tsx';
import { NewBill } from './NewBill.tsx';
import { SessionProvider, signInHref, useSession } from './session.tsx';

const path = location.pathname;
const billId = /^\/t\/([\w-]+)\/?$/.exec(path)?.[1];
const inviteCode = /^\/amigo\/([\w-]+)\/?$/.exec(path)?.[1];

function Header() {
  const { me, ready } = useSession();
  return (
    <header className="brand">
      <a href="/">tiqlit</a>
      {ready && path !== '/cuenta' && <a className="account-link" href={me ? '/cuenta' : signInHref()}>{me ? me.name : 'Entrar'}</a>}
    </header>
  );
}

function Page() {
  if (billId) return <BillPage id={billId} />;
  if (inviteCode) return <InvitePage code={inviteCode} />;
  if (path === '/cuenta') return <AccountPage />;
  return <NewBill />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><SessionProvider><Header /><main><Page /></main></SessionProvider></StrictMode>,
);

// Si se publica una versión nueva con la página abierta, los archivos antiguos ya no existen.
window.addEventListener('vite:preloadError', () => { if (navigator.onLine) location.reload(); });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Sin modo sin conexión:', e));
}
