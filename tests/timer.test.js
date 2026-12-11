const assert = require("node:assert")
const test = require("node:test")
const T = require("../Timer.js")

// Noon on a fixed local day, so nothing here crosses midnight by accident.
const NOON = new Date(2026, 5, 15, 12, 0, 0).getTime()
const DAY = T.dayKey(NOON)
const MIN = 60000
const pomodoro = { preset: "pomodoro", name: "", work: 25, rest: 5 }

function run(store, now, repeat) { return T.advance(store, now, repeat) }

test("the presets are whole minutes of work and rest", () => {
  assert.deepStrictEqual(T.PRESETS.map(p => [p.id, p.work, p.rest]),
    [["pomodoro", 25, 5], ["desktime", 52, 17], ["ultradian", 90, 20]])
})

test("starting begins the work phase", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  assert.strictEqual(s.timer.phase, "work")
  assert.strictEqual(T.remaining(s.timer, NOON), 25 * 60)
  assert.strictEqual(T.remaining(s.timer, NOON + 61000), 25 * 60 - 61)
})

test("starting with minutes out of range changes nothing", () => {
  const empty = T.emptyStore()
  assert.strictEqual(T.start(empty, { name: "x", work: 0, rest: 5 }, NOON), empty)
  assert.strictEqual(T.start(empty, { name: "x", work: 25, rest: -1 }, NOON), empty)
  assert.strictEqual(T.start(empty, { name: "x", work: "abc", rest: 5 }, NOON), empty)
})

test("nothing happens before the work ends", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  const r = run(s, NOON + 24 * MIN)
  assert.strictEqual(r.store, s)
  assert.deepStrictEqual(r.events, [])
})

test("work running to its end counts one interval and starts the rest", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  const r = run(s, NOON + 25 * MIN)
  assert.deepStrictEqual(r.store.days[DAY], { intervals: 1, work: 1500, rest: 0 })
  assert.strictEqual(r.store.timer.phase, "rest")
  assert.strictEqual(T.remaining(r.store.timer, NOON + 25 * MIN), 300)
  assert.deepStrictEqual(r.events.map(e => e.type), ["workDone"])
})

test("rest running to its end adds the rest and stops", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = run(s, NOON + 25 * MIN).store
  const r = run(s, NOON + 30 * MIN)
  assert.deepStrictEqual(r.store.days[DAY], { intervals: 1, work: 1500, rest: 300 })
  assert.strictEqual(r.store.timer, null)
  assert.deepStrictEqual(r.events.map(e => [e.type, e.next]), [["restDone", false]])
})

test("an interval that ended while nobody looked is caught up in one step", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  const r = run(s, NOON + 3 * 60 * MIN)
  assert.deepStrictEqual(r.store.days[DAY], { intervals: 1, work: 1500, rest: 300 })
  assert.strictEqual(r.store.timer, null)
  assert.deepStrictEqual(r.events.map(e => e.type), ["workDone", "restDone"])
})

test("advancing twice counts once", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  const once = run(s, NOON + 31 * MIN).store
  const twice = run(once, NOON + 32 * MIN)
  assert.strictEqual(twice.store, once)
  assert.deepStrictEqual(twice.events, [])
})

test("with repeat on, the next interval starts when the rest ends", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = run(s, NOON + 25 * MIN, true).store
  const r = run(s, NOON + 30 * MIN, true)
  assert.strictEqual(r.store.timer.phase, "work")
  assert.strictEqual(T.remaining(r.store.timer, NOON + 30 * MIN), 1500)
  assert.strictEqual(r.events[0].next, true)
})

test("with repeat on, a long absence counts one interval, not many", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  const late = NOON + 5 * 60 * MIN
  const r = run(s, late, true)
  assert.strictEqual(r.store.days[DAY].intervals, 1)
  assert.strictEqual(T.remaining(r.store.timer, late), 1500)
})

test("a timer without rest counts the interval and stops", () => {
  const s = T.start(T.emptyStore(), { name: "Sprint", work: 10, rest: 0 }, NOON)
  const r = run(s, NOON + 10 * MIN)
  assert.deepStrictEqual(r.store.days[DAY], { intervals: 1, work: 600, rest: 0 })
  assert.strictEqual(r.store.timer, null)
  assert.deepStrictEqual(r.events.map(e => [e.type, e.next]), [["workDone", false]])
})

