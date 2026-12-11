// The timer and its statistics, with no QML in it so `node --test` can run it.
//
// The store is one JSON file:
//   { version, timer, queue, days }
// `timer` is null while nothing runs, else
//   { preset, name, workSec, restSec, phase, endsAt, pausedLeft, day }
// where `phase` is "work" or "rest", `endsAt` is the wall-clock millisecond the
// phase ends at, `pausedLeft` the seconds left while paused (else null), and
// `day` the day the interval was counted in, set when its work ends.
// `queue` is the intervals still to come in the session, in order, each
// { preset, name, work, rest } in minutes. While nothing runs it is the plan
// being put together. An empty queue is left out of the file.
// `days` maps "YYYY-MM-DD" to { intervals, work, rest }, the last two in seconds.
//
// An interval is counted when its work phase runs to the end. Work or rest
// that is interrupted adds the time actually spent, rounded to the minute, and
// no interval.
// Every function returns a new store and leaves the one it was given alone.

// Minutes, and the one article that best supports the method (the panel opens
// it). The rest of the sources are in the README.
var PRESETS = [
  { id: "pomodoro", work: 25, rest: 5, source: "https://doi.org/10.1111/bjep.12593" },
  { id: "desktime", work: 52, rest: 17, source: "https://desktime.com/blog/17-52-ratio-most-productive-people" },
  { id: "ultradian", work: 90, rest: 20, source: "https://doi.org/10.1093/sleep/5.4.311" }
]

function sourceOf(preset) {
  for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === preset) return PRESETS[i].source
  return ""
}

// A countdown is act alone, with no rest, of any length: the lengths offered
// in the panel, in minutes, or one typed in. It is kept under this preset id,
// so its name is translated like a preset's, and is counted like any interval.
var COUNTDOWN = "countdown"
var COUNTDOWNS = [5, 10, 15, 20, 25, 30]

// An open timer is act alone that runs until the user stops it, and counts as
// one interval then. It is kept under this preset id as a countdown of the
// longest length there is, so pause, sleep and the file work as for any timer;
// what is shown is the time spent, not the time left. At that length it ends.
var OPEN = "open"

// The id when it is one this version knows, else "".
function presetId(value) {
  if (value === COUNTDOWN) return COUNTDOWN
  if (value === OPEN) return OPEN
  for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === value) return PRESETS[i].id
  return ""
}

function countdownSpec(minutes) {
  return parseSpec({ preset: COUNTDOWN, name: "", work: minutes, rest: 0 })
}

function openSpec() {
  return parseSpec({ preset: OPEN, name: "", work: MAX_WORK, rest: 0 })
}

// The sounds a phase can end with: each is `sounds/<id>.wav`, written by
// `tools/make-sounds.py`.
var SOUNDS = ["ping", "bell", "chime", "glass"]

// The id when it is a sound there is a file for, else "" for no sound.
function soundId(value) {
  return SOUNDS.indexOf(value) >= 0 ? String(value) : ""
}

var MAX_CUSTOM = 20
var MAX_NAME = 40
var MAX_WORK = 600
var MAX_REST = 240
var MAX_QUEUE = 50
// A gap between two ticks longer than this means the machine slept.
var SLEEP_GAP_MS = 60000

