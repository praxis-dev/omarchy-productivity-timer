# Productivity timer for Omarchy

An act and rest timer in the Omarchy bar. Pick an interval, or line up a
session of several, of different kinds if you like. The countdown runs beside
the icon, a notification tells you when to rest and when the rest is over, and
the panel keeps a daily count of intervals and productive time.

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

![The panel under the bar: a running Pomodoro, the timers with a count beside each, the rest of the session, and the last 7 days with today's intervals listed](preview.png)

## Timers

| Timer | Act | Rest | Where it comes from |
|-------|------|------|---------------------|
| Pomodoro | 25 min | 5 min | Francesco Cirillo's technique. In a study of students over one day of real study, fixed breaks (24 minutes of work, 6 of rest) gave a better mood and the same work done in less time than breaks the students chose themselves (Biwer et al., 2023). |
| 52 / 17 | 52 min | 17 min | DeskTime's 2014 analysis of its own time-tracking data: the most productive tenth of users worked about 52 minutes and then broke for about 17. DeskTime's later repeats gave other numbers (112 / 26 in 2021, 75 / 33 in 2025). |
| Ultradian | 90 min | 20 min | Kleitman's basic rest-activity cycle of roughly 90 minutes, and Ericsson's finding that expert performers practise in sessions of about that length (Ericsson, Krampe and Tesch-Römer, 1993). |

What the research supports firmly is that regular breaks help wellbeing and,
less strongly, performance (Albulescu et al., 2022, a meta-analysis of
micro-breaks). No study shows that one of these exact numbers beats the
others, so pick the one you keep to. You can add up to 20 timers of your own
in the panel: click **Your own timer** to open its form, then give a name,
minutes of act, minutes of rest (0 for none).

The **i** beside a built-in timer opens the one article that best supports the
method: Biwer et al. for Pomodoro, DeskTime's analysis for 52 / 17, Kleitman
for Ultradian.

## Countdown timers

Under the timers is a row of countdowns: 5, 10, 15, 20, 25 and 30 minutes,
and a field for any other length with a start button beside it. A countdown
is act alone, with no rest. It is counted like every other timer: run to its
end it is one interval, cut short it adds the minutes spent. A click starts it
at once when nothing runs; while an interval runs it adds it to the end of
the session. A countdown is not started again by the `repeat` setting.

## Till I stop

Under the countdowns is **Till I stop**: a timer with no set length. It shows
the time spent, not the time left, and runs until you stop it (or skip to the
next interval); then it counts as one interval of the minutes it ran. Paused
time is left out. Stopped within half a minute it counts nothing. A click
starts it at once when nothing runs; while another interval runs it adds it
to the end of the session, and a click on it while it runs ends it. It ends
by itself after 600 minutes, the longest a timer can be.

## Sounds

The end of act and the end of rest can each be marked with a sound, picked
under **Sound at the end** in the panel: Ping, Bell, Chime or Glass,
or none, which is the default. Picking one plays it. The sounds are
short tones that fade in and away, made from sines by `tools/make-sounds.py`; none
is sampled or downloaded. They play through `pw-play`, or `paplay` without it,
at the system volume, and do not depend on the `notify` setting.

## Sessions

Each timer has a count on its right. Plus adds one of that timer to the end of
the session, minus takes the last one out, so the session runs in the order
you built it: two Pomodoros, then your own 45 / 15, then an Ultradian. Under
the list the panel shows the order, how long it all takes and the time it
ends at. Start begins it, and each interval starts by itself when the rest of
the one before ends.

While a session runs you can keep adding to it or taking from it. The skip
button goes to the next interval; Stop ends the whole session.

A click on a timer's name starts it. With no count set it starts that one
timer at once. With a count set by plus it starts the session, so the timer
runs that many times. While an interval runs, a click adds one to the session
instead, so it never cuts the running interval short.

## What is counted

- One interval is one act period that ran to its end.
- Productive time is the act plus the rest of every interval.
- Act or rest you cut short, by stopping, skipping or starting another
  timer, counts for the time you actually spent, rounded to the minute. It
  adds to the day's productive time and not to its intervals. Paused time is
  never counted.
- The panel shows today and the six days before. Click a day to list its
  intervals under it: when each ran, and the act and rest counted for it.
  A day with no time opens too, so time can be typed in for it.
  The list of days keeps its height and scrolls. One you cut short is
  dimmed. The **i** in the panel's header shows these rules while the pointer
  is on it. Every day is kept, with no
  limit, in `~/.local/state/omarchy-productivity-timer/state.json`; nothing
  leaves your machine.
- Time you spent without the timer can be typed in: click **Add time by
  hand**, give the minutes of act and rest, and a name if you like. It counts
  as one interval on the day shown in the form: today, until you step to
  another with its arrows or open one in the list. Its
  line says "by hand" where the others have their times. A day takes no more
  than 24 hours. A typed-in line cannot be removed in the panel.
- If the machine sleeps during act, the timer is paused at the moment it
  fell asleep. Rest keeps running through sleep.
- A shell restart or a plugin update does not interrupt a running timer or
  session.

## Install

```bash
omarchy plugin add https://github.com/praxis-dev/omarchy-productivity-timer --enable
```

Needs Omarchy 4 with its shell. To put it right of the clock:

```bash
omarchy bar move praxis-dev.productivity-timer --section centerEnd --index 0
```

## Use

- Click the icon: the panel.
- Right-click the icon: pause or resume. Middle-click: stop.
- In the panel: Up/Down or j/k choose a timer; Right/Left, l/h or +/- change
  its count; Enter begins the planned session, or starts the chosen timer when
  nothing is planned; `p` pauses, `>` skips to the next interval, `s` stops,
  `c` empties the session, `n` opens the form for a timer of your own, `m` the
  form for time typed in, `x` removes one of your own timers.

A timer is named by its preset id (`pomodoro`, `desktime`, `ultradian`) or by
the name you gave your own.

```bash
omarchy-shell praxis-dev.productivity-timer start pomodoro   # start one now, in place of whatever runs
omarchy-shell praxis-dev.productivity-timer countdown 15     # a 15-minute countdown now, in place of whatever runs
omarchy-shell praxis-dev.productivity-timer open_ended       # a timer that runs till you stop it, in place of whatever runs
omarchy-shell praxis-dev.productivity-timer sound bell       # the sound at the end, played once; any other word for none
omarchy-shell praxis-dev.productivity-timer add pomodoro     # add one to the session
omarchy-shell praxis-dev.productivity-timer remove pomodoro  # take the last one out
omarchy-shell praxis-dev.productivity-timer begin            # begin the planned session
omarchy-shell praxis-dev.productivity-timer next             # skip to the next interval
omarchy-shell praxis-dev.productivity-timer clear            # empty the session
omarchy-shell praxis-dev.productivity-timer pause
omarchy-shell praxis-dev.productivity-timer resume
omarchy-shell praxis-dev.productivity-timer stop             # end the session
omarchy-shell praxis-dev.productivity-timer state            # as JSON
omarchy-shell praxis-dev.productivity-timer day 2026-12-01   # list that day's intervals in the panel
omarchy-shell praxis-dev.productivity-timer form manual      # open a form in the panel: own or manual; any other word shuts both
omarchy-shell praxis-dev.productivity-timer toggle           # the panel
```

## Settings

In the bar's widget settings, or with `omarchy bar set praxis-dev.productivity-timer <key> <value> --json`:

| Key | Default | Meaning |
|-----|---------|---------|
| `showCountdown` | `true` | Show the countdown in the bar while a timer runs |
| `repeat` | `false` | With nothing left in the session, start the same interval again when the rest ends |
| `hour24` | unset | 24-hour time for when a session ends; unset follows the language |
| `notify` | `true` | Show a notification when act ends and when rest ends |
| `sound` | `none` | The sound when act ends and when rest ends: `ping`, `bell`, `chime` or `glass`. Picked in the panel, where choosing one plays it |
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
