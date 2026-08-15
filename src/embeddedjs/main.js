import Poco from "commodetto/Poco";
import Button from "pebble/button";
import Vibes from "pebble/vibes";
import Message from "pebble/message";
import { DEFAULT_CONFIG, normalizeConfig, playerLabel } from "config";
// `device` is a host global (globalThis.device); importing it is blocked.

const render = new Poco(screen);

// Font lookup is an exact family+size match; unlisted pairs throw "font not found".
// Roboto-Bold 49 is a digit/colon subset, so the clock never renders a sign —
// stoppage is shown by the STOPPAGE label and red text instead.
const clockFont = new render.Font("Roboto-Bold", 49);
const scoreFont = new render.Font("Gothic-Bold", 28);
const labelFont = new render.Font("Gothic-Bold", 24);
const rowFont = new render.Font("Gothic-Bold", 18);
const hintFont = new render.Font("Gothic-Regular", 18);
const smallFont = new render.Font("Gothic-Regular", 14);

const white = render.makeColor(255, 255, 255);
const black = render.makeColor(0, 0, 0);
const red = render.makeColor(255, 0, 0);
const gray = render.makeColor(110, 110, 110);

const PRESETS = [45, 40, 35, 30, 25, 20, 15, 10, 5, 1];
const WARNING_SECONDS = 120;
const FINAL_WARNING_SECONDS = 30;
const PAUSE_REMINDER_SECONDS = 10;
const LONG_PRESS_MS = 600;

const SETUP = 0;
const RUNNING = 1;
const PAUSED = 2;

// Screens are independent of the clock state: the period keeps running (and
// keeps firing its alerts) while a goal is being logged.
const CLOCK = 0;
const PICK_SCORER = 1;
const PICK_ASSIST = 2;
const LOG = 3;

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

let config = normalizeConfig(DEFAULT_CONFIG);

// Goals are the source of truth; the score is derived by counting them, so
// deleting a goal from the log can never leave the score out of step.
// { us, scorer, assist, at } — scorer/assist are labels, frozen at entry time
// so a later roster change cannot rewrite match history.
let goals = [];

let screenId = CLOCK;
let pickIndex = 0;
let logIndex = 0;
let pendingScorer = null;   // scorer chosen, waiting on the assist pick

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
			warned, finalWarned, ended, goals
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
	if (!saved)
		return false;

	// Goals outlive the clock: they survive a reset to the ready screen, so
	// they are restored even when there is no period in progress.
	if (Array.isArray(saved.goals))
		goals = saved.goals;
	if (saved.state === SETUP)
		return false;

	({ state, presetIndex, periodSeconds, startedAt, pausedTotal, pausedAt,
		warned, finalWarned, ended } = saved);
	return true;
}

function saveConfig() {
	if (!store)
		return;
	try {
		store.write("config", JSON.stringify(config));
	}
	catch {
	}
}

function restoreConfig() {
	if (!store)
		return;
	try {
		config = normalizeConfig(JSON.parse(store.read("config")));
	}
	catch {
		config = normalizeConfig(DEFAULT_CONFIG);
	}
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
		return "SEL start";
	if (state === PAUSED)
		return "SEL resume";
	return "UP us  DN opp";
}

function goalCount(us) {
	let count = 0;
	for (const goal of goals) {
		if (goal.us === us)
			count += 1;
	}
	return count;
}

function drawCentered(text, font, color, y) {
	const width = render.getTextWidth(text, font);
	render.drawText(text, font, color, (render.width - width) / 2, y);
}

// Poco has no clipping-by-ellipsis, so trim to fit by hand.
function truncate(text, font, maxWidth) {
	if (render.getTextWidth(text, font) <= maxWidth)
		return text;
	let trimmed = text;
	while (trimmed.length > 1 && render.getTextWidth(`${trimmed}…`, font) > maxWidth)
		trimmed = trimmed.slice(0, trimmed.length - 1);
	return `${trimmed}…`;
}

function fitFont(text, fonts, maxWidth) {
	for (const font of fonts) {
		if (render.getTextWidth(text, font) <= maxWidth)
			return font;
	}
	return fonts[fonts.length - 1];
}

function drawClockScreen() {
	const remaining = remainingSeconds();
	const status = statusLabel(remaining);
	const clock = formatClock(remaining);
	const score = `${config.team} ${goalCount(true)}-${goalCount(false)} ${config.opponent}`;
	const hint = hintLabel();
	const stoppage = remaining < 0;

	const usable = render.width - 8;
	const scoreLineFont = fitFont(score, [scoreFont, labelFont, rowFont, smallFont], usable);

	const total = labelFont.height + 2 + clockFont.height + 2
		+ scoreLineFont.height + 6 + smallFont.height;
	let y = Math.max(2, (render.height - total) / 2) | 0;

	render.fillRectangle(white, 0, 0, render.width, render.height);

	drawCentered(status, labelFont, stoppage ? red : gray, y);
	y += labelFont.height + 2;
	drawCentered(clock, clockFont, stoppage ? red : black, y);
	y += clockFont.height + 2;
	drawCentered(truncate(score, scoreLineFont, usable), scoreLineFont, black, y);
	y += scoreLineFont.height + 6;
	drawCentered(hint, smallFont, gray, y);
}

// One list renderer for the scorer picker, the assist picker and the goal log.
function drawList(title, items, index, hint) {
	const usable = render.width - 10;
	const rowHeight = rowFont.height + 4;
	const chrome = labelFont.height + 4 + smallFont.height + 6;
	let visible = Math.floor((render.height - chrome) / rowHeight);
	if (visible > 5)
		visible = 5;
	if (visible < 1)
		visible = 1;

	let first = index - (visible >> 1);
	if (first > items.length - visible)
		first = items.length - visible;
	if (first < 0)
		first = 0;

	render.fillRectangle(white, 0, 0, render.width, render.height);

	const listHeight = Math.min(visible, items.length) * rowHeight;
	const total = labelFont.height + 4 + listHeight + 6 + smallFont.height;
	let y = Math.max(2, (render.height - total) / 2) | 0;

	drawCentered(title, labelFont, black, y);
	y += labelFont.height + 4;

	for (let i = first; i < items.length && i < first + visible; i++) {
		const selected = i === index;
		const text = truncate(items[i], rowFont, usable - 8);
		if (selected)
			render.fillRectangle(black, 4, y - 2, render.width - 8, rowHeight);
		const width = render.getTextWidth(text, rowFont);
		render.drawText(text, rowFont, selected ? white : black,
			(render.width - width) / 2, y);
		y += rowHeight;
	}

	y += 6;
	drawCentered(truncate(hint, smallFont, usable), smallFont, gray, y);
}

// Scorer list: every player, then an escape hatch for a goal you did not see.
function scorerItems() {
	const items = config.players.map(playerLabel);
	items.push("Unknown");
	return items;
}

// Assist list: no-assist first, because most goals are logged that way.
function assistItems() {
	const items = ["No assist"];
	for (const player of config.players)
		items.push(playerLabel(player));
	items.push("Unknown");
	return items;
}

function scorerFor(index) {
	return index < config.players.length ? playerLabel(config.players[index]) : null;
}

function assistFor(index) {
	if (0 === index)
		return null;
	const player = config.players[index - 1];
	// The trailing "Unknown" row still records an assist, just an unnamed one:
	// "there was one" is different from "there wasn't".
	return player ? playerLabel(player) : "?";
}

function goalLine(goal) {
	const when = formatClock(goal.at);
	if (!goal.us)
		return `${when}  ${config.opponent}`;
	if (goal.assist)
		return `${when}  ${goal.scorer ?? "?"} (A ${goal.assist})`;
	return `${when}  ${goal.scorer ?? "?"}`;
}

// Newest first, with the clear-everything action pinned to the top.
function logItems() {
	const items = ["Clear all"];
	for (let i = goals.length - 1; i >= 0; i--)
		items.push(goalLine(goals[i]));
	return items;
}

function drawLogScreen() {
	const items = logItems();
	if (logIndex >= items.length)
		logIndex = items.length - 1;
	const hint = 0 === logIndex ? "hold SEL: clear all" : "hold SEL: delete";
	drawList(`${goalCount(true)}-${goalCount(false)}`, items, logIndex, hint);
}

function draw(force) {
	// Every screen renders from state alone, so a frame signature is enough to
	// skip the repaints the once-a-second tick would otherwise cause.
	let frame;
	if (screenId === CLOCK) {
		const remaining = remainingSeconds();
		frame = `c|${statusLabel(remaining)}|${formatClock(remaining)}|${goals.length}|${goalCount(true)}`;
	}
	else if (screenId === LOG)
		frame = `l|${logIndex}|${goals.length}`;
	else
		frame = `p|${screenId}|${pickIndex}|${pendingScorer}`;

	if (!force && frame === lastFrame)
		return;
	lastFrame = frame;

	render.begin();
	if (screenId === CLOCK)
		drawClockScreen();
	else if (screenId === PICK_SCORER)
		drawList("SCORER", scorerItems(), pickIndex, "SEL pick  BACK cancel");
	else if (screenId === PICK_ASSIST)
		drawList("ASSIST", assistItems(), pickIndex, "SEL pick  BACK back");
	else
		drawLogScreen();
	render.end();
}

function goTo(next) {
	screenId = next;
	draw(true);
}

function addGoal(us, scorer, assist) {
	goals.push({ us, scorer, assist, at: Math.max(0, elapsedSeconds()) });
	console.log(`goal ${us ? config.team : config.opponent} ${scorer ?? ""} ${assist ? `assist ${assist}` : ""}`.trim());
	Vibes.shortPulse();
	save();
}

function removeLastGoal(us) {
	for (let i = goals.length - 1; i >= 0; i--) {
		if (goals[i].us === us) {
			goals.splice(i, 1);
			console.log(`undo goal for ${us ? config.team : config.opponent}`);
			Vibes.pattern([80, 80, 80]);
			save();
			return true;
		}
	}
	return false;
}

