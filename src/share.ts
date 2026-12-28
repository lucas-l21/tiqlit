/** Abre el menú de compartir del móvil o copia el texto. Devuelve true si lo ha copiado. */
export async function shareText(text: string, url?: string): Promise<boolean> {
  if (navigator.share) {
    try {
      await navigator.share({ text, url });
      return false;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
    }
  }
  const full = url ? `${text} ${url}` : text;
  try {
    await navigator.clipboard.writeText(full);
    return true;
  } catch {
    window.prompt('Copia este texto:', full);
    return false;
  }
}
