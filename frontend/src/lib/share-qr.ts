/**
 * Sharing a class QR picture and its codes, mainly to Messenger group chats for online or make-up classes.
 *
 * Messenger has no web address that accepts a picture, so on phones (and browsers that support it) the system share
 * menu is used: it lists Messenger with the picture and text attached. Elsewhere the picture is copied to the
 * clipboard (or saved) and Messenger opens in a new tab, ready to paste.
 */

export interface QrShareDetails {
  subjectName: string
  /** Such as "Section 4-1 · BSIT". */
  sectionLabel?: string
  online: boolean
  /** The meeting PIN for an online checkpoint, said aloud in class; included when set. */
  pin?: string | null
  /** The typed class code, included only when students may type it. */
  code?: string | null
  /** When the QR stops counting students present, already formatted. */
  until?: string | null
}

export function qrShareText(details: QrShareDetails): string {
  const lines = [
    `PolyCheck attendance: ${details.subjectName}${details.sectionLabel ? ` (${details.sectionLabel})` : ''}`,
    details.online
      ? 'Open PolyCheck, tap Scan and choose Upload QR image to use this picture.'
      : 'Open PolyCheck and tap Scan.',
  ]
  if (details.pin) lines.push(`PIN: ${details.pin}`)
  if (details.code) lines.push(`Class code (if you cannot scan): ${details.code}`)
  if (details.until) lines.push(`Open until ${details.until}.`)
  return lines.join('\n')
}

export const qrShareFileName = (subjectName: string) =>
  `polycheck-qr-${subjectName.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'class'}.png`

export async function dataUrlToFile(dataUrl: string, fileName: string): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob()
  return new File([blob], fileName, { type: blob.type || 'image/png' })
}

export type QrShareOutcome = 'shared' | 'cancelled' | 'copied' | 'saved'

const MESSENGER_URL = 'https://www.messenger.com/'

/**
 * Shares the QR picture with the text. Returns how it went so the page can say what to do next.
 * `copied`: picture and text are on the clipboard and Messenger opened; `saved`: the picture was downloaded instead.
 */
export async function shareQr(dataUrl: string, details: QrShareDetails): Promise<QrShareOutcome> {
  const text = qrShareText(details)
  const fileName = qrShareFileName(details.subjectName)
  const file = await dataUrlToFile(dataUrl, fileName)
  const nav = typeof navigator !== 'undefined' ? navigator : undefined

  if (nav?.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text, title: `${details.subjectName} attendance QR` })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      // Some browsers refuse files with text; fall through to the clipboard route.
    }
  }

  let copied = false
  try {
    if (nav?.clipboard && typeof ClipboardItem !== 'undefined') {
      await nav.clipboard.write([
        new ClipboardItem({ [file.type]: file, 'text/plain': new Blob([text], { type: 'text/plain' }) }),
      ])
      copied = true
    }
  } catch {
    copied = false
  }
  if (!copied) {
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    try {
      await nav?.clipboard?.writeText(text)
    } catch {
      // The picture is saved; the text is still on screen.
    }
  }
  window.open(MESSENGER_URL, '_blank', 'noopener,noreferrer')
  return copied ? 'copied' : 'saved'
}
