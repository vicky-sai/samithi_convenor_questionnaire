import { problem } from './organisation-source.js'

// Sends sign-in codes through the 24x7sms HTTPS API 2.0, DLT template route (India only).
// The request URL carries the API key and the code, so it is never logged or returned.

// The DLT-approved template. The provider refuses a message that differs from it by even a
// space or full stop, so OTP_MESSAGE_TEMPLATE can replace it without a code change.
export const defaultOtpTemplate =
  'Sairam. {#num#} is your OTP to access the Samithi Development Framework Portal. - SSSSOINDIA -SSSSOINDIA'
const placeholder = '{#num#}'
export const smsEnvKeys = [
  'OTP_API_URL', 'OTP_API_KEY', 'OTP_SENDER_ID', 'OTP_TEMPLATE_ID', 'OTP_SERVICE_NAME', 'OTP_MESSAGE_TEMPLATE',
]

export function smsSettings(env = process.env) {
  const value = (name) => String(env[name] ?? '').trim()
  const [address, key, sender, templateId] = ['OTP_API_URL', 'OTP_API_KEY', 'OTP_SENDER_ID', 'OTP_TEMPLATE_ID'].map(value)
  if (!address || !key || !sender || !templateId)
    throw problem(503, 'SMS sign-in is not configured.')
  let url
  try {
    url = new URL(address)
  } catch {
    throw problem(503, 'Configure a valid OTP_API_URL.')
  }
  if (url.protocol !== 'https:') throw problem(503, 'Configure a secure OTP_API_URL.')
  const message = value('OTP_MESSAGE_TEMPLATE') || defaultOtpTemplate
  if (message.split(placeholder).length !== 2)
    throw problem(503, 'OTP_MESSAGE_TEMPLATE must contain ' + placeholder + ' once.')
  // OTP_API_URL may hold the provider's example with placeholder values; only its address is used.
  return {
    endpoint: url.origin + url.pathname,
    key,
    sender,
    templateId,
    service: value('OTP_SERVICE_NAME') || 'TEMPLATE_BASED',
    message,
  }
}

// The provider wants the country code first, without + or 00.
export const recipient = (mobile) => '91' + mobile

export function otpMessage(code, settings) {
  return settings.message.replace(placeholder, code)
}

const query = (params) => params.map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')

export function otpRequestUrl(mobile, code, settings) {
  return settings.endpoint + '?' + query([
    ['APIKEY', settings.key],
    ['MobileNo', recipient(mobile)],
    ['SenderID', settings.sender],
    ['Message', otpMessage(code, settings)],
    ['ServiceName', settings.service],
    ['DLTTemplateID', settings.templateId],
  ])
}

// The API guide gives success as "MsgID:MobileNo:BatchID". The live gateway labels the ID and
// adds a status, "MsgID:<id>:<mobile>:<batch>:success<br>". Either must name the number sent to.
// Every failure is a fixed text, such as "Template Does Not Match" or "INSUFFICIENT_CREDIT".
const plain = (body) => String(body ?? '').replace(/<br\s*\/?>/gi, ' ').trim()
export function smsAccepted(status, body, mobile) {
  if (status < 200 || status >= 300) return false
  const parts = plain(body).split(':').map((part) => part.trim())
  if (parts.length === 5) {
    if (parts[0].toLowerCase() !== 'msgid' || parts[4].toLowerCase() !== 'success') return false
    parts.shift()
    parts.pop()
  }
  return parts.length === 3 && /^[A-Za-z0-9-]+$/.test(parts[0]) &&
    parts[1] === recipient(mobile) && parts[2].length > 0
}

// Hides the number and the code if they appear in a reply.
export function maskReply(body, mobile, code) {
  let text = plain(body).slice(0, 300)
  if (code) text = text.split(code).join('******')
  if (mobile) text = text.split(mobile).join('******' + mobile.slice(-4))
  return text
}

async function call(url, fetchImpl) {
  const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10000) })
  return { status: response.status, body: await response.text() }
}

export async function sendOtpSms(mobile, code, { env = process.env, fetchImpl = fetch, log = console } = {}) {
  if (!/^\d{10}$/.test(mobile) || !/^\d{6}$/.test(code)) throw problem(400, 'The code could not be sent.')
  const settings = smsSettings(env)
  let reply
  try {
    reply = await call(otpRequestUrl(mobile, code, settings), fetchImpl)
  } catch {
    log.warn('SMS OTP: the provider could not be reached.')
    throw problem(503, 'The code could not be sent by SMS. Try again shortly.')
  }
  if (!smsAccepted(reply.status, reply.body, mobile)) {
    log.warn('SMS OTP: the provider refused the message.', reply.status, maskReply(reply.body, mobile, code))
    throw problem(503, 'The code could not be sent by SMS. Try again shortly.')
  }
  return { reply: maskReply(reply.body, mobile, code) }
}

// "Balance:Credits-Left" on success. Checks the key and service without sending a message.
export async function smsBalance({ env = process.env, fetchImpl = fetch } = {}) {
  const settings = smsSettings(env)
  const url = new URL('BalanceCheck.aspx', settings.endpoint).href + '?' +
    query([['APIKEY', settings.key], ['ServiceName', settings.service]])
  return call(url, fetchImpl)
}
