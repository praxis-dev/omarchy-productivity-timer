# Productivity timer for Omarchy

A work and rest timer in the Omarchy bar. Pick an interval, the countdown runs
beside the icon, a notification tells you when to rest and when the rest is
over, and the panel keeps a daily count of intervals and productive time.

The built-in intervals come from research, not from taste:

- **Pomodoro, 25 / 5.** Fixed short breaks gave students a better mood and the
  same work done in less time than breaks they chose themselves.
- **52 / 17.** The rhythm of the most productive tenth of office workers in
  DeskTime's time-tracking data.
- **Ultradian, 90 / 20.** The body's roughly 90-minute rest-activity cycle,
  and the session length expert performers practise in.

Studies agree that regular breaks help; none shows that one exact number beats
the others. Details and sources are under [Timers](#timers) and
[Sources](#sources).

![The panel under the bar: a running 52 / 17 timer, the list of timers, and the last 7 days](preview.png)

## Timers

| Timer | Work | Rest | Where it comes from |
|-------|------|------|---------------------|
| Pomodoro | 25 min | 5 min | Francesco Cirillo's technique. In a study of students over one day of real study, fixed breaks (24 minutes of work, 6 of rest) gave a better mood and the same work done in less time than breaks the students chose themselves (Biwer et al., 2023). |
| 52 / 17 | 52 min | 17 min | DeskTime's 2014 analysis of its own time-tracking data: the most productive tenth of users worked about 52 minutes and then broke for about 17. DeskTime's later repeats gave other numbers (112 / 26 in 2021, 75 / 33 in 2025). |
| Ultradian | 90 min | 20 min | Kleitman's basic rest-activity cycle of roughly 90 minutes, and Ericsson's finding that expert performers practise in sessions of about that length (Ericsson, Krampe and Tesch-Römer, 1993). |

What the research supports firmly is that regular breaks help wellbeing and,
less strongly, performance (Albulescu et al., 2022, a meta-analysis of
micro-breaks). No study shows that one of these exact numbers beats the
others, so pick the one you keep to. You can add up to 20 timers of your own
in the panel: a name, minutes of work, minutes of rest (0 for none).

## What is counted

- One interval is one work period that ran to its end. Stop it early and
  nothing is counted.
- Productive time is the work plus the rest of every finished interval. Rest
  you cut short counts for as long as you took.
- The panel shows today and the six days before. About 400 days are kept in
  `~/.local/state/omarchy-productivity-timer/state.json`; nothing leaves your
  machine.
- If the machine sleeps during work, the timer is paused at the moment it
  fell asleep. Rest keeps running through sleep.

## Install

```bash
omarchy plugin add https://github.com/praxis-dev/omarchy-productivity-timer --enable
```

Needs Omarchy 4 with its shell. To put it right of the clock:

```bash
omarchy bar move praxis-dev.productivity-timer --section centerEnd --index 0
```

## Use

- Click the icon: the panel. Click a timer to start it.
- Right-click the icon: pause or resume. Middle-click: stop.
- In the panel: Up/Down or j/k choose a timer, Enter starts it, `p` pauses,
  `s` stops, `n` goes to the name field, `x` removes one of your own timers.

```bash
omarchy-shell praxis-dev.productivity-timer start pomodoro   # or desktime, ultradian, or your timer's name
omarchy-shell praxis-dev.productivity-timer pause
omarchy-shell praxis-dev.productivity-timer resume
omarchy-shell praxis-dev.productivity-timer stop
omarchy-shell praxis-dev.productivity-timer state            # as JSON
omarchy-shell praxis-dev.productivity-timer toggle           # the panel
```

## Settings

In the bar's widget settings, or with `omarchy bar set praxis-dev.productivity-timer <key> <value> --json`:

| Key | Default | Meaning |
|-----|---------|---------|
| `showCountdown` | `true` | Show the countdown in the bar while a timer runs |
| `repeat` | `false` | Start the next interval by itself when the rest ends |
| `notify` | `true` | Show a notification when work ends and when rest ends |
| `custom` | none | Your own timers, written by the panel: `[{"name": "Deep work", "work": 45, "rest": 15}]` |

## Remove

```bash
omarchy plugin remove praxis-dev.productivity-timer
rm -r ~/.local/state/omarchy-productivity-timer   # the statistics
```

## Sources

- Cirillo, F. (2006). *The Pomodoro Technique.*
- Biwer, F. et al. (2023). Understanding effort regulation: Comparing 'Pomodoro' breaks and self-regulated breaks. *British Journal of Educational Psychology*. [doi:10.1111/bjep.12593](https://doi.org/10.1111/bjep.12593)
- DeskTime (2014, repeated 2021 and 2025). [Does the 52-17 rule really hold up?](https://desktime.com/blog/17-52-ratio-most-productive-people)
- Kleitman, N. (1982). Basic rest-activity cycle: 22 years later. *Sleep*, 5(4).
- Ericsson, K. A., Krampe, R. T. and Tesch-Römer, C. (1993). The role of deliberate practice in the acquisition of expert performance. *Psychological Review*, 100(3).
- Albulescu, P. et al. (2022). "Give me a break!" A systematic review and meta-analysis on the efficacy of micro-breaks for increasing well-being and performance. *PLOS ONE*, 17(8).

## Develop

```bash
node --test tests/ && omarchy plugin validate .
```

## License

MIT
