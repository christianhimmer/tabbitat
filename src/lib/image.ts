/**
 * Lee una imagen del disco y la deja como data URL cuadrada y liviana.
 *
 * Se redimensiona antes de guardarla: una foto de 4 MB en IndexedDB se nota y
 * no aporta nada para un avatar de 96 px. JPEG al 85 % suele quedar en ~20 KB.
 */

export async function fileToImage(file: File, max = 256): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo procesar la imagen');

  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return canvas.toDataURL('image/jpeg', 0.85);
}
