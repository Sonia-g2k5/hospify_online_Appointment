(() => {
  const $ = (sel, root = document) => root.querySelector(sel);

  const form = $('#appointment-form');
  const deptSel = $('#department');
  const doctorSel = $('#doctorId');
  const dateInput = $('#date');
  const slotsBox = $('#slots');
  const submitBtn = $('#submit-btn');
  const formAlert = $('#form-alert');

  const state = {
    doctors: [],
    selectedTime: null,
    selectedLabel: null,
    pollTimer: null,
    loadId: 0,        // used to ignore stale slot responses
    booking: false,   // true while a booking request is running / pop-up is open
    lastBooking: null // confirmed appointment, used by the Download button
  };

  /* ---------- helpers ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const prettyDate = (iso) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  function setError(fieldEl, message) {
    if (!fieldEl) return;
    const err = fieldEl.querySelector('.error');
    fieldEl.classList.toggle('invalid', !!message);
    if (err) err.textContent = message || '';
  }
  const fieldOf = (id) => $(`#${id}`)?.closest('.field');

  function showAlert(msg) {
    formAlert.textContent = msg;
    formAlert.hidden = !msg;
  }

  function stopPolling() {
    clearInterval(state.pollTimer);
    state.loadId++; // invalidates any request that is still in flight
  }

  /* ---------- nav: Home / logo do not navigate ---------- */
  document.querySelectorAll('[data-nonav]').forEach((el) =>
    el.addEventListener('click', (e) => e.preventDefault())
  );

  /* ---------- init ---------- */
  async function init() {
    const today = new Date();
    const max = new Date();
    max.setDate(max.getDate() + 30);
    dateInput.min = toISO(today);
    dateInput.max = toISO(max);

    try {
      const res = await fetch('/api/doctors');
      state.doctors = (await res.json()).doctors;
    } catch {
      showAlert('Could not load doctors. Please make sure the server is running and refresh the page.');
      return;
    }
    const departments = [...new Set(state.doctors.map((d) => d.department))];
    departments.forEach((dep) => deptSel.add(new Option(dep, dep)));
  }

  /* ---------- department -> doctor ---------- */
  deptSel.addEventListener('change', () => {
    doctorSel.innerHTML = '<option value="">Select doctor</option>';
    const list = state.doctors.filter((d) => d.department === deptSel.value);
    list.forEach((d) => doctorSel.add(new Option(d.name, d.id)));
    doctorSel.disabled = list.length === 0;
    clearSelectedSlot();
    updateSummary();
    loadSlots();
  });
  doctorSel.addEventListener('change', () => { setError(fieldOf('doctorId'), ''); clearSelectedSlot(); updateSummary(); loadSlots(); });
  dateInput.addEventListener('change', () => { setError(fieldOf('date'), ''); clearSelectedSlot(); updateSummary(); loadSlots(); });

  /* ---------- slots ---------- */
  function clearSelectedSlot() {
    state.selectedTime = null;
    state.selectedLabel = null;
  }

  async function loadSlots({ silent = false } = {}) {
    if (state.booking) return;               // never refresh while booking
    clearInterval(state.pollTimer);
    const myId = ++state.loadId;
    const doctorId = doctorSel.value;
    const date = dateInput.value;

    if (!doctorId || !date) {
      slotsBox.innerHTML = '<p class="slots-placeholder">Select a department, doctor and date to see available slots.</p>';
      return;
    }
    if (!silent) slotsBox.innerHTML = '<p class="slots-message">Loading available slots…</p>';

    try {
      const res = await fetch(`/api/slots?doctorId=${encodeURIComponent(doctorId)}&date=${encodeURIComponent(date)}`);
      const data = await res.json();

      // A newer request started, or a booking began: ignore this old response.
      if (myId !== state.loadId || state.booking) return;

      if (!data.slots || data.slots.length === 0) {
        slotsBox.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'slots-message';
        p.textContent = data.message || 'No slots available for this date.';
        slotsBox.appendChild(p);
        return;
      }
      renderSlots(data.slots);

      // Keep slots fresh: if another patient books, it disappears for everyone.
      state.pollTimer = setInterval(() => loadSlots({ silent: true }), 15000);
    } catch {
      if (myId !== state.loadId) return;
      slotsBox.innerHTML = '<p class="slots-message">Could not load slots. Please try again.</p>';
    }
  }

  function renderSlots(slots) {
    slotsBox.innerHTML = '';

    // If my selected slot got taken meanwhile, drop the selection and tell the user.
    const stillFree = slots.find((s) => s.time === state.selectedTime && s.available);
    if (state.selectedTime && !stillFree) {
      clearSelectedSlot();
      updateSummary();
      showAlert('The slot you selected was just taken. Please pick another available slot.');
    }

    const anyFree = slots.some((s) => s.available);
    slots.forEach((s) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot' + (s.time === state.selectedTime ? ' selected' : '');
      btn.textContent = s.label;
      btn.disabled = !s.available;
      btn.title = s.available ? 'Available' : s.reason === 'booked' ? 'Already booked' : 'Time passed';
      btn.addEventListener('click', () => {
        state.selectedTime = s.time;
        state.selectedLabel = s.label;
        $('#time-error').textContent = '';
        showAlert('');
        slotsBox.querySelectorAll('.slot').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        updateSummary();
      });
      slotsBox.appendChild(btn);
    });

    if (!anyFree) {
      const p = document.createElement('p');
      p.className = 'slots-message';
      p.textContent = 'All slots are booked for this date. Please try another date or doctor.';
      slotsBox.appendChild(p);
    }
  }

  /* ---------- summary panel ---------- */
  function updateSummary() {
    const doctor = state.doctors.find((d) => d.id === doctorSel.value);
    $('#sum-dept').textContent = deptSel.value || '—';
    $('#sum-doctor').textContent = doctor ? doctor.name : '—';
    $('#sum-date').textContent = dateInput.value ? prettyDate(dateInput.value) : '—';
    $('#sum-time').textContent = state.selectedLabel || '—';
  }

  /* ---------- input niceties ---------- */
  ['mobile', 'emergencyPhone'].forEach((id) => {
    $(`#${id}`).addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); });
  });
  form.addEventListener('input', (e) => {
    const f = e.target.closest('.field');
    if (f && f.classList.contains('invalid')) setError(f, '');
  });

  /* ---------- validation ---------- */
  function validate() {
    let firstBad = null;
    const fail = (fieldEl, msg) => { setError(fieldEl, msg); if (!firstBad) firstBad = fieldEl; };

    const v = (id) => $(`#${id}`).value.trim();

    if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(v('name'))) fail(fieldOf('name'), 'Enter a valid full name.');
    const age = Number(v('age'));
    if (v('age') === '' || !Number.isInteger(age) || age < 0 || age > 120) fail(fieldOf('age'), 'Enter a valid age (0-120).');
    if (!form.gender.value) fail($('#gender-group').closest('.field'), 'Select a gender.');
    if (!v('bloodGroup')) fail(fieldOf('bloodGroup'), 'Select a blood group.');
    if (!/^[6-9]\d{9}$/.test(v('mobile'))) fail(fieldOf('mobile'), 'Enter a valid 10-digit mobile number.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email'))) fail(fieldOf('email'), 'Enter a valid email address.');
    if (v('disease').length < 3) fail(fieldOf('disease'), 'Tell us the disease or reason for the visit.');
    if (v('emergencyPhone') && !/^[6-9]\d{9}$/.test(v('emergencyPhone'))) fail(fieldOf('emergencyPhone'), 'Enter a valid 10-digit number.');
    if (!doctorSel.value) fail(fieldOf('doctorId'), 'Select a department and doctor.');
    if (!dateInput.value) fail(fieldOf('date'), 'Select a date.');
    if (!state.selectedTime) {
      $('#time-error').textContent = 'Please select a time slot.';
      if (!firstBad) firstBad = slotsBox;
    }
    if (!$('#consent').checked) {
      $('#consent-error').textContent = 'Please confirm to continue.';
      if (!firstBad) firstBad = $('#consent');
    } else {
      $('#consent-error').textContent = '';
    }

    if (firstBad) firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return !firstBad;
  }

  /* ---------- submit ---------- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.booking) return;
    showAlert('');
    if (!validate()) return;

    const payload = {
      name: $('#name').value,
      age: $('#age').value,
      gender: form.gender.value,
      mobile: $('#mobile').value,
      email: $('#email').value,
      bloodGroup: $('#bloodGroup').value,
      visitType: form.visitType.value,
      disease: $('#disease').value,
      symptoms: $('#symptoms').value,
      allergies: $('#allergies').value,
      conditions: $('#conditions').value,
      emergencyName: $('#emergencyName').value,
      emergencyPhone: $('#emergencyPhone').value,
      doctorId: doctorSel.value,
      date: dateInput.value,
      time: state.selectedTime,
    };

    state.booking = true;
    stopPolling();                     // stop refresh + discard in-flight refreshes
    submitBtn.disabled = true;
    submitBtn.textContent = 'Booking…';

    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.status === 409) {
        state.booking = false;
        showAlert(data.message);
        clearSelectedSlot();
        updateSummary();
        await loadSlots();
        return;
      }
      if (!res.ok) {
        state.booking = false;
        if (data.errors) {
          Object.entries(data.errors).forEach(([key, msg]) => {
            if (key === 'time') $('#time-error').textContent = msg;
            else setError(fieldOf(key), msg);
          });
          showAlert('Please correct the highlighted fields.');
        } else {
          showAlert(data.message || 'Something went wrong. Please try again.');
        }
        loadSlots({ silent: true });   // resume live slot updates
        return;
      }
      showConfirmation(data);
    } catch {
      state.booking = false;
      showAlert('Network error. Please check your connection and try again.');
      loadSlots({ silent: true });
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Book Appointment';
    }
  });

  /* ---------- confirmation pop-up ---------- */
  function showConfirmation({ appointment: a, email }) {
    stopPolling();
    showAlert('');                     // no old message behind the pop-up
    state.lastBooking = a;

    $('#confirm-message').textContent =
      `Thank you, ${a.name}. Your appointment with ${a.doctor} has been booked successfully.`;

    // Only mention the email when it was really sent
    const note = $('#confirm-email');
    if (email.sent) {
      note.textContent = `✉ A confirmation email with your appointment details has been sent to ${a.email}.`;
      note.hidden = false;
    } else {
      note.textContent = '';
      note.hidden = true;
    }

    $('#c-id').textContent = a.id;
    $('#c-token').textContent = `#${a.token}`;
    $('#c-name').textContent = a.name;
    $('#c-dept').textContent = a.department;
    $('#c-doctor').textContent = a.doctor;
    $('#c-date').textContent = a.dateLabel;
    $('#c-time').textContent = a.timeLabel;
    $('#c-disease').textContent = a.disease;

    $('#confirmation').hidden = false;          // the form stays visible (blurred) behind it
    document.body.classList.add('modal-open');
    $('#new-btn').focus();
  }

  function closeConfirmation() {
    $('#confirmation').hidden = true;
    document.body.classList.remove('modal-open');
    state.booking = false;

    // clear the form for the next patient
    form.reset();
    showAlert('');
    doctorSel.innerHTML = '<option value="">Select doctor</option>';
    doctorSel.disabled = true;
    clearSelectedSlot();
    updateSummary();
    loadSlots();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- download confirmation (PDF with logo, .txt fallback) ---------- */
  function downloadConfirmation() {
    const a = state.lastBooking;
    if (!a) return;

    const rows = [
      ['Booking ID', a.id],
      ['Token number', `#${a.token}`],
      ['Patient', a.name],
      ['Mobile', a.mobile],
      ['Email', a.email],
      ['Department', a.department],
      ['Doctor', a.doctor],
      ['Date', a.dateLabel],
      ['Time', a.timeLabel],
      ['Reason', a.disease],
    ];
    const fileBase = `Hospify-Appointment-${a.id}`;
    const JsPDF = window.jspdf && window.jspdf.jsPDF;

    if (JsPDF) {
      const doc = new JsPDF({ unit: 'mm', format: 'a4' });

      // header bar
      doc.setFillColor(51, 148, 133);
      doc.rect(0, 0, 210, 34, 'F');

      // logo: white circle with the teal pulse line (same icon as the website)
      const cx = 25, cy = 17, r = 9;
      doc.setFillColor(255, 255, 255);
      doc.circle(cx, cy, r, 'F');
      doc.setDrawColor(51, 148, 133);
      doc.setLineWidth(0.9);
      doc.setLineCap('round');
      doc.setLineJoin('round');
      // pulse points, scaled from the 24x24 website icon (M3 12 h4 l2.5-6 4 12 2.5-6 H21)
      const pulse = [[3, 12], [7, 12], [9.5, 6], [13.5, 18], [16, 12], [21, 12]]
        .map(([px, py]) => [cx + (px - 12) * 0.5, cy + (py - 12) * 0.5]);
      for (let i = 0; i < pulse.length - 1; i++) {
        doc.line(pulse[i][0], pulse[i][1], pulse[i + 1][0], pulse[i + 1][1]);
      }

      // brand name + tagline next to the logo
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(22);
      doc.text('Hospify', 39, 17);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text('HEALTH INTELLIGENCE', 39, 24);

      // title
      doc.setTextColor(27, 47, 69);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.text('Appointment Confirmed', 15, 52);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(95, 111, 124);
      doc.text(`Thank you, ${a.name}. Your appointment has been booked successfully.`, 15, 60);

      // details
      doc.setLineWidth(0.2);
      let y = 78;
      rows.forEach(([label, value]) => {
        const lines = doc.splitTextToSize(String(value), 115);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(95, 111, 124);
        doc.text(label, 15, y);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(27, 47, 69);
        doc.text(lines, 75, y);
        y += lines.length * 6 + 4;
        doc.setDrawColor(221, 232, 234);
        doc.line(15, y - 4, 195, y - 4);
        y += 4;
      });

      // footer note
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(95, 111, 124);
      doc.text('Please arrive 15 minutes early and carry a photo ID.', 15, y + 6);
      doc.text('Keep your Booking ID handy at the reception.', 15, y + 12);

      doc.save(`${fileBase}.pdf`);
      return;
    }

    // Fallback: plain text file if the PDF library could not load
    const text =
      'HOSPIFY HEALTH INTELLIGENCE\nAppointment Confirmed\n\n' +
      rows.map(([k, v]) => `${k}: ${v}`).join('\n') +
      '\n\nPlease arrive 15 minutes early and carry a photo ID.\n';
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileBase}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  $('#new-btn').addEventListener('click', closeConfirmation);
  $('#close-btn').addEventListener('click', closeConfirmation);
  $('#confirmation').addEventListener('click', (e) => { if (e.target.id === 'confirmation') closeConfirmation(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#confirmation').hidden) closeConfirmation(); });
  $('#download-btn').addEventListener('click', downloadConfirmation);

  init();
})();