// The timer and its statistics, with no QML in it so `node --test` can run it.
//
// The store is one JSON file:
//   { version, timer, days }
// `timer` is null while nothing runs, else
//   { preset, name, workSec, restSec, phase, endsAt, pausedLeft, day }
// where `phase` is "work" or "rest", `endsAt` is the wall-clock millisecond the
// phase ends at, `pausedLeft` the seconds left while paused (else null), and
// `day` the day the interval was counted in, set when its work ends.
// `days` maps "YYYY-MM-DD" to { intervals, work, rest }, the last two in seconds.
//
// An interval is counted when its work phase runs to the end. Its rest is added
// when the rest ends, or as much of it as was taken when it is stopped early.
// Every function returns a new store and leaves the one it was given alone.

// Minutes. Sources are in the README.
var PRESETS = [
  { id: "pomodoro", work: 25, rest: 5 },
  { id: "desktime", work: 52, rest: 17 },
  { id: "ultradian", work: 90, rest: 20 }
]

var MAX_CUSTOM = 20
var MAX_NAME = 40
var MAX_WORK = 600
var MAX_REST = 240
var KEEP_DAYS = 400
// A gap between two ticks longer than this means the machine slept.
var SLEEP_GAP_MS = 60000

function emptyStore() {
  return { version: 1, timer: null, days: {} }
}

function wholeNumber(value, min, max) {
  var n = Number(value)
  if (typeof value === "boolean" || value === null || value === "" || !isFinite(n)) return null
  n = Math.round(n)
  return n >= min && n <= max ? n : null
}

function cleanName(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME)
}

function pad(n) { return n < 10 ? "0" + n : String(n) }

function dayKey(ms) {
  var d = new Date(ms)
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
}

function validDayKey(key) { return /^\d{4}-\d{2}-\d{2}$/.test(key) }

// ---- the user's own timers, kept in the widget's settings as minutes

function parseCustom(value) {
  var list = []
  if (!Array.isArray(value)) return list
  for (var i = 0; i < value.length && list.length < MAX_CUSTOM; i++) {
    var entry = value[i]
    if (!entry || typeof entry !== "object") continue
    var name = cleanName(entry.name)
    var work = wholeNumber(entry.work, 1, MAX_WORK)
    var rest = wholeNumber(entry.rest, 0, MAX_REST)
    if (name === "" || work === null || rest === null) continue
    list.push({ name: name, work: work, rest: rest })
  }
  return list
}

// The list with the timer added, or null when it cannot be: no name, minutes
// out of range, the list full, or the name taken.
function addCustom(list, name, work, rest) {
  var current = parseCustom(list)
  var added = parseCustom([{ name: name, work: work, rest: rest }])
  if (added.length === 0 || current.length >= MAX_CUSTOM) return null
  var key = added[0].name.toLowerCase()
  for (var i = 0; i < current.length; i++) if (current[i].name.toLowerCase() === key) return null
  return current.concat(added)
}

function removeCustom(list, index) {
  var current = parseCustom(list)
  if (index < 0 || index >= current.length) return current
  current.splice(index, 1)
  return current
}

// ---- the store

function parseTimer(value) {
  if (!value || typeof value !== "object") return null
  var workSec = wholeNumber(value.workSec, 1, MAX_WORK * 60)
  var restSec = wholeNumber(value.restSec, 0, MAX_REST * 60)
  var endsAt = Number(value.endsAt)
  if (workSec === null || restSec === null || !isFinite(endsAt) || endsAt <= 0) return null
  if (value.phase !== "work" && value.phase !== "rest") return null
  var phaseSec = value.phase === "work" ? workSec : restSec
  var pausedLeft = value.pausedLeft === null || value.pausedLeft === undefined
    ? null : wholeNumber(value.pausedLeft, 0, phaseSec)
  var preset = ""
  for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === value.preset) preset = PRESETS[i].id
  return {
    preset: preset,
    name: cleanName(value.name),
    workSec: workSec,
    restSec: restSec,
    phase: value.phase,
    endsAt: endsAt,
    pausedLeft: pausedLeft,
    day: validDayKey(String(value.day || "")) ? String(value.day) : ""
  }
}

function parseStore(text) {
  var store = emptyStore()
  var raw = null
  try { raw = JSON.parse(String(text || "")) } catch (e) { return store }
  if (!raw || typeof raw !== "object") return store
  store.timer = parseTimer(raw.timer)
  var days = raw.days && typeof raw.days === "object" ? raw.days : {}
  var keys = Object.keys(days).filter(validDayKey).sort().slice(-KEEP_DAYS)
  keys.forEach(function(key) {
    var day = days[key] || {}
    var intervals = wholeNumber(day.intervals, 0, 10000)
    var work = wholeNumber(day.work, 0, 86400 * 2)
    var rest = wholeNumber(day.rest, 0, 86400 * 2)
    if (intervals === null || work === null || rest === null) return
    store.days[key] = { intervals: intervals, work: work, rest: rest }
  })
  return store
}

function serialise(store) {
  return JSON.stringify(store, null, 2) + "\n"
}

function copy(store) {
  return parseStore(JSON.stringify(store))
}

function addToDay(store, key, intervals, work, rest) {
  var day = store.days[key] || { intervals: 0, work: 0, rest: 0 }
  store.days[key] = {
    intervals: day.intervals + intervals,
    work: day.work + work,
    rest: day.rest + rest
  }
  var keys = Object.keys(store.days).sort()
  while (keys.length > KEEP_DAYS) delete store.days[keys.shift()]
}

// ---- the timer

// `spec` is { preset, name, work, rest } with minutes. Whatever was running is dropped.
function start(store, spec, now) {
  var work = wholeNumber(spec && spec.work, 1, MAX_WORK)
  var rest = wholeNumber(spec && spec.rest, 0, MAX_REST)
  if (work === null || rest === null) return store
  var next = copy(store)
  next.timer = parseTimer({
    preset: spec.preset,
    name: spec.name,
    workSec: work * 60,
    restSec: rest * 60,
    phase: "work",
    endsAt: now + work * 60000,
    pausedLeft: null,
    day: ""
  })
  return next
}

// Seconds left in the running phase.
function remaining(timer, now) {
  if (!timer) return 0
  if (timer.pausedLeft !== null) return timer.pausedLeft
  return Math.max(0, Math.ceil((timer.endsAt - now) / 1000))
}

function pause(store, now) {
  if (!store.timer || store.timer.pausedLeft !== null) return store
  var next = copy(store)
  next.timer.pausedLeft = remaining(store.timer, now)
  return next
}

function resume(store, now) {
  if (!store.timer || store.timer.pausedLeft === null) return store
  var next = copy(store)
  next.timer.endsAt = now + store.timer.pausedLeft * 1000
  next.timer.pausedLeft = null
  return next
}

// Stopped during work, the interval is dropped. Stopped during rest, the rest
// taken so far is counted.
function stop(store, now) {
  if (!store.timer) return store
  var timer = store.timer
  var next = copy(store)
  if (timer.phase === "rest") {
    var taken = Math.max(0, timer.restSec - remaining(timer, now))
    addToDay(next, timer.day || dayKey(now), 0, 0, taken)
  }
  next.timer = null
  return next
}

// Moves the timer past every phase that has ended by `now`. Returns
// { store, events }; each event is { type: "workDone" | "restDone", at,
// preset, name, restSec, next } where `next` says whether another phase began.
function advance(store, now, repeat) {
  var events = []
  var timer = store.timer
  if (!timer || timer.pausedLeft !== null || now < timer.endsAt) return { store: store, events: events }

  var next = copy(store)
  for (var guard = 0; guard < 4; guard++) {
    timer = next.timer
    if (!timer || timer.pausedLeft !== null || now < timer.endsAt) break
    var endedAt = timer.endsAt
    if (timer.phase === "work") {
      timer.day = dayKey(endedAt)
      addToDay(next, timer.day, 1, timer.workSec, 0)
      if (timer.restSec > 0) {
        timer.phase = "rest"
        timer.endsAt = endedAt + timer.restSec * 1000
        events.push(event("workDone", endedAt, timer, true))
        continue
      }
      events.push(event("workDone", endedAt, timer, repeat === true))
    } else {
      addToDay(next, timer.day || dayKey(endedAt), 0, 0, timer.restSec)
      events.push(event("restDone", endedAt, timer, repeat === true))
    }
    if (repeat === true) {
      // The next interval starts now, not when the last one ended: time the
      // machine was off is not worked time.
      timer.phase = "work"
      timer.endsAt = now + timer.workSec * 1000
      timer.day = ""
    } else {
      next.timer = null
    }
    break
  }
  return { store: next, events: events }
}

function event(type, at, timer, next) {
  return { type: type, at: at, preset: timer.preset, name: timer.name, restSec: timer.restSec, next: next }
}

// The machine slept through part of a work phase: the work is paused at the
// last moment it was seen running, so sleep is never counted as work. Rest
// keeps running through sleep.
function pauseAfterSleep(store, lastTick, now) {
  var timer = store.timer
  if (!timer || timer.phase !== "work" || timer.pausedLeft !== null) return store
  if (!(lastTick > 0) || now - lastTick <= SLEEP_GAP_MS) return store
  var next = copy(store)
  next.timer.pausedLeft = Math.min(timer.workSec, Math.max(1, Math.ceil((timer.endsAt - lastTick) / 1000)))
  return next
}

// ---- reading

// Today and the days before it, newest first, days without intervals included.
function recentDays(store, now, count) {
  var today = new Date(now)
  var rows = []
  for (var i = 0; i < count; i++) {
    var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12)
    var key = dayKey(d.getTime())
    var day = store.days[key] || { intervals: 0, work: 0, rest: 0 }
    rows.push({ key: key, ms: d.getTime(), intervals: day.intervals, work: day.work, rest: day.rest, total: day.work + day.rest })
  }
  return rows
}

// "24:59"; minutes run past 99 rather than turning into hours.
function formatClock(seconds) {
  var s = Math.max(0, Math.round(Number(seconds) || 0))
  return pad(Math.floor(s / 60)) + ":" + pad(s % 60)
}

// Whole hours and minutes of a number of seconds, rounded to the minute.
function hoursMinutes(seconds) {
  var minutes = Math.round(Math.max(0, Number(seconds) || 0) / 60)
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}

if (typeof module !== "undefined") {
  module.exports = {
    PRESETS: PRESETS,
    MAX_CUSTOM: MAX_CUSTOM,
    MAX_NAME: MAX_NAME,
    MAX_WORK: MAX_WORK,
    MAX_REST: MAX_REST,
    SLEEP_GAP_MS: SLEEP_GAP_MS,
    emptyStore: emptyStore,
    dayKey: dayKey,
    parseCustom: parseCustom,
    addCustom: addCustom,
    removeCustom: removeCustom,
    parseStore: parseStore,
    serialise: serialise,
    start: start,
    remaining: remaining,
    pause: pause,
    resume: resume,
    stop: stop,
    advance: advance,
    pauseAfterSleep: pauseAfterSleep,
    recentDays: recentDays,
    formatClock: formatClock,
    hoursMinutes: hoursMinutes
  }
}
