import type { Line } from './LineEditor.tsx';

export type Draft = { lines: Line[]; ticketTotal: number | null; photo: string | null; notice: string | null };

let draft: Draft | null = null;
export const getDraft = () => draft;
export function setDraft(next: Draft | null) {
  if (draft?.photo && draft.photo !== next?.photo) URL.revokeObjectURL(draft.photo);
  draft = next;
}
