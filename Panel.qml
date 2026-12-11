import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Timer.js" as Model

// The bar icon of the productivity timer, with the countdown beside it while
// a timer runs, and the panel that starts timers and shows the days.
//
// The bar draws one of these per monitor. They share one store file and each
// follows it, so every bar shows the same countdown; whichever instance sees a
// phase end first writes the result, and the others read it back.
Panel {
  id: widget
  moduleName: "praxis-dev.productivity-timer"
  ipcTarget: "praxis-dev.productivity-timer"
  manageIpc: false

  // ---- settings
  readonly property bool showCountdown: widget.setting("showCountdown", true) !== false
  readonly property bool repeat: widget.setting("repeat", false) === true
  readonly property bool notify: widget.setting("notify", true) !== false
  readonly property var custom: Model.parseCustom(widget.setting("custom", []))
  // The sound a phase ends with; "" for none.
  readonly property string sound: Model.soundId(widget.setting("sound", "none"))
  readonly property string soundDir: decodeURIComponent(Qt.resolvedUrl("sounds").toString().replace(/^file:\/\//, ""))
  readonly property var soundOptions: [{ value: "none", label: strings.t("sound.none") }].concat(
    Model.SOUNDS.map(function(id) { return { value: id, label: strings.t("sound." + id) } }))

  // ---- the store and the clock
  property var store: Model.emptyStore()
  property string storeText: ""
  property bool ready: false
  // True once the store file has been read, or found missing. Until then the
  // widget holds an empty store that must never be written over the real one.
  property bool loaded: false
  property real nowMs: Date.now()
  property real lastTick: Date.now()

  readonly property var timer: store.timer
  readonly property bool running: timer !== null
  readonly property bool paused: running && timer.pausedLeft !== null
  readonly property bool resting: running && timer.phase === "rest"
  readonly property int secondsLeft: running ? Model.remaining(timer, nowMs) : 0
  // An open timer runs until it is stopped: it shows the time spent.
  readonly property bool openRunning: running && timer.preset === Model.OPEN
  readonly property string clockText: Model.formatClock(openRunning ? Model.elapsed(timer, nowMs) : secondsLeft)
  // In the bar: the phase in a word, then the countdown. The word is padded
  // to the longer of the two, so the countdown stays in one place.
  readonly property string barAct: strings.t("bar.work").toLocaleUpperCase()
  readonly property string barRest: strings.t("bar.rest").toLocaleUpperCase()
  readonly property string barLongest: barAct.length >= barRest.length ? barAct : barRest
  readonly property string barText: (running ? (resting ? barRest : barAct) : "").padEnd(barLongest.length, " ")
    + " " + (running ? clockText : "--:--")
  readonly property var days: Model.recentDays(store, nowMs, 7)
  // The intervals still to come; while nothing runs, the session being planned.
  readonly property var queue: store.queue
  readonly property bool planned: queue.length > 0

  readonly property string home: Quickshell.env("HOME") || ""
  readonly property string stateDir: (Quickshell.env("XDG_STATE_HOME") || home + "/.local/state") + "/omarchy-productivity-timer"
  readonly property string runDir: (Quickshell.env("XDG_RUNTIME_DIR") || "/tmp") + "/omarchy-productivity-timer"

  readonly property color foreground: bar ? bar.foreground : Commons.Color.foreground
  readonly property color dim: Qt.darker(foreground, 1.4)
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  readonly property var formatLocale: Qt.locale(Commons.I18n.formatLocale)
  // The time a session ends at: 24-hour or not as set, else as the language has it.
  readonly property bool hour24: {
    var chosen = widget.setting("hour24", null)
    if (chosen === true || chosen === false) return chosen
    return !/[aA]/.test(String(formatLocale.timeFormat(Locale.ShortFormat)).replace(/'[^']*'/g, ""))
  }

  readonly property string iconTimer: "\u{f051b}"
  readonly property string iconPause: "\u{f03e4}"
  readonly property string iconPlay: "\u{f040a}"
  readonly property string iconStop: "\u{f04db}"
  readonly property string iconPlus: "\u{f0415}"
  readonly property string iconMinus: "\u{f0374}"
  readonly property string iconNext: "\u{f04ad}"
  readonly property string iconRemove: "\u{f0156}"
  readonly property string iconInfo: "\u{f02fd}"

  readonly property string iconOpen: "\u{f0140}"
  readonly property string iconClosed: "\u{f0142}"
  readonly property string iconBack: "\u{f0141}"

  // The day whose intervals are listed under it, one at a time; "" for none.
  property string openDay: ""
  // The form that is open under the timers, one at a time: "own" for a timer
  // of the user's own, "manual" for time typed in; "" for none.
  property string openForm: ""
  // The day typed-in time goes to, picked in its form: today until another
  // is picked there or opened in the list ("" stands for today).
  property string pickedDay: ""
  readonly property string manualDay: pickedDay === "" ? todayKey : pickedDay
  readonly property string manualDayText: {
    if (manualDay === todayKey) return strings.t("days.today")
    var p = manualDay.split("-")
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12).toLocaleDateString(formatLocale, "ddd d MMM")
  }
  function stepManualDay(delta) {
    var key = Model.shiftDay(manualDay, delta, nowMs)
    pickedDay = key === todayKey ? "" : key
  }
  onOpenDayChanged: if (openDay !== "") pickedDay = openDay === todayKey ? "" : openDay
  // A day left open or picked must not stay the target of typed-in time once
  // the date changes: a new day shuts it, so that time goes to the new today.
  readonly property string todayKey: days[0].key
  onTodayKeyChanged: { openDay = ""; pickedDay = "" }
  // Whether the pointer is on the icon that explains the counting.
  property bool aboutShown: false

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  // The presets, then the user's own timers.
  readonly property var rows: {
    var list = Model.PRESETS.map(function(p) {
      return { preset: p.id, name: "", work: p.work, rest: p.rest, customIndex: -1 }
    })
    for (var i = 0; i < custom.length; i++)
      list.push({ preset: "", name: custom[i].name, work: custom[i].work, rest: custom[i].rest, customIndex: i })
    return list
  }

  function rowName(row) {
    return row && row.preset ? strings.t("preset." + row.preset) : String(row ? row.name : "")
  }

  function rowSpec(row) {
    return row.rest > 0
      ? strings.t("spec").arg(Commons.I18n.formatNumber(row.work)).arg(Commons.I18n.formatNumber(row.rest))
      : strings.t("spec.noRest").arg(Commons.I18n.formatNumber(row.work))
  }

  // The widest spec in the list: every row gives it the same column, so the
  // minutes start at one place in all of them.
  readonly property string longestSpec: {
    var longest = ""
    for (var i = 0; i < rows.length; i++) {
      var spec = rowSpec(rows[i])
      if (spec.length > longest.length) longest = spec
    }
    return longest
  }

  function openSource(index) {
    if (index < 0 || index >= rows.length) return
    var url = Model.sourceOf(rows[index].preset)
    if (url === "") return
    Commons.Util.execArgv(["xdg-open", url])
    widget.close()
  }

  // A countdown in the session is named with its length, which is all that
  // tells one from another.
  function queueName(spec) {
    return spec.preset === Model.COUNTDOWN
      ? strings.t("countdown.named").arg(Commons.I18n.formatNumber(spec.work))
      : rowName(spec)
  }

  // The minutes of the countdown that is running, 0 when none is.
  readonly property int countdownRunning: running && timer.preset === Model.COUNTDOWN ? Math.round(timer.workSec / 60) : 0

  readonly property string timerName: running ? rowName(timer) : ""
  readonly property string statusText: !running ? strings.t("status.idle")
    : paused ? strings.t("status.paused").arg(timerName)
    : resting ? strings.t("status.rest").arg(timerName)
    : strings.t("status.work").arg(timerName)

  // "Pomodoro ×2 → Deep work": the queue in order, repeats folded together.
  readonly property string queueText: {
    var parts = []
    for (var i = 0; i < queue.length;) {
      var count = 1
      while (i + count < queue.length && Model.sameSpec(queue[i], queue[i + count])) count++
      parts.push(count > 1
        ? strings.t("plan.repeat").arg(queueName(queue[i])).arg(Commons.I18n.formatNumber(count))
        : queueName(queue[i]))
      i += count
    }
    return parts.join(" \u2192 ")
  }

  // How long the session still takes, and the time of day it ends at. A
  // paused session's end moves, so only its length is given.
  readonly property string sessionText: {
    if (Model.openEnded(store)) return strings.t("preset.open")
    var seconds = Model.sessionSeconds(store, nowMs)
    if (paused) return durationText(seconds)
    var end = new Date(nowMs + seconds * 1000).toLocaleTimeString(formatLocale, hour24 ? "HH:mm" : "h:mm AP")
    return strings.t("plan.total").arg(durationText(seconds)).arg(end)
  }

  // "52 min act · 2 min rest" for a line of the log, from its seconds.
  // The rest has two digits here ("05 min rest", "00" for none), so every
  // line has the shape of the others.
  function entrySpec(entry) {
    var work = Math.round(entry.work / 60), rest = Math.round(entry.rest / 60)
    var shown = Commons.I18n.formatNumber(rest)
    return strings.t("spec").arg(Commons.I18n.formatNumber(work)).arg(rest < 10 ? Commons.I18n.formatNumber(0) + shown : shown)
  }

  function entryTimes(entry) {
    if (entry.manual) return strings.t("days.manual")
    var format = hour24 ? "HH:mm" : "h:mm AP"
    return new Date(entry.at).toLocaleTimeString(formatLocale, format) + "\u2013"
      + new Date(entry.end).toLocaleTimeString(formatLocale, format)
  }

  // The longest of the texts a day's lines give: every line takes its width
  // as the column, so the times and the minutes start at one place in all.
  function longestText(log, text) {
    var longest = ""
    for (var i = 0; i < log.length; i++) {
      var one = text(log[i])
      if (one.length > longest.length) longest = one
    }
    return longest
  }

  function dayLabel(day, today) {
    return today ? strings.t("days.today")
      : new Date(day.ms).toLocaleDateString(formatLocale, "ddd d MMM")
  }

  function durationText(seconds) {
    var parts = Model.hoursMinutes(seconds)
    return parts.hours > 0
      ? strings.t("duration.hm").arg(Commons.I18n.formatNumber(parts.hours)).arg(Commons.I18n.formatNumber(parts.minutes))
      : strings.t("duration.m").arg(Commons.I18n.formatNumber(parts.minutes))
  }

  // ---- changing the store

  function load(text) {
    var raw = String(text || "")
    loaded = true
    if (raw === storeText) return
    storeText = raw
    store = Model.parseStore(raw)
    tick()
  }

  // Nothing is changed before the store has been read: a shell restart or a
  // plugin update must pick the running timer up, not start from nothing.
  function commit(next) {
    if (next === store || !loaded) return
    store = next
    storeText = Model.serialise(next)
    storeFile.setText(storeText)
  }

  function tick() {
    var now = Date.now()
    var slept = Model.pauseAfterSleep(store, lastTick, now)
    lastTick = now
    if (slept !== store) {
      commit(slept)
    } else {
      var result = Model.advance(store, now, repeat)
      commit(result.store)
      for (var i = 0; i < result.events.length; i++) announce(result.events[i])
    }
    nowMs = now
  }

  function startRow(index) {
    if (index < 0 || index >= rows.length) return false
    var row = rows[index]
    lastTick = Date.now()
    commit(Model.start(store, row, lastTick))
    nowMs = lastTick
    return true
  }

  function startNamed(name) { return startRow(namedRow(name)) }

  // A click on a timer: see `Model.activate`.
  function activate(spec) {
    lastTick = Date.now()
    commit(Model.activate(store, spec, lastTick))
    nowMs = lastTick
  }

  function activateRow(index) {
    if (index >= 0 && index < rows.length) activate(rows[index])
  }

  function addRow(index) {
    if (index >= 0 && index < rows.length) commit(Model.enqueue(store, rows[index]))
  }

  function removeRow(index) {
    if (index >= 0 && index < rows.length) commit(Model.dequeue(store, rows[index]))
  }

  // A countdown: act alone for that many minutes. `startCountdown` puts it in
  // place of whatever runs; a click in the panel does what a click on a timer
  // does, so it never cuts a running interval short.
  function startCountdown(minutes) {
    var spec = Model.countdownSpec(minutes)
    if (!spec) return false
    lastTick = Date.now()
    commit(Model.start(store, spec, lastTick))
    nowMs = lastTick
    return true
  }

  function activateCountdown(minutes) {
    var spec = Model.countdownSpec(minutes)
    if (spec) activate(spec)
    return spec !== null
  }

  // The open timer, which runs until it is stopped. `startOpen` puts it in
  // place of whatever runs. A click in the panel does what a click on a timer
  // does, except on the open timer while it runs: that ends it, counted, and
  // goes on to the next interval of the session.
  function startOpen() {
    lastTick = Date.now()
    commit(Model.start(store, Model.openSpec(), lastTick))
    nowMs = lastTick
  }

  function activateOpen() {
    if (openRunning) skip()
    else activate(Model.openSpec())
  }

  function namedRow(name) {
    var wanted = String(name || "").trim().toLowerCase()
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].preset === wanted || (rows[i].preset === "" && rows[i].name.toLowerCase() === wanted)) return i
    }
    return -1
  }

  function beginSession() { lastTick = Date.now(); commit(Model.begin(store, lastTick)); nowMs = lastTick }
  function skip() { lastTick = Date.now(); commit(Model.skip(store, lastTick)); nowMs = lastTick }
  function clearQueue() { commit(Model.clearQueue(store)) }

  function pause() { commit(Model.pause(store, Date.now())); nowMs = Date.now() }
  function resume() { lastTick = Date.now(); commit(Model.resume(store, lastTick)); nowMs = lastTick }
  function togglePause() { if (paused) resume(); else pause() }
  function stop() { commit(Model.stop(store, Date.now())); nowMs = Date.now() }

  function addCustom(name, work, rest) {
    var next = Model.addCustom(custom, name, work, rest)
    if (next === null) return false
    persistSettings({ custom: next })
    return true
  }

  function removeCustom(index) {
    var next = Model.removeCustom(custom, index)
    persistSettings({ custom: next.length > 0 ? next : undefined })
  }

  // Time typed in for an interval done without the timer. The day it went to
  // is opened in the list, so the new line is seen.
  function addManual(name, work, rest) {
    var key = manualDay
    var next = Model.addManual(store, key, name, work, rest, Date.now())
    if (next === store || !loaded) return false
    commit(next)
    openDay = key
    return true
  }

  // Written straight back to this widget's shell.json entry, like the clock's.
  // An undefined value removes its key.
  function persistSettings(values) {
    var entry = { id: widget.moduleName }
    for (var existing in widget.settings) if (existing !== "id") entry[existing] = widget.settings[existing]
    for (var key in values) {
      if (values[key] === undefined) delete entry[key]
      else entry[key] = values[key]
    }
    widget.settings = entry
    if (widget.bar && widget.bar.shell && typeof widget.bar.shell.updateEntryInline === "function")
      widget.bar.shell.updateEntryInline(widget.moduleName, entry)
  }

  // One notification per phase end, however many bars saw it end: the first
  // to make the marker directory sends it. The words reach the command only as
  // positional arguments, never as shell text.
  function soundFile(id) {
    return Model.soundId(id) === "" ? "" : soundDir + "/" + id + ".wav"
  }

  // Heard at once, when a sound is picked in the panel. The path reaches the
  // command only as an argument.
  function playSound(id) {
    var file = soundFile(id)
    if (file === "") return
    Quickshell.execDetached(["bash", "-lc", 'pw-play "$1" 2>/dev/null || paplay "$1"', "bash", file])
  }

  function chooseSound(id) {
    persistSettings({ sound: Model.soundId(id) === "" ? "none" : id })
    playSound(id)
  }

  // The sound is played by the widget that sends the notification, so it too
  // is heard once however many bars saw the phase end.
  function announce(event) {
    var file = soundFile(sound)
    if (!notify && file === "") return
    var name = rowName(event)
    var headline, detail
    var glyph = iconTimer
    var started = event.upNext ? strings.t("notify.started").arg(rowName(event.upNext)) : ""
    if (event.type === "workDone") {
      headline = event.restSec > 0 ? strings.t("notify.workDone") : strings.t("notify.workDone.noRest")
      detail = event.restSec > 0
        ? strings.t("notify.workDone.detail").arg(name).arg(Commons.I18n.formatNumber(Math.round(event.restSec / 60)))
        : (started !== "" ? started : name)
    } else {
      headline = strings.t("notify.restDone")
      detail = started !== "" ? started
        : event.next ? strings.t("notify.restDone.next") : strings.t("notify.restDone.pick")
    }
    var marker = runDir + "/" + event.type + "-" + Math.round(event.at)
    Quickshell.execDetached(["bash", "-lc",
      'mkdir -p "$1" && find "$1" -mindepth 1 -maxdepth 1 -mmin +60 -delete; mkdir "$2" 2>/dev/null || exit 0; '
      + 'sound=$3; shift 3; if [ -n "$sound" ]; then (pw-play "$sound" 2>/dev/null || paplay "$sound") & fi; '
      + 'if [ $# -gt 0 ]; then omarchy-notification-send "$@"; fi; wait',
      "bash", runDir, marker, file].concat(notify ? ["-u", "normal", "-g", glyph, headline, detail] : []))
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  Component.onCompleted: makeDir.running = true
  onRepeatChanged: tick()
  onOpenedChanged: if (opened) {
    tick()
    Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.forceActiveFocus() })
  }

  Process {
    id: makeDir
    command: ["mkdir", "-p", widget.stateDir]
    onExited: widget.ready = true
  }

  FileView {
    id: storeFile
    path: widget.ready ? widget.stateDir + "/state.json" : ""
    watchChanges: true
    atomicWrites: true
    printErrors: false
    onLoaded: widget.load(text())
    // A missing file is an empty store. A read that fails later, while the
    // file is being replaced, keeps what is already known.
    onLoadFailed: if (!widget.loaded) widget.load("")
    onFileChanged: reload()
  }

  // Once a second while a timer counts down; a paused or idle timer costs nothing.
  Timer {
    interval: 1000
    repeat: true
    running: widget.running && !widget.paused
    triggeredOnStart: true
    onTriggered: widget.tick()
  }

  // The day list must roll over at midnight even while nothing runs.
  Timer {
    interval: 60000
    repeat: true
    running: widget.opened && !(widget.running && !widget.paused)
    onTriggered: widget.nowMs = Date.now()
  }

  ShellIpc {
    target: widget.ipcTarget
    function open(): void { widget.open() }
    function close(): void { widget.close() }
    function toggle(): void { widget.toggle() }
    // A preset id (pomodoro, desktime, ultradian) or the name of one of your timers.
    function start(name: string): string { return widget.startNamed(name) ? "started" : "unknown timer" }
    // A countdown of that many minutes, with no rest, in place of whatever runs.
    function countdown(minutes: int): string { return widget.startCountdown(minutes) ? "started" : "out of range" }
    // The sound a phase ends with: ping, bell, chime, glass; any other word for none. It is played once.
    // A timer that runs until you stop it, in place of whatever runs.
    function open_ended(): string { widget.startOpen(); return "started" }
    function sound(name: string): string { widget.chooseSound(name); return Model.soundId(name) || "none" }
    function pause(): string { widget.pause(); return widget.paused ? "paused" : "not running" }
    function resume(): string { widget.resume(); return widget.running ? "running" : "not running" }
    function stop(): string { widget.stop(); return "stopped" }
    // Lists the intervals of a day (2026-12-01) in the panel; any other word closes the list.
    function day(key: string): void { widget.openDay = key }
    // Opens a form in the panel: own (a timer of your own) or manual (time typed in); any other word shuts both.
    function form(name: string): void { widget.openForm = name === "own" || name === "manual" ? name : "" }
    // The session: add or take out an interval, begin the planned ones, go to the next.
    function add(name: string): string {
      var index = widget.namedRow(name)
      if (index < 0) return "unknown timer"
      widget.addRow(index)
      return String(widget.queue.length)
    }
    function remove(name: string): string {
      var index = widget.namedRow(name)
      if (index < 0) return "unknown timer"
      widget.removeRow(index)
      return String(widget.queue.length)
    }
    function begin(): string { widget.beginSession(); return widget.running ? "running" : "nothing planned" }
    function next(): string { widget.skip(); return widget.running ? "running" : "stopped" }
    function clear(): string { widget.clearQueue(); return "cleared" }
    function state(): string {
      return JSON.stringify({
        running: widget.running,
        paused: widget.paused,
        phase: widget.running ? widget.timer.phase : "",
        timer: widget.timerName,
        left: widget.secondsLeft,
        elapsed: widget.openRunning ? Model.elapsed(widget.timer, widget.nowMs) : 0,
        queue: widget.queue.map(function(q) { return q.preset || q.name }),
        today: widget.days[0]
      })
    }
  }

  TextMetrics {
    id: clockMetrics
    font.family: button.fontFamily
    font.pixelSize: button.fontSize
    // Digits measured as zeros, so the slot does not twitch as they change.
    text: button.labelText === "" ? "" : widget.barLongest + " 00:00"
  }

  // The label as it is now; wider than the reserved one only when the timer
  // is 100 minutes or longer.
  TextMetrics {
    id: liveMetrics
    font.family: button.fontFamily
    font.pixelSize: button.fontSize
    text: button.labelText.replace(/\d/g, "0")
  }

  TextMetrics {
    id: specMetrics
    font.family: widget.fontFamily
    font.pixelSize: Style.font.bodySmall
    text: widget.longestSpec
  }

  // The heading of a form that is shut until it is clicked.
  component FoldHeader: Item {
    id: fold
    property string text: ""
    property bool expanded: false
    property string iconOpen: ""
    property string iconClosed: ""
    property color foreground: Commons.Color.foreground
    property string fontFamily: Style.font.family
    signal clicked()

    implicitHeight: foldTitle.implicitHeight
    height: implicitHeight

    Rectangle {
      anchors.fill: parent
      anchors.topMargin: -Style.space(3)
      anchors.bottomMargin: -Style.space(3)
      visible: foldMouse.containsMouse
      color: fold.foreground
      opacity: 0.08
    }

    MouseArea {
      id: foldMouse
      anchors.fill: parent
      hoverEnabled: true
      cursorShape: Qt.PointingHandCursor
      onClicked: fold.clicked()
    }

    PanelSectionHeader {
      id: foldTitle
      anchors.left: parent.left
      text: fold.text
      foreground: fold.foreground
      fontFamily: fold.fontFamily
    }

    Text {
      textFormat: Text.PlainText
      anchors.left: foldTitle.right
      anchors.leftMargin: Style.space(6)
      anchors.baseline: foldTitle.baseline
      text: fold.expanded ? fold.iconOpen : fold.iconClosed
      color: foldTitle.color
      font.family: fold.fontFamily
      font.pixelSize: Style.font.body
    }
  }

  // A form that slides open and shut under its heading, in the time and the
  // curve a day's intervals do. The gap above it is part of the slide.
  component Fold: Item {
    id: slide
    property bool expanded: false
    default property alias content: slideBody.data
    readonly property real target: expanded ? slideBody.implicitHeight + Style.space(10) : 0

    height: target
    visible: expanded || height > 0
    // Only while it moves: a field's focus border must not be cut after.
    clip: height !== target
    Behavior on height {
      NumberAnimation { duration: Style.duration(180); easing.type: Easing.OutCubic }
    }

    Column {
      id: slideBody
      y: Style.space(10)
      width: parent.width
      spacing: Style.space(6)
    }
  }

  // A name, minutes of act and of rest, and the button that takes them.
  component EntryForm: Item {
    id: form
    property string nameLabel: ""
    property string workLabel: ""
    property string restLabel: ""
    property string addIcon: ""
    property string addTip: ""
    property bool nameNeeded: true
    property bool canAdd: true
    property color foreground: Commons.Color.foreground
    property color dim: Qt.darker(foreground, 1.4)
    property string fontFamily: Style.font.family
    readonly property bool editing: nameField.activeFocus || workField.field.activeFocus || restField.field.activeFocus
    readonly property bool complete: canAdd && (!nameNeeded || nameField.text.trim() !== "")
    readonly property int numberWidth: Style.space(84)
    signal submitted(string name, int work, int rest)
    signal escaped()

    function focusName() { nameField.forceActiveFocus() }
    function clearName() { nameField.text = "" }
    // The typed text becomes the value first: a number field takes it by
    // itself only on losing the focus, and a click on the button leaves the
    // focus where it is.
    function takeTyped(spin) {
      var typed = spin.valueFromText(spin.contentItem.text, spin.locale)
      spin.value = Math.max(spin.from, Math.min(spin.to, isNaN(typed) ? spin.from : typed))
    }
    function submit() {
      takeTyped(workField.field)
      takeTyped(restField.field)
      if (complete) submitted(nameField.text, workField.field.value, restField.field.value)
    }
    // A number field that takes the focus selects its number, so typing
    // replaces it. Later, because the click that gave the focus places the
    // cursor after this and would drop the selection.
    function selectNumber(spin) {
      Qt.callLater(function() { if (spin.contentItem.activeFocus) spin.contentItem.selectAll() })
    }
    // Enter in a number field adds, as it does in the name field.
    function acceptNumber(spin) { submit() }

    Connections {
      target: workField.field.contentItem
      function onActiveFocusChanged() { form.selectNumber(workField.field) }
      function onAccepted() { form.acceptNumber(workField.field) }
    }
    Connections {
      target: restField.field.contentItem
      function onActiveFocusChanged() { form.selectNumber(restField.field) }
      function onAccepted() { form.acceptNumber(restField.field) }
    }

    implicitHeight: formRow.implicitHeight
    height: implicitHeight
    // Escape in a field hands the keys back to the panel instead of closing it.
    Keys.onEscapePressed: form.escaped()

    Row {
      id: formRow
      width: parent.width
      spacing: Style.spacing.controlGap

      Column {
        width: parent.width - 2 * (form.numberWidth + formRow.spacing) - (add.width + formRow.spacing)
        spacing: Style.spacing.md

        Text {
          textFormat: Text.PlainText
          text: form.nameLabel
          color: form.dim
          font.family: form.fontFamily
          font.pixelSize: Style.font.bodySmall
        }

        TextField {
          id: nameField
          width: parent.width
          height: workField.field.height
          foreground: form.foreground
          font.family: form.fontFamily
          maximumLength: Model.MAX_NAME
          verticalPadding: 0
          verticalAlignment: TextInput.AlignVCenter
          onAccepted: form.submit()
        }
      }

      NumberField {
        id: workField
        label: form.workLabel
        fieldWidth: form.numberWidth
        foreground: form.foreground
        fontFamily: form.fontFamily
        from: 1
        to: Model.MAX_WORK
        value: 45
      }

      NumberField {
        id: restField
        label: form.restLabel
        fieldWidth: form.numberWidth
        foreground: form.foreground
        fontFamily: form.fontFamily
        from: 0
        to: Model.MAX_REST
        value: 10
      }

      PanelActionButton {
        id: add
        anchors.bottom: parent.bottom
        size: workField.field.height
        bordered: true
        enabled: form.complete
        iconText: form.addIcon
        tooltipText: form.addTip
        foreground: form.foreground
        fontFamily: form.fontFamily
        onClicked: form.submit()
      }
    }
  }

  // The countdowns: one button for each length offered, then a field for any
  // other length with the button that starts it.
  component CountdownBar: Item {
    id: countdowns
    property var lengths: []
    // The length of the countdown that is running, 0 when none is.
    property int current: 0
    property string unit: ""
    property string startIcon: ""
    property string startTip: ""
    property color foreground: Commons.Color.foreground
    property color dim: Qt.darker(foreground, 1.4)
    property string fontFamily: Style.font.family
    readonly property bool editing: ownLength.field.activeFocus || ownLength.field.contentItem.activeFocus
    signal picked(int minutes)
    signal escaped()

    // The typed text becomes the value first: the field itself takes it only
    // on losing the focus.
    function submit() {
      var spin = ownLength.field
      var typed = spin.valueFromText(spin.contentItem.text, spin.locale)
      spin.value = Math.max(spin.from, Math.min(spin.to, isNaN(typed) ? spin.from : typed))
      picked(spin.value)
    }

    Connections {
      target: ownLength.field.contentItem
      // Selected on taking the focus, so typing replaces the number. Later,
      // because the click that gave the focus places the cursor after this.
      function onActiveFocusChanged() {
        Qt.callLater(function() {
          if (ownLength.field.contentItem.activeFocus) ownLength.field.contentItem.selectAll()
        })
      }
      function onAccepted() { countdowns.submit() }
    }

    implicitHeight: ownLength.field.height
    height: implicitHeight
    Keys.onEscapePressed: countdowns.escaped()

    Row {
      id: lengthButtons
      anchors.left: parent.left
      anchors.right: ownTail.left
      anchors.rightMargin: Style.space(12)
      spacing: Style.space(4)

      Repeater {
        model: countdowns.lengths

        Button {
          required property int modelData
          width: Math.floor((lengthButtons.width - lengthButtons.spacing * (countdowns.lengths.length - 1)) / countdowns.lengths.length)
          height: ownLength.field.height
          bordered: true
          selected: countdowns.current === modelData
          text: Commons.I18n.formatNumber(modelData)
          foreground: countdowns.foreground
          fontFamily: countdowns.fontFamily
          onClicked: countdowns.picked(modelData)
        }
      }
    }

    Row {
      id: ownTail
      anchors.right: parent.right
      spacing: Style.space(6)

      NumberField {
        id: ownLength
        fieldWidth: Style.space(64)
        foreground: countdowns.foreground
        fontFamily: countdowns.fontFamily
        from: 1
        to: Model.MAX_WORK
        value: 45
      }

      Text {
        textFormat: Text.PlainText
        anchors.verticalCenter: parent.verticalCenter
        text: countdowns.unit
        color: countdowns.dim
        font.family: countdowns.fontFamily
        font.pixelSize: Style.font.bodySmall
      }

      PanelActionButton {
        size: ownLength.field.height
        bordered: true
        iconText: countdowns.startIcon
        tooltipText: countdowns.startTip
        foreground: countdowns.foreground
        fontFamily: countdowns.fontFamily
        onClicked: countdowns.submit()
      }
    }
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: widget.bar
    text: widget.iconTimer
    // The countdown is text to read, so it takes the size of the clock beside
    // it, not the icon size a bar label has by default. The icon is drawn to
    // the bar's icon size whatever this is.
    fontSize: Style.font.body
    // Always there, so starting a timer moves nothing in the bar: with no
    // timer it is a placeholder of the same width.
    labelText: widget.showCountdown && !vertical ? widget.barText : ""
    slotSize: Style.bar.iconSlot + (labelText !== "" ? Math.ceil(Math.max(clockMetrics.advanceWidth, liveMetrics.advanceWidth)) + Style.space(4) : 0)
    dimmed: widget.paused
    tooltipText: widget.running ? widget.statusText : strings.t("title")
    onPressed: function(buttonCode) {
      if (buttonCode === Qt.RightButton && widget.running) widget.togglePause()
      else if (buttonCode === Qt.MiddleButton && widget.running) widget.stop()
      else widget.toggle()
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: widget
    bar: widget.bar
    open: widget.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(440))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    content: PanelKeyCatcher {
      id: keys
      implicitHeight: column.implicitHeight
      anchors.fill: parent

      // The row the keyboard or the pointer is on.
      property int cursor: 0
      readonly property int rowCount: widget.rows.length
      onRowCountChanged: cursor = Math.max(0, Math.min(cursor, rowCount - 1))

      blocked: ownForm.editing || manualForm.editing || countdownBar.editing || soundPicker.popupOpen

      // A click on a form's heading: opens it, shutting the other, or shuts it.
      function toggleForm(name) {
        widget.openForm = widget.openForm === name ? "" : name
        keys.forceActiveFocus()
      }

      // Enter: begins the planned session, or acts as a click on the row.
      function activateCursor() {
        if (!widget.running && widget.planned) widget.beginSession()
        else widget.activateRow(cursor)
      }


      onMoveRequested: function(dx, dy) {
        if (dy !== 0 && rowCount > 0) cursor = (cursor + dy + rowCount) % rowCount
        else if (dx > 0) widget.addRow(cursor)
        else if (dx < 0) widget.removeRow(cursor)
      }
      onActivateRequested: activateCursor()
      onCloseRequested: widget.close()
      onDeleteRequested: {
        var row = widget.rows[cursor]
        if (row && row.customIndex >= 0) widget.removeCustom(row.customIndex)
      }
      onTabRequested: function(direction) { widget.switchPanel(direction) }
      onTextKey: function(text, modifiers) {
        if (modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier)) return
        if (text === "p" && widget.running) widget.togglePause()
        else if (text === "s" && widget.running) widget.stop()
        else if (text === "n") { widget.openForm = "own"; ownForm.focusName() }
        else if (text === "m") { widget.openForm = "manual"; manualForm.focusName() }
        else if (text === "+" || text === "=") widget.addRow(cursor)
        else if (text === "-") widget.removeRow(cursor)
        else if (text === ">" && widget.running) widget.skip()
        else if (text === "c") widget.clearQueue()
      }

      // The explanation behind the icon in the header. It is drawn in the
      // panel, over the rows under the header, so it cannot land off the panel.
      Rectangle {
        z: 10
        visible: widget.aboutShown
        anchors.right: parent.right
        y: hero.height + Style.space(4)
        width: Math.min(parent.width, Style.space(340))
        height: aboutText.implicitHeight
        color: Commons.Color.tooltip.background
        border.width: 1
        border.color: Commons.Color.tooltip.border

        Text {
          id: aboutText
          textFormat: Text.PlainText
          width: parent.width
          padding: Style.space(10)
          text: strings.t("days.about")
          color: Commons.Color.tooltip.text
          font.family: widget.fontFamily
          font.pixelSize: Style.font.bodySmall
          wrapMode: Text.WordWrap
        }
      }

      Column {
        id: column
        width: parent.width
        spacing: Style.space(12)

        PanelHero {
          id: hero
          width: parent.width
          title: strings.t("title")
          meta: widget.statusText
          foreground: widget.foreground
          fontFamily: widget.fontFamily
          iconOpacity: widget.paused ? 0.5 : 1.0
          // How the time is counted, shown while the pointer is on the icon.
          trailingControl: Component {
            Item {
              width: aboutIcon.implicitWidth + Style.space(12)
              height: aboutIcon.implicitHeight + Style.space(12)

              Text {
                id: aboutIcon
                textFormat: Text.PlainText
                anchors.centerIn: parent
                text: widget.iconInfo
                color: widget.foreground
                opacity: aboutMouse.containsMouse ? 1.0 : 0.6
                font.family: widget.fontFamily
                font.pixelSize: Style.font.icon
              }

              MouseArea {
                id: aboutMouse
                anchors.fill: parent
                hoverEnabled: true
                onContainsMouseChanged: widget.aboutShown = containsMouse
              }
            }
          }
          iconComponent: Component {
            Text {
              textFormat: Text.PlainText
              text: widget.iconTimer
              color: widget.foreground
              font.family: widget.fontFamily
              font.pixelSize: Style.font.display
            }
          }
        }

        // The running timer: the time left, and what can be done with it.
        Item {
          width: parent.width
          visible: widget.running
          implicitHeight: Math.max(bigClock.implicitHeight, actions.implicitHeight)
          height: implicitHeight

          Text {
            id: bigClock
            textFormat: Text.PlainText
            anchors.left: parent.left
            anchors.verticalCenter: parent.verticalCenter
            text: widget.clockText
            color: widget.foreground
            opacity: widget.paused ? 0.5 : 1.0
            font.family: widget.fontFamily
            font.pixelSize: Style.font.displayLarge
            font.bold: true
          }

          Row {
            id: actions
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.spacing.controlGap

            Button {
              bordered: true
              foreground: widget.foreground
              fontFamily: widget.fontFamily
              iconText: widget.paused ? widget.iconPlay : widget.iconPause
              text: widget.paused ? strings.t("action.resume") : strings.t("action.pause")
              onClicked: widget.togglePause()
            }

            Button {
              visible: widget.planned
              bordered: true
              foreground: widget.foreground
              fontFamily: widget.fontFamily
              iconText: widget.iconNext
              tooltipText: strings.t("action.next")
              onClicked: widget.skip()
            }

            Button {
              bordered: true
              foreground: widget.foreground
              fontFamily: widget.fontFamily
              iconText: widget.iconStop
              text: widget.resting ? strings.t("action.endRest") : strings.t("action.stop")
              onClicked: widget.stop()
            }
          }
        }

        PanelSeparator { foreground: widget.foreground }

        PanelSectionHeader {
          text: strings.t("section.timers")
          foreground: widget.foreground
          fontFamily: widget.fontFamily
        }

        Column {
          width: parent.width
          // One pixel for the rule; the rows fill everything else, so the
          // highlight reaches from rule to rule.
          spacing: 1

          Repeater {
            model: widget.rows

            CursorSurface {
              id: timerRow
              required property var modelData
              required property int index
              readonly property bool own: modelData.customIndex >= 0
              readonly property int count: Model.queueCount(widget.store, modelData)
              readonly property bool isRunning: widget.running && widget.timer.preset === modelData.preset
                && (modelData.preset !== "" || widget.timer.name === modelData.name)

              width: parent.width
              implicitHeight: Math.max(labels.implicitHeight, stepper.implicitHeight) + Style.space(14)
              height: implicitHeight
              foreground: widget.foreground
              hasCursor: keys.cursor === index
              current: isRunning

              // A rule between this timer and the one above, in the gap.
              PanelSeparator {
                visible: timerRow.index > 0
                y: -1
                foreground: widget.foreground
              }

              MouseArea {
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onEntered: keys.cursor = timerRow.index
                onClicked: { keys.cursor = timerRow.index; widget.activateRow(timerRow.index) }
              }

              // How many of this timer are in the session.
              Row {
                id: stepper
                anchors.right: parent.right
                anchors.rightMargin: Style.space(6)
                anchors.verticalCenter: parent.verticalCenter
                spacing: Style.space(2)

                PanelActionButton {
                  enabled: timerRow.count > 0
                  iconText: widget.iconMinus
                  tooltipText: strings.t("action.fewer")
                  foreground: widget.foreground
                  fontFamily: widget.fontFamily
                  onHovered: function(isHovered) { if (isHovered) keys.cursor = timerRow.index }
                  onClicked: widget.removeRow(timerRow.index)
                }

                Text {
                  textFormat: Text.PlainText
                  anchors.verticalCenter: parent.verticalCenter
                  width: Style.space(18)
                  horizontalAlignment: Text.AlignHCenter
                  text: Commons.I18n.formatNumber(timerRow.count)
                  color: widget.foreground
                  opacity: timerRow.count > 0 ? 1.0 : 0.45
                  font.family: widget.fontFamily
                  font.pixelSize: Style.font.body
                  font.bold: timerRow.count > 0
                }

                PanelActionButton {
                  enabled: widget.queue.length < Model.MAX_QUEUE
                  iconText: widget.iconPlus
                  tooltipText: strings.t("action.more")
                  foreground: widget.foreground
                  fontFamily: widget.fontFamily
                  onHovered: function(isHovered) { if (isHovered) keys.cursor = timerRow.index }
                  onClicked: widget.addRow(timerRow.index)
                }
              }

              Item {
                id: labels
                anchors.left: parent.left
                anchors.leftMargin: Style.spacing.rowPaddingX
                anchors.right: aside.left
                anchors.rightMargin: Style.space(6)
                anchors.verticalCenter: parent.verticalCenter
                implicitHeight: Math.max(nameText.implicitHeight, specText.implicitHeight)
                height: implicitHeight

                Text {
                  id: nameText
                  textFormat: Text.PlainText
                  anchors.left: parent.left
                  anchors.right: specText.left
                  anchors.rightMargin: Style.space(8)
                  text: widget.rowName(timerRow.modelData)
                  color: widget.foreground
                  font.family: widget.fontFamily
                  font.pixelSize: Style.font.body
                  font.bold: true
                  elide: Text.ElideRight
                }

                // One column for every row, text from its left edge.
                Text {
                  id: specText
                  textFormat: Text.PlainText
                  anchors.right: parent.right
                  anchors.baseline: nameText.baseline
                  width: Math.ceil(specMetrics.advanceWidth)
                  text: widget.rowSpec(timerRow.modelData)
                  color: widget.foreground
                  font.family: widget.fontFamily
                  font.pixelSize: Style.font.bodySmall
                }
              }

              // One place left of the count: the research behind a built-in
              // timer, or the cross that removes one of the user's own.
              Item {
                id: aside
                anchors.right: stepper.left
                anchors.rightMargin: Style.space(6)
                anchors.verticalCenter: parent.verticalCenter
                width: remove.width
                height: remove.height

                PanelActionButton {
                  visible: !timerRow.own
                  iconText: widget.iconInfo
                  tooltipText: strings.t("action.research")
                  foreground: widget.foreground
                  fontFamily: widget.fontFamily
                  onHovered: function(isHovered) { if (isHovered) keys.cursor = timerRow.index }
                  onClicked: widget.openSource(timerRow.index)
                }

                PanelActionButton {
                  id: remove
                  visible: timerRow.own
                  iconText: widget.iconRemove
                  tooltipText: strings.t("action.remove")
                  foreground: widget.foreground
                  hoverColor: widget.bar ? widget.bar.urgent : Commons.Color.urgent
                  fontFamily: widget.fontFamily
                  onHovered: function(isHovered) { if (isHovered) keys.cursor = timerRow.index }
                  onClicked: widget.removeCustom(timerRow.modelData.customIndex)
                }
              }
            }
          }
        }

        // The session: what is planned or still to come, how long it takes,
        // and the buttons to begin it or to empty it.
        Item {
          width: parent.width
          visible: widget.planned
          implicitHeight: Math.max(planLabels.implicitHeight, planActions.implicitHeight)
          height: implicitHeight

          Column {
            id: planLabels
            anchors.left: parent.left
            anchors.right: planActions.left
            anchors.rightMargin: Style.space(10)
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(2)

            Text {
              textFormat: Text.PlainText
              width: parent.width
              text: (widget.running ? strings.t("plan.running") : strings.t("plan.idle")).arg(widget.queueText)
              color: widget.foreground
              font.family: widget.fontFamily
              font.pixelSize: Style.font.body
              wrapMode: Text.WordWrap
            }

            Text {
              textFormat: Text.PlainText
              width: parent.width
              text: widget.sessionText
              color: widget.dim
              font.family: widget.fontFamily
              font.pixelSize: Style.font.caption
              elide: Text.ElideRight
            }
          }

          Row {
            id: planActions
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.spacing.controlGap

            Button {
              visible: !widget.running
              bordered: true
              foreground: widget.foreground
              fontFamily: widget.fontFamily
              iconText: widget.iconPlay
              text: strings.t("action.start")
              onClicked: widget.beginSession()
            }

            PanelActionButton {
              anchors.verticalCenter: parent.verticalCenter
              iconText: widget.iconRemove
              tooltipText: strings.t("action.clear")
              foreground: widget.foreground
              fontFamily: widget.fontFamily
              onClicked: widget.clearQueue()
            }
          }
        }

        PanelSeparator { foreground: widget.foreground }

        // Countdowns: act alone, with no rest, counted like any interval.
        PanelSectionHeader {
          text: strings.t("section.countdown")
          foreground: widget.foreground
          fontFamily: widget.fontFamily
        }

        CountdownBar {
          id: countdownBar
          width: parent.width
          lengths: Model.COUNTDOWNS
          current: widget.countdownRunning
          unit: strings.t("countdown.unit")
          startIcon: widget.iconPlay
          startTip: strings.t("countdown.start")
          foreground: widget.foreground
          dim: widget.dim
          fontFamily: widget.fontFamily
          onEscaped: keys.forceActiveFocus()
          onPicked: function(minutes) {
            widget.activateCountdown(minutes)
            keys.forceActiveFocus()
          }
        }

        // The open timer: act alone until it is stopped, then one interval.
        Button {
          width: parent.width
          height: countdownBar.height
          bordered: true
          selected: widget.openRunning
          text: strings.t("preset.open")
          foreground: widget.foreground
          fontFamily: widget.fontFamily
          onClicked: widget.activateOpen()
        }

        PanelSeparator { foreground: widget.foreground }

        // Two forms, shut until their heading is clicked, one open at a time.
        Column {
          width: parent.width

          FoldHeader {
            width: parent.width
            text: strings.t("section.own")
            expanded: widget.openForm === "own"
            iconOpen: widget.iconOpen
            iconClosed: widget.iconClosed
            foreground: widget.foreground
            fontFamily: widget.fontFamily
            onClicked: keys.toggleForm("own")
          }

          Fold {
            width: parent.width
            expanded: widget.openForm === "own"

            EntryForm {
              id: ownForm
              width: parent.width
              nameLabel: strings.t("field.name")
              workLabel: strings.t("field.work")
              restLabel: strings.t("field.rest")
              addIcon: widget.iconPlus
              addTip: strings.t("action.add")
              canAdd: widget.custom.length < Model.MAX_CUSTOM
              foreground: widget.foreground
              dim: widget.dim
              fontFamily: widget.fontFamily
              onEscaped: keys.forceActiveFocus()
              onSubmitted: function(name, work, rest) {
                if (!widget.addCustom(name, work, rest)) return
                clearName()
                keys.forceActiveFocus()
              }
            }
          }
        }

        Column {
          width: parent.width

          FoldHeader {
            width: parent.width
            text: strings.t("section.manual")
            expanded: widget.openForm === "manual"
            iconOpen: widget.iconOpen
            iconClosed: widget.iconClosed
            foreground: widget.foreground
            fontFamily: widget.fontFamily
            onClicked: keys.toggleForm("manual")
          }

          Fold {
            width: parent.width
            expanded: widget.openForm === "manual"

            EntryForm {
              id: manualForm
              width: parent.width
              nameLabel: strings.t("field.what")
              workLabel: strings.t("field.work")
              restLabel: strings.t("field.rest")
              addIcon: widget.iconPlus
              addTip: strings.t("action.record")
              nameNeeded: false
              foreground: widget.foreground
              dim: widget.dim
              fontFamily: widget.fontFamily
              onEscaped: keys.forceActiveFocus()
              onSubmitted: function(name, work, rest) {
                if (!widget.addManual(name, work, rest)) return
                clearName()
                keys.forceActiveFocus()
              }
            }

            // The day the time goes to: today, or one stepped to here.
            Item {
              width: parent.width
              implicitHeight: dayPicker.implicitHeight
              height: implicitHeight

              Text {
                textFormat: Text.PlainText
                anchors.left: parent.left
                anchors.right: dayPicker.left
                anchors.rightMargin: Style.space(8)
                anchors.verticalCenter: parent.verticalCenter
                text: strings.t("manual.day")
                color: widget.dim
                font.family: widget.fontFamily
                font.pixelSize: Style.font.bodySmall
                elide: Text.ElideRight
              }

              Row {
                id: dayPicker
                anchors.right: parent.right
                spacing: Style.space(2)

                PanelActionButton {
                  iconText: widget.iconBack
                  tooltipText: strings.t("manual.earlier")
                  foreground: widget.foreground
                  fontFamily: widget.fontFamily
                  onClicked: widget.stepManualDay(-1)
                }

                Text {
                  textFormat: Text.PlainText
                  anchors.verticalCenter: parent.verticalCenter
                  width: Style.space(110)
                  horizontalAlignment: Text.AlignHCenter
                  text: widget.manualDayText
                  color: widget.foreground
                  font.family: widget.fontFamily
                  font.pixelSize: Style.font.body
                }

                PanelActionButton {
                  enabled: widget.manualDay !== widget.todayKey
                  iconText: widget.iconClosed
                  tooltipText: strings.t("manual.later")
                  foreground: widget.foreground
                  fontFamily: widget.fontFamily
                  onClicked: widget.stepManualDay(1)
                }
              }
            }
          }
        }

        // The sound a phase ends with. Picking one plays it.
        Item {
          width: parent.width
          implicitHeight: soundPicker.implicitHeight
          height: implicitHeight

          PanelSectionHeader {
            anchors.left: parent.left
            anchors.verticalCenter: parent.verticalCenter
            text: strings.t("section.sound")
            foreground: widget.foreground
            fontFamily: widget.fontFamily
          }

          Dropdown {
            id: soundPicker
            anchors.right: parent.right
            width: Style.space(170)
            showLabel: false
            options: widget.soundOptions
            value: widget.sound === "" ? "none" : widget.sound
            foreground: widget.foreground
            fontFamily: widget.fontFamily
            onChanged: function(value) { widget.chooseSound(value) }
            onPopupOpenChanged: if (!popupOpen) keys.forceActiveFocus()
          }
        }

        PanelSeparator { foreground: widget.foreground }

        PanelSectionHeader {
          text: strings.t("section.days")
          foreground: widget.foreground
          fontFamily: widget.fontFamily
        }

        // The days in a window of one height, the seven rows. A click on a
        // day lists its intervals under it, and the window scrolls: the panel
        // keeps its height.
        Item {
          id: daysWindow
          readonly property real rowHeight: Math.ceil(dayMetrics.height)
          width: parent.width
          height: 7 * rowHeight + 6 * Style.space(4)

          FontMetrics {
            id: dayMetrics
            font.family: widget.fontFamily
            font.pixelSize: Style.font.body
          }

          Flickable {
            id: daysView
            anchors.fill: parent
            contentHeight: daysColumn.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            // An opened day slides open and the one before it slides shut,
            // while the window scrolls to where it will rest, all in one
            // time and one curve so the three stay in step.
            readonly property int slideTime: Style.duration(180)

            // Brings an opened day to where all of it shows, or to the top
            // when it is longer than the window. Worked out from where the
            // rows will be once the slide is over: one day open, the rest shut.
            function reveal(item) {
              var step = daysWindow.rowHeight + daysColumn.spacing
              var top = item.index * step
              var bottom = top + daysWindow.rowHeight + item.detailTarget
              var most = Math.max(0, widget.days.length * step - daysColumn.spacing + item.detailTarget - height)
              var to = contentY
              if (bottom - to > height) to = Math.min(top, Math.max(0, bottom - height))
              if (top < to) to = top
              to = Math.max(0, Math.min(to, most))
              scrollSlide.stop()
              if (to === contentY) return
              scrollSlide.from = contentY
              scrollSlide.to = to
              scrollSlide.start()
            }
            function keepInside() {
              if (scrollSlide.running) return
              contentY = Math.max(0, Math.min(contentY, Math.max(0, contentHeight - height)))
            }
            onContentHeightChanged: keepInside()

            NumberAnimation {
              id: scrollSlide
              target: daysView
              property: "contentY"
              duration: daysView.slideTime
              easing.type: Easing.OutCubic
              onStopped: daysView.keepInside()
            }

            Column {
              id: daysColumn
              width: parent.width
              spacing: Style.space(4)

              Repeater {
                model: widget.days

                Column {
                  id: dayRow
                  required property var modelData
                  required property int index
                  readonly property bool today: index === 0
                  readonly property bool empty: modelData.intervals === 0
                  readonly property bool hasTime: modelData.total > 0
                  readonly property bool expanded: widget.openDay === modelData.key
                  // The height the list of intervals takes when open,
                  // with the gap above it.
                  readonly property real detailTarget: expanded ? dayDetail.implicitHeight + Style.space(4) : 0
                  onExpandedChanged: if (expanded) Qt.callLater(daysView.reveal, dayRow)

                  width: parent.width

                  Item {
                    width: parent.width
                    implicitHeight: daysWindow.rowHeight
                    height: implicitHeight
                    opacity: dayRow.empty && !dayRow.today ? 0.55 : 1.0

                    Rectangle {
                      anchors.fill: parent
                      anchors.topMargin: -Style.space(2)
                      anchors.bottomMargin: -Style.space(2)
                      visible: dayMouse.containsMouse
                      color: widget.foreground
                      opacity: 0.08
                    }

                    MouseArea {
                      id: dayMouse
                      anchors.fill: parent
                      hoverEnabled: true
                      cursorShape: Qt.PointingHandCursor
                      onClicked: widget.openDay = dayRow.expanded ? "" : dayRow.modelData.key
                    }

                    Text {
                      id: dayName
                      textFormat: Text.PlainText
                      anchors.left: parent.left
                      anchors.verticalCenter: parent.verticalCenter
                      text: widget.dayLabel(dayRow.modelData, dayRow.today)
                      color: widget.foreground
                      font.family: widget.fontFamily
                      font.pixelSize: Style.font.body
                      font.bold: dayRow.today
                    }

                    Text {
                      textFormat: Text.PlainText
                      anchors.left: dayName.right
                      anchors.leftMargin: Style.space(6)
                      anchors.verticalCenter: parent.verticalCenter
                      text: dayRow.expanded ? widget.iconOpen : widget.iconClosed
                      color: widget.dim
                      font.family: widget.fontFamily
                      font.pixelSize: Style.font.body
                    }

                    Text {
                      textFormat: Text.PlainText
                      anchors.right: dayTime.left
                      anchors.rightMargin: Style.space(12)
                      anchors.verticalCenter: parent.verticalCenter
                      text: strings.tn("intervals", dayRow.modelData.intervals).arg(Commons.I18n.formatNumber(dayRow.modelData.intervals))
                      color: widget.dim
                      font.family: widget.fontFamily
                      font.pixelSize: Style.font.body
                    }

                    Text {
                      id: dayTime
                      textFormat: Text.PlainText
                      anchors.right: parent.right
                      anchors.verticalCenter: parent.verticalCenter
                      width: Style.space(96)
                      horizontalAlignment: Text.AlignRight
                      text: widget.durationText(dayRow.modelData.total)
                      color: widget.foreground
                      font.family: widget.fontFamily
                      font.pixelSize: Style.font.body
                      font.bold: dayRow.today
                    }
                  }

                  // The intervals of the day: when each ran and what was counted.
                  // It slides open and shut; the rows stay until it is shut.
                  Item {
                    id: dayReveal
                    width: parent.width
                    height: dayRow.detailTarget
                    visible: height > 0
                    clip: true
                    Behavior on height {
                      NumberAnimation { duration: daysView.slideTime; easing.type: Easing.OutCubic }
                    }

                    TextMetrics {
                      id: entryTimeMetrics
                      font.family: widget.fontFamily
                      font.pixelSize: Style.font.bodySmall
                      text: widget.longestText(entryRows.model, widget.entryTimes)
                    }

                    TextMetrics {
                      id: entrySpecMetrics
                      font.family: widget.fontFamily
                      font.pixelSize: Style.font.bodySmall
                      text: widget.longestText(entryRows.model, widget.entrySpec)
                    }

                    Column {
                      id: dayDetail
                      y: Style.space(4)
                      width: parent.width
                      spacing: Style.space(3)

                      Repeater {
                        id: entryRows
                        model: dayRow.expanded || dayReveal.height > 0 ? dayRow.modelData.log : []

                        Item {
                          id: entryRow
                          required property var modelData
                          width: parent.width
                          implicitHeight: entryTime.implicitHeight
                          height: implicitHeight
                          // One cut short is dimmer: its minutes count, the interval does not.
                          opacity: modelData.done ? 1.0 : 0.6

                          Text {
                            id: entryTime
                            textFormat: Text.PlainText
                            anchors.left: parent.left
                            anchors.leftMargin: Style.space(12)
                            width: Math.ceil(entryTimeMetrics.advanceWidth)
                            text: widget.entryTimes(entryRow.modelData)
                            color: widget.dim
                            font.family: widget.fontFamily
                            font.pixelSize: Style.font.bodySmall
                          }

                          Text {
                            textFormat: Text.PlainText
                            anchors.left: entryTime.right
                            anchors.leftMargin: Style.space(12)
                            anchors.right: entrySpecText.left
                            anchors.rightMargin: Style.space(8)
                            text: widget.rowName(entryRow.modelData)
                            color: widget.foreground
                            font.family: widget.fontFamily
                            font.pixelSize: Style.font.bodySmall
                            elide: Text.ElideRight
                          }

                          Text {
                            id: entrySpecText
                            textFormat: Text.PlainText
                            anchors.right: parent.right
                            width: Math.ceil(entrySpecMetrics.advanceWidth)
                            text: widget.entrySpec(entryRow.modelData)
                            color: widget.foreground
                            font.family: widget.fontFamily
                            font.pixelSize: Style.font.bodySmall
                          }
                        }
                      }

                      // A day with no time still opens, so time can be typed in for it.
                      Text {
                        textFormat: Text.PlainText
                        visible: !dayRow.hasTime
                        x: Style.space(12)
                        text: strings.t("days.none")
                        color: widget.dim
                        font.family: widget.fontFamily
                        font.pixelSize: Style.font.bodySmall
                      }

                      Item {
                        visible: dayRow.modelData.unlisted >= 30
                        width: parent.width
                        implicitHeight: unlistedText.implicitHeight
                        height: implicitHeight

                        Text {
                          id: unlistedText
                          textFormat: Text.PlainText
                          anchors.left: parent.left
                          anchors.leftMargin: Style.space(12)
                          text: strings.t("days.unlisted")
                          color: widget.dim
                          font.family: widget.fontFamily
                          font.pixelSize: Style.font.bodySmall
                        }

                        Text {
                          textFormat: Text.PlainText
                          anchors.right: parent.right
                          text: widget.durationText(dayRow.modelData.unlisted)
                          color: widget.dim
                          font.family: widget.fontFamily
                          font.pixelSize: Style.font.bodySmall
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          // Where the window is in the list, shown only when there is more
          // than fits; it sits in the margin, beside the text.
          Rectangle {
            visible: daysView.contentHeight > daysView.height + 1
            x: parent.width + Style.space(4)
            width: 2
            y: daysView.height * daysView.contentY / daysView.contentHeight
            height: daysView.height * daysView.height / daysView.contentHeight
            color: widget.foreground
            opacity: 0.35
          }
        }
      }
    }
  }
}