test("pause holds the time left and resume carries on from it", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = T.pause(s, NOON + 10 * MIN)
  assert.strictEqual(T.remaining(s.timer, NOON + 50 * MIN), 900)
  assert.strictEqual(run(s, NOON + 50 * MIN).store, s)
  s = T.resume(s, NOON + 50 * MIN)
  assert.strictEqual(T.remaining(s.timer, NOON + 50 * MIN), 900)
  assert.strictEqual(run(s, NOON + 65 * MIN).store.days[DAY].intervals, 1)
})

test("stopping during work records the minutes worked and no interval", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = T.stop(s, NOON + 20 * MIN)
  assert.strictEqual(s.timer, null)
  assert.deepStrictEqual(s.days[DAY], { intervals: 0, work: 1200, rest: 0 })
})

test("time spent is rounded to the minute, and under half a minute is nothing", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  assert.deepStrictEqual(T.stop(s, NOON + 20000).days, {})
  assert.strictEqual(T.stop(s, NOON + 7 * MIN + 29000).days[DAY].work, 420)
  assert.strictEqual(T.stop(s, NOON + 7 * MIN + 31000).days[DAY].work, 480)
})

test("paused time is not time spent", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = T.pause(s, NOON + 10 * MIN)
  s = T.stop(s, NOON + 3 * 60 * MIN)
  assert.strictEqual(s.days[DAY].work, 600)
})

test("starting another timer records the time spent on the one it replaces", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = T.start(s, { preset: "ultradian", work: 90, rest: 20 }, NOON + 12 * MIN)
  assert.deepStrictEqual(s.days[DAY], { intervals: 0, work: 720, rest: 0 })
  assert.strictEqual(s.timer.preset, "ultradian")
})

test("stopping during rest counts the rest taken so far", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = run(s, NOON + 25 * MIN).store
  s = T.stop(s, NOON + 27 * MIN)
  assert.strictEqual(s.timer, null)
  assert.deepStrictEqual(s.days[DAY], { intervals: 1, work: 1500, rest: 120 })
})

test("the rest belongs to the day the work ended in", () => {
  const late = new Date(2026, 5, 15, 23, 50, 0).getTime()
  let s = T.start(T.emptyStore(), { name: "Late", work: 8, rest: 10 }, late)
  s = run(s, late + 30 * MIN).store
  assert.deepStrictEqual(s.days[DAY], { intervals: 1, work: 480, rest: 600 })
  assert.strictEqual(Object.keys(s.days).length, 1)
})

test("sleep during work pauses it at the last moment it was seen", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  const paused = T.pauseAfterSleep(s, NOON + 10 * MIN, NOON + 4 * 60 * MIN)
  assert.strictEqual(paused.timer.pausedLeft, 900)
  assert.deepStrictEqual(paused.days, {})
})

test("an ordinary gap between ticks is not sleep, and rest runs through sleep", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  assert.strictEqual(T.pauseAfterSleep(s, NOON + 10 * MIN, NOON + 10 * MIN + 5000), s)
  const resting = run(s, NOON + 25 * MIN).store
  assert.strictEqual(T.pauseAfterSleep(resting, NOON + 26 * MIN, NOON + 90 * MIN), resting)
})

test("functions leave the store they were given alone", () => {
  const s = T.start(T.emptyStore(), pomodoro, NOON)
  const before = JSON.stringify(s)
  run(s, NOON + 40 * MIN); T.pause(s, NOON); T.stop(s, NOON)
  assert.strictEqual(JSON.stringify(s), before)
})

test("a store survives being written and read", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = run(s, NOON + 25 * MIN).store
  assert.deepStrictEqual(T.parseStore(T.serialise(s)), s)
})

test("a broken or hostile store file is read as empty or cleaned", () => {
  assert.deepStrictEqual(T.parseStore("not json"), T.emptyStore())
  assert.deepStrictEqual(T.parseStore("[1,2]"), T.emptyStore())
  const s = T.parseStore(JSON.stringify({
    timer: { name: "<img src=x>\n" + "a".repeat(100), workSec: 60, restSec: 0, phase: "work", endsAt: NOON, preset: "nope" },
    days: { "2026-06-15": { intervals: 2, work: 3000, rest: 600 }, "bad": { intervals: 1, work: 1, rest: 1 },
      "2026-06-14": { intervals: -3, work: 1, rest: 1 } }
  }))
  assert.strictEqual(s.timer.name.length, T.MAX_NAME)
  assert.ok(!/[\n]/.test(s.timer.name))
  assert.strictEqual(s.timer.preset, "")
  assert.deepStrictEqual(Object.keys(s.days), ["2026-06-15"])
  assert.strictEqual(T.parseStore(JSON.stringify({ timer: { phase: "nap", workSec: 60, restSec: 0, endsAt: 1 } })).timer, null)
})

