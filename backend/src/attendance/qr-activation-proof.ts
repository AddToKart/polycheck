import { createHmac, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto'
import { activatedQrProofMessage, decodeTokenPayload, parseActivatedQrProof } from '@polycheck/shared/utils'

const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex')

let cachedIssuer: { secret: string; privateKey: KeyObject; publicKey: KeyObject; encodedPublicKey: string } | undefined

function qrIssuer() {
  // A dedicated secret permits independent rotation. Derive a domain-separated
  // seed from the existing deployment secret so rolling upgrades need no new config.
  const secret = process.env.ATTENDANCE_QR_SIGNING_SECRET || process.env.BETTER_AUTH_SECRET
  if (!secret) return undefined
  if (cachedIssuer?.secret === secret) return cachedIssuer
  const seed = createHmac('sha256', secret).update('polycheck:qr-activation-issuer:v1').digest()
  const privateKey = createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  })
  const publicKey = createPublicKey(privateKey)
  const encodedPublicKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url')
  cachedIssuer = { secret, privateKey, publicKey, encodedPublicKey }
  return cachedIssuer
}

export function qrIssuerPublicKey() {
  return qrIssuer()?.encodedPublicKey
}

/** Call only after checking the teacher signature, ownership, and QR policy. */
export function attestActivatedQr(token: string, keyVersion: number): string {
  const issuer = qrIssuer()
  if (!issuer) return token
  const message = Buffer.from(activatedQrProofMessage(token, keyVersion))
  const signature = sign(null, message, issuer.privateKey).toString('base64url')
  return `${token}.${keyVersion}.${signature}`
}

export function verifyActivatedQr(token: string, currentKeyVersion: number) {
  const issuer = qrIssuer()
  const proof = parseActivatedQrProof(token)
  if (!issuer || !proof || proof.keyVersion !== currentKeyVersion) return null
  const message = Buffer.from(activatedQrProofMessage(proof.teacherToken, proof.keyVersion))
  return verify(null, message, issuer.publicKey, Buffer.from(proof.signature, 'base64url'))
    ? decodeTokenPayload(proof.teacherToken)
    : null
}
