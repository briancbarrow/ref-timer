import Poco from "commodetto/Poco";
import Button from "pebble/button";
import Vibes from "pebble/vibes";
// `device` is a host global (globalThis.device); importing it is blocked.

const render = new Poco(screen);

// Font lookup is an exact family+size match; unlisted pairs throw "font not found".
// Roboto-Bold 49 is a digit/colon subset, so the clock never renders a sign —
// stoppage is shown by the STOPPAGE label and red text instead.
const clockFont = new render.Font("Roboto-Bold", 49);
const labelFont = new render.Font("Gothic-Bold", 24);
const hintFont = new render.Font("Gothic-Bold", 18);

const white = render.makeColor(255, 255, 255);
const black = render.makeColor(0, 0, 0);
const red = render.makeColor(255, 0, 0);
const gray = render.makeColor(110, 110, 110);

const PRESETS = [45, 40, 35, 30, 25, 20, 15, 10, 5, 1];
const WARNING_SECONDS = 120;
const FINAL_WARNING_SECONDS = 30;
const PAUSE_REMINDER_SECONDS = 10;

const SETUP = 0;
const RUNNING = 1;
const PAUSED = 2;

let state = SETUP;
let presetIndex = 0;
let periodSeconds = PRESETS[presetIndex] * 60;

// The clock is derived from wall time, never from a decrementing counter:
// setInterval drifts, and a counter is simply wrong after the app is killed.
let startedAt = 0;      // ms epoch when the period began
let pausedTotal = 0;    // ms accumulated across all pauses
let pausedAt = 0;       // ms epoch the current pause began, 0 when not paused

let warned = false;
let finalWarned = false;
let ended = false;
let lastReminderAt = 0;
let lastFrame = "";

let store;
try {
	store = device.keyValue.open({ path: "reftimer", format: "string" });
}
catch {
	store = undefined;
}

function save() {
	if (!store)
		return;
	try {
		store.write("state", JSON.stringify({
			state, presetIndex, periodSeconds,
			startedAt, pausedTotal, pausedAt,
			warned, finalWarned, ended
		}));
	}
	catch {
		// Best effort: a failed save must never take the clock down mid-match.
	}
}

function restore() {
	if (!store)
		return false;
	let saved;
	try {
		saved = JSON.parse(store.read("state"));
	}
	catch {
		return false;
	}
	if (!saved || saved.state === SETUP)
		return false;

	({ state, presetIndex, periodSeconds, startedAt, pausedTotal, pausedAt,
		warned, finalWarned, ended } = saved);

	// A period written by a build that did not snap the clock carries a
	// fractional offset. Re-snapping moves the elapsed time by under half a
	// second, which nobody can see, and buys back the phase lock for the rest of
	// the period rather than only from the next one on.
	startedAt = snapped(startedAt);
	pausedTotal = snapped(pausedTotal);
	if (pausedAt)
		pausedAt = snapped(pausedAt);

	return true;
}

// Every moment the clock is built from is snapped to a whole second, so
// startedAt and pausedTotal are always exact multiples of 1000ms. That makes
// the timer's own second boundary land on the RTC second boundary, which is the
// edge the firmware's "secondchange" event fires just after and the edge a
// scoreboard operator's stopwatch ticks on.
//
// Without this the boundary sat at `startedAt % 1000` past each wall second --
// an arbitrary offset that the redraw could not be aligned to, and that moved
// again on every pause because resuming folded a fractional number of
// milliseconds into pausedTotal. That is the whole of the "sometimes faster,
// sometimes slower, but fine once I have paused it once" drift.
function snapped(ms = Date.now()) {
	return Math.round(ms / 1000) * 1000;
}

function elapsedSeconds() {
	if (state === SETUP)
		return 0;
	const frozen = pausedAt ? pausedAt : Date.now();
	return Math.floor((frozen - startedAt - pausedTotal) / 1000);
}

function remainingSeconds() {
	if (state === SETUP)
		return periodSeconds;
	return periodSeconds - elapsedSeconds();
}

function formatClock(seconds) {
	const total = Math.abs(seconds);
	const minutes = Math.floor(total / 60);
	const secs = total % 60;
	return `${minutes}:${secs < 10 ? "0" : ""}${secs}`;
}

function statusLabel(remaining) {
	if (state === SETUP)
		return "READY";
	if (state === PAUSED)
		return "PAUSED";
	return remaining < 0 ? "STOPPAGE" : "RUNNING";
}

function hintLabel() {
	if (state === SETUP)
		return "UP/DOWN set, SEL start";
	if (state === PAUSED)
		return "SEL resume, BACK reset";
	return "SEL pause, BACK reset";
}

function drawCentered(text, font, color, y) {
	const width = render.getTextWidth(text, font);
	render.drawText(text, font, color, (render.width - width) / 2, y);
}

