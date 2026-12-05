import { hash } from '@node-rs/bcrypt'
import { PASSWORD_HASH_COST } from '../../auth/password-policy'

export { generateTemporaryPassword } from '../temporary-password'

/**
 * Hashes generated passwords with bounded concurrency so a 250-row chunk does
 * not schedule 250 bcrypt operations at once.
 */
export async function hashPasswords(passwords: string[], concurrency = 4): Promise<string[]> {
  const hashes: string[] = []
  for (let index = 0; index < passwords.length; index += concurrency) {
    const batch = passwords.slice(index, index + concurrency)
    hashes.push(...(await Promise.all(batch.map((password) => hash(password, { cost: PASSWORD_HASH_COST })))))
  }
  return hashes
}
