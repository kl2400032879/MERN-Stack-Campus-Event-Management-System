import { createHash } from 'node:crypto'
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { connectDatabase } from '../config/database.js'
import { Event } from '../models/Event.js'

const eventDefinitions = [
  {
    key: 'welcome-campus-tour',
    title: 'New Student Welcome & Campus Tour',
    description: 'Meet fellow students, explore campus landmarks, and get practical tips from student ambassadors. Light refreshments will be provided.',
    category: 'Community',
    location: 'Main Quad',
    organizer: 'Student Affairs',
    daysFromNow: 7,
    hourUtc: 16,
    capacity: 150,
  },
  {
    key: 'robotics-workshop',
    title: 'Build Your First Robot Workshop',
    description: 'Work in a small team to assemble and program a beginner-friendly robot. No prior coding or engineering experience is required.',
    category: 'Technology',
    location: 'Engineering Lab 204',
    organizer: 'Campus Robotics Club',
    daysFromNow: 14,
    hourUtc: 17,
    capacity: 48,
  },
  {
    key: 'acoustic-open-mic',
    title: 'Acoustic Open Mic Night',
    description: 'Share music, poetry, or comedy, or simply enjoy an evening of student performances. Sign-up slots are available at the venue.',
    category: 'Music',
    location: 'Student Union Courtyard',
    organizer: 'Campus Arts Collective',
    daysFromNow: 21,
    hourUtc: 18,
    capacity: 120,
  },
  {
    key: 'green-campus-volunteer-day',
    title: 'Green Campus Volunteer Day',
    description: 'Help care for campus gardens, plant native flowers, and learn simple ways to make shared spaces more sustainable. Gloves and supplies are provided.',
    category: 'Volunteering',
    location: 'East Green and Teaching Garden',
    organizer: 'Student Sustainability Council',
    daysFromNow: 28,
    hourUtc: 14,
    capacity: 60,
  },
  {
    key: 'student-startup-showcase',
    title: 'Student Startup Pitch & Networking',
    description: 'Hear short pitches from student founders, meet campus mentors, and connect with peers interested in building new ideas.',
    category: 'Business',
    location: 'Innovation Hub',
    organizer: 'Entrepreneurship Society',
    daysFromNow: 35,
    hourUtc: 17,
    capacity: 90,
  },
]

function seedEventId(key) {
  const hexId = createHash('sha256')
    .update(`campusconnect-seed-event-v1:${key}`)
    .digest('hex')
    .slice(0, 24)
  return new mongoose.Types.ObjectId(hexId)
}

function createSeedEvents(now) {
  const currentTime = new Date(now)
  if (!Number.isFinite(currentTime.getTime())) {
    throw new Error('The seed clock must return a valid date.')
  }

  return eventDefinitions.map((definition) => {
    const startAt = new Date(currentTime)
    startAt.setUTCDate(startAt.getUTCDate() + definition.daysFromNow)
    startAt.setUTCHours(definition.hourUtc, 0, 0, 0)

    return {
      _id: seedEventId(definition.key),
      title: definition.title,
      description: definition.description,
      category: definition.category,
      location: definition.location,
      organizer: definition.organizer,
      imageUrl: '',
      startAt,
      registrationDeadline: new Date(startAt.getTime() - 24 * 60 * 60 * 1000),
      capacity: definition.capacity,
      registeredCount: 0,
      status: 'published',
      createdAt: currentTime,
      updatedAt: currentTime,
    }
  })
}

export async function seedEvents({
  connect = connectDatabase,
  disconnect = () => mongoose.disconnect(),
  eventModel = Event,
  clock = () => new Date(),
} = {}) {
  const events = createSeedEvents(clock())
  await connect()

  try {
    let created = 0
    let unchanged = 0
    for (const event of events) {
      const { _id, ...eventData } = event
      const result = await eventModel.updateOne(
        { _id },
        { $setOnInsert: eventData },
        { upsert: true, runValidators: true, timestamps: false },
      )
      if (result.upsertedCount === 1 || result.upsertedId) {
        created += 1
      } else {
        unchanged += 1
      }
    }
    return { created, unchanged }
  } finally {
    await disconnect()
  }
}

async function main() {
  dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })
  const result = await seedEvents()
  console.log(`Campus event seed completed: ${result.created} added, ${result.unchanged} already present.`)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
