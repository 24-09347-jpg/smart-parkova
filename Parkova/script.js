import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, onValue, push, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

/* Firebase project settings from your original code. */
const firebaseConfig = {
  apiKey: "AIzaSyAk4_SagoGgbGkhitVssSwLNu9cNRLlJ-M",
  authDomain: "smartpark-iot-47150.firebaseapp.com",
  databaseURL: "https://smartpark-iot-47150-default-rtdb.asia-southeast1.firebasedatabase.app/",
  projectId: "smartpark-iot-47150",
  storageBucket: "smartpark-iot-47150.firebasestorage.app",
  messagingSenderId: "331689603671",
  appId: "1:331689603671:web:9b005295b743fa4abfe912",
  measurementId: "G-S6JW9XDZSK"
};

const EXPECTED_SLOTS = {
  M1: { type: "Motorcycle", label: "Motorcycle 1" },
  C1: { type: "Car", label: "Car 1" },
  C2: { type: "Car", label: "Car 2" },
  E1: { type: "EV", label: "EV 1" },
  P1: { type: "PWD", label: "PWD 1" }
};
const $ = id => document.getElementById(id);
const pageInfo = {
  dashboard: ["Dashboard Overview", "Live parking status from your ESP32 sensors."],
  slots: ["Parking Slots", "Actual status of the five parking sensors."],
  reservations: ["Reservations", "Manage and view parking reservations."],
  reports: ["Live Parking Report", "Calculated from actual Firebase records only."],
  connection: ["Firebase Connection", "Connection information for your ESP32 system."]
};
let database, reservations = {}, parkingSlots = {}, previousSlots = null, activity = [], lastDataReceived = null;

function setConnection(status, message, connected = false) {
  $("connectionStatus").textContent = status; $("connectionMessage").textContent = message;
  $("firebaseStatus").textContent = status; $("firebaseDetails").textContent = message;
  $("connectionDot").style.background = connected ? "#20df84" : "#f7b955";
  $("liveDot").style.background = connected ? "#20df84" : "#f7b955";
}
function showToast(message) { const t = $("toast"); t.textContent = message; t.classList.add("show"); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => t.classList.remove("show"), 2500) }
function escapeHTML(v) { return String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])) }