test("custom timers are validated", () => {
  assert.deepStrictEqual(T.parseCustom("nope"), [])
  assert.deepStrictEqual(T.parseCustom([
    { name: " Deep  work ", work: 45, rest: 15 },
    { name: "", work: 45, rest: 15 },
    { name: "Too long", work: 9999, rest: 15 },
    { name: "No rest", work: 10, rest: 0 },
    null
  ]), [{ name: "Deep work", work: 45, rest: 15 }, { name: "No rest", work: 10, rest: 0 }])
})

test("adding a custom timer refuses duplicates, bad values and a full list", () => {
  let list = T.addCustom([], "Deep work", 45, 15)
  assert.deepStrictEqual(list, [{ name: "Deep work", work: 45, rest: 15 }])
  assert.strictEqual(T.addCustom(list, "deep WORK", 30, 5), null)
  assert.strictEqual(T.addCustom(list, "", 30, 5), null)
  assert.strictEqual(T.addCustom(list, "Zero", 0, 5), null)
  for (let i = 1; i < T.MAX_CUSTOM; i++) list = T.addCustom(list, "t" + i, 10, 2)
  assert.strictEqual(list.length, T.MAX_CUSTOM)
  assert.strictEqual(T.addCustom(list, "one more", 10, 2), null)
})

test("removing a custom timer", () => {
  const list = [{ name: "a", work: 10, rest: 2 }, { name: "b", work: 20, rest: 4 }]
  assert.deepStrictEqual(T.removeCustom(list, 0), [{ name: "b", work: 20, rest: 4 }])
  assert.deepStrictEqual(T.removeCustom(list, 5), list)
})

test("recent days are newest first and include empty days", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = run(s, NOON + 30 * MIN).store
  const rows = T.recentDays(s, NOON + 24 * 60 * MIN, 3)
  assert.deepStrictEqual(rows.map(r => [r.key, r.intervals, r.total]),
    [["2026-06-16", 0, 0], ["2026-06-15", 1, 1800], ["2026-06-14", 0, 0]])
})

test("clock and duration formatting", () => {
  assert.strictEqual(T.formatClock(1499), "24:59")
  assert.strictEqual(T.formatClock(5), "00:05")
  assert.strictEqual(T.formatClock(90 * 60), "90:00")
  assert.strictEqual(T.formatClock(-4), "00:00")
  assert.deepStrictEqual(T.hoursMinutes(1800), { hours: 0, minutes: 30 })
  assert.deepStrictEqual(T.hoursMinutes(2 * 3600 + 5 * 60 + 29), { hours: 2, minutes: 5 })
})

// ---- a shell restart or a plugin update: the widget is rebuilt and reads the file

// The file exactly as version 1.0.0 wrote it. Later versions must keep reading it.
const V1_FILE = `{
  "version": 1,
  "timer": {
    "preset": "pomodoro",
    "name": "",
    "workSec": 1500,
    "restSec": 300,
    "phase": "work",
    "endsAt": ${NOON + 25 * MIN},
    "pausedLeft": null,
    "day": ""
  },
  "days": {
    "${DAY}": {
      "intervals": 2,
      "work": 3000,
      "rest": 600
    }
  }
}
`

test("a running timer read back from the file carries on where it was", () => {
  const s = T.parseStore(V1_FILE)
  assert.strictEqual(s.timer.phase, "work")
  assert.strictEqual(T.remaining(s.timer, NOON + 10 * MIN), 15 * 60)
  assert.deepStrictEqual(s.days[DAY], { intervals: 2, work: 3000, rest: 600 })
})

test("reading and writing the file back changes nothing in it", () => {
  assert.strictEqual(T.serialise(T.parseStore(V1_FILE)), V1_FILE)
})

test("a restart is not taken for sleep: the rebuilt widget starts its own clock", () => {
  const s = T.parseStore(V1_FILE)
  const now = NOON + 10 * MIN
  assert.strictEqual(T.pauseAfterSleep(s, now, now + 1000), s)
})

test("a timer that ended while the shell was down is counted when it comes back", () => {
  const r = T.advance(T.parseStore(V1_FILE), NOON + 26 * MIN)
  assert.deepStrictEqual(r.store.days[DAY], { intervals: 3, work: 4500, rest: 600 })
  assert.strictEqual(r.store.timer.phase, "rest")
  assert.strictEqual(T.remaining(r.store.timer, NOON + 26 * MIN), 240)
})

