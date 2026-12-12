function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[\t\r\n ]*[=+\-@]/.test(text)) {
    text = `'${text}`
  }
  return `"${text.replaceAll('"', '""')}"`
}

export function createParticipantsCsv(participants) {
  const rows = [
    ['Student name', 'Student email', 'Status', 'Attendance', 'Registration date'],
    ...participants.map((participant) => [
      participant.studentName,
      participant.studentEmail,
      participant.status,
      participant.attendance || 'unmarked',
      participant.registeredAt,
    ]),
  ]

  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
}
