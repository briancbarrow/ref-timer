// Default team names and roster.
//
// The phone config page (Pebble app -> Soccer Timer -> Settings) overwrites
// this and stores the result on the watch, so editing here is only needed if
// you would rather bake the roster into the build than type it on a phone.
//
// Names are drawn at 18px on a 200px screen, so keep them short — first names
// or initials. An empty roster is fine: goals are then recorded without a
// scorer and the pickers are skipped entirely.

export const DEFAULT_CONFIG = {
	team: "US",
	opponent: "OPP",
	players: [
		// { number: 7, name: "Sam" },
		// { number: 10, name: "Alex" },
	]
};

// Team labels share one line with the score, so they have to stay short.
export const MAX_TEAM_NAME = 8;
export const MAX_PLAYER_NAME = 12;
export const MAX_PLAYERS = 30;

export function normalizeConfig(raw) {
	const source = (raw && "object" === typeof raw) ? raw : {};
	const players = [];

	if (Array.isArray(source.players)) {
		for (const entry of source.players) {
			if (!entry || "object" !== typeof entry)
				continue;
			const number = parseInt(entry.number, 10);
			const name = `${entry.name ?? ""}`.trim().slice(0, MAX_PLAYER_NAME);
			if (!name && !(number >= 0))
				continue;
			players.push({
				number: (number >= 0 && number <= 999) ? number : null,
				name
			});
			if (players.length >= MAX_PLAYERS)
				break;
		}
	}

	return {
		team: (`${source.team ?? ""}`.trim() || DEFAULT_CONFIG.team).slice(0, MAX_TEAM_NAME),
		opponent: (`${source.opponent ?? ""}`.trim() || DEFAULT_CONFIG.opponent).slice(0, MAX_TEAM_NAME),
		players
	};
}

// "#7 Sam", or whichever half the player actually has.
export function playerLabel(player) {
	if (!player)
		return "?";
	if (null === player.number)
		return player.name || "?";
	if (!player.name)
		return `#${player.number}`;
	return `#${player.number} ${player.name}`;
}