/* Reads status/occupied/distance fields sent by the ESP32. */
function normalizeSlots(data) {
  const result = {}; if (!data || typeof data !== "object") return result;
  const source = data.slots && typeof data.slots === "object" ? data.slots : data;
  for (const [id, v] of Object.entries(source)) {
    const expected = EXPECTED_SLOTS[id]; if (!expected || !v || typeof v !== "object") continue;
    const s = String(v.status ?? "").trim().toLowerCase(); let status = "unknown";
    if (["occupied", "full", "true"].includes(s)) status = "occupied";
    else if (["available", "vacant", "empty", "false"].includes(s)) status = "available";
    else if (typeof v.occupied === "boolean") status = v.occupied ? "occupied" : "available";
    else if (String(v.occupied).toLowerCase() === "true") status = "occupied";
    else if (String(v.occupied).toLowerCase() === "false") status = "available";
    const raw = v.distanceCm ?? v.distance; const n = Number(raw);
    const distanceCm = raw !== null && raw !== undefined && raw !== "" && Number.isFinite(n) ? n : null;
    let updatedAt = Number(v.updatedAt);
    if (Number.isFinite(updatedAt) && updatedAt > 0) { if (updatedAt < 1e12) updatedAt *= 1000 } else updatedAt = null;
    result[id] = { id, type: expected.type, label: expected.label, status, occupied: status === "occupied", distanceCm, updatedAt };
  }
  return result;
}
function getCounts(type = null) {
  const a = Object.values(parkingSlots).filter(s => (!type || s.type === type) && s.status !== "unknown");
  return { total: a.length, available: a.filter(s => s.status === "available").length, occupied: a.filter(s => s.status === "occupied").length };
}
function renderMetrics() {
  const cars = getCounts("Car"), motor = getCounts("Motorcycle"), ev = getCounts("EV"), pwd = getCounts("PWD"), all = getCounts();
  $("carsAvailable").textContent = cars.total ? `${cars.available} / ${cars.total}` : "—";
  $("carsOccupied").textContent = cars.total ? `${cars.occupied} / ${cars.total}` : "—";
  $("motorcyclesAvailable").textContent = motor.total ? `${motor.available} / ${motor.total}` : "—";
  $("evAvailable").textContent = ev.total ? `${ev.available} / ${ev.total}` : "—";
  $("pwdAvailable").textContent = pwd.total ? `${pwd.available} / ${pwd.total}` : "—";
  $("carsAvailableDetail").textContent = cars.total ? `${cars.total} car sensor(s) reporting` : "No car sensor data";
  $("carsOccupiedDetail").textContent = cars.total ? `${cars.occupied} occupied` : "No car sensor data";
  $("motorcyclesDetail").textContent = motor.total ? `${motor.occupied} occupied` : "No motorcycle sensor data";
  $("evDetail").textContent = ev.total ? `${ev.occupied} occupied` : "No EV sensor data";
  $("pwdDetail").textContent = pwd.total ? `${pwd.occupied} occupied` : "No PWD sensor data";
  $("totalSlots").textContent = all.total || "—"; $("totalAvailable").textContent = all.total ? all.available : "—";
  $("totalOccupied").textContent = all.total ? all.occupied : "—";
  $("occupancyRate").textContent = all.total ? `${Math.round(all.occupied / all.total * 100)}%` : "—";
  const missing = 5 - Object.keys(parkingSlots).length;
  $("reportNote").textContent = `${all.total} valid sensor record(s). ${Math.max(0, missing)} slot(s) not yet reporting.`;
  $("downloadReport").disabled = Object.keys(parkingSlots).length === 0;
}
function getSlotStatus(id) { return parkingSlots[id] || { id, type: EXPECTED_SLOTS[id].type, label: EXPECTED_SLOTS[id].label, status: "unknown", distanceCm: null, updatedAt: null } }
function statusText(s) { return s === "occupied" ? "Occupied" : s === "available" ? "Available" : "No sensor data" }
function statusClass(s) { return ["occupied", "available"].includes(s) ? s : "unknown" }
function slotIcon(type, status) { if (type === "Motorcycle") return "🏍️"; if (type === "EV") return "🔌"; if (type === "PWD") return "♿"; return status === "occupied" ? "🚘" : "🚗" }
function slotHTML(slot, compact = false) {
  const icon = slotIcon(slot.type, slot.status), cls = statusClass(slot.status), name = escapeHTML(slot.id), txt = statusText(slot.status);
  if (compact) return `<div class="motorcycle-slot ${cls}"><span class="slot-icon">${icon}</span><strong>${name}</strong><span>${txt}</span></div>`;
  const special = slot.type === "EV" ? "ev-map-slot" : slot.type === "PWD" ? "pwd-map-slot" : "";
  return `<div class="parking-slot ${cls} ${special}"><span class="slot-light"></span><span class="slot-icon">${icon}</span><span class="slot-name">${name}</span><span class="slot-status">${txt}</span></div>`;
}
function renderParkingMap() {
  $("evSlots").innerHTML = slotHTML(getSlotStatus("E1"));
  $("pwdSlots").innerHTML = slotHTML(getSlotStatus("P1"));
  $("motorcycleSlots").innerHTML = slotHTML(getSlotStatus("M1"), true);
  $("carLeft").innerHTML = slotHTML(getSlotStatus("C1"));
  $("carRight").innerHTML = slotHTML(getSlotStatus("C2"));
}
function renderAllSlots() {
  $("allSlots").innerHTML = Object.keys(EXPECTED_SLOTS).map(id => {
    const s = getSlotStatus(id), dist = s.distanceCm !== null ? `${s.distanceCm.toFixed(1)} cm` : "No distance reading";
    return `<div class="all-slot-card"><div><strong>${escapeHTML(s.type)} · ${id}</strong><small>${dist}</small></div><span class="status ${statusClass(s.status)}">● ${statusText(s.status)}</span></div>`;
  }).join("");
}
function addActivity(s) { activity.unshift({ id: s.id, type: s.type, status: s.status, time: new Date().toLocaleTimeString() }); activity = activity.slice(0, 20) }
function renderActivity() {
  $("activityBody").innerHTML = activity.length ? activity.map(a => `<tr><td>${escapeHTML(a.time)}</td><td><strong>${escapeHTML(a.id)}</strong></td><td><span class="status ${statusClass(a.status)}">● ${statusText(a.status)}</span></td><td>${escapeHTML(a.type)}</td></tr>`).join("") : '<tr><td colspan="4" class="empty-cell">No sensor activity received.</td></tr>';
}
function render() {
  renderMetrics(); renderParkingMap(); renderAllSlots(); renderActivity();
  $("lastUpdate").textContent = lastDataReceived ? `Last Firebase update: ${lastDataReceived.toLocaleTimeString()}` : "No data received";
}
function handleFirebaseData(snapshot) {
  const raw = snapshot.val(); console.log("FIREBASE parking/slots:", raw);
  const fresh = normalizeSlots(raw);
  if (previousSlots !== null) for (const [id, s] of Object.entries(fresh)) { const old = previousSlots[id]; if (old && old.status !== s.status) addActivity(s) }
  previousSlots = fresh; parkingSlots = fresh; lastDataReceived = new Date();
  const count = Object.keys(fresh).length;
  setConnection(count ? "Connected — receiving data" : "Connected — waiting for sensor data",
    count ? `${count} of 5 parking slots received from Firebase.` : "Firebase is reachable, but no valid M1, C1, C2, E1, or P1 records were found.", count > 0);
  render();
}
function connectFirebase() {
  try {
    const app = initializeApp(firebaseConfig); const auth = getAuth(app); database = getDatabase(app);
    setConnection("Connecting to Firebase...", "Signing in to Firebase.");
    signInAnonymously(auth).then(() => {
      console.log("Firebase anonymous sign-in successful.");
      onValue(ref(database, "parking/slots"), handleFirebaseData, e => { console.error("PARKING DATABASE ERROR:", e); setConnection("Firebase database error", e.message) });
      onValue(ref(database, "parking/reservations"), snap => { reservations = snap.val() || {}; renderReservations(); refreshReservationSlots() }, e => { console.error("RESERVATION READ ERROR:", e); $("reservationMessage").textContent = e.message });
    }).catch(e => { console.error("FIREBASE AUTH ERROR:", e); setConnection("Firebase authentication failed", e.message) });
  } catch (e) { console.error("FIREBASE INIT ERROR:", e); setConnection("Firebase initialization failed", e.message) }
}

