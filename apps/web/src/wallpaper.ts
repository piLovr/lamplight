/** Changes with every upload, so that the browser loads the new picture. */
let version = 0;
export const pictureUrl = () => `/api/wallpaper?v=${version}`;

export const hasPicture = () => fetch(pictureUrl(), { method: 'HEAD' }).then((r) => r.ok, () => false);

/** Shrinks a photo to screen size before it leaves the browser; that also drops its location data. */
export async function uploadPicture(file: File): Promise<void> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;
  const res = await fetch('/api/wallpaper', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
  if (!res.ok) throw new Error('refused');
  version = Date.now();
}
