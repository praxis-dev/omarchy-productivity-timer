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

test("stopping during work counts nothing", () => {
  let s = T.start(T.emptyStore(), pomodoro, NOON)
  s = T.stop(s, NOON + 20 * MIN)
  assert.strictEqual(s.timer, null)
  assert.deepStrictEqual(s.days, {})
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