test("a paused timer and a rest in progress survive the file too", () => {
  let s = T.pause(T.parseStore(V1_FILE), NOON + 5 * MIN)
  s = T.parseStore(T.serialise(s))
  assert.strictEqual(T.remaining(s.timer, NOON + 3 * 60 * MIN), 20 * 60)
  let r = T.advance(T.parseStore(V1_FILE), NOON + 25 * MIN).store
  r = T.parseStore(T.serialise(r))
  assert.strictEqual(r.timer.phase, "rest")
  assert.strictEqual(r.timer.day, DAY)
})

// ---- sessions: several intervals, of any kinds, one after another

const ultradian = { preset: "ultradian", name: "", work: 90, rest: 20 }
const deep = { preset: "", name: "Deep work", work: 45, rest: 15 }

function planned() {
  let s = T.emptyStore()
  for (const spec of [pomodoro, pomodoro, deep, ultradian]) s = T.enqueue(s, spec)
  return s
}

test("the queue keeps the order intervals were added in, and counts each kind", () => {
  const s = planned()
  assert.deepStrictEqual(s.queue.map(q => q.preset || q.name), ["pomodoro", "pomodoro", "Deep work", "ultradian"])
  assert.strictEqual(T.queueCount(s, pomodoro), 2)
  assert.strictEqual(T.queueCount(s, deep), 1)
  assert.strictEqual(T.queueCount(s, { preset: "desktime" }), 0)
})

test("taking one out removes the last of that kind", () => {
  let s = T.enqueue(planned(), pomodoro)
  s = T.dequeue(s, pomodoro)
  assert.deepStrictEqual(s.queue.map(q => q.preset || q.name), ["pomodoro", "pomodoro", "Deep work", "ultradian"])
  assert.strictEqual(T.dequeue(s, { preset: "desktime" }), s)
})

test("the queue refuses what is not an interval, and stops at its limit", () => {
  let s = T.emptyStore()
  assert.strictEqual(T.enqueue(s, { name: "", work: 10, rest: 2 }), s)
  assert.strictEqual(T.enqueue(s, { preset: "pomodoro", work: 0, rest: 5 }), s)
  for (let i = 0; i < T.MAX_QUEUE + 5; i++) s = T.enqueue(s, pomodoro)
  assert.strictEqual(s.queue.length, T.MAX_QUEUE)
})

test("beginning starts the first queued interval and leaves the rest queued", () => {
  const s = T.begin(planned(), NOON)
  assert.strictEqual(s.timer.preset, "pomodoro")
  assert.strictEqual(s.queue.length, 3)
  assert.strictEqual(T.begin(s, NOON + MIN), s)
  const empty = T.emptyStore()
  assert.strictEqual(T.begin(empty, NOON), empty)
})

test("a session runs its intervals one after another, each kind with its own times", () => {
  let s = T.begin(planned(), NOON)
  let now = NOON
  const seen = []
  for (let step = 0; step < 20 && s.timer; step++) {
    now = s.timer.endsAt
    const r = T.advance(s, now)
    r.events.forEach(e => seen.push(e.type + ":" + (e.preset || e.name) + (e.upNext ? ">" + (e.upNext.preset || e.upNext.name) : "")))
    s = r.store
  }
  assert.deepStrictEqual(seen, [
    "workDone:pomodoro", "restDone:pomodoro>pomodoro",
    "workDone:pomodoro", "restDone:pomodoro>Deep work",
    "workDone:Deep work", "restDone:Deep work>ultradian",
    "workDone:ultradian", "restDone:ultradian"
  ])
  assert.deepStrictEqual(s.days[DAY], { intervals: 4, work: (25 + 25 + 45 + 90) * 60, rest: (5 + 5 + 15 + 20) * 60 })
  assert.strictEqual(s.timer, null)
  assert.deepStrictEqual(s.queue, [])
  assert.strictEqual(now, NOON + (30 + 30 + 60 + 110) * MIN)
})

test("the queue comes before repeat", () => {
  let s = T.begin(T.enqueue(T.enqueue(T.emptyStore(), pomodoro), deep), NOON)
  s = T.advance(s, NOON + 30 * MIN, true).store
  assert.strictEqual(s.timer.name, "Deep work")
})

test("skipping records the time spent and goes to the next interval", () => {
  let s = T.begin(planned(), NOON)
  s = T.skip(s, NOON + 10 * MIN)
  assert.deepStrictEqual(s.days[DAY], { intervals: 0, work: 600, rest: 0 })
  assert.strictEqual(s.timer.preset, "pomodoro")
  assert.strictEqual(T.remaining(s.timer, NOON + 10 * MIN), 1500)
  assert.strictEqual(s.queue.length, 2)
  const alone = T.skip(T.start(T.emptyStore(), pomodoro, NOON), NOON + 3 * MIN)
  assert.strictEqual(alone.timer, null)
})