/* RESERVATIONS */
const VEHICLE_SLOTS = { Car: ["C1", "C2"], Motorcycle: ["M1"], EV: ["E1"], PWD: ["P1"] };
function hasReservationConflict(slot, start) {
  const end = start + 3600000;
  return Object.values(reservations).some(r => r && r.status === "Confirmed" && r.slot === slot && start < Number(r.endAt) && end > Number(r.startAt));
}
function refreshReservationSlots() {
  const vehicle = $("reservationVehicle").value, date = $("reservationDateTime").value, select = $("reservationSlot"), hint = $("slotAvailabilityHint");
  select.innerHTML = "";
  if (!vehicle || !VEHICLE_SLOTS[vehicle]) { select.innerHTML = '<option value="">Select a vehicle type first</option>'; hint.textContent = "Select a vehicle type to view matching slots."; return }
  let count = 0;
  VEHICLE_SLOTS[vehicle].forEach(id => {
    const o = document.createElement("option"); o.value = id;
    if (!date) { o.textContent = `${id} — Select date and time`; o.disabled = true }
    else { const conflict = hasReservationConflict(id, new Date(date).getTime()); o.textContent = conflict ? `${id} — Already reserved` : `${id} — Available`; o.disabled = conflict; if (!conflict) count++ }
    select.appendChild(o);
  });
  if (date && count === 0) { hint.textContent = "No matching slots available for this time."; select.value = "" }
  else if (date) { hint.textContent = `${count} slot(s) available for this time.`; const first = [...select.options].find(o => !o.disabled); select.value = first ? first.value : "" }
  else hint.textContent = "Choose a reservation date and time.";
}
function renderReservations() {
  const body = $("reservationBody");
  const rows = Object.entries(reservations).filter(([, r]) => r && typeof r === "object").sort((a, b) => Number(a[1].startAt) - Number(b[1].startAt));
  $("reservationCount").textContent = `${rows.length} reservation${rows.length === 1 ? "" : "s"}`;
  if (!rows.length) { body.innerHTML = '<tr><td colspan="6" class="empty-cell">No reservations yet.</td></tr>'; return }
  body.innerHTML = rows.map(([, r]) => `<tr><td>${escapeHTML(r.customerName || "")}</td><td>${escapeHTML(r.contact || "")}</td><td>${escapeHTML(r.vehicle || "")}</td><td><strong>${escapeHTML(r.slot || "")}</strong></td><td>${escapeHTML(r.startAt ? new Date(Number(r.startAt)).toLocaleString() : "")}</td><td><span class="status available">${escapeHTML(r.status || "Unknown")}</span></td></tr>`).join("");
}
async function submitReservation(event) {
  event.preventDefault();
  const name = $("customerName").value.trim(), contact = $("customerContact").value.trim(), vehicle = $("reservationVehicle").value, slot = $("reservationSlot").value, date = $("reservationDateTime").value, msg = $("reservationMessage"), btn = $("submitReservation");
  if (!database) { msg.textContent = "Firebase is not connected yet. Please wait and try again."; return }
  if (!name || !contact || !vehicle || !slot || !date) { msg.textContent = "Please complete all fields."; return }
  const start = new Date(date).getTime(), end = start + 3600000;
  if (!Number.isFinite(start) || start <= Date.now()) { msg.textContent = "Please choose a future reservation time."; return }
  if (hasReservationConflict(slot, start)) { msg.textContent = "This slot is already reserved for that time."; refreshReservationSlots(); return }
  btn.disabled = true; msg.textContent = "Processing reservation...";
  try {
    const listRef = ref(database, "parking/reservations"), id = push(listRef).key;
    const record = { customerName: name, contact, vehicle, slot, startAt: start, endAt: end, status: "Confirmed", createdAt: Date.now() };
    let conflict = false;
    const result = await runTransaction(listRef, current => {
      const records = current || {};
      conflict = Object.values(records).some(r => r && r.status === "Confirmed" && r.slot === slot && start < Number(r.endAt) && end > Number(r.startAt));
      if (conflict) return; records[id] = record; return records;
    });
    if (!result.committed) { msg.textContent = conflict ? "This slot was just reserved by someone else." : "Reservation was not saved. Please try again."; return }
    $("reservationForm").reset(); msg.textContent = "Reservation confirmed successfully!"; showToast("Reservation saved successfully."); refreshReservationSlots();
  } catch (e) { console.error("RESERVATION WRITE ERROR:", e); msg.textContent = "Firebase error: " + e.message }
  finally { btn.disabled = false }
}
$("reservationVehicle").addEventListener("change", refreshReservationSlots);
$("reservationDateTime").addEventListener("change", refreshReservationSlots);
$("reservationForm").addEventListener("submit", submitReservation);

/* NAVIGATION */
function navigate(page) {
  if (!pageInfo[page]) return;
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.page === page));
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  $(`page-${page}`).classList.add("active"); $("pageTitle").textContent = pageInfo[page][0]; $("pageDescription").textContent = pageInfo[page][1];
}
$("mainNav").addEventListener("click", e => { const b = e.target.closest("[data-page]"); if (b) navigate(b.dataset.page) });

/* CSV REPORT */
$("downloadReport").addEventListener("click", () => {
  if (!Object.keys(parkingSlots).length) { showToast("No live sensor records to export."); return }
  const rows = [["Slot ID", "Type", "Status", "Distance (cm)", "Last Sensor Update"]];
  for (const id of Object.keys(EXPECTED_SLOTS)) { const s = getSlotStatus(id); rows.push([s.id, s.type, statusText(s.status), s.distanceCm ?? "", s.updatedAt ? new Date(s.updatedAt).toISOString() : ""]) }
  const csv = rows.map(row => row.map(v => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" })); const a = document.createElement("a"); a.href = url; a.download = "parkova-live-report.csv"; a.click(); URL.revokeObjectURL(url); showToast("Live report downloaded.");
});

render();
connectFirebase();
