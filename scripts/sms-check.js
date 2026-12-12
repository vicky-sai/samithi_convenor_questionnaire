// Checks the SMS sign-in settings (OTP_*) against 24x7sms.
//   npm run sms:check              checks the API key and service by reading the SMS balance; sends nothing
//   npm run sms:check -- <mobile>  also sends one test code to that 10-digit mobile (uses one SMS credit)
import { randomInt } from 'node:crypto'
import { otpMessage, sendOtpSms, smsBalance, smsSettings } from '../server/sms-otp.js'

const mobile = process.argv[2]
if (mobile !== undefined && !/^\d{10}$/.test(mobile)) {
  console.error('Give a 10-digit mobile number without +91.')
  process.exit(1)
}
try {
  const settings = smsSettings()
  console.log('Provider:', settings.endpoint, '· sender', settings.sender, '· service', settings.service)
  const balance = await smsBalance()
  console.log('Balance check:', balance.status, balance.body.trim().slice(0, 200))
  if (mobile) {
    const code = String(randomInt(1000000)).padStart(6, '0')
    console.log('Message:', otpMessage(code, settings))
    const { reply } = await sendOtpSms(mobile, code, { log: { warn: (...a) => console.error(...a) } })
    console.log('Sent. Provider reply:', reply)
    console.log('This test code is not a sign-in code: ' + code)
  }
} catch (error) {
  console.error(error.status ? error.message : error)
  process.exit(1)
}
