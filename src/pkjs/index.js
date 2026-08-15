// Phone-side half of Soccer Timer: it owns the settings page where the roster
// is typed, and pushes the result to the watch, which caches it.
//
// The settings page is served as a data: URL so the app needs no hosting. The
// watch keeps the last roster it received, so the phone only has to be in
// range when you change it.

var MAX_PLAYERS = 30;

function defaultConfig() {
  return { team: "US", opponent: "OPP", players: [] };
}

function loadConfig() {
  try {
    var saved = JSON.parse(localStorage.getItem("config"));
    if (saved && typeof saved === "object") {
      return {
        team: saved.team || "US",
        opponent: saved.opponent || "OPP",
        players: saved.players || []
      };
    }
  } catch (e) {}
  return defaultConfig();
}

// "7 Sam", "7, Sam", "7" and "Sam" are all accepted, one player per line.
function parseRoster(text) {
  var lines = String(text || "").split("\n");
  var players = [];
  for (var i = 0; i < lines.length && players.length < MAX_PLAYERS; i++) {
    var line = lines[i].replace(/^\s+|\s+$/g, "");
    if (!line) continue;
    var match = /^(\d{1,3})\s*[,.\-:]?\s*(.*)$/.exec(line);
    if (match) {
      players.push({ number: parseInt(match[1], 10), name: match[2].replace(/^\s+|\s+$/g, "") });
    } else {
      players.push({ number: null, name: line });
    }
  }
  return players;
}

function rosterText(players) {
  var lines = [];
  for (var i = 0; i < players.length; i++) {
    var player = players[i];
    var number = (player.number === null || player.number === undefined) ? "" : player.number;
    lines.push((number === "" ? "" : number + " ") + (player.name || ""));
  }
  return lines.join("\n");
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function configPage(config) {
  return [
    '<!DOCTYPE html><html><head>',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>Soccer Timer</title>',
    '<style>',
    'body{font:16px -apple-system,Roboto,sans-serif;margin:0;padding:18px;',
    'background:#111;color:#eee}',
    'h1{font-size:20px;margin:0 0 4px}',
    'p{color:#999;font-size:13px;margin:0 0 18px}',
    'label{display:block;font-size:13px;color:#999;margin:14px 0 4px}',
    'input,textarea{width:100%;box-sizing:border-box;padding:10px;font-size:16px;',
    'border:1px solid #444;border-radius:6px;background:#1c1c1c;color:#eee}',
    'textarea{height:220px;font-family:ui-monospace,Menlo,monospace}',
    'button{width:100%;margin-top:22px;padding:14px;font-size:17px;border:0;',
    'border-radius:6px;background:#ff4700;color:#fff}',
    '</style></head><body>',
    '<h1>Soccer Timer</h1>',
    '<p>Team names show next to the score, so keep them short.</p>',
    '<label for="team">My team</label>',
    '<input id="team" maxlength="8" value="' + escapeHtml(config.team) + '">',
    '<label for="opponent">Opponent</label>',
    '<input id="opponent" maxlength="8" value="' + escapeHtml(config.opponent) + '">',
    '<label for="roster">Roster &mdash; one player per line, number then name</label>',
    '<textarea id="roster" placeholder="7 Sam&#10;10 Alex&#10;4 Jordan">',
    escapeHtml(rosterText(config.players)),
    '</textarea>',
    '<button id="save">Save</button>',
    '<script>',
    'document.getElementById("save").addEventListener("click", function () {',
    '  var out = {',
    '    team: document.getElementById("team").value,',
    '    opponent: document.getElementById("opponent").value,',
    '    roster: document.getElementById("roster").value',
    '  };',
    '  document.location = "pebblejs://close#" + encodeURIComponent(JSON.stringify(out));',
    '});',
    '<\/script></body></html>'
  ].join("");
}

function sendConfig() {
  var config = loadConfig();
  Pebble.sendAppMessage(
    { config: JSON.stringify(config) },
    function () { console.log("roster sent: " + config.players.length + " players"); },
    function (e) { console.log("roster send failed: " + JSON.stringify(e)); }
  );
}

Pebble.addEventListener("ready", function () {
  sendConfig();
});

Pebble.addEventListener("showConfiguration", function () {
  Pebble.openURL("data:text/html;charset=utf-8," + encodeURIComponent(configPage(loadConfig())));
});

Pebble.addEventListener("webviewclosed", function (e) {
  if (!e || !e.response) return;   // cancelled

  var submitted;
  try {
    submitted = JSON.parse(decodeURIComponent(e.response));
  } catch (err) {
    console.log("bad config response: " + err);
    return;
  }

  var config = {
    team: (submitted.team || "US").substring(0, 8),
    opponent: (submitted.opponent || "OPP").substring(0, 8),
    players: parseRoster(submitted.roster)
  };
  localStorage.setItem("config", JSON.stringify(config));
  sendConfig();
});
