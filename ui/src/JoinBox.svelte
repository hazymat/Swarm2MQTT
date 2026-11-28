<script>
  // Add devices, as three steps: pairing mode, where it joins, wait. A device that turns up shows its join step by step, then Accept, then a name. Finish closes joining and highlights what was added.
  import {live, act} from "./api.svelte.js";
  import {view} from "./ui.svelte.js";
  import Pic from "./Pic.svelte";
  import JoinStatus from "./JoinStatus.svelte";
  import {finishJoin} from "./join.js";
  let snap = $derived(live.snap);
  let found = $derived(snap.join.found.map(ieee => snap.devices.find(device => device.ieee === ieee)).filter(Boolean));
  let reportOf = ieee => snap.joinReports?.find(report => report.ieee === ieee);
  let routers = $derived(snap.devices.filter(device => device.kind === "router" && device.status === "accepted" && device.health.online));
  let moving = $derived(snap.join.moving), nameOf = ieee => ieee === snap.stickIeee ? "the adapter" : snap.devices.find(device => device.ieee === ieee)?.name ?? "it";
  let left = $derived(Math.max(0, Math.round((snap.join.endsAt - view.now) / 1000)));
  function joinNear(via) {act("join", {seconds: Math.max(30, left), via})}
  let where = $derived(!snap.join.via ? "anywhere" : snap.join.via === snap.stickIeee ? "adapter" : "plug");
  let whyOpen = $state(false), warnOpen = $state(false);
  // accepted here: named next, then remembered so Finish can show them
  let naming = $state({});
  function accept(device) {act("accept", {ieee: device.ieee}).then(() => {naming = Object.assign({}, naming, {[device.ieee]: {name: device.name, note: device.note ?? "", done: false}}); view.joinAdded = view.joinAdded.concat([device.ieee])}).catch(() => {})}
  async function saveName(device) {
    const draft = naming[device.ieee];
    if (draft.name.trim() && draft.name.trim() !== device.name) await act("rename", {ieee: device.ieee, name: draft.name.trim()}).catch(() => {});
    if (draft.note.trim() !== (device.note ?? "")) await act("note", {ieee: device.ieee, note: draft.note.trim()}).catch(() => {});
    naming = Object.assign({}, naming, {[device.ieee]: Object.assign({}, draft, {done: true})});
  }
</script>

