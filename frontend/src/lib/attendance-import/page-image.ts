import { ATTENDANCE_IMPORT_LIMITS as LIMITS } from '@polycheck/shared'

/**
 * Preparing a page before it can leave this device: turn it, crop it and cover what attendance does not need.
 * Redrawing also drops the hidden camera data, including where a photo was taken.
 */

/** Fractions of the picture as it is currently turned, so they survive resizing. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export type Rotation = 0 | 90 | 180 | 270

export interface PageEdits {
  rotation: Rotation
  crop?: Box
  covers: Box[]
}

export const NO_EDITS: PageEdits = { rotation: 0, covers: [] }

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/**
 * A drag that stops just short of an edge means the edge. Without this, a finger that starts a hair inside
 * the picture leaves a visible strip of whatever was being covered.
 */
const EDGE_SNAP = 0.02
const toEdge = (value: number) => (value < EDGE_SNAP ? 0 : value > 1 - EDGE_SNAP ? 1 : value)

/** A box from two corners of a drag, or null when it is too small to be meant. */
export function boxFromDrag(from: { x: number; y: number }, to: { x: number; y: number }): Box | null {
  const x = toEdge(clamp(Math.min(from.x, to.x)))
  const y = toEdge(clamp(Math.min(from.y, to.y)))
  const width = toEdge(clamp(Math.max(from.x, to.x))) - x
  const height = toEdge(clamp(Math.max(from.y, to.y))) - y
  return width >= 0.01 && height >= 0.01 ? { x, y, width, height } : null
}

/** Where a box lands after the picture turns a quarter clockwise. */
export const turnBox = (box: Box): Box => ({
  x: clamp(1 - box.y - box.height),
  y: box.x,
  width: box.height,
  height: box.width,
})

export function turnEdits(edits: PageEdits): PageEdits {
  return {
    rotation: ((edits.rotation + 90) % 360) as Rotation,
    covers: edits.covers.map(turnBox),
    ...(edits.crop ? { crop: turnBox(edits.crop) } : {}),
  }
}

/** Longest side and JPEG quality, tried in order until the picture is small enough to send. */
const STEPS: ReadonlyArray<readonly [number, number]> = [
  [LIMITS.imageLongSide, 0.86],
  [LIMITS.imageLongSide, 0.74],
  [1800, 0.72],
  [1500, 0.66],
]

export class PageImageError extends Error {}

const loadImage = (source: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new PageImageError('This picture could not be opened.'))
    image.src = source
  })

export const dataUrlBytes = (dataUrl: string) => {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
}

/** Opens a photo, applying the camera's own rotation, at a size that is quick to edit. */
export async function loadPhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    throw new PageImageError('Use a JPG, PNG or WebP picture. Set an iPhone camera to "Most Compatible".')
  }
  if (file.size > 30_000_000) throw new PageImageError('That picture is too large.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new PageImageError('This picture could not be opened.')
  }
  try {
    const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new PageImageError('This browser cannot prepare pictures.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.92)
  } finally {
    bitmap.close()
  }
}

function turned(image: HTMLImageElement, rotation: Rotation): HTMLCanvasElement {
  const sideways = rotation === 90 || rotation === 270
  const canvas = document.createElement('canvas')
  canvas.width = sideways ? image.naturalHeight : image.naturalWidth
  canvas.height = sideways ? image.naturalWidth : image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new PageImageError('This browser cannot prepare pictures.')
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((rotation * Math.PI) / 180)
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
  return canvas
}

/** The exact picture that would be sent: turned, covered, cropped and compressed. */
export async function renderPage(source: string, edits: PageEdits): Promise<string> {
  const full = turned(await loadImage(source), edits.rotation)
  const context = full.getContext('2d')!
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.fillStyle = '#000000'
  // Covered areas are painted over before cropping, so what is hidden is gone from the pixels.
  for (const box of edits.covers) {
    context.fillRect(
      Math.floor(box.x * full.width),
      Math.floor(box.y * full.height),
      Math.ceil(box.width * full.width),
      Math.ceil(box.height * full.height),
    )
  }
  const crop = edits.crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const sourceWidth = Math.max(1, Math.round(crop.width * full.width))
  const sourceHeight = Math.max(1, Math.round(crop.height * full.height))

  const output = document.createElement('canvas')
  for (const [side, quality] of STEPS) {
    const scale = Math.min(1, side / Math.max(sourceWidth, sourceHeight))
    output.width = Math.max(1, Math.round(sourceWidth * scale))
    output.height = Math.max(1, Math.round(sourceHeight * scale))
    const target = output.getContext('2d')!
    target.fillStyle = '#ffffff'
    target.fillRect(0, 0, output.width, output.height)
    target.drawImage(
      full,
      Math.round(crop.x * full.width),
      Math.round(crop.y * full.height),
      sourceWidth,
      sourceHeight,
      0,
      0,
      output.width,
      output.height,
    )
    const result = output.toDataURL('image/jpeg', quality)
    if (dataUrlBytes(result) <= LIMITS.imageBytes) return result
  }
  throw new PageImageError('This page is too large to send. Crop closer to the table.')
}
