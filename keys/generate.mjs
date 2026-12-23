import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { chownSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const ROOT = process.argv[2]
const EXTRA = process.argv.slice(3)
const CLIENTS = ['organization', 'catalog', 'billing', 'reporting', 'platform-subscription', 'scheduling', 'people', ...EXTRA]
const APP_USER = 1000

function save(path, content) {
  const file = `${ROOT}/${path}`
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, { mode: 0o400 })
  chownSync(file, APP_USER, APP_USER)
  console.log(`created ${path}`)
}

function once(path, make) {
  if (!existsSync(`${ROOT}/${path}`)) make((content) => save(path, content))
}

const pair = () => generateKeyPairSync('rsa', { modulusLength: 3072 })
const pem = (key) => key.export({ type: 'pkcs8', format: 'pem' })
const secret = () => randomBytes(32).toString('base64')

once('auth/signing/dev-1.pem', (write) => write(pem(pair().privateKey)))
once('auth/outbox.b64', (write) => write(secret()))
once('auth/totp.b64', (write) => write(secret()))
once('platform-subscription/delivery.b64', (write) => write(secret()))
once('people/outbox.b64', (write) => write(secret()))
once('people/rate-limit.b64', (write) => write(secret()))

for (const client of CLIENTS) {
  once(`${client}/private.pem`, (write) => {
    const { publicKey, privateKey } = pair()
    save(`auth/clients/${client}.dev-1.pem`, publicKey.export({ type: 'spki', format: 'pem' }))
    save(`${client}/private.b64`, privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'))
    write(pem(privateKey))
  })
}
