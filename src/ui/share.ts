export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

/**
 * En iPhone abre el menú Compartir (para "Guardar en Archivos" / iCloud Drive).
 * Si el navegador no puede compartir archivos, descarga el archivo.
 */
export async function saveFile(name: string, content: string, type: string): Promise<SaveResult> {
  const file = new File([content], name, { type });
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
