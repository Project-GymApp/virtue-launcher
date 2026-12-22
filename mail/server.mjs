import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const FILE = '/data/mail.jsonl'
const mails = existsSync(FILE) ? readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []

const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const card = (mail) => `<article><h2>${escape(mail.subject)}</h2><p>Para ${escape([mail.to].flat().join(', '))} · ${escape(mail.at)}</p>
<iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${escape(`<base target="_blank">${mail.html}`)}"></iframe></article>`
const page = () => `<!doctype html><html lang="es"><meta charset="utf-8"><title>Correos de Virtue</title>
<style>body{font:16px system-ui;max-width:720px;margin:2rem auto;padding:0 1rem;color:#1c2b25}article{border-top:1px solid #cfdcd5;padding:1rem 0}h2{font-size:1.1rem;margin:0}iframe{width:100%;height:420px;border:1px solid #cfdcd5;border-radius:8px}</style>
<h1>Correos enviados</h1><p>Recarga la página para ver los nuevos.</p>${mails.length ? [...mails].reverse().map(card).join('') : '<p>Todavía no hay correos.</p>'}`

createServer((request, response) => {
  if (request.method === 'GET') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page())
    return
  }
  if (request.method !== 'POST' || request.url !== '/emails') {
    response.writeHead(404).end()
    return
  }
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    const mail = { id: randomUUID(), at: new Date().toISOString(), ...JSON.parse(body) }
    mails.push(mail)
    appendFileSync(FILE, `${JSON.stringify(mail)}\n`)
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: mail.id }))
  })
}).listen(8025)