function emptyStore() {
  return { version: 1, timer: null, queue: [], days: {}, log: {} }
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

// ---- one interval as it is picked: a preset or one of the user's own, in minutes

function parseSpec(value) {
  if (!value || typeof value !== "object") return null
  var work = wholeNumber(value.work, 1, MAX_WORK)
  var rest = wholeNumber(value.rest, 0, MAX_REST)
  if (work === null || rest === null) return null
  var preset = presetId(value.preset)
  var name = cleanName(value.name)
  if (preset === "" && name === "") return null
  if (preset === COUNTDOWN) rest = 0
  if (preset === OPEN) { work = MAX_WORK; rest = 0 }
  return { preset: preset, name: preset === "" ? name : "", work: work, rest: rest }
}

function sameSpec(a, b) {
  if (!a || !b || a.preset !== b.preset) return false
  // Countdowns are told apart by their length, the user's own timers by name.
  if (a.preset === COUNTDOWN) return a.work === b.work
  return a.preset !== "" || a.name === b.name
}

function parseQueue(value) {
  var list = []
  if (!Array.isArray(value)) return list
  for (var i = 0; i < value.length && list.length < MAX_QUEUE; i++) {
    var spec = parseSpec(value[i])
    if (spec) list.push(spec)
  }
  return list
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
  var preset = presetId(value.preset)
  return {
    preset: preset,
    name: cleanName(value.name),
    workSec: workSec,
    restSec: restSec,
    phase: value.phase,
    endsAt: endsAt,
    pausedLeft: pausedLeft,
    day: validDayKey(String(value.day || "")) ? String(value.day) : "",
    // When this interval began; it names the interval's line in the log.
    // 0 in a file written before the log existed.
    startedAt: isFinite(Number(value.startedAt)) && Number(value.startedAt) > 0 ? Number(value.startedAt) : 0
  }
}

// One line of the log: an interval as it was accounted. `at` and `end` are
// when it began and when time was last added to it; `work` and `rest` are the
// seconds counted; `done` says whether it counted as an interval. `manual` is
// there, and true, on a line the user typed in: its `at` and `end` are the
// moment it was typed, not when the time was spent.
function parseEntry(value) {
  if (!value || typeof value !== "object") return null
  var at = Number(value.at)
  var end = Number(value.end)
  var work = wholeNumber(value.work, 0, 86400)
  var rest = wholeNumber(value.rest, 0, 86400)
  if (!isFinite(at) || at <= 0 || work === null || rest === null) return null
  var preset = presetId(value.preset)
  var entry = {
    at: at,
    end: isFinite(end) && end >= at ? end : at,
    preset: preset,
    name: preset === "" ? cleanName(value.name) : "",
    work: work,
    rest: rest,
    done: value.done === true
  }
  if (value.manual === true) entry.manual = true
  return entry
}

function parseLog(value) {
  var log = {}
  if (!value || typeof value !== "object") return log
  Object.keys(value).filter(validDayKey).sort().forEach(function(key) {
    if (!Array.isArray(value[key])) return
    var list = []
    for (var i = 0; i < value[key].length; i++) {
      var entry = parseEntry(value[key][i])
      if (entry) list.push(entry)
    }
    if (list.length > 0) log[key] = list
  })
  return log
}

function parseStore(text) {
  var store = emptyStore()
  var raw = null
  try { raw = JSON.parse(String(text || "")) } catch (e) { return store }
  if (!raw || typeof raw !== "object") return store
  store.timer = parseTimer(raw.timer)
  store.queue = parseQueue(raw.queue)
  var days = raw.days && typeof raw.days === "object" ? raw.days : {}
  var keys = Object.keys(days).filter(validDayKey).sort()
  keys.forEach(function(key) {
    var day = days[key] || {}
    var intervals = wholeNumber(day.intervals, 0, 10000)
    var work = wholeNumber(day.work, 0, 86400 * 2)
    var rest = wholeNumber(day.rest, 0, 86400 * 2)
    if (intervals === null || work === null || rest === null) return
    store.days[key] = { intervals: intervals, work: work, rest: rest }
  })
  store.log = parseLog(raw.log)
  return store
}

// An empty queue is not written, so a store without a session is the file
// the first version wrote.
// The same goes for the log and for a timer without a start time.
function serialise(store) {
  var timer = store.timer
  if (timer && !(timer.startedAt > 0)) {
    timer = {}
    for (var field in store.timer) if (field !== "startedAt") timer[field] = store.timer[field]
  }
  var out = { version: store.version, timer: timer }
  if (store.queue && store.queue.length > 0) out.queue = store.queue
  out.days = store.days
  if (store.log && Object.keys(store.log).length > 0) out.log = store.log
  return JSON.stringify(out, null, 2) + "\n"
}

function copy(store) {
  return parseStore(JSON.stringify(store))
}

// Adds to the day's totals and to the line of this interval in the day's log.
// `at` is the moment the added time ran up to.
function addToDay(store, key, timer, at, intervals, work, rest) {
  var day = store.days[key] || { intervals: 0, work: 0, rest: 0 }
  store.days[key] = {
    intervals: day.intervals + intervals,
    work: day.work + work,
    rest: day.rest + rest
  }
  var list = store.log[key] || (store.log[key] = [])
  var entry = null
  for (var i = list.length - 1; i >= 0 && timer.startedAt > 0; i--) {
    if (list[i].at === timer.startedAt) { entry = list[i]; break }
  }
  if (!entry) {
    // A timer from before the log has no start time: take the time just
    // added as its beginning, and keep it for the rest of the interval.
    if (!(timer.startedAt > 0)) timer.startedAt = at - (work + rest) * 1000
    entry = { at: timer.startedAt, end: timer.startedAt, preset: timer.preset,
      name: timer.preset === "" ? timer.name : "", work: 0, rest: 0, done: false }
    if (timer.manual === true) entry.manual = true
    list.push(entry)
  }
  entry.work += work
  entry.rest += rest
  if (intervals > 0) entry.done = true
  if (at > entry.end) entry.end = at
}

// Time the user typed in, for an interval done without the timer: one
// interval of `work` and `rest` minutes on the day `key`, today or before. The
// name may be empty. The store comes back as it was when the minutes are out
// of range, the day is in the future, or the day would hold more than 24 hours.
function addManual(store, key, name, work, rest, now) {
  var workMin = wholeNumber(work, 1, MAX_WORK)
  var restMin = wholeNumber(rest, 0, MAX_REST)
  if (workMin === null || restMin === null) return store
  if (!validDayKey(String(key)) || String(key) > dayKey(now)) return store
  var day = store.days[key] || { intervals: 0, work: 0, rest: 0 }
  if (day.work + day.rest + (workMin + restMin) * 60 > 86400) return store
  var next = copy(store)
  // The line is found by its start time, so it must not share one.
  var at = now
  var list = next.log[key] || []
  for (var i = 0; i < list.length; i++) if (list[i].at === at) { at += 1; i = -1 }
  if (next.timer && next.timer.startedAt === at) at += 1
  addToDay(next, String(key), { startedAt: at, preset: "", name: cleanName(name), manual: true },
    at, 1, workMin * 60, restMin * 60)
  return next
}

// The day `delta` days from the day `key`, never past today.
function shiftDay(key, delta, now) {
  var today = dayKey(now)
  if (!validDayKey(String(key))) return today
  var p = String(key).split("-")
  var moved = dayKey(new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + delta, 12).getTime())
  return moved > today ? today : moved
}

