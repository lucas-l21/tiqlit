import { Camera, ChevronRight, Image, PencilLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BillSummary } from '../shared/account.ts';
import { formatCents } from '../shared/money.ts';
import { account } from './api.ts';
import { setDraft } from './draft.ts';
import { Install } from './Install.tsx';
import { blankLine, toLine } from './LineEditor.tsx';
import { readReceipt, sampleReceipt } from './ocr.ts';
import { navigate } from './router.tsx';
import { useSession } from './session.tsx';

const touch = matchMedia('(pointer: coarse)').matches;

export function HomePage() {
  const { me, ready } = useSession();
  const [progress, setProgress] = useState<number | null>(null);
  const [bills, setBills] = useState<BillSummary[] | null>(null);
  const shown = useRef(true);
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);
  useEffect(() => {
    if (me) account.bills().then(setBills, () => setBills([]));
    else setBills(null);
  }, [me?.id]);

  async function read(getPhoto: () => Promise<Blob>) {
    setProgress(0);
    let photo: string | null = null;
    try {
      const blob = await getPhoto();
      photo = URL.createObjectURL(blob);
      const { items, total } = await readReceipt(blob, setProgress);
      if (!shown.current) return URL.revokeObjectURL(photo);
      setDraft({
        lines: items.length ? items.map(toLine) : [blankLine()],
        ticketTotal: total,
        photo,
        notice: items.length ? null : 'No hemos encontrado platos en la foto. Prueba con otra más cerca y con luz, o escríbelos aquí.',
      });
    } catch (e) {
      console.error(e);
      if (!shown.current) return;
      setDraft({
        lines: [blankLine()], ticketTotal: null, photo,
        notice: 'No hemos podido leer esa imagen. Prueba con otra foto o escribe los platos aquí.',
      });
    }
    navigate('/nueva');
  }

  if (progress !== null) {
    return (
      <section className="reading" aria-live="polite">
        <div className="paper reading-paper" aria-hidden="true">
          {[72, 54, 86, 61, 78].map((w, i) => (
            <span key={i} style={{ width: `${w}%`, '--on': progress > i / 5 ? 1 : 0 } as React.CSSProperties} />
          ))}
        </div>
        <h1>Leyendo el ticket</h1>
        <p className="soft">{progress > 0 ? `${Math.round(progress * 100)} %` : 'La primera vez tarda un poco más.'}</p>
      </section>
    );
  }
  if (!ready) return null;

  const byHand = () => { setDraft({ lines: [blankLine()], ticketTotal: null, photo: null, notice: null }); navigate('/nueva'); };
  return (
    <>
      {me ? <h1>Cuentas</h1> : (
        <div className="intro">
          <h1>Cada uno paga lo que ha pedido</h1>
          <p className="soft">Haz una foto a la cuenta, pasa el enlace y que cada uno marque lo suyo.</p>
        </div>
      )}
      <section className="card capture" aria-label="Nueva cuenta">
        {touch && <PhotoButton icon={<Camera />} label="Hacer foto del ticket" capture className="button primary" onPick={(f) => read(async () => f)} />}
        <div className="pair">
          <PhotoButton icon={<Image />} label={touch ? 'Elegir foto' : 'Subir foto del ticket'} className={touch ? 'button' : 'button primary'} onPick={(f) => read(async () => f)} />
          <button className="button" onClick={byHand}><PencilLine />Escribir a mano</button>
        </div>
        <p className="fine">La foto se lee en tu dispositivo. No se sube a ningún sitio.</p>
      </section>

      {!bills?.length && <button className="button quiet" onClick={() => read(sampleReceipt)}>Probar con un ticket de ejemplo</button>}
      {!!bills?.length && (
        <section aria-labelledby="recent">
          <h2 id="recent">Recientes</h2>
          <ul className="card list">{bills.map((b) => <BillRow key={b.id} bill={b} />)}</ul>
        </section>
      )}
      <Install />
    </>
  );
}

const day = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

function BillRow({ bill }: { bill: BillSummary }) {
  const [label, tone] = bill.balance > 0 ? ['Te deben', 'ok'] : bill.balance < 0 ? ['Debes', 'warn'] : bill.pending ? ['Sin marcar', 'soft'] : ['Cerrada', 'soft'];
  const amount = bill.balance ? Math.abs(bill.balance) : bill.pending || bill.cents;
  return (
    <li><a className="row" href={`/t/${bill.id}`}>
      <span className="grow"><b>{bill.title}</b><small>{day.format(bill.createdAt)} · {bill.people.join(', ')}</small></span>
      <span className="amount"><b>{formatCents(amount)}</b><small className={tone}>{label}</small></span>
      <ChevronRight className="soft" />
    </a></li>
  );
}

function PhotoButton(props: { label: string; icon: React.ReactNode; capture?: boolean; className: string; onPick: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={props.className} onClick={() => input.current!.click()}>{props.icon}{props.label}</button>
      <input
        ref={input} type="file" accept="image/*" hidden aria-label={props.label}
        {...(props.capture ? { capture: 'environment' as const } : {})}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) props.onPick(file);
        }}
      />
    </>
  );
}