test("stopping ends the whole session", () => {
  const s = T.stop(T.begin(planned(), NOON), NOON + 5 * MIN)
  assert.strictEqual(s.timer, null)
  assert.deepStrictEqual(s.queue, [])
  assert.strictEqual(s.days[DAY].work, 300)
})

test("the session's length is what is left of this interval plus the queued ones", () => {
  const s = T.begin(planned(), NOON)
  assert.strictEqual(T.sessionSeconds(s, NOON + 5 * MIN), (20 + 5 + 30 + 60 + 110) * 60)
  assert.strictEqual(T.sessionSeconds(planned(), NOON), (30 + 30 + 60 + 110) * 60)
  assert.strictEqual(T.sessionSeconds(T.emptyStore(), NOON), 0)
})

test("a session survives the file, and a store without one is still the first version's file", () => {
  const s = T.begin(planned(), NOON)
  assert.deepStrictEqual(T.parseStore(T.serialise(s)), s)
  assert.ok(!/"queue"/.test(T.serialise(T.emptyStore())))
  assert.deepStrictEqual(T.parseStore(V1_FILE).queue, [])
})

test("a hostile queue in the file is cleaned", () => {
  const s = T.parseStore(JSON.stringify({ queue: [{ preset: "pomodoro", work: 25, rest: 5 }, { name: "<b>x</b>", work: 1e9, rest: 1 }, 7, null,
    { preset: "nope", name: "", work: 5, rest: 1 }] }))
  assert.deepStrictEqual(s.queue, [{ preset: "pomodoro", name: "", work: 25, rest: 5 }])
})

test("every day is kept, however many there are", () => {
  const days = {}
  for (let i = 0; i < 3000; i++) days[T.dayKey(NOON - i * 86400000)] = { intervals: 1, work: 1500, rest: 300 }
  let s = T.parseStore(JSON.stringify({ version: 1, timer: null, days }))
  assert.strictEqual(Object.keys(s.days).length, 3000)
  s = T.start(s, pomodoro, NOON + 86400000)
  s = T.advance(s, NOON + 86400000 + 31 * MIN, false).store
  s = T.parseStore(T.serialise(s))
  assert.strictEqual(Object.keys(s.days).length, 3001)
})

test("every built-in timer has an article to open, and nothing else does", () => {
  for (const p of T.PRESETS) assert.match(T.sourceOf(p.id), /^https:\/\/[^\s]+$/)
  assert.strictEqual(T.sourceOf(""), "")
  assert.strictEqual(T.sourceOf("nope"), "")
})

test("the log has one line per interval: when it ran and what was counted", () => {
  let s = T.start(T.emptyStore(), { preset: "desktime", work: 52, rest: 17 }, NOON)
  s = T.advance(s, NOON + 52 * MIN).store
  s = T.skip(s, NOON + 54 * MIN)
  s = T.start(s, { name: "Deep work", work: 45, rest: 15 }, NOON + 60 * MIN)
  s = T.stop(s, NOON + 70 * MIN)
  assert.deepStrictEqual(s.log[DAY], [
    { at: NOON, end: NOON + 54 * MIN, preset: "desktime", name: "", work: 52 * 60, rest: 120, done: true },
    { at: NOON + 60 * MIN, end: NOON + 70 * MIN, preset: "", name: "Deep work", work: 600, rest: 0, done: false }
  ])
  assert.deepStrictEqual(T.parseStore(T.serialise(s)), s)
  const day = T.recentDays(s, NOON, 1)[0]
  assert.strictEqual(day.log.length, 2)
  assert.strictEqual(day.unlisted, 0)
})

test("an interval that repeats gets a new line each time", () => {
  let s = T.start(T.emptyStore(), { preset: "pomodoro", work: 25, rest: 0 }, NOON)
  s = T.advance(s, NOON + 25 * MIN, true).store
  s = T.advance(s, NOON + 50 * MIN, true).store
  assert.deepStrictEqual(s.log[DAY].map(e => [e.at, e.work, e.done]),
    [[NOON, 1500, true], [NOON + 25 * MIN, 1500, true]])
})

test("time counted before the log existed stays in the day, shown as unlisted", () => {
  const r = T.advance(T.parseStore(V1_FILE), NOON + 25 * MIN)
  const end = T.advance(r.store, NOON + 30 * MIN).store
  assert.deepStrictEqual(end.log[DAY], [
    { at: NOON, end: NOON + 30 * MIN, preset: "pomodoro", name: "", work: 1500, rest: 300, done: true }
  ])
  const day = T.recentDays(end, NOON, 1)[0]
  assert.strictEqual(day.total, 3000 + 600 + 1800)
  assert.strictEqual(day.unlisted, 3600)
})