// ---- the timer

function timerFor(spec, now) {
  return parseTimer({
    preset: spec.preset,
    name: spec.name,
    workSec: spec.work * 60,
    restSec: spec.rest * 60,
    phase: "work",
    endsAt: now + spec.work * 60000,
    pausedLeft: null,
    day: "",
    startedAt: now
  })
}

function wholeMinutes(seconds) {
  return Math.round(Math.max(0, seconds) / 60) * 60
}

// Adds what the running phase has used so far, rounded to the minute, to the
// days. Used whenever a phase is cut short. Paused time is not in it.
// An open timer has no other end: it counts as an interval here.
function recordSpent(store, now) {
  var timer = store.timer
  if (!timer) return
  if (timer.phase === "work") {
    var worked = wholeMinutes(timer.workSec - remaining(timer, now))
    if (worked > 0) addToDay(store, dayKey(now), timer, now, timer.preset === OPEN ? 1 : 0, worked, 0)
  } else {
    var rested = wholeMinutes(timer.restSec - remaining(timer, now))
    if (rested > 0) addToDay(store, timer.day || dayKey(now), timer, now, 0, 0, rested)
  }
}

// `spec` is { preset, name, work, rest } with minutes. Whatever was running is
// cut short, with its time recorded; the queue stays.
function start(store, spec, now) {
  var parsed = parseSpec(spec)
  if (!parsed) return store
  var next = copy(store)
  recordSpent(next, now)
  next.timer = timerFor(parsed, now)
  return next
}

// ---- the session: the intervals still to come

function enqueue(store, spec) {
  var parsed = parseSpec(spec)
  if (!parsed || store.queue.length >= MAX_QUEUE) return store
  var next = copy(store)
  next.queue.push(parsed)
  return next
}

// Takes the last interval of that kind out of the queue.
function dequeue(store, spec) {
  for (var i = store.queue.length - 1; i >= 0; i--) {
    if (!sameSpec(store.queue[i], spec)) continue
    var next = copy(store)
    next.queue.splice(i, 1)
    return next
  }
  return store
}

function clearQueue(store) {
  if (store.queue.length === 0) return store
  var next = copy(store)
  next.queue = []
  return next
}

function queueCount(store, spec) {
  var count = 0
  for (var i = 0; i < store.queue.length; i++) if (sameSpec(store.queue[i], spec)) count++
  return count
}

// Starts the first queued interval when nothing is running.
function begin(store, now) {
  if (store.timer || store.queue.length === 0) return store
  var next = copy(store)
  next.timer = timerFor(next.queue.shift(), now)
  return next
}

// A click on a timer. With nothing running it starts: the planned session
// when this timer is in it, else this one timer at once, ahead of whatever is
// planned. While an interval runs it is added to the end of the session.
function activate(store, spec, now) {
  if (store.timer) return enqueue(store, spec)
  if (queueCount(store, spec) > 0) return begin(store, now)
  return start(store, spec, now)
}

// Cuts the running interval short and goes on to the next queued one, if any.
function skip(store, now) {
  if (!store.timer) return store
  var next = copy(store)
  recordSpent(next, now)
  next.timer = next.queue.length > 0 ? timerFor(next.queue.shift(), now) : null
  return next
}

