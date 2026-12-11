import dotenv from 'dotenv'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { logSmtpFailure, verifySmtpConnection } from '../config/email.js'

export async function verifySmtp() {
  const host = await verifySmtpConnection()
  console.log(`SMTP connection verified for ${host}.`)
}

async function main() {
  dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })
  await verifySmtp()
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    logSmtpFailure(error)
    console.error('SMTP connection failed. Check the SMTP settings and provider app-password requirements.')
    process.exitCode = 1
  })
}
