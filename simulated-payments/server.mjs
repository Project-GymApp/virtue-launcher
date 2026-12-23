import { createPrivateKey, randomUUID, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const { VIRTUE_ENV, AUTH_TOKEN_URL, BILLING_BASE_URL, APP_BASE_URL, PAY_URL, KEY_FILE } = process.env
if (VIRTUE_ENV !== 'local') {
  console.error('simulated-payments only starts with VIRTUE_ENV=local: it approves payments nobody made')
  process.exit(1)
}

const CLIENT_ID = 'payments'
const MEANS = 'Pago simulado'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const STATES = { STARTED: 'En curso', APPROVED: 'Aprobado', ENDED: 'Rechazado' }
const key = createPrivateKey(readFileSync(KEY_FILE))
const payments = new Map()
const gyms = new Map()
let token = { value: '', until: 0 }

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function assertion() {
  const now = Math.floor(Date.now() / 1000)
  const body = `${encode({ alg: 'RS256', kid: 'dev-1' })}.${encode({ iss: CLIENT_ID, sub: CLIENT_ID, aud: AUTH_TOKEN_URL, iat: now, exp: now + 60, jti: randomUUID() })}`
  return `${body}.${sign('sha256', Buffer.from(body), key).toString('base64url')}`
}

async function serviceToken() {
  if (token.until > Date.now()) return token.value
  const answer = await fetch(AUTH_TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion(),
      audience: 'billing',
    }),
  })
  if (!answer.ok) throw new Error(`Auth answered ${answer.status}. If this is the first start, restart auth-service so it reads this key.`)
  const { access_token: value, expires_in: seconds } = await answer.json()
  token = { value, until: Date.now() + (seconds - 60) * 1000 }
  return value
}

async function billing(gym, method, path, body) {
  const answer = await fetch(`${BILLING_BASE_URL}/internal/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${await serviceToken()}`, 'x-virtue-tenant-id': gym, ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  })
  const text = await answer.text()
  return { status: answer.status, data: text ? JSON.parse(text) : null }
}

async function announce(payment, state, amount = payment.amount) {
  const { status, data } = await billing(payment.gym, 'PUT', `/orders/${payment.order}/payments/${payment.reference}`, {
    state,
    amount,
    currency: payment.currency,
    means: MEANS,
  })
  if (status === 200) payments.set(payment.reference, { ...payment, state: data.state, outcome: data.outcome, reason: data.reason })
  return { status, data }
}

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const money = (amount, currency) => new Intl.NumberFormat('es-CO', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)

const page = (title, body) => `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>
<style>body{font:16px system-ui;max-width:640px;margin:2rem auto;padding:0 1rem;color:#1c2b25}form{display:flex;flex-wrap:wrap;gap:.5rem;align-items:end;margin:.75rem 0}button,input{font:inherit;min-height:44px;padding:0 1rem;border:1px solid #5d7267;border-radius:8px;background:#fff}button{cursor:pointer}article{border-top:1px solid #cfdcd5;padding:1rem 0}label{display:flex;flex-direction:column;gap:.25rem}.note{background:#fdf0d2;padding:.75rem 1rem;border-radius:8px}</style>
<p class="note">Pago simulado. Aquí no se cobra dinero.</p><h1>${escape(title)}</h1>${body}</html>`

const hidden = (values) => Object.entries(values).map(([name, value]) => `<input type="hidden" name="${name}" value="${escape(value)}">`).join('')

function home(message = '') {
  const list = [...payments.values()].reverse().map(
    (p) => `<article><strong>${escape(p.description)}</strong><br>${money(p.amount, p.currency)} · ${STATES[p.state]} · Referencia ${escape(p.reference)}
${p.outcome === 'UNSOLD' ? `<br>Virtue lo guardó sin venta: ${escape(p.reason)}` : ''}
<form method="post" action="/anunciar">${hidden({ reference: p.reference })}<label>Valor<input name="amount" type="number" value="${p.amount}"></label>
<button name="state" value="APPROVED">Aprobar</button><button name="state" value="ENDED">Rechazar</button></form></article>`,
  )
  const connected = [...gyms].map(([gym, on]) => `<li>${escape(gym)}: ${on ? 'conectado' : 'desconectado'}</li>`)
  return page(
    'Pagos simulados',
    `${message && `<p role="status">${escape(message)}</p>`}<h2>Gimnasios</h2><form method="post" action="/gimnasio"><label>Identificador del gimnasio<input name="gym" required size="38"></label>
<button name="connected" value="si">Conectar</button><button name="connected" value="no">Desconectar</button></form><ul>${connected.join('')}</ul><h2>Pagos</h2>${list.join('') || '<p>Todavía no hay pagos.</p>'}`,
  )
}

