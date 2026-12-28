export type Person = {
  id: number;
  name: string;
  /** Cuenta de usuario vinculada; null si entró solo con el enlace. */
  userId: number | null;
  /** Céntimos que ya ha devuelto a quien pagó; null si no ha pagado nada. */
  paid: number | null;
};

export type Item = {
  id: number;
  name: string;
  qty: number;
  /** Importe de la línea completa, en céntimos. */
  cents: number;
  /** Al centro: se reparte entre todas las personas de la cuenta. */
  shared: boolean;
  /** Unidades (o partes) que se ha apuntado cada persona. */
  claims: { personId: number; weight: number }[];
};

export type Bill = {
  id: string;
  /** Sube con cada cambio; permite descartar estados antiguos. */
  rev: number;
  title: string;
  payerId: number | null;
  people: Person[];
  items: Item[];
};

export type NewItem = { name: string; qty: number; cents: number };

/** Solo lo que ha cambiado, para no pisar lo que edite otra persona a la vez. */
export type BillEdit = { title?: string; add: NewItem[]; update: (NewItem & { id: number })[]; remove: number[] };
