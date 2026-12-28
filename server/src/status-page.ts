import { DEFAULT_GAME_SIZE, DEFAULT_TEAM, WORLDS } from "@star-defender/shared";

const lobbyTeams = Object.fromEntries(Object.entries(WORLDS)
  .map(([size, { bases }]) => [size, bases.map(({ team }) => team)]));

export const STATUS_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Star Defender server</title>
    <style>
      body { margin: 0; padding: 32px; background: #050914; color: #e8eefc; font-family: system-ui, sans-serif; }
      main { max-width: 640px; margin: 0 auto; }
      h1 { margin-top: 0; }
      .count { font-size: 64px; font-weight: 700; color: #4f8; line-height: 1; }
      .muted { color: #8a97b5; font-size: 14px; }
      .card { background: #0d1530; border: 1px solid #1c2a55; border-radius: 8px; padding: 16px; margin: 16px 0; }
      .invite { display: flex; gap: 8px; align-items: center; margin: 8px 0; }
      .invite input { flex: 1; padding: 8px; font-family: ui-monospace, monospace; background: #050914; color: inherit; border: 1px solid #1c2a55; border-radius: 4px; }
      .invite a { color: #8cf; }
      select { padding: 8px; font-size: 16px; }
      button { padding: 8px 12px; border: none; border-radius: 4px; background: #2a6; color: #fff; cursor: pointer; }
      #error { color: #f88; }
    </style>
  </head>
  <body>
    <main>
      <h1>Star Defender server</h1>
      <div class="card">
        <div class="count" id="players">-</div>
        <div>players in game</div>
        <div class="muted"><span id="connections">-</span> open connections &middot; up <span id="uptime">-</span></div>
        <div id="error"></div>
      </div>
      <div class="card">
        <h2 style="margin-top:0">Invite players</h2>
        <div class="muted">Choose a game size and team. Pick an address your players can reach from their network.</div>
        <label for="size">Game size:</label>
        <select id="size"></select>
        <label for="team">Team color:</label>
        <select id="team"></select>
        <div id="invites"></div>
      </div>
    </main>
    <script>
      const $ = (id) => document.getElementById(id);
      const teams = ${JSON.stringify(lobbyTeams)};
      const sizeSelect = $("size");
      const teamSelect = $("team");
      function option(value) {
        return new Option(value[0].toUpperCase() + value.slice(1), value);
      }
      function showTeams(preferred) {
        const available = teams[sizeSelect.value];
        teamSelect.replaceChildren(...available.map(option));
        if (available.includes(preferred)) teamSelect.value = preferred;
      }
      sizeSelect.replaceChildren(...Object.keys(teams).map(option));
      sizeSelect.value = ${JSON.stringify(DEFAULT_GAME_SIZE)};
      showTeams(${JSON.stringify(DEFAULT_TEAM)});
      let currentInvites = [];
      sizeSelect.addEventListener("change", () => {
        showTeams(teamSelect.value);
        renderInvites(currentInvites);
      });
      teamSelect.addEventListener("change", () => renderInvites(currentInvites));

      function fmtUptime(s) {
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
        return h ? h + "h " + m + "m" : m + "m " + (s % 60) + "s";
      }

      async function copy(text) {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return;
        }
        // Clipboard API needs HTTPS or localhost; fall back for plain-HTTP LAN addresses.
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }

      let renderedInvites = "";
      function renderInvites(invites) {
        currentInvites = invites;
        const key = JSON.stringify([invites, sizeSelect.value, teamSelect.value]);
        if (key === renderedInvites) return;
        renderedInvites = key;
        const root = $("invites");
        root.replaceChildren();
        for (const base of invites) {
          const invite = new URL(base);
          invite.searchParams.set("size", sizeSelect.value);
          invite.searchParams.set("team", teamSelect.value);
          const url = invite.toString();
          const row = document.createElement("div");
          row.className = "invite";
          const input = document.createElement("input");
          input.readOnly = true;
          input.value = url;
          const btn = document.createElement("button");
          btn.textContent = "Copy invite";
          btn.addEventListener("click", async () => {
            await copy("Join me in Star Defender! " + url);
            btn.textContent = "Copied!";
            setTimeout(() => (btn.textContent = "Copy invite"), 1500);
          });
          const link = document.createElement("a");
          link.href = url;
          link.textContent = "Join";
          row.append(input, btn, link);
          root.append(row);
        }
      }

      async function refresh() {
        try {
          const res = await fetch("/api/status", { cache: "no-store" });
          const s = await res.json();
          $("players").textContent = s.players;
          $("connections").textContent = s.connections;
          $("uptime").textContent = fmtUptime(s.uptimeSeconds);
          $("error").textContent = "";
          renderInvites(s.invites);
        } catch {
          $("error").textContent = "Cannot reach server";
        }
      }
      refresh();
      setInterval(refresh, 2000);
    </script>
  </body>
</html>
`;
