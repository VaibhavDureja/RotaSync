# Rota Studio

Build staff rotas for hostels, hotels, shops, and restaurants. Tell Rota Studio who
works at each location, how many hours they work, and which shifts need cover. It
generates a monthly draft you can review, adjust, and export.

## Try the browser demo

Download the [demo ZIP](https://github.com/VaibhavDureja/RotaSync/archive/refs/heads/rota-studio-demo.zip),
unzip it, and open `Rota-Studio.html` in Chrome.

Start with Harbour House, a fictional hostel, or choose **Setup assistant** to
enter your own example. The demo stores work in the current browser. Export a
CSV if you want to keep or share the resulting rota.

## Run the full app

Install [Node.js 24 or later](https://nodejs.org/), then run these commands in
a terminal. The app has no package dependencies.

```sh
git clone --branch rota-studio --single-branch https://github.com/VaibhavDureja/RotaSync.git rota-studio
cd rota-studio
npm start
```

Open [http://localhost:3000](http://localhost:3000) on the same computer.
Select **Create business account** to start with a private workspace. A single
account can manage several workplaces, each with its own team and shift rules.
Keep the terminal running while you use the app.

## Plan a rota

1. Use **Setup assistant** or **Add workplace**. The assistant is a guided
   conversation that asks for roles, staff counts, weekly hours, and shift rules.
2. Add actual staff names and availability under **Team**. Enter leave dates
   as specific unavailable days.
3. Under **Workplace setup**, choose the shifts to cover, eligible roles, the
   number of people required, and minimum rest between shifts.
4. Pick a month and select **Generate rota**. Review uncovered shifts, hours,
   and consecutive days off. Select a shift to reassign it or use **Assign cover**
   in the weekly review to fill a gap.
5. Choose **Export CSV** to share the selected month's schedule.

The scheduler respects availability, roles, minimum rest, and weekly hour
limits. It prioritises coverage, aims to balance hours against individual
targets, and tries to give staff two consecutive days off. A draft can still have
gaps. Weekly totals run Monday to Sunday, with overnight shift hours counted on
the start date. Keep the draft under manager review before sharing it.

## Data and configuration

The full app uses SQLite in `data/rota.sqlite3`. Back up the database with a
SQLite-aware backup tool, or stop the server before copying the database and
any accompanying journal files. Clearing browser data removes demo work.

| Setting | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Listen on this computer. |
| `PORT` | `3000` | Choose the HTTP port. |
| `ROTA_DB_PATH` | `data/rota.sqlite3` | Specify a persistent database path. |
| `ROTA_SIGNUP` | Open | Set to `closed` after creating the accounts you need. |
| `ROTA_SECURE_COOKIE` | Automatic | Set to `1` when serving over HTTPS. |

For a shared installation, run the app behind an HTTPS reverse proxy and keep
the application port private. This release supports one planner login per
business. Staff logins, password recovery, billing, relief staff across
locations, and volunteer task scheduling are outside the current release.

## Development

```sh
npm test
npm run build:demo
```

The demo build writes static files to `dist/`. Serve that folder using any
static web server. The server app should be started with `npm start`.

The source is licensed under [MIT](LICENSE). DM Sans comes with its own
[font license](public/font-license.txt).