<div class="card joinbox">
  <h4>Add devices</h4>
  {#if moving}<div class="callout info"><span class="t">Moving <b>{nameOf(moving.ieee)}</b> to <b>{nameOf(moving.via)}</b>: press its button to wake it.</span></div>{/if}
  {#if live.rejoin}<div class="callout info"><span class="t">Waiting for <b>{live.rejoin.name}</b>. It gets its old name and settings back.</span></div>{/if}

  <ol class="steps">
    <li><span class="num">1</span><span class="art blink" aria-hidden="true"><svg viewBox="0 0 40 40"><rect x="9" y="6" width="22" height="28" rx="6" fill="none" stroke="currentColor" stroke-width="2"/><circle class="led" cx="20" cy="15" r="3"/><circle cx="20" cy="26" r="4" fill="none" stroke="currentColor" stroke-width="2"/></svg></span><span class="say"><b>Pairing mode</b><span class="muted">Hold its button until it blinks</span></span></li>
    <li><span class="num">2</span><span class="say grow"><b class="jt">Joins through<button class="info" aria-label="Which one?" aria-expanded={whyOpen} onclick={() => whyOpen = !whyOpen}>i</button></b>
      <span class="seg pick">
        <button class:on={where === "anywhere"} onclick={() => joinNear("")}>Anywhere</button>
        <button class:on={where === "adapter"} onclick={() => joinNear(snap.stickIeee)}>Adapter</button>
        {#if routers.length}<select class:on={where === "plug"} value={where === "plug" ? snap.join.via : ""} onchange={event => joinNear(event.currentTarget.value)} aria-label="A plug"><option value="" disabled>A plug…</option>{#each routers as router (router.ieee)}<option value={router.ieee}>{router.name}</option>{/each}</select>{/if}
      </span>
      {#if where === "anywhere" && snap.join.skipped?.length}<span class="skip">Skipping {snap.join.skipped.map(nameOf).join(", ")}: weak link</span>{/if}
      </span></li>
    {#if whyOpen}<li class="why">Anywhere suits most devices. Adapter: it's right next to the adapter. A plug: it can't be moved, so pick the plug nearest it.</li>{/if}
    <li><span class="num">3</span><span class="art radar" aria-hidden="true"><i></i><i></i><i></i><b></b></span><span class="say"><b>{found.length ? "Found" : "Waiting for devices…"}</b>{#if !found.length}<span class="muted">They appear here</span>{/if}</span></li>
  </ol>

  {#if found.length}<div class="found">
    {#each found as device (device.ieee)}
      {@const report = reportOf(device.ieee)}
      {@const draft = naming[device.ieee]}
      <div class="dev">
        <div class="row"><Pic {device} size={34}/><b class="dn">{device.name}</b>
          {#if device.status === "waiting"}<span class="acts"><button class="pill" style="background:var(--mint)" onclick={() => accept(device)}>Accept</button><button class="pill ghost" onclick={() => view.open = device.ieee}>Look</button></span>
          {:else if draft?.done}<span class="ok">✓ Added</span>
          {:else if report && report.outcome !== "ready" && report.outcome !== "joining"}<span style="color:var(--red)">Didn't finish</span>
          {:else if !draft && !device.controls.length}<span class="muted">Getting to know it…</span>
          {:else if !draft}<span class="ok">✓ Ready</span>{/if}
        </div>
        {#if report && !(draft?.done)}<JoinStatus {report}/>{/if}
        {#if draft && !draft.done}
          <div class="name">
            <span class="ok big">✓ In. Name it</span>
            <input class="text" bind:value={draft.name} placeholder="Name" onkeydown={event => {if (event.key === "Enter") saveName(device)}}>
            <input class="text" bind:value={draft.note} placeholder="Where it is (optional)" onkeydown={event => {if (event.key === "Enter") saveName(device)}}>
            <p class="fieldhint">The name is its MQTT topic too: <code>{snap.mqtt.settings.baseTopic}/{(draft.name || device.name).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}</code></p>
            <button class="pill primary" onclick={() => saveName(device)}>Done</button>
          </div>
        {/if}
      </div>
    {/each}
    <span class="muted another">Another one? Just put it in pairing mode.</span>
  </div>{/if}

  <div class="foot">
    <button class="warnline" aria-expanded={warnOpen} onclick={() => warnOpen = !warnOpen}><svg width="14" height="14" viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="8" width="12" height="9" rx="2" fill="var(--amber)"/><path d="M6 8V5a3 3 0 0 1 6 0" fill="none" stroke="var(--amber)" stroke-width="2"/></svg>Open to any device nearby</button>
    <button class="pill primary finish" onclick={finishJoin}>Finish<kbd>Esc</kbd></button>
  </div>
  {#if warnOpen}<p class="fieldhint">While this is open, any device nearby can join and gets your network key, a neighbour's too. It closes by itself after 4 minutes. Finish closes it now; what you added stays.</p>{/if}
</div>

<style>
  .joinbox{padding:16px;border-color:color-mix(in srgb,var(--amber) 55%,transparent);display:flex;flex-direction:column;gap:12px}
  .top{display:flex;align-items:baseline;justify-content:space-between}
  h4{font-size:18px;font-weight:500}
  .clock{color:var(--muted);font-variant-numeric:tabular-nums;font-size:14px}
  .steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
  .steps li{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:14px;background:var(--glass);border:1px solid var(--glass-border)}
  .num{flex:none;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:600;background:var(--accent);color:#fff}
  .art{flex:none;width:40px;height:40px;display:grid;place-items:center;color:var(--muted);position:relative}
  .art svg{width:40px;height:40px}
  .led{fill:var(--amber);animation:blink 1s steps(2,start) infinite}@keyframes blink{50%{opacity:.15}}
  .say{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:14px}
  .say b{font-weight:500;font-size:15px}
  .grow{flex:1}
  .pick{margin-top:4px;display:flex;flex-wrap:wrap;max-width:100%}
  .pick button,.pick select{padding:5px 10px;border-radius:14px;font-size:13.5px;color:var(--muted);background:none;border:0;min-width:0}
  .pick select{max-width:104px;-webkit-appearance:none;appearance:none;text-overflow:ellipsis}
  .pick .on{background:color-mix(in srgb,var(--accent) 30%,transparent);color:var(--text);font-weight:500}
  .skip{font-size:12.5px;color:var(--amber);margin-top:2px}
  .jt{display:flex;align-items:center;gap:8px}.info{flex:none;width:20px;height:20px;border-radius:50%;border:1px solid var(--glass-border);font-size:11.5px;font-style:italic;font-weight:400;color:var(--muted)}
  .steps li.why{display:block;font-size:13.5px;color:var(--muted);background:none;border:0;padding:0 12px 0 48px;margin-top:-4px}
  .radar i{position:absolute;inset:8px;border-radius:50%;border:2px solid var(--blue);opacity:0;animation:ping 2.4s ease-out infinite}
  .radar i:nth-child(2){animation-delay:.8s}.radar i:nth-child(3){animation-delay:1.6s}
  .radar b{width:10px;height:10px;border-radius:50%;background:var(--blue)}
  @keyframes ping{0%{transform:scale(.3);opacity:.9}100%{transform:scale(1.25);opacity:0}}
  .found{display:flex;flex-direction:column;gap:10px}
  .dev{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:14px;border:1px solid var(--active-border);background:color-mix(in srgb,var(--accent) 8%,transparent);animation:arrive .4s ease-out}
  @keyframes arrive{from{transform:translateY(-6px);opacity:0}}
  .row{display:flex;align-items:center;gap:10px}
  .dn{flex:1;min-width:0;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .acts{display:flex;gap:6px}
  .ok{color:var(--green);font-weight:500;white-space:nowrap}.ok.big{font-size:15px}
  .name{display:flex;flex-direction:column;gap:8px}
  .name .pill{align-self:flex-start}
  .another{font-size:13px;text-align:center}
  .foot{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .warnline{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--muted);text-align:left}
  .finish{padding:9px 22px;font-size:15px}
</style>