async function checkout(gym, order) {
  if (!UUID.test(gym) || !UUID.test(order)) return page('No se puede pagar', '<p>A la dirección le falta el gimnasio o el pedido.</p>')
  const { status, data } = await billing(gym, 'GET', `/orders/${order}`)
  if (status !== 200 || !data.payable) return page('No se puede pagar', `<p>${escape(data?.reason ?? 'No encontramos ese pedido.')}</p><p><a href="${escape(APP_BASE_URL)}/mi/inscribirme">Volver al gimnasio</a></p>`)
  return page(
    data.description,
    `<p>Total: <strong>${money(data.amount, data.currency)}</strong></p><form method="post" action="/pagar">${hidden({ gym, order })}
<button name="choice" value="approve">Aprobar</button><button name="choice" value="reject">Rechazar</button><button name="choice" value="delay">Tardar</button></form>`,
  )
}

async function pay({ gym, order, choice }) {
  const { status, data } = await billing(gym, 'GET', `/orders/${order}`)
  if (status !== 200 || !data.payable) return null
  const payment = { gym, order, reference: `SIM-${randomUUID().slice(0, 8)}`, amount: data.amount, currency: data.currency, description: data.description }
  if ((await announce(payment, 'STARTED')).status !== 200) return null
  if (choice !== 'delay') await announce(payments.get(payment.reference), choice === 'approve' ? 'APPROVED' : 'ENDED')
  return payments.get(payment.reference)
}

async function form(request) {
  let body = ''
  for await (const chunk of request) body += chunk
  return Object.fromEntries(new URLSearchParams(body))
}

const html = (response, body, status = 200) => response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(body)
const back = (response, to) => response.writeHead(303, { location: to }).end()

async function handle(request, response) {
  const url = new URL(request.url, 'http://localhost')
  switch (`${request.method} ${url.pathname}`) {
    case 'GET /':
      return html(response, home())
    case 'GET /pagar':
      return html(response, await checkout(url.searchParams.get('gym'), url.searchParams.get('order')))
    case 'POST /pagar': {
      const sent = await form(request)
      const paid = await pay(sent)
      return paid ? back(response, `${APP_BASE_URL}/mi/inscribirme`) : html(response, await checkout(sent.gym, sent.order), 409)
    }
    case 'POST /anunciar': {
      const { reference, state, amount } = await form(request)
      const payment = payments.get(reference)
      if (!payment || !(state in STATES)) return html(response, home('No conocemos ese pago.'), 404)
      const { status } = await announce(payment, state, Number(amount) || payment.amount)
      return status === 200 ? back(response, '/') : html(response, home(`Membresías y pagos respondió ${status}.`), 502)
    }
    case 'POST /gimnasio': {
      const { gym = '', connected } = await form(request)
      if (!UUID.test(gym.trim())) return html(response, home('Ese no es el identificador de un gimnasio.'), 400)
      const { status } = await billing(gym.trim(), 'PUT', '/online-payment', { connected: connected === 'si', payUrl: PAY_URL })
      if (status !== 204) return html(response, home(`Membresías y pagos respondió ${status}.`), 502)
      gyms.set(gym.trim(), connected === 'si')
      return back(response, '/')
    }
    default:
      return html(response, page('No existe', '<p><a href="/">Ir a los pagos simulados</a></p>'), 404)
  }
}

createServer((request, response) => {
  handle(request, response).catch((error) => {
    console.error(error.message)
    html(response, page('Algo falló', `<p>${escape(error.message)}</p>`), 502)
  })
}).listen(5175)
