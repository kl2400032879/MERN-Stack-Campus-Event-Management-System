import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { getJwtSecret } from './config/auth.js'
import { connectDatabase } from './config/database.js'

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) })

const { default: app } = await import('./app.js')
const port = Number(process.env.PORT) || 5000

try {
  getJwtSecret()
  await connectDatabase()
  app.listen(port, () => {
    console.log(`CampusConnect API listening on port ${port}`)
  })
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
