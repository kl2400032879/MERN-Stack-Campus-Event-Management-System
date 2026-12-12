import assert from 'node:assert/strict'
import test from 'node:test'
import { createParticipantsCsv } from '../src/api/registrationCsv.js'

test('CSV export quotes fields and includes registration status and date', () => {
  const csv = createParticipantsCsv([{
    studentName: 'Student, One',
    studentEmail: 'student@example.edu',
    status: 'registered',
    attendance: 'present',
    registeredAt: '2026-12-10T12:30:00.000Z',
  }])

  assert.equal(csv, [
    '"Student name","Student email","Status","Attendance","Registration date"',
    '"Student, One","student@example.edu","registered","present","2026-12-10T12:30:00.000Z"',
  ].join('\r\n'))
})

test('CSV export escapes quotes, line breaks, and spreadsheet formulas', () => {
  const csv = createParticipantsCsv([{
    studentName: '=HYPERLINK("https://example.test","open")',
    studentEmail: 'student@example.edu',
    status: 'registered',
    attendance: 'unmarked',
    registeredAt: '2026-12-10\n12:30',
  }])

  assert.equal(csv, [
    '"Student name","Student email","Status","Attendance","Registration date"',
    '"\'=HYPERLINK(""https://example.test"",""open"")","student@example.edu","registered","unmarked","2026-12-10\n12:30"',
  ].join('\r\n'))
})