function startGoalEntry() {
	// With no roster there is nothing to pick, so log the goal straight away.
	if (!config.players.length) {
		addGoal(true, null, null);
		draw(true);
		return;
	}
	pendingScorer = null;
	pickIndex = 0;
	goTo(PICK_SCORER);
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

function tick() {
	if (state === PAUSED) {
		const now = Date.now();
		if (now - lastReminderAt >= PAUSE_REMINDER_SECONDS * 1000) {
			lastReminderAt = now;
			Vibes.shortPulse();
		}
		return;
	}

	if (state !== RUNNING)
		return;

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

	draw();
}

function moveSelection(delta, length) {
	if (screenId === LOG)
		logIndex = (logIndex + delta + length) % length;
	else
		pickIndex = (pickIndex + delta + length) % length;
	draw(true);
}

function onClockButton(which, long) {
	if ("select" === which) {
		if (long) {
			logIndex = 0;
			goTo(LOG);
			return;
		}
		const now = Date.now();
		if (state === RUNNING) {
			state = PAUSED;
			pausedAt = now;
			lastReminderAt = now;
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

	// Before kickoff UP/DOWN still pick the period length; there is no match
	// to score yet.
	if (state === SETUP && !long) {
		if ("up" === which && presetIndex > 0)
			resetTo(presetIndex - 1);
		else if ("down" === which && presetIndex < PRESETS.length - 1)
			resetTo(presetIndex + 1);
		return;
	}
	if (state === SETUP)
		return;

	const us = "up" === which;
	if (long)
		removeLastGoal(us);
	else if (us)
		startGoalEntry();
	else
		addGoal(false, null, null);
	draw(true);
}

function onPickerButton(which, long) {
	const items = screenId === PICK_SCORER ? scorerItems() : assistItems();

	if ("up" === which || "down" === which) {
		moveSelection("up" === which ? -1 : 1, items.length);
		return;
	}

	if ("select" !== which || long)
		return;

	if (screenId === PICK_SCORER) {
		pendingScorer = scorerFor(pickIndex);
		pickIndex = 0;
		goTo(PICK_ASSIST);
		return;
	}

	addGoal(true, pendingScorer, assistFor(pickIndex));
	pendingScorer = null;
	goTo(CLOCK);
}

function onLogButton(which, long) {
	const items = logItems();

	if ("up" === which || "down" === which) {
		moveSelection("up" === which ? -1 : 1, items.length);
		return;
	}

	if ("select" !== which || !long)
		return;

	// Deleting is deliberately hold-only: a stray click during a match must
	// not silently rewrite the score.
	if (0 === logIndex) {
		goals = [];
	}
	else {
		// The list is newest-first, so row 1 is the last goal scored.
		goals.splice(goals.length - logIndex, 1);
		if (logIndex > goals.length)
			logIndex = goals.length;
	}
	Vibes.pattern([80, 80, 80]);
	save();
	draw(true);
}

const actionButtons = new Button({
	types: ["up", "down", "select"],
	single: true,
	long: { delay: LONG_PRESS_MS },
	onPush(pushed, which, recognizer) {
		// Long presses report again on release; only the press matters here.
		if (!pushed)
			return;
		const long = "long" === recognizer;

		if (screenId === CLOCK)
			onClockButton(which, long);
		else if (screenId === LOG)
			onLogButton(which, long);
		else
			onPickerButton(which, long);
	}
});

// BACK cannot carry a long-press recognizer (the firmware owns the hold), so
// it gets its own single-click registration.
const backButton = new Button({
	type: "back",
	single: true,
	onPush(pushed) {
		if (!pushed)
			return;

		if (screenId === PICK_ASSIST) {
			pickIndex = 0;
			goTo(PICK_SCORER);
			return;
		}
		if (screenId !== CLOCK) {
			pendingScorer = null;
			goTo(CLOCK);
			return;
		}
		if (state === SETUP)
			watch.exit();
		else
			resetTo(presetIndex);
	}
});

// The phone sends the roster as one JSON string; it is cached on the watch so
// the app works on its own once it has been configured.
let message;
try {
	message = new Message({
		keys: ["config"],
		// Sized for one roster, not for the 8KB maximum: the default buffers
		// take ~16KB of app heap, which the JavaScript machine then cannot use.
		input: 1024,
		output: 64,
		onReadable() {
			let payload;
			try {
				payload = message.read().get("config");
			}
			catch {
				return;
			}
			if ("string" !== typeof payload)
				return;
			try {
				config = normalizeConfig(JSON.parse(payload));
			}
			catch {
				return;
			}
			console.log(`config: ${config.team} vs ${config.opponent}, ${config.players.length} players`);
			saveConfig();
			draw(true);
		}
	});
}
catch {
	message = undefined;
}

restoreConfig();

if (restore())
	console.log(`resumed at ${formatClock(remainingSeconds())}`);

setInterval(tick, 1000);
draw(true);
