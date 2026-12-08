process.env.TZ = process.env.TZ || 'Asia/Kolkata';
require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const app = express();
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public')));

/* ---------------- Storage (JSON file for now) ---------------- */
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'appointments.json');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '[]');

const loadAppointments = () => JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
const saveAppointments = (list) => fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2));

/* ---------------- Doctors ---------------- */
const DOCTORS = [
  { id: 'd1', name: 'Dr. Arun Kumar',     department: 'General Medicine' },
  { id: 'd2', name: 'Dr. Priya Raman',    department: 'General Medicine' },
  { id: 'd3', name: 'Dr. Suresh Babu',    department: 'Cardiology' },
  { id: 'd4', name: 'Dr. Meena Lakshmi',  department: 'Cardiology' },
  { id: 'd5', name: 'Dr. Karthik Raja',   department: 'Orthopaedics' },
  { id: 'd6', name: 'Dr. Anitha Selvam',  department: 'Paediatrics' },
  { id: 'd7', name: 'Dr. Divya Nair',     department: 'Gynaecology' },
  { id: 'd8', name: 'Dr. Vignesh Kumar',  department: 'Dermatology' },
  { id: 'd9', name: 'Dr. Rahul Menon',    department: 'ENT' },
];

/* ---------------- Date / time helpers ---------------- */
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function parseISODate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

