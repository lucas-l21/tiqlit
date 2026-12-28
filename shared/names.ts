const plain = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');

/** «José» y «jose» son el mismo nombre a la hora de detectar repetidos. */
export const sameName = (a: string, b: string) => plain(a) === plain(b);
