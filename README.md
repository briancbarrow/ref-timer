# Soccer Timer

A match clock for Pebble, for refereeing and coaching. Counts a period down to
zero, then keeps counting so you can track stoppage time, with distinct
vibration alerts on the way.

Built as a Pebble Alloy project — embedded JavaScript on the watch, powered by
Moddable XS.

## Using it

| Button      | Ready screen           | Running / paused          |
|-------------|------------------------|---------------------------|
| UP / DOWN   | Change period length   | —                         |
| SELECT      | Start                  | Pause / resume            |
| BACK        | Exit                   | Reset to the ready screen |

Period presets run from 45 down to 1 minute in five-minute steps.

## Alerts

| Moment            | Vibration                                  |
|-------------------|--------------------------------------------|
| 2:00 remaining    | two pulses                                 |
| 0:30 remaining    | three quick taps                           |
| End of period     | three long bursts, then a held one         |
| While paused      | a short pulse every 10 seconds             |

Each fires once, and each is armed only if the period actually starts above its
trigger — a 1-minute period skips the two-minute warning but still gets the
thirty-second one. The backlight comes on with each alert.

At zero the clock does not stop. The status line turns red and reads STOPPAGE,
and the time counts up from 0:00 so you can see how long you have played past
regulation.

## Building and running

```sh
pebble build                          # build for all targetPlatforms
pebble install --emulator emery       # run on the emery emulator
pebble install --cloudpebble          # install to your watch
```

Installing to hardware goes through CloudPebble: enable Dev Connect in the
Pebble app (Devices → ⋯ → Enable Dev Connect, sign in with GitHub), then
`pebble login` on your machine so both ends share an account.

The legacy `pebble install --phone <ip>` path does not work with the current
Pebble app — it expects a local WebSocket server on port 9000 that the app no
longer runs.

Useful while testing:

```sh
pebble emu-button click select              # press a button
pebble emu-button click down --repeat 9     # drop to the 1-minute preset
pebble logs --emulator emery                # watch app output
```

## Publishing

```sh
pebble publish                        # creates an unlisted draft release
pebble publish --is-published         # publish it live
```

`publish` builds the project itself. Store assets live in `store/` — icons at
80×80 and 144×144, and screenshots named `<platform>_<name>.png`, since publish
infers the platform from the filename prefix before the first underscore.

## Target platforms

**emery** (Pebble Time 2) and **gabbro** (Pebble Round 2). Layout is derived
from `render.width` / `render.height`, so both aspect ratios work without
special-casing.

## Project layout

```
src/embeddedjs/main.js         the app — all of it
src/embeddedjs/manifest.json   Moddable manifest
src/c/mdbl.c                   C glue around the Moddable runtime
src/pkjs/index.js              PebbleKit JS (phone-side), currently unused
resources/images/menu_icon.png 25×25 launcher icon
store/                         icons and screenshots for the app store
package.json                   UUID, display name, platforms, resources
wscript                        build rules — usually no need to edit
```

## Implementation notes

Things that are easy to get wrong here, recorded so they don't have to be
rediscovered:

- **The clock is derived from wall time**, not a decrementing counter:
  `elapsed = now - startedAt - pausedTotal`. A counter drifts, and it is simply
  wrong after the app is killed. State is written to `device.keyValue` on every
  change and restored on launch, so a period survives the watch opening another
  app mid-match.
- **The clock is phase-locked to the RTC second.** Deriving elapsed from wall
  time is necessary but not sufficient: `startedAt = Date.now()` puts the
  displayed value's own flip point at an arbitrary millisecond offset, and
  resuming folds a fractional pause into `pausedTotal`, moving it again. Every
  moment the clock is built from goes through `snapped()`, so those offsets are
  always whole seconds. The redraw is then driven by
  `watch.addEventListener("secondchange", ...)` — the firmware's
  `tick_timer_service`, which re-derives its delay from `Date.now() % 1000` on
  every tick and so cannot accumulate drift. `setInterval(tick, 1000)` counted
  from app launch instead and was never re-aligned, so the repaint landed
  anywhere in the second *after* the value changed, and Pebble timers can fire
  early, so the offset wandered. That was the "reads fast against the
  scoreboard, but behaves once I have paused it at least once" bug: pausing on
  the whistle happened to re-phase the app against an operator stopping and
  starting on the same whistle.
- **`device` is a host global**, not an importable module. Importing
  `embedded:provider/builtin` throws `SyntaxError: import default not found`,
  and importing `embedded:storage/key-value` is explicitly blocked — use
  `device.keyValue.open({ path })`.
- **Mods cannot contain native code.** Do not add module manifests for
  `pebble/button` or `pebble/vibes`; importing them is enough, since they are
  already in the firmware.
- **Fonts need an exact family and size match** or they throw at runtime — the
  fallback is commented out in the SDK. `Roboto-Bold` 49 is the largest, but is
  a digit-and-colon subset with no minus sign, which is why stoppage is shown
  with a red STOPPAGE label rather than a negative number. `Bitham-Bold` 42 is
  the largest full-character-set font.
- **Only one resource may set `menuIcon: true`**, and it may not exceed 25×25.

The SDK typings under
`~/.local/share/pebble-sdk/SDKs/current/toolchain/moddable/typings/pebble/`
are the most reliable API reference — more so than the published docs.

## Documentation

Full SDK docs and tutorials: <https://developer.repebble.com>