function draw(force) {
	const remaining = remainingSeconds();
	const status = statusLabel(remaining);
	const clock = formatClock(remaining);
	const frame = `${status}|${clock}`;

	// Skip redundant repaints; the clock only changes once a second.
	if (!force && frame === lastFrame)
		return;
	lastFrame = frame;

	render.begin();
	render.fillRectangle(white, 0, 0, render.width, render.height);

	const middle = (render.height - clockFont.height) / 2;

	drawCentered(status, labelFont, remaining < 0 ? red : gray, middle - labelFont.height - 6);
	drawCentered(clock, clockFont, remaining < 0 ? red : black, middle);
	drawCentered(hintLabel(), hintFont, gray, middle + clockFont.height + 8);

	render.end();
}

function resetTo(index) {
	presetIndex = index;
	periodSeconds = PRESETS[presetIndex] * 60;
	state = SETUP;
	startedAt = 0;
	pausedTotal = 0;
	pausedAt = 0;
	// Don't arm a warning for a period that starts at or below its trigger.
	warned = periodSeconds <= WARNING_SECONDS;
	finalWarned = periodSeconds <= FINAL_WARNING_SECONDS;
	ended = false;
	lastReminderAt = 0;
	save();
	draw(true);
}

function checkAlerts() {
	const remaining = remainingSeconds();

	if (!warned && remaining <= WARNING_SECONDS) {
		warned = true;
		console.log(`ALERT two-minute warning at ${formatClock(remaining)}`);
		Vibes.doublePulse();
		watch.light(true);
		save();
	}

	if (!finalWarned && remaining <= FINAL_WARNING_SECONDS) {
		finalWarned = true;
		console.log(`ALERT thirty-second warning at ${formatClock(remaining)}`);
		// Three quick taps: distinct from the two-minute double pulse.
		Vibes.pattern([200, 120, 200, 120, 200]);
		watch.light(true);
		save();
	}

	if (!ended && remaining <= 0) {
		ended = true;
		console.log("ALERT full time, entering stoppage");
		// Longer, multi-burst pattern so the end of the period is unmistakable.
		Vibes.pattern([600, 250, 600, 250, 600, 250, 1000]);
		watch.light(true);
		save();
	}
}

// Driven by the firmware's second tick rather than by setInterval.
//
// setInterval fired every 1000ms counted from app launch and was never
// re-aligned, so the redraw landed at an arbitrary offset -- up to a full
// second -- after the clock's value had actually changed, and Pebble's timers
// can fire early (Moddable's own watch code carries a 50ms guard for exactly
// that), so the offset wandered over the course of a half. That is why the app
// read fast against a scoreboard at some moments and slow at others.
//
// "secondchange" is the firmware's tick_timer_service. It fires just after each
// RTC second and re-computes its own delay from `Date.now() % 1000` every time,
// so it cannot accumulate drift. Since the clock is now snapped to whole
// seconds, that RTC second is also the moment the displayed value changes: the
// redraw and the value it draws are on the same edge. This is the same
// self-rephasing scheme pebble-timer-plus uses in prv_app_timer_callback.
function tick() {
	const now = Date.now();

	if (state === RUNNING)
		checkAlerts();
	else if (state === PAUSED && now - lastReminderAt >= PAUSE_REMINDER_SECONDS * 1000) {
		lastReminderAt = now;
		Vibes.shortPulse();
	}

	draw();
}

const button = new Button({
	types: ["up", "down", "select", "back"],
	onPush(pushed, which) {
		if (!pushed)
			return;

		if ("back" === which) {
			if (state === SETUP)
				watch.exit();
			else
				resetTo(presetIndex);
			return;
		}

		if ("select" === which) {
			const now = snapped();
			if (state === RUNNING) {
				state = PAUSED;
				pausedAt = now;
				lastReminderAt = Date.now();
			}
			else if (state === PAUSED) {
				state = RUNNING;
				pausedTotal += now - pausedAt;
				pausedAt = 0;
			}
			else {
				state = RUNNING;
				startedAt = now;
				pausedTotal = 0;
				pausedAt = 0;
			}
			console.log(`${state === PAUSED ? "paused" : "running"} at ${formatClock(remainingSeconds())}`);
			save();
			draw(true);
			return;
		}

		// UP / DOWN only adjust the preset before the period starts.
		if (state !== SETUP)
			return;

		if ("up" === which && presetIndex > 0)
			resetTo(presetIndex - 1);
		else if ("down" === which && presetIndex < PRESETS.length - 1)
			resetTo(presetIndex + 1);
	}
});

if (restore()) {
	// Without this a relaunch into a paused period buzzes at once, because
	// lastReminderAt is still 0 from module init.
	lastReminderAt = Date.now();
	console.log(`resumed at ${formatClock(remainingSeconds())}`);
}

watch.addEventListener("secondchange", tick);
draw(true);
