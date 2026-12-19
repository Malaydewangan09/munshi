// Quarterly check-in reminders for next year, as an iCalendar file the user imports into any calendar app.
const CHECK_DAYS = ['03-15', '06-15', '09-15', '12-15'];
const MAX_LINE_OCTETS = 75;
const encoder = new TextEncoder();
const octets = (text) => encoder.encode(text).length;

const escapeText = (text) => String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// RFC 5545 folds content lines longer than 75 octets; a fold is CRLF plus one space.
function fold(line) {
  const chars = [...line];
  const lines = [];
  let current = '';
  for (const ch of chars) {
    if (octets(current + ch) > (lines.length ? MAX_LINE_OCTETS - 1 : MAX_LINE_OCTETS)) {
      lines.push(current);
      current = '';
    }
    current += ch;
  }
  lines.push(current);
  return lines.join('\r\n ');
}

const compactDate = (date) => date.replaceAll('-', '');
const nextDay = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** One all-day event per goal per quarter of `year`. Returns an empty string when there are no goals. */
export function checkinsIcs(goals, year, now = new Date()) {
  if (!goals.length) return '';
  const stamp = `${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const events = goals.flatMap((goal, g) => CHECK_DAYS.map((day) => {
    const date = `${year}-${day}`;
    return [
      'BEGIN:VEVENT',
      `UID:munshi-${year}-${g}-${day}@munshi`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(date)}`,
      `DTEND;VALUE=DATE:${compactDate(nextDay(date))}`,
      `SUMMARY:${escapeText(`Munshi check: ${goal.title}`)}`,
      `DESCRIPTION:${escapeText(`${goal.why}\nFirst step: ${goal.firstStep}`)}`,
      'END:VEVENT',
    ];
  }));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Munshi//Check-ins//EN', 'CALSCALE:GREGORIAN', ...events.flat(), 'END:VCALENDAR']
    .map(fold).join('\r\n').concat('\r\n');
}
