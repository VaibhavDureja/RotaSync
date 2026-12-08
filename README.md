# RotaSync

**Your shifts, in your calendar.** An offline browser utility that turns a standard CSV rota into an importable iCalendar file and calculates paid hours and estimated gross earnings.

[![Tests](https://github.com/VaibhavDureja/RotaSync/actions/workflows/tests.yml/badge.svg)](https://github.com/VaibhavDureja/RotaSync/actions/workflows/tests.yml)

## Quick start

1. Download and extract the repository using **Code → Download ZIP**.
2. Open index.html in a modern browser. If local file restrictions prevent calendar export, serve the folder using `python3 -m http.server 8000 --bind 127.0.0.1` and open http://127.0.0.1:8000.
3. Paste CSV or import a CSV file. Export Excel sheets as CSV first.
4. Preview your shifts and download the .ics file.
5. Import the file into your intended Apple Calendar, Google Calendar or Outlook calendar; check the imported events.

## CSV format

```csv
date,start,end,workplace,break_minutes,hourly_rate
2027-01-04,14:00,22:00,Main site,30,12.50
2027-01-05,22:00,06:00,"Site B, London",30,12.50
```

Date, start and end are required. Other columns are optional. Use ISO dates, 24-hour times and decimal rates without currency symbols. An end earlier than start indicates an overnight shift. Identical start/end times are rejected. The maximum is 5,000 shifts.

## Scope

- Quoted CSV fields and CRLF line endings.
- Multiple workplaces, overnight shifts and unpaid breaks.
- Paid hours and gross earnings estimates using a single user-selected currency (not currency conversion).
- Calendar export with escaped text and UTF-8 line folding.

Calendar times are floating local wall-clock times. Select the correct destination timezone. Pay estimates do not account for daylight-saving changes, tax, overtime, different currencies or overlapping shifts. Repeated imports may create duplicates. Native Excel and screenshot parsing are not implemented.

## Tests

Run `node --test rota.test.cjs` using Node.js 22. Seven core regression cases are included; see GitHub Actions for actual results. Browser interaction and imports into each calendar product require manual testing.

No accounts, tracking or network service are required. See [privacy](SECURITY.md) and [contributing](CONTRIBUTING.md).

MIT licensed · Maintained by Vaibhav Dureja · v0.1.0 source release.
