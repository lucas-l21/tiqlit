import { splitBill, type Split } from './split.ts';
import type { Bill, Person } from './types.ts';

/** Lo que a esa persona le queda por devolver; negativo si pagó de más. */
export const owedBy = (bill: Bill, split: Split, person: Person) =>
  person.id === bill.payerId ? 0 : (split.totals.get(person.id) ?? 0) - (person.paid ?? 0);

export function summarize(bill: Bill) {
  const split = splitBill(bill.items, bill.people);
  const debtors = bill.people.filter((p) => owedBy(bill, split, p) > 0);
  return { split, debtors, toCollect: debtors.reduce((sum, p) => sum + owedBy(bill, split, p), 0) };
}

/** Positivo: le deben. Negativo: debe. */
export function balanceOf(bill: Bill, person: Person) {
  const { split, toCollect } = summarize(bill);
  return { balance: person.id === bill.payerId ? toCollect : -owedBy(bill, split, person), pending: split.pending };
}
