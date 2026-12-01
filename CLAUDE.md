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
- An interval is counted when its work runs to the end, never before.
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
omarchy-shell praxis-dev.productivity-timer start pomodoro
omarchy-shell praxis-dev.productivity-timer state
omarchy-shell praxis-dev.productivity-timer stop
```

`omarchy plugin validate` rejects the symlink in `~/.config/omarchy/plugins`;
run it on this folder.
