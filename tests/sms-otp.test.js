import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultOtpTemplate, maskReply, otpRequestUrl, sendOtpSms, smsAccepted, smsBalance, smsSettings,
} from '../server/sms-otp.js'
import { testingMode } from '../server/config.js'

const env = {
  // The provider's example address, as it may be pasted, placeholders and stray space included.
  OTP_API_URL: ' https://smsapi.24x7sms.com/api_2.0/SendSMS.aspx?APIKEY=xxxx&MobileNo=xxxxxxxxx,xxxxxxxx&SenderID=xxxxxx &Message=xxxxxx ',
  OTP_API_KEY: 'k3y-fixture',
  OTP_SENDER_ID: 'SSSSOI',
  OTP_TEMPLATE_ID: '1177000000000000000',
  OTP_SERVICE_NAME: 'TEMPLATE_BASED',
}
const quiet = { warn() {} }

test('SDF_TESTING_MODE selects member codes only when true', () => {
  assert.equal(testingMode({}), false)
  assert.equal(testingMode({ SDF_TESTING_MODE: '' }), false)
  assert.equal(testingMode({ SDF_TESTING_MODE: 'False' }), false)
  assert.equal(testingMode({ SDF_TESTING_MODE: ' TRUE ' }), true)
  assert.throws(() => testingMode({ SDF_TESTING_MODE: 'yes' }), { status: 503, message: /true or false/ })
})

test('SMS settings use only the provider address and refuse incomplete or insecure settings', () => {
  const settings = smsSettings(env)
  assert.equal(settings.endpoint, 'https://smsapi.24x7sms.com/api_2.0/SendSMS.aspx')
  assert.equal(settings.message, defaultOtpTemplate)
  for (const name of ['OTP_API_URL', 'OTP_API_KEY', 'OTP_SENDER_ID', 'OTP_TEMPLATE_ID'])
    assert.throws(() => smsSettings({ ...env, [name]: ' ' }), { status: 503, message: 'SMS sign-in is not configured.' })
  assert.throws(() => smsSettings({ ...env, OTP_API_URL: 'http://smsapi.24x7sms.com/api_2.0/SendSMS.aspx' }), { status: 503 })
  assert.throws(() => smsSettings({ ...env, OTP_MESSAGE_TEMPLATE: 'Your code' }), { status: 503 })
  assert.equal(smsSettings({ ...env, OTP_SERVICE_NAME: '' }).service, 'TEMPLATE_BASED')
  assert.equal(smsSettings({ ...env, OTP_MESSAGE_TEMPLATE: 'Code {#num#}.' }).message, 'Code {#num#}.')
})

test('the request follows the 24x7sms DLT template route exactly', () => {
  const url = new URL(otpRequestUrl('9876543210', '042917', smsSettings(env)))
  assert.equal(url.origin + url.pathname, 'https://smsapi.24x7sms.com/api_2.0/SendSMS.aspx')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    APIKEY: 'k3y-fixture',
    MobileNo: '919876543210',
    SenderID: 'SSSSOI',
    Message: 'Sairam. 042917 is your OTP to access the Samithi Development Framework Portal. - SSSSOINDIA -SSSSOINDIA',
    ServiceName: 'TEMPLATE_BASED',
    DLTTemplateID: '1177000000000000000',
  })
  // Spaces are percent-encoded, never "+".
  assert.ok(!url.search.includes('+') && url.search.includes('Sairam.%20042917%20is'))
})

test('only a success reply for the same number counts as sent', () => {
  assert.equal(smsAccepted(200, 'a1B2c3:919876543210:77881\r\n', '9876543210'), true)
  // The live gateway's reply: a labelled ID, the number, the batch and a status.
  const live = 'MsgID:0f1e2d3c4b5a69788796a5b4c3d2e1f0:919876543210:2026010100000000001:success<br>'
  assert.equal(smsAccepted(200, live, '9876543210'), true)
  assert.equal(smsAccepted(200, live.replace('success', 'failed'), '9876543210'), false)
  assert.equal(smsAccepted(200, live.replace('919876543210', '919876543299'), '9876543210'), false)
  assert.equal(smsAccepted(200, live.replace('MsgID', 'Error'), '9876543210'), false)
  assert.equal(maskReply(live, '9876543210', ''), 'MsgID:0f1e2d3c4b5a69788796a5b4c3d2e1f0:91******3210:2026010100000000001:success')
  assert.equal(smsAccepted(200, 'a1B2c3:919876543299:77881', '9876543210'), false)
  assert.equal(smsAccepted(500, 'a1B2c3:919876543210:77881', '9876543210'), false)
  for (const failure of ['INVALID PARAMETERS', 'INVALID SenderID', 'Invalid APIKey', 'INSUFFICIENT_CREDIT',
    'INVALID username/password', 'Template Does Not Match', 'No Templates Approved', 'BLOCKED', ''])
    assert.equal(smsAccepted(200, failure, '9876543210'), false, failure)
})

test('sending reports failures without exposing the key, code or number', async () => {
  const requested = []
  const ok = await sendOtpSms('9876543210', '042917', {
    env, log: quiet,
    fetchImpl: async (url, init) => {
      requested.push({ url, init })
      return new Response('M1:919876543210:B1')
    },
  })
  assert.equal(requested.length, 1)
  assert.equal(requested[0].init.method, 'GET')
  assert.equal(requested[0].init.redirect, 'error')
  assert.equal(ok.reply, 'M1:91******3210:B1')

  const logged = []
  const log = { warn: (...args) => logged.push(args.join(' ')) }
  for (const reply of [
    async () => new Response('Template Does Not Match'),
    async () => new Response('INSUFFICIENT_CREDIT'),
    async () => { throw new TypeError('fetch failed') },
  ])
    await assert.rejects(sendOtpSms('9876543210', '042917', { env, log, fetchImpl: reply }), {
      status: 503, message: 'The code could not be sent by SMS. Try again shortly.',
    })
  assert.ok(logged.some((line) => line.includes('Template Does Not Match')))
  for (const line of logged) assert.ok(!/k3y-fixture|042917|9876543210/.test(line), line)

  await assert.rejects(sendOtpSms('98765', '042917', { env, log: quiet, fetchImpl: async () => new Response('x') }), { status: 400 })
  await assert.rejects(sendOtpSms('9876543210', '042917', { env: {}, log: quiet }), { status: 503 })
})

test('the balance check reads the same account without sending a message', async () => {
  let requested
  const reply = await smsBalance({ env, fetchImpl: async (url) => { requested = new URL(url); return new Response('Balance:120') } })
  assert.equal(requested.href.split('?')[0], 'https://smsapi.24x7sms.com/api_2.0/BalanceCheck.aspx')
  assert.deepEqual(Object.fromEntries(requested.searchParams), { APIKEY: 'k3y-fixture', ServiceName: 'TEMPLATE_BASED' })
  assert.equal(reply.body, 'Balance:120')
  assert.equal(maskReply('code 042917 to 9876543210', '9876543210', '042917'), 'code ****** to ******3210')
})
