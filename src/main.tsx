import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import '@fontsource/dm-mono/400.css';
import '@fontsource/dm-mono/500.css';
import './styles.css';
import { ReceiptText, UserRound, UsersRound } from 'lucide-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountPage } from './AccountPage.tsx';
import { BillPage } from './BillPage.tsx';
import { FriendsPage } from './FriendsPage.tsx';
import { HomePage } from './HomePage.tsx';
import { InvitePage } from './InvitePage.tsx';
import { ReviewPage } from './ReviewPage.tsx';
import { usePath } from './router.tsx';
import { SessionProvider } from './session.tsx';
import { Overlays } from './ui.tsx';

const TABS = [
  { href: '/', label: 'Cuentas', Icon: ReceiptText },
  { href: '/amigos', label: 'Amigos', Icon: UsersRound },
  { href: '/cuenta', label: 'Perfil', Icon: UserRound },
];

function App() {
  const path = usePath();
  const bill = /^\/t\/([\w-]+)(\/editar)?\/?$/.exec(path);
  const invite = /^\/amigo\/([\w-]+)\/?$/.exec(path);
  // Tareas con principio y fin: sin pestañas, solo volver.
  if (bill) return <main className="wide"><BillPage key={bill[1]} id={bill[1]!} editing={!!bill[2]} /></main>;
  if (path === '/nueva') return <main><ReviewPage /></main>;
  if (invite) return <main><InvitePage code={invite[1]!} /></main>;
  return (
    <div className="shell">
      <nav aria-label="Principal">
        <a className="logo" href="/">tiqlit</a>
        {TABS.map(({ href, label, Icon }) => (
          <a key={href} className="tab" href={href} aria-current={path === href ? 'page' : undefined}><Icon /><span>{label}</span></a>
        ))}
      </nav>
      <main>{path === '/amigos' ? <FriendsPage /> : path === '/cuenta' ? <AccountPage /> : <HomePage />}</main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><SessionProvider><App /><Overlays /></SessionProvider></StrictMode>,
);

// Si se publica una versión nueva con la página abierta, los archivos antiguos ya no existen.
window.addEventListener('vite:preloadError', () => { if (navigator.onLine) location.reload(); });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Sin modo sin conexión:', e));
}
