# Soccer Timer

A match clock and scoresheet for Pebble, for refereeing and coaching. Counts a
period down to zero, then keeps counting so you can track stoppage time, with
distinct vibration alerts on the way — and keeps the score, who scored, and who
assisted.

Built as a Pebble Alloy project — embedded JavaScript on the watch, powered by
Moddable XS.

## Using it

| Button        | Ready screen         | Running / paused             |
|---------------|----------------------|------------------------------|
| UP            | Longer period        | Goal for your team           |
| DOWN          | Shorter period       | Goal for the opponent        |
| hold UP       | —                    | Undo your team's last goal   |
| hold DOWN     | —                    | Undo the opponent's last goal|
| SELECT        | Start                | Pause / resume               |
| hold SELECT   | Goal log             | Goal log                     |
| BACK          | Exit                 | Reset to the ready screen    |

Period presets run from 45 down to 1 minute in five-minute steps. The score line
under the clock reads `<your team> 2-1 <opponent>`; both names come from the
settings page on your phone.

## Goals

UP logs a goal for your team. With a roster loaded, that opens a **scorer**
picker and then an **assist** picker — UP/DOWN move, SELECT confirms, BACK backs
out (from the scorer picker BACK cancels the goal entirely). Both lists end in
`Unknown` for the goal you did not get a clear look at, and the assist list
starts at `No assist`. With no roster loaded, the pickers are skipped and the
goal is logged on its own.

DOWN logs an opponent goal straight away — no pickers.

The clock keeps running, and keeps firing its alerts, while you are picking.

### Fixing mistakes

Holding UP or DOWN removes that side's most recent goal. For anything older,
hold SELECT to open the **goal log**: every goal, newest first, with the match
time it was scored at, the scorer and the assist. UP/DOWN move through it and
holding SELECT deletes the highlighted goal — a hold rather than a click, so a
stray press during a match cannot rewrite the score. The first row, `Clear all`,
wipes the whole match.

The score is counted from the log rather than stored on its own, so it can never
drift out of step with it.

Goals survive a reset to the ready screen, so half time is just BACK and then
SELECT again. Clear the match from the goal log before the next one.

## Roster

Open the Pebble app on your phone, find Soccer Timer, and open its settings.
There you set your team's name, the opponent's name, and the roster — one player
per line, number first:

```
7 Sam
10 Alex
4 Jordan
```

A line with only a number or only a name works too. Names are drawn at 18px on a
200px-wide screen, so first names or initials fit best; the team names share a
line with the score, so keep those to a few characters. Up to 30 players.

The watch caches whatever it last received, so the phone only needs to be in
range when you change the roster — not during the match. If you would rather
bake a roster into the build than type it on a phone, fill in `DEFAULT_CONFIG`
in `src/embeddedjs/config.js`; it is used until a phone sends something.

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
pebble emu-button click up -d 900           # hold a button (undo, goal log)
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
src/embeddedjs/main.js         the app — clock, score, pickers, goal log
src/embeddedjs/config.js       default roster and the roster normalizer
src/embeddedjs/manifest.json   Moddable manifest
src/c/mdbl.c                   C glue around the Moddable runtime
src/pkjs/index.js              PebbleKit JS — the phone settings page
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
- **The JavaScript machine's memory is set in C, not in the mod manifest.** A
  mod is loaded into a machine `moddable_createMachine()` has already built, so
  a `creation` block in `src/embeddedjs/manifest.json` is ignored; the sizes
  live in `src/c/mdbl.c`. The stock defaults are enough for a bare clock but not
  for the roster and goal log — the app dies at launch with
  *Alloy: Fatal Error / memory full*. In a `ModdableCreationRecord`, `stack`,
  `slot` and `chunk` are bytes, and passing sizes with `stack` left at 0 is
  rejected outright (`invalid ModdableCreationRecord` in the logs), so set all
  three or none.
- **`app_message_open()` at its default maximum costs ~16KB of app heap**,
  which the JavaScript machine then cannot have. `new Message()` takes `input`
  and `output` sizes; the roster needs about 1KB.
- **Buttons default to the `raw` recognizer**, not `single` — a `Button` with no
  recognizer options fires on press *and* release. Ask for `single: true` and
  `long: {delay}` explicitly. BACK cannot take a long-press recognizer; the
  constructor throws `no long back`, since the firmware owns that hold.

The SDK typings under
`~/.local/share/pebble-sdk/SDKs/current/toolchain/moddable/typings/pebble/`
are the most reliable API reference — more so than the published docs.

## Documentation

Full SDK docs and tutorials: <https://developer.repebble.com>