function label12(time24) {
  const [h, m] = time24.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad(h12)}:${pad(m)} ${suffix}`;
}

// 30-minute slots: 09:00-13:00 and 14:00-17:00
function buildAllSlots() {
  const slots = [];
  const addRange = (startH, endH) => {
    for (let mins = startH * 60; mins < endH * 60; mins += 30) {
      slots.push(`${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`);
    }
  };
  addRange(9, 13);
  addRange(14, 17);
  return slots;
}
const ALL_SLOTS = buildAllSlots();

function checkBookableDate(dateStr) {
  const date = parseISODate(dateStr);
  if (!date) return { ok: false, message: 'Please choose a valid date.' };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const max = new Date(today);
  max.setDate(max.getDate() + 30);
  if (date < today) return { ok: false, message: 'You cannot book a past date.' };
  if (date > max) return { ok: false, message: 'Bookings open only for the next 30 days.' };
  if (date.getDay() === 0) return { ok: false, closed: true, message: 'The outpatient department is closed on Sundays. Please choose another date.' };
  return { ok: true, date };
}

function isPastSlot(dateStr, time24) {
  if (dateStr !== toISO(new Date())) return false;
  const now = new Date();
  const [h, m] = time24.split(':').map(Number);
  return h * 60 + m <= now.getHours() * 60 + now.getMinutes();
}

function slotsFor(doctorId, dateStr) {
  const booked = new Set(
    loadAppointments()
      .filter((a) => a.doctorId === doctorId && a.date === dateStr && a.status === 'confirmed')
      .map((a) => a.time)
  );
  return ALL_SLOTS.map((time) => ({
    time,
    label: label12(time),
    available: !booked.has(time) && !isPastSlot(dateStr, time),
    reason: booked.has(time) ? 'booked' : isPastSlot(dateStr, time) ? 'past' : null,
  }));
}

/* ---------------- Validation ---------------- */
const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'];
const VISIT_TYPES = ['First visit', 'Follow-up'];
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function validate(body) {
  const errors = {};
  const d = {
    name: str(body.name, 60),
    age: Number(body.age),
    gender: str(body.gender, 10),
    mobile: str(body.mobile, 10),
    email: str(body.email, 100).toLowerCase(),
    bloodGroup: str(body.bloodGroup, 10),
    visitType: str(body.visitType, 20),
    disease: str(body.disease, 100),
    symptoms: str(body.symptoms, 500),
    allergies: str(body.allergies, 200),
    conditions: str(body.conditions, 200),
    emergencyName: str(body.emergencyName, 60),
    emergencyPhone: str(body.emergencyPhone, 10),
    doctorId: str(body.doctorId, 10),
    date: str(body.date, 10),
    time: str(body.time, 5),
  };

  if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(d.name)) errors.name = 'Enter a valid full name.';
  if (!Number.isInteger(d.age) || d.age < 0 || d.age > 120) errors.age = 'Enter a valid age (0-120).';
  if (!GENDERS.includes(d.gender)) errors.gender = 'Select a gender.';
  if (!/^[6-9]\d{9}$/.test(d.mobile)) errors.mobile = 'Enter a valid 10-digit mobile number.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) errors.email = 'Enter a valid email address.';
  if (!BLOOD_GROUPS.includes(d.bloodGroup)) errors.bloodGroup = 'Select a blood group.';
  if (!VISIT_TYPES.includes(d.visitType)) errors.visitType = 'Select the visit type.';
  if (d.disease.length < 3) errors.disease = 'Tell us the disease or reason for the visit.';
  if (d.emergencyPhone && !/^[6-9]\d{9}$/.test(d.emergencyPhone)) errors.emergencyPhone = 'Enter a valid 10-digit number.';
  if (!DOCTORS.some((x) => x.id === d.doctorId)) errors.doctorId = 'Select a doctor.';
  if (!ALL_SLOTS.includes(d.time)) errors.time = 'Select a time slot.';

  const dateCheck = checkBookableDate(d.date);
  if (!dateCheck.ok) errors.date = dateCheck.message;
  else if (ALL_SLOTS.includes(d.time) && isPastSlot(d.date, d.time)) errors.time = 'That time has already passed.';

  return { errors, data: d };
}

/* ---------------- Email ---------------- */
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let transporter = null;
if (process.env.SMTP_USER && process.env.SMTP_PASS) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
} else {
  console.warn('[mail] SMTP not configured - emails will be printed to the console only.');
}

function prettyDate(dateStr) {
  return parseISODate(dateStr).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}

function buildEmail(a, doctor) {
  const rows = [
    ['Booking ID', a.id],
    ['Token number', `#${a.token}`],
    ['Patient name', a.name],
    ['Age / Gender', `${a.age} / ${a.gender}`],
    ['Blood group', a.bloodGroup],
    ['Mobile', a.mobile],
    ['Department', doctor.department],
    ['Doctor', doctor.name],
    ['Date', prettyDate(a.date)],
    ['Time', label12(a.time)],
    ['Visit type', a.visitType],
    ['Reason / Disease', a.disease],
    ...(a.symptoms ? [['Symptoms', a.symptoms]] : []),
    ...(a.allergies ? [['Allergies', a.allergies]] : []),
    ...(a.conditions ? [['Existing conditions', a.conditions]] : []),
  ];

  const text =
    `Hello ${a.name},\n\nYour appointment at Hospify Health Intelligence is CONFIRMED.\n\n` +
    rows.map(([k, v]) => `${k}: ${v}`).join('\n') +
    `\n\nPlease arrive 15 minutes early and carry a photo ID.\n\nThank you,\nHospify Health Intelligence`;

  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#eef6f7;padding:24px;">
    <div style="max-width:560px;margin:auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dde8ea;">
      <div style="background:#339485;color:#ffffff;padding:22px 26px;">
        <div style="font-size:20px;font-weight:bold;">Hospify</div>
        <div style="font-size:11px;letter-spacing:2px;opacity:.9;">HEALTH INTELLIGENCE</div>
      </div>
      <div style="padding:26px;color:#1b2f45;">
        <h2 style="margin:0 0 6px;font-size:20px;">Appointment confirmed &#10003;</h2>
        <p style="margin:0 0 18px;color:#5f6f7c;">Hello ${esc(a.name)}, your appointment has been booked successfully.</p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          ${rows.map(([k, v]) => `
            <tr>
              <td style="padding:8px 0;border-bottom:1px solid #edf2f3;color:#5f6f7c;width:40%;">${esc(k)}</td>
              <td style="padding:8px 0;border-bottom:1px solid #edf2f3;font-weight:bold;">${esc(v)}</td>
            </tr>`).join('')}
        </table>
        <p style="margin:20px 0 0;font-size:13px;color:#5f6f7c;">
          Please arrive 15 minutes early and carry a photo ID. Keep your Booking ID handy at the reception.
        </p>
      </div>
    </div>
  </div>`;

  return { subject: `Appointment confirmed - ${doctor.name} on ${prettyDate(a.date)}, ${label12(a.time)}`, text, html };
}

async function sendConfirmationEmail(a, doctor) {
  const mail = buildEmail(a, doctor);
  if (!transporter) {
    console.log('\n--- EMAIL (dev mode, not actually sent) ---');
    console.log(`To: ${a.email}\nSubject: ${mail.subject}\n\n${mail.text}\n-------------------------------------------\n`);
    return { sent: false, reason: 'not-configured' };
  }
  try {
    await transporter.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: a.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
    return { sent: true };
  } catch (err) {
    console.error('[mail] failed:', err.message);
    return { sent: false, reason: 'send-failed' };
  }
}

/* ---------------- API ---------------- */
app.get('/api/doctors', (req, res) => res.json({ doctors: DOCTORS }));

app.get('/api/slots', (req, res) => {
  const { doctorId, date } = req.query;
  if (!DOCTORS.some((d) => d.id === doctorId)) return res.status(400).json({ message: 'Unknown doctor.' });
  const check = checkBookableDate(date);
  if (!check.ok) return res.json({ closed: !!check.closed, message: check.message, slots: [] });
  res.json({ closed: false, slots: slotsFor(doctorId, date) });
});

app.post('/api/appointments', async (req, res) => {
  const { errors, data } = validate(req.body || {});
  if (Object.keys(errors).length) return res.status(400).json({ ok: false, errors });

  const doctor = DOCTORS.find((d) => d.id === data.doctorId);
  const list = loadAppointments();

  // Node is single-threaded, so this check + save cannot interleave with another request.
  const taken = list.some(
    (a) => a.doctorId === data.doctorId && a.date === data.date && a.time === data.time && a.status === 'confirmed'
  );
  if (taken) {
    return res.status(409).json({
      ok: false,
      message: 'Sorry, this time slot was just booked by another patient. Please choose another slot.',
    });
  }

  const sameDay = list.filter((a) => a.doctorId === data.doctorId && a.date === data.date && a.status === 'confirmed');
  const appointment = {
    id: `HSP-${Date.now().toString(36).toUpperCase().slice(-5)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    token: sameDay.length + 1,
    ...data,
    status: 'confirmed',
    createdAt: new Date().toISOString(),
  };
  list.push(appointment);
  saveAppointments(list);

  const email = await sendConfirmationEmail(appointment, doctor);

  res.status(201).json({
    ok: true,
    appointment: {
      id: appointment.id,
      token: appointment.token,
      name: appointment.name,
      email: appointment.email,
      mobile: appointment.mobile,
      department: doctor.department,
      doctor: doctor.name,
      date: appointment.date,
      dateLabel: prettyDate(appointment.date),
      time: appointment.time,
      timeLabel: label12(appointment.time),
      disease: appointment.disease,
    },
    email,
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Hospify appointments running at http://localhost:${PORT}`));