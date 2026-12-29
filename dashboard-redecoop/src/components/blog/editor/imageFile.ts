const MAX_SIDE = 2000
const KEEP_UNDER = 1.2 * 1024 * 1024

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp'

export function imageFiles(list: FileList | null | undefined): File[] {
  return [...(list || [])].filter((file) => file.type.startsWith('image/'))
}

/** Largura e altura vão no HTML: sem elas o texto do site pula quando a foto carrega. */
export async function imageSize(url: string): Promise<{ width: number; height: number } | null> {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    return null
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
  return { width: Math.round(image.naturalWidth * scale), height: Math.round(image.naturalHeight * scale) }
}

/**
 * Foto de celular tem 4 a 12 MB: o envio falharia no limite da API e deixaria o site lento (o Google
 * conta isso). Reduz para no máximo 2000 px. GIF fica como está, para não perder a animação.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (file.type === 'image/gif') return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size <= KEEP_UNDER) {
    bitmap.close()
    return file
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85))
  if (!blob || blob.size >= file.size) return file
  const name = file.name.replace(/\.\w+$/, '') || 'foto'
  return new File([blob], `${name}.${blob.type.split('/')[1].replace('jpeg', 'jpg')}`, { type: blob.type })
}