test("a broken log in the file is dropped without touching the days", () => {
  const s = T.parseStore(JSON.stringify({ version: 1, timer: null,
    days: { [DAY]: { intervals: 1, work: 1500, rest: 0 } },
    log: { [DAY]: [{ at: "x" }, null, { at: NOON, work: 1500, rest: 0, done: true, preset: "pomodoro" }], nope: [1] } }))
  assert.deepStrictEqual(s.days[DAY], { intervals: 1, work: 1500, rest: 0 })
  assert.deepStrictEqual(s.log, { [DAY]: [
    { at: NOON, end: NOON, preset: "pomodoro", name: "", work: 1500, rest: 0, done: true }] })
})

test("time typed in counts as one interval on its day, marked as typed", () => {
  const s = T.addManual(T.emptyStore(), DAY, " Reading ", 45, 10, NOON)
  assert.deepStrictEqual(s.days[DAY], { intervals: 1, work: 2700, rest: 600 })
  assert.deepStrictEqual(s.log[DAY], [{ at: NOON, end: NOON, preset: "", name: "Reading", work: 2700, rest: 600, done: true, manual: true }])
  assert.deepStrictEqual(T.parseStore(T.serialise(s)), s)
  assert.strictEqual(T.recentDays(s, NOON, 1)[0].unlisted, 0)
})

test("time typed in goes to an earlier day, without a name, and twice in one moment makes two lines", () => {
  const before = T.dayKey(NOON - 2 * 24 * 60 * MIN)
  let s = T.addManual(T.emptyStore(), before, "", 30, 0, NOON)
  s = T.addManual(s, before, "", 20, 5, NOON)
  assert.deepStrictEqual(s.days[before], { intervals: 2, work: 3000, rest: 300 })
  assert.deepStrictEqual(s.log[before].map(e => [e.work, e.rest, e.manual]), [[1800, 0, true], [1200, 300, true]])
  assert.strictEqual(s.days[DAY], undefined)
})

test("time typed in is refused out of range, for a day to come, and past 24 hours in a day", () => {
  const empty = T.emptyStore()
  assert.strictEqual(T.addManual(empty, DAY, "x", 0, 5, NOON), empty)
  assert.strictEqual(T.addManual(empty, DAY, "x", T.MAX_WORK + 1, 5, NOON), empty)
  assert.strictEqual(T.addManual(empty, DAY, "x", 30, -1, NOON), empty)
  assert.strictEqual(T.addManual(empty, "yesterday", "x", 30, 5, NOON), empty)
  assert.strictEqual(T.addManual(empty, T.dayKey(NOON + 24 * 60 * MIN), "x", 30, 5, NOON), empty)
  let s = empty
  for (let i = 0; i < 10; i++) s = T.addManual(s, DAY, "x", 600, 0, NOON)
  assert.strictEqual(s.days[DAY].work, 72000)
  assert.strictEqual(s.days[DAY].intervals, 2)
  assert.deepStrictEqual(T.parseStore(T.serialise(s)).days[DAY], s.days[DAY])
})

test("time typed in leaves a running timer and its line alone", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = T.addManual(s, DAY, "x", 30, 0, NOON)
  assert.strictEqual(s.timer.endsAt, NOON + 25 * MIN)
  s = run(s, NOON + 25 * MIN).store
  assert.deepStrictEqual(s.log[DAY].map(e => [e.at, e.work, !!e.manual]), [[NOON + 1, 1800, true], [NOON, 1500, false]])
  assert.deepStrictEqual(s.days[DAY], { intervals: 2, work: 3300, rest: 0 })
})

// ---- countdowns

test("the countdowns offered are 5 to 30 minutes in fives", () => {
  assert.deepStrictEqual(T.COUNTDOWNS, [5, 10, 15, 20, 25, 30])
})

test("a countdown is act alone, of any length in range", () => {
  assert.deepStrictEqual(T.countdownSpec(15), { preset: "countdown", name: "", work: 15, rest: 0 })
  assert.deepStrictEqual(T.countdownSpec(47), { preset: "countdown", name: "", work: 47, rest: 0 })
  assert.strictEqual(T.countdownSpec(0), null)
  assert.strictEqual(T.countdownSpec(T.MAX_WORK + 1), null)
  assert.strictEqual(T.parseSpec({ preset: "countdown", work: 15, rest: 5 }).rest, 0)
})