// Seconds from now until the running interval and every queued one is over.
function sessionSeconds(store, now) {
  var total = 0
  var timer = store.timer
  if (timer) total += remaining(timer, now) + (timer.phase === "work" ? timer.restSec : 0)
  for (var i = 0; i < store.queue.length; i++) total += (store.queue[i].work + store.queue[i].rest) * 60
  return total
}

// Whether the session has no end to tell: an open timer runs or is planned.
function openEnded(store) {
  if (store.timer && store.timer.preset === OPEN) return true
  for (var i = 0; i < store.queue.length; i++) if (store.queue[i].preset === OPEN) return true
  return false
}

// Seconds an open timer has run, paused time left out.
function elapsed(timer, now) {
  return timer ? Math.max(0, timer.workSec - remaining(timer, now)) : 0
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

// Ends the session: the running phase is cut short with its time recorded,
// and the queue is emptied.
function stop(store, now) {
  if (!store.timer) return store
  var next = copy(store)
  recordSpent(next, now)
  next.timer = null
  next.queue = []
  return next
}

// Moves the timer past every phase that has ended by `now`. Returns
// { store, events }; each event is { type: "workDone" | "restDone", at,
// preset, name, restSec, next, upNext } where `next` says whether another phase
// began, and `upNext` is the queued interval that began, if one did.
// A countdown is never repeated: it runs once. Nor is an open timer.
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
      addToDay(next, timer.day, timer, endedAt, 1, timer.workSec, 0)
      if (timer.restSec > 0) {
        timer.phase = "rest"
        timer.endsAt = endedAt + timer.restSec * 1000
        events.push(event("workDone", endedAt, timer, true, null))
        continue
      }
    } else {
      addToDay(next, timer.day || dayKey(endedAt), timer, endedAt, 0, 0, timer.restSec)
    }
    var done = timer.phase === "work" ? "workDone" : "restDone"
    // The next interval starts now, not when the last one ended: time the
    // machine was off is not worked time.
    if (next.queue.length > 0) {
      var upNext = next.queue.shift()
      events.push(event(done, endedAt, timer, true, upNext))
      next.timer = timerFor(upNext, now)
    } else if (repeat === true && timer.preset !== COUNTDOWN && timer.preset !== OPEN) {
      events.push(event(done, endedAt, timer, true, null))
      timer.phase = "work"
      timer.endsAt = now + timer.workSec * 1000
      timer.day = ""
      timer.startedAt = now
    } else {
      events.push(event(done, endedAt, timer, false, null))
      next.timer = null
    }
    break
  }
  return { store: next, events: events }
}

function event(type, at, timer, next, upNext) {
  return { type: type, at: at, preset: timer.preset, name: timer.name, restSec: timer.restSec, next: next, upNext: upNext }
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
// Each has its log: the intervals of that day in the order they began.
function recentDays(store, now, count) {
  var today = new Date(now)
  var rows = []
  for (var i = 0; i < count; i++) {
    var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12)
    var key = dayKey(d.getTime())
    var day = store.days[key] || { intervals: 0, work: 0, rest: 0 }
    var log = store.log[key] || []
    var listed = 0
    for (var j = 0; j < log.length; j++) listed += log[j].work + log[j].rest
    // `unlisted` is the time counted before the log was kept.
    rows.push({ key: key, ms: d.getTime(), intervals: day.intervals, work: day.work, rest: day.rest,
      total: day.work + day.rest, log: log, unlisted: Math.max(0, day.work + day.rest - listed) })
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
    sourceOf: sourceOf,
    COUNTDOWN: COUNTDOWN,
    COUNTDOWNS: COUNTDOWNS,
    countdownSpec: countdownSpec,
    OPEN: OPEN,
    openSpec: openSpec,
    openEnded: openEnded,
    elapsed: elapsed,
    SOUNDS: SOUNDS,
    soundId: soundId,
    MAX_CUSTOM: MAX_CUSTOM,
    MAX_NAME: MAX_NAME,
    MAX_WORK: MAX_WORK,
    MAX_REST: MAX_REST,
    MAX_QUEUE: MAX_QUEUE,
    parseSpec: parseSpec,
    sameSpec: sameSpec,
    enqueue: enqueue,
    dequeue: dequeue,
    clearQueue: clearQueue,
    queueCount: queueCount,
    begin: begin,
    activate: activate,
    skip: skip,
    sessionSeconds: sessionSeconds,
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
    addManual: addManual,
    shiftDay: shiftDay,
    advance: advance,
    pauseAfterSleep: pauseAfterSleep,
    recentDays: recentDays,
    formatClock: formatClock,
    hoursMinutes: hoursMinutes
  }
}
