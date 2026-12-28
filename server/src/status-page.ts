import { DEFAULT_TEAM, TEAM_COLORS } from "@star-defender/shared";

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
        <div class="muted">Choose a team and send its link. Pick an address your players can reach from their network.</div>
        <label for="team">Team color:</label>
        <select id="team"></select>
        <div id="invites"></div>
      </div>
    </main>
    <script>
      const $ = (id) => document.getElementById(id);
      const teams = ${JSON.stringify(TEAM_COLORS)};
      const teamSelect = $("team");
      for (const team of Object.keys(teams)) {
        const option = document.createElement("option");
        option.value = team;
        option.textContent = team[0].toUpperCase() + team.slice(1);
        teamSelect.append(option);
      }
      teamSelect.value = ${JSON.stringify(DEFAULT_TEAM)};
      let currentInvites = [];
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
        const key = JSON.stringify([invites, teamSelect.value]);
        if (key === renderedInvites) return;
        renderedInvites = key;
        const root = $("invites");
        root.replaceChildren();
        for (const base of invites) {
          const invite = new URL(base);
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