test("a countdown run to its end counts one interval with no rest, and stops", () => {
  const s = T.start(T.emptyStore(), T.countdownSpec(15), NOON)
  assert.strictEqual(T.remaining(s.timer, NOON), 15 * 60)
  const r = run(s, NOON + 15 * MIN)
  assert.strictEqual(r.store.timer, null)
  assert.deepStrictEqual(r.store.days[DAY], { intervals: 1, work: 900, rest: 0 })
  assert.deepStrictEqual(r.store.log[DAY],
    [{ at: NOON, end: NOON + 15 * MIN, preset: "countdown", name: "", work: 900, rest: 0, done: true }])
  assert.deepStrictEqual(r.events.map(e => [e.type, e.preset, e.restSec, e.next]), [["workDone", "countdown", 0, false]])
})

test("a countdown cut short counts its minutes and no interval", () => {
  let s = T.start(T.emptyStore(), T.countdownSpec(20), NOON)
  s = T.stop(s, NOON + 7 * MIN)
  assert.deepStrictEqual(s.days[DAY], { intervals: 0, work: 420, rest: 0 })
  assert.deepStrictEqual(s.log[DAY].map(e => [e.preset, e.work, e.done]), [["countdown", 420, false]])
})

test("a countdown is never repeated", () => {
  const s = T.start(T.emptyStore(), T.countdownSpec(5), NOON)
  const r = run(s, NOON + 5 * MIN, true)
  assert.strictEqual(r.store.timer, null)
  assert.deepStrictEqual(r.events.map(e => e.next), [false])
})

test("countdowns in a session are told apart by their length", () => {
  let s = T.enqueue(T.emptyStore(), T.countdownSpec(10))
  s = T.enqueue(s, T.countdownSpec(10))
  s = T.enqueue(s, T.countdownSpec(30))
  assert.strictEqual(T.queueCount(s, T.countdownSpec(10)), 2)
  assert.strictEqual(T.queueCount(s, T.countdownSpec(30)), 1)
  assert.strictEqual(T.sessionSeconds(s, NOON), 50 * 60)
  s = T.dequeue(s, T.countdownSpec(10))
  assert.deepStrictEqual(s.queue.map(q => q.work), [10, 30])
  s = T.begin(s, NOON)
  const r = run(s, NOON + 10 * MIN)
  assert.strictEqual(r.store.timer.preset, "countdown")
  assert.strictEqual(r.store.timer.workSec, 30 * 60)
  assert.strictEqual(r.events[0].upNext.work, 30)
})

test("a running countdown, its queue and its log line survive the file", () => {
  let s = T.start(T.emptyStore(), T.countdownSpec(25), NOON)
  s = T.enqueue(s, T.countdownSpec(5))
  s = T.stop(T.enqueue(T.start(s, T.countdownSpec(25), NOON + 3 * MIN), T.countdownSpec(5)), NOON + 3 * MIN)
  let live = T.enqueue(T.start(s, T.countdownSpec(25), NOON + 4 * MIN), T.countdownSpec(5))
  const read = T.parseStore(T.serialise(live))
  assert.deepStrictEqual(read, live)
  assert.strictEqual(read.timer.preset, "countdown")
  assert.strictEqual(read.queue[0].preset, "countdown")
  assert.strictEqual(read.log[DAY][0].preset, "countdown")
})

// ---- sounds

test("every sound has its file, and nothing else is taken for a sound", () => {
  const fs = require("node:fs"), path = require("node:path")
  const dir = path.join(__dirname, "..", "sounds")
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), T.SOUNDS.map(id => id + ".wav").sort())
  for (const id of T.SOUNDS) assert.strictEqual(T.soundId(id), id)
  for (const other of ["none", "", undefined, null, "../x", 3]) assert.strictEqual(T.soundId(other), "")
})

test("the sound setting offers every sound and every string has both languages", () => {
  const manifest = require("../manifest.json")
  const entry = manifest.barWidget.schema.find(s => s.key === "sound")
  assert.deepStrictEqual(entry.options, ["none"].concat(T.SOUNDS))
  for (const lang of ["en", "ru"]) {
    const strings = require("../i18n/" + lang + ".json")
    for (const id of ["none"].concat(T.SOUNDS)) assert.ok(strings["sound." + id], lang + " sound." + id)
  }
})

test("a click on a timer with no count starts that one timer", () => {
  const s = T.activate(T.emptyStore(), pomodoro, NOON)
  assert.strictEqual(s.timer.preset, "pomodoro")
  assert.strictEqual(s.queue.length, 0)
})

