import Poco from "commodetto/Poco";
import Button from "pebble/button";
import Vibes from "pebble/vibes";

const render = new Poco(screen);

// Font lookup is an exact family+size match; unlisted pairs throw "font not found".
const clockFont = new render.Font("Bitham-Bold", 42);
const labelFont = new render.Font("Gothic-Bold", 24);
const hintFont = new render.Font("Gothic-Regular", 18);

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
let remaining = PRESETS[presetIndex] * 60;
let warned = false;
let finalWarned = false;
let ended = false;
let pausedSeconds = 0;

function formatTime(seconds) {
	const negative = seconds < 0;
	const total = Math.abs(seconds);
	const minutes = Math.floor(total / 60);
	const secs = total % 60;
	return `${negative ? "-" : ""}${minutes}:${secs < 10 ? "0" : ""}${secs}`;
}

function statusLabel() {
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

function draw() {
	render.begin();
	render.fillRectangle(white, 0, 0, render.width, render.height);

	const middle = (render.height - clockFont.height) / 2;

	drawCentered(statusLabel(), labelFont, gray, middle - labelFont.height - 8);
	drawCentered(formatTime(remaining), clockFont, remaining < 0 ? red : black, middle);
	drawCentered(hintLabel(), hintFont, gray, middle + clockFont.height + 10);

	render.end();
}

function resetTo(index) {
	presetIndex = index;
	remaining = PRESETS[presetIndex] * 60;
	state = SETUP;
	// Don't arm a warning for periods that start at or below its trigger point.
	warned = remaining <= WARNING_SECONDS;
	finalWarned = remaining <= FINAL_WARNING_SECONDS;
	ended = false;
	pausedSeconds = 0;
	draw();
}

function tick() {
	if (state === PAUSED) {
		pausedSeconds++;
		if (0 === (pausedSeconds % PAUSE_REMINDER_SECONDS))
			Vibes.shortPulse();
		return;
	}

	if (state !== RUNNING)
		return;

	remaining--;

	if (!warned && remaining <= WARNING_SECONDS) {
		warned = true;
		console.log(`ALERT two-minute warning at ${formatTime(remaining)}`);
		Vibes.doublePulse();
		watch.light(true);
	}

	if (!finalWarned && remaining <= FINAL_WARNING_SECONDS) {
		finalWarned = true;
		console.log(`ALERT thirty-second warning at ${formatTime(remaining)}`);
		// Three quick taps: distinct from the two-minute double pulse.
		Vibes.pattern([200, 120, 200, 120, 200]);
		watch.light(true);
	}

	if (!ended && remaining <= 0) {
		ended = true;
		console.log("ALERT full time, entering stoppage");
		// Longer, multi-burst pattern so the end of the period is unmistakable.
		Vibes.pattern([600, 250, 600, 250, 600, 250, 1000]);
		watch.light(true);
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
			if (state === RUNNING) {
				state = PAUSED;
				pausedSeconds = 0;
			}
			else {
				state = RUNNING;
			}
			console.log(`${state === PAUSED ? "paused" : "running"} at ${formatTime(remaining)}`);
			draw();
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

setInterval(tick, 1000);
draw();
