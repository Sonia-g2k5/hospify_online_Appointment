# Hospify Appointments

Online appointment booking for patients, built with Node.js, Express and plain HTML, CSS and JavaScript.

## Features

- Book by department, doctor, date and 30-minute time slot
- Booked and past slots are disabled, and the list refreshes every 15 seconds
- Double-booking check on the server
- Booking ID and token number for each appointment
- Confirmation email through SMTP
- Downloadable confirmation (PDF, with a text fallback)

## Requirements

- Node.js 20 or later
- An SMTP account for sending email (for Gmail, an App Password)

## Setup

```bash
git clone <your-repository-url>
cd <your-project-folder>
npm install
```

Create a file named `.env` next to `server.js`:

```env
PORT=3000
TZ=Asia/Kolkata

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=yourhospital@gmail.com
SMTP_PASS=your_app_password
MAIL_FROM="Hospify Health <yourhospital@gmail.com>"
```

Start the server, then open http://localhost:3000:

```bash
npm start
```

Without `SMTP_USER` and `SMTP_PASS`, emails are printed to the console instead of being sent.

## Project structure

```
├── server.js
├── package.json
├── package-lock.json
├── public/
│   ├── index.html
│   ├── app.js
│   └── style.css
└── data/              # created automatically, not committed
```

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/doctors` | List doctors |
| GET | `/api/slots?doctorId=d1&date=YYYY-MM-DD` | Slots for a doctor on a date |
| POST | `/api/appointments` | Book an appointment |

## Booking rules

- Monday to Saturday, 9 AM–1 PM and 2 PM–5 PM
- Up to 30 days in advance

## Limitations

- Appointments are stored in a local JSON file; use a database for production.
- There is no authentication or rate limiting.
- Do not use with real patient data until security and privacy requirements are met.
