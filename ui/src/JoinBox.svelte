<script>
  // Add devices, as three steps: pairing mode, where it joins, wait. A device that turns up shows its join step by step, then Accept, then a name. Finish closes joining and highlights what was added.
  import {live, act} from "./api.svelte.js";
  import {view} from "./ui.svelte.js";
  import Pic from "./Pic.svelte";
  import JoinStatus from "./JoinStatus.svelte";
  import PairingHelp from "./PairingHelp.svelte";
  import {deviceBars, makeModel} from "./util.js";
  import {finishJoin} from "./join.js";
  let snap = $derived(live.snap);
  let found = $derived(snap.join.found.map(ieee => snap.devices.find(device => device.ieee === ieee)).filter(Boolean));
  let reportOf = ieee => snap.joinReports?.find(report => report.ieee === ieee);
  let routers = $derived(snap.devices.filter(device => device.kind === "router" && device.status === "accepted" && device.health.online));
  let moving = $derived(snap.join.moving), nameOf = ieee => ieee === snap.stickIeee ? "the adapter" : snap.devices.find(device => device.ieee === ieee)?.name ?? "it";
  let left = $derived(Math.max(0, Math.round((snap.join.endsAt - view.now) / 1000)));
  function joinNear(via) {act("join", {seconds: Math.max(30, left), via})}
  let where = $derived(!snap.join.via ? "anywhere" : snap.join.via === snap.stickIeee ? "adapter" : "plug");
  let warnOpen = $state(false), helpOpen = $state(false), throughOpen = $state(false);
  // Force join through: anything, the adapter, or one router (plugged-in devices), strongest signal first
  let routerList = $derived(routers.map(router => Object.assign({}, router, {bars: deviceBars(router, snap.stickIeee)})).sort((first, second) => second.bars - first.bars || first.name.localeCompare(second.name)));
  let whereLabel = $derived(where === "anywhere" ? "Anything (recommended)" : where === "adapter" ? "The adapter" : nameOf(snap.join.via));
  let whereHint = $derived(where === "anywhere" ? "The adapter or any router nearby" : where === "adapter" ? "Only the adapter lets devices in" : "Only this router lets devices in");
  function choose(via) {throughOpen = false; joinNear(via)}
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
    <li class="col"><span class="line"><span class="num">1</span><span class="say grow"><b>Pairing mode</b><span class="muted">Make sure the device is in pairing mode, for example hold its button until it blinks. Many new devices start in pairing mode the first time they're powered on.</span>
      <button class="link how" aria-expanded={helpOpen} onclick={() => helpOpen = !helpOpen}>{helpOpen ? "Hide the steps" : "How do I put mine in pairing mode?"}</button></span></span>
      {#if helpOpen}<div class="help"><PairingHelp/></div>{/if}
    </li>
    <li class="col"><span class="line"><span class="num">2</span><span class="say grow"><b>Force join through</b>
      <button class="through" aria-haspopup="listbox" aria-expanded={throughOpen} onclick={() => throughOpen = !throughOpen}><span class="words"><span>{whereLabel}</span><span class="muted">{whereHint}</span></span><svg class="icon small" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button>
      <span class="muted note">Only change this for a device you can't move, like a radiator valve: pick the router nearest to it.</span>
      {#if where === "anywhere" && snap.join.skipped?.length}<span class="skip">Skipping {snap.join.skipped.map(nameOf).join(", ")}: weak link</span>{/if}
      </span></span>
      {#if throughOpen}
        <button class="sheet-scrim" aria-label="Close" onclick={() => throughOpen = false}></button>
        <div class="sheet" role="listbox" aria-label="Force join through">
          <b class="sheet-title">Force join through</b>
          <span class="muted small">Routers are plugged-in devices that pass messages on. Strongest signal first.</span>
          <button role="option" aria-selected={where === "anywhere"} class="opt" class:on={where === "anywhere"} onclick={() => choose("")}><span class="words"><span>Anything (recommended)</span><span class="muted">The adapter or any router nearby</span></span>{#if where === "anywhere"}<span class="tick">✓</span>{/if}</button>
          <button role="option" aria-selected={where === "adapter"} class="opt" class:on={where === "adapter"} onclick={() => choose(snap.stickIeee)}><span class="words"><span>The adapter</span><span class="muted">For a device right next to it</span></span>{#if where === "adapter"}<span class="tick">✓</span>{/if}</button>
          {#if routerList.length}<span class="sheet-head">Routers</span>{/if}
          {#each routerList as router (router.ieee)}
            <button role="option" aria-selected={snap.join.via === router.ieee} class="opt" class:on={snap.join.via === router.ieee} onclick={() => choose(router.ieee)}><span class="words"><span>{router.name}</span><span class="muted">{router.note || makeModel(router)}</span></span><span class="bars" aria-label="Signal">{#each [1, 2, 3, 4] as bar}<b class:on={bar <= router.bars} style="height:{bar * 3 + 1}px"></b>{/each}</span>{#if snap.join.via === router.ieee}<span class="tick">✓</span>{/if}</button>
          {/each}
        </div>
      {/if}
    </li>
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
  .say{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:14px}
  .say b{font-weight:500;font-size:15px}
  .grow{flex:1}
  .skip{font-size:12.5px;color:var(--amber);margin-top:2px}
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
  .steps li.col{flex-direction:column;align-items:stretch}.line{display:flex;gap:12px;align-items:flex-start}
  .how{align-self:flex-start;margin-top:4px;font-size:13.5px;color:var(--accent);padding:0}
  .help{padding:2px 0 2px 36px}
  .through{display:flex;align-items:center;gap:10px;width:100%;min-height:46px;margin-top:6px;padding:7px 12px;border-radius:12px;border:1px solid var(--glass-border);background:var(--well);text-align:left}
  .through .words,.opt .words{flex:1;min-width:0;display:flex;flex-direction:column}.through .muted,.opt .muted{font-size:12.5px}
  .note{font-size:13px;margin-top:6px}
  .sheet-scrim{position:fixed;inset:0;z-index:62;background:rgba(5,8,16,.45);cursor:default}
  .sheet{position:fixed;z-index:63;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,calc(100vw - 24px));max-height:min(560px,80vh);overflow-y:auto;display:flex;flex-direction:column;gap:4px;padding:14px 12px;border-radius:18px;background:var(--sheet);border:1px solid var(--glass-border);box-shadow:var(--shadow)}
  .sheet-title{font-size:16px;font-weight:500;padding:0 6px}.sheet .small{padding:0 6px 6px;font-size:13px}
  .sheet-head{padding:10px 6px 4px;font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}
  .opt{display:flex;align-items:center;gap:12px;width:100%;min-height:50px;padding:7px 10px;border-radius:12px;border:1px solid transparent;text-align:left}
  .opt:hover{background:var(--glass)}.opt.on{background:var(--active-bg);border-color:var(--active-border)}
  .tick{color:var(--blue);font-weight:600}
  .bars{display:inline-flex;align-items:flex-end;gap:2px;height:14px}.bars b{width:3px;border-radius:1px;background:var(--faint)}.bars b.on{background:var(--text)}
  @media (max-width:700px){.sheet{top:auto;bottom:0;left:0;right:0;transform:none;width:auto;max-height:75vh;border-radius:20px 20px 0 0;padding-bottom:calc(16px + env(safe-area-inset-bottom))}}
</style>