test("a click on a timer with a count starts the session with that many", () => {
  let s = T.emptyStore()
  for (let i = 0; i < 3; i++) s = T.enqueue(s, pomodoro)
  s = T.activate(s, pomodoro, NOON)
  assert.strictEqual(s.timer.preset, "pomodoro")
  assert.strictEqual(T.queueCount(s, pomodoro), 2)
})

test("a click on a timer outside the plan starts it ahead of the plan", () => {
  const s = T.activate(T.enqueue(T.emptyStore(), pomodoro), T.countdownSpec(10), NOON)
  assert.strictEqual(s.timer.preset, T.COUNTDOWN)
  assert.strictEqual(T.queueCount(s, pomodoro), 1)
})

test("a click while an interval runs adds to the session and keeps it running", () => {
  const running = T.start(T.emptyStore(), pomodoro, NOON)
  const s = T.activate(running, pomodoro, NOON + MIN)
  assert.deepStrictEqual(s.timer, running.timer)
  assert.strictEqual(T.queueCount(s, pomodoro), 1)
})

test("the day for typed-in time steps back and forth, never past today", () => {
  assert.strictEqual(T.shiftDay(DAY, 1, NOON), DAY)
  const before = T.shiftDay(DAY, -1, NOON)
  assert.strictEqual(before, T.dayKey(NOON - 24 * 60 * MIN))
  assert.strictEqual(T.shiftDay(before, 1, NOON), DAY)
  assert.strictEqual(T.shiftDay("2026-03-01", -1, NOON), "2026-02-28")
  assert.strictEqual(T.shiftDay("nonsense", -1, NOON), DAY)
})

// ---- the open timer: runs until it is stopped

test("an open timer stopped counts one interval of the time spent", () => {
  let s = T.start(T.emptyStore(), T.openSpec(), NOON)
  assert.strictEqual(s.timer.preset, T.OPEN)
  assert.strictEqual(T.elapsed(s.timer, NOON + 37 * MIN), 37 * 60)
  s = T.stop(s, NOON + 37 * MIN)
  assert.strictEqual(s.timer, null)
  assert.deepStrictEqual(s.days[DAY], { intervals: 1, work: 2220, rest: 0 })
  assert.deepStrictEqual(s.log[DAY],
    [{ at: NOON, end: NOON + 37 * MIN, preset: "open", name: "", work: 2220, rest: 0, done: true }])
})

test("an open timer stopped within half a minute counts nothing", () => {
  const s = T.stop(T.start(T.emptyStore(), T.openSpec(), NOON), NOON + 20000)
  assert.deepStrictEqual(s.days, {})
})

test("paused time is not in an open timer", () => {
  let s = T.start(T.emptyStore(), T.openSpec(), NOON)
  s = T.pause(s, NOON + 10 * MIN)
  assert.strictEqual(T.elapsed(s.timer, NOON + 40 * MIN), 600)
  s = T.resume(s, NOON + 40 * MIN)
  s = T.stop(s, NOON + 45 * MIN)
  assert.deepStrictEqual(s.days[DAY], { intervals: 1, work: 900, rest: 0 })
})

test("an open timer ends by itself at the longest length, once, and is not repeated", () => {
  const s = T.start(T.emptyStore(), T.openSpec(), NOON)
  const r = run(s, NOON + T.MAX_WORK * MIN, true)
  assert.strictEqual(r.store.timer, null)
  assert.deepStrictEqual(r.store.days[DAY], { intervals: 1, work: T.MAX_WORK * 60, rest: 0 })
})

test("skipping an open timer counts it and starts the next of the session", () => {
  let s = T.start(T.emptyStore(), T.openSpec(), NOON)
  s = T.activate(s, pomodoro, NOON + MIN)
  assert.strictEqual(T.openEnded(s), true)
  s = T.skip(s, NOON + 12 * MIN)
  assert.strictEqual(s.timer.preset, "pomodoro")
  assert.strictEqual(T.openEnded(s), false)
  assert.deepStrictEqual(s.days[DAY], { intervals: 1, work: 720, rest: 0 })
})

test("a running open timer survives the file, whatever length it is given", () => {
  const s = T.start(T.emptyStore(), T.openSpec(), NOON)
  assert.deepStrictEqual(T.parseStore(T.serialise(s)), s)
  assert.deepStrictEqual(T.parseSpec({ preset: "open", work: 5, rest: 9 }), T.openSpec())
  for (const lang of ["en", "ru"]) {
    const strings = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "i18n", lang + ".json"), "utf8"))
    assert.ok(strings["preset.open"], lang)
  }
})
