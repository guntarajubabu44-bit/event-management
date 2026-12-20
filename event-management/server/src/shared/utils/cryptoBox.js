const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('crypto')
const { getJwtSecret } = require('../config/env')

function deriveKey() {
  return createHash('sha256').update(`tickety-box:${getJwtSecret()}`).digest()
}

function encryptSecret(plaintext) {
  if (!plaintext) return ''
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', deriveKey(), iv)
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`
}

function decryptSecret(payload) {
  if (!payload || typeof payload !== 'string') return ''
  const parts = payload.split('.')
  if (parts.length !== 3) return ''
  try {
    const [ivB64, tagB64, dataB64] = parts
    const decipher = createDecipheriv(
      'aes-256-gcm',
      deriveKey(),
      Buffer.from(ivB64, 'base64'),
    )
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ])
    return decrypted.toString('utf8')
  } catch {
    return ''
  }
}

module.exports = { encryptSecret, decryptSecret }
