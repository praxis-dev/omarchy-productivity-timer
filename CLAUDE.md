# Productivity timer (Omarchy plugin `praxis-dev.productivity-timer`)

Public, open source. Keep personal details out of code, tests, commits and the
preview image.

- `Timer.js`: the timer and the statistics as plain functions over one store
  object; tested with `node --test`
- `Panel.qml`: the bar icon with the countdown, the panel, the store file, the
  notifications, the IPC
- `i18n/`: every user-facing string

## Rules

- The store is `$XDG_STATE_HOME/omarchy-productivity-timer/state.json`. The bar
  draws one widget per monitor; each reads and follows that file, so every
  change goes through `commit()` and nothing is kept only in memory.
- A phase end may be seen by several widgets at once. `Model.advance` gives the
  same result for the same store, and the notification is sent by whichever
  widget first makes the marker directory in `$XDG_RUNTIME_DIR`.
- An interval is counted when its work runs to the end, never before. A phase
  cut short (stop, skip, another timer started) adds the time spent, rounded
  to the minute, through `recordSpent`, and no interval.
- The bar slot keeps one width with and without a timer (the phase word padded to the longer one; `--:--` when idle),
  so starting or ending a timer moves nothing in the bar or the panel.
- Every day is kept for good: nothing in the code may drop or trim
  `store.days`.
- `store.log` has one line per interval for each day (when it ran, the act
  and rest counted, whether it counted as an interval). It is kept for good
  like the days, and every change to a day goes through `addToDay`, which
  writes both. Days from before the log have totals only (`unlisted`).
- The days are in a window of one height (the seven rows) that scrolls. A
  click on a day lists its intervals under it, one day at a time; opening a
  day must not change the height of the panel. A day with no time opens
  as well, so time can be typed in for it.
- Time typed in goes through `Model.addManual`: one interval on the day
  picked in the form (`pickedDay`: today, a day stepped to with
  `Model.shiftDay`, or the day opened in the list), its log line marked `manual` (the field is absent on every other
  line). It refuses a day past 24 hours, because `parseStore` drops a day
  whose totals are out of range.
- The two forms under the timers (own timer, time typed in) are shut until
  their heading is clicked, one open at a time (`openForm`), and slide like a
  day's intervals. The components declared in `Panel.qml` take everything
  they show as properties.
- The session is `store.queue`, in the order the user added to it. The same
  queue is the plan while nothing runs. An empty queue is left out of the file.
- A countdown is act alone with no rest, kept under the preset id
  `countdown` (`Model.COUNTDOWN`) with any length; it is not in `PRESETS` and
  has no row in the timer list. Two countdowns are the same when their length
  is. It is counted like any interval and is never repeated.
- The open timer ("Till I stop") is kept under the preset id `open`
  (`Model.OPEN`) as a countdown of `MAX_WORK` minutes, so pause, sleep and the
  file work as for any timer; the bar and the panel show `Model.elapsed`, not
  the time left. It is the one exception to the counting rule: cut short
  (stop, skip, another timer started) it counts as one interval through
  `recordSpent`. It is never repeated, and a session with one in it shows no
  end time.
- The sounds are `sounds/<id>.wav` for every id in `Model.SOUNDS`, written by
  `tools/make-sounds.py` and committed; change the script, not the files. The
  `sound` setting is one of the ids or `none`. The sound is played by the
  same command that sends the notification, behind the same marker, so it is
  heard once; it does not depend on `notify`.
- The bar and the panel show one icon in work and in rest; the phase is in the
  words, not in a second icon.
- An update must never interrupt a running timer or lose a day. The timer
  lives in the store file as wall-clock times, so a rebuilt widget carries on
  from it. Keep it so:
  - the widget writes nothing until it has read the file (`loaded`);
  - a new version must read the file an older one wrote: `V1_FILE` in the
    tests is that file, and its tests must keep passing unchanged. Add fields
    with a default; never rename or repurpose one;
  - before `omarchy restart shell` on a machine in use, check `state` and copy
    the store file aside; after it, check the timer is still running with the
    same `endsAt`.
- Timer names come from the user and from a file: every `Text` sets
  `textFormat: Text.PlainText`, and names reach commands only as arguments.
- The user's own timers are the `custom` widget setting, in minutes.
- Do not name a property after an `Item` one (`left`, `top`, `state`): the
  widget fails to load with "Cannot override FINAL property".
- Never edit `/usr/share/omarchy`.
- QML and JS changes need `omarchy restart shell`; the symlinked folder is not
  reliably hot-reloaded.

## Checks

```bash
node --test tests/ && omarchy plugin validate .
omarchy-shell praxis-dev.productivity-timer state
```

`start` and `stop` replace whatever is running. Run them as a check only when
`state` says nothing is running; never against a timer the user started.

`omarchy plugin validate` rejects the symlink in `~/.config/omarchy/plugins`;
run it on this folder.
