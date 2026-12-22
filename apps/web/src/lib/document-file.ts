import { CERTIFICATE_MAX_BYTES, CERTIFICATE_TYPES } from '@shapeiro/contracts';

export type DocumentFileProblem = 'fileUnreadable' | 'fileTooBig' | 'fileType';
export class DocumentFileError extends Error {
  constructor(readonly reason: DocumentFileProblem) { super(reason); }
}
/** Lado maior depois de reduzir: letra miúda de atestado continua legível. */
const MAX_SIDE = 2200;

/** PDF vai como está. Foto grande de celular é reduzida e vira JPG, para enviar rápido no 4G. */
export async function prepareDocument(file: File): Promise<Blob> {
  if (file.type === 'application/pdf') {
    if (file.size > CERTIFICATE_MAX_BYTES) throw new DocumentFileError('fileTooBig');
    return file;
  }
  if (!file.type.startsWith('image/')) throw new DocumentFileError('fileType');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const accepted = (CERTIFICATE_TYPES as readonly string[]).includes(file.type);
    if (scale === 1 && accepted && file.size <= 1_500_000) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('sem canvas');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
    if (!blob) throw new Error('sem imagem');
    if (blob.size > CERTIFICATE_MAX_BYTES) throw new DocumentFileError('fileTooBig');
    return blob;
  } catch (error) {
    if (error instanceof DocumentFileError) throw error;
    throw new DocumentFileError('fileUnreadable');
  } finally {
    URL.revokeObjectURL(url);
  }
}
