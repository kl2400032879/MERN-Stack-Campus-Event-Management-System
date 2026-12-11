import bcrypt from 'bcryptjs'
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { connectDatabase } from '../config/database.js'
import { User } from '../models/User.js'

const passwordRounds = 12
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function getAdminSeedConfig(env = process.env) {
  const name = typeof env.ADMIN_NAME === 'string' ? env.ADMIN_NAME.trim() : ''
  const email = typeof env.ADMIN_EMAIL === 'string' ? env.ADMIN_EMAIL.trim().toLowerCase() : ''
  const password = env.ADMIN_PASSWORD

  if (!name || name.length > 100) {
    throw new Error('ADMIN_NAME must be between 1 and 100 characters.')
  }
  if (email.length > 254 || !emailPattern.test(email)) {
    throw new Error('ADMIN_EMAIL must be a valid email address.')
  }
  if (typeof password !== 'string'
    || Buffer.byteLength(password, 'utf8') < 8
    || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('ADMIN_PASSWORD must be between 8 and 72 bytes.')
  }

  return { name, email, password }
}

export async function seedAdmin({
  env = process.env,
  connect = connectDatabase,
  disconnect = () => mongoose.disconnect(),
  userModel = User,
  hashPassword = bcrypt.hash,
} = {}) {
  const { name, email, password } = getAdminSeedConfig(env)
  await connect()

  try {
    if (await userModel.findOne({ email })) {
      throw new Error('An account with this email already exists; refusing to replace it.')
    }

    try {
      await userModel.create({
        name,
        email,
        passwordHash: await hashPassword(password, passwordRounds),
        role: 'admin',
        emailVerified: true,
      })
    } catch (error) {
      if (error && error.code === 11000) {
        throw new Error('An account with this email already exists; refusing to replace it.')
      }
      throw error
    }
  } finally {
    await disconnect()
  }

  return email
}

async function main() {
  dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })
  const email = await seedAdmin()
  console.log(`Administrator created for ${email}.`)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
