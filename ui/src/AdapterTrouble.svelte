<script>
  // "While you were away": the Zigbee adapter dropped out several times, or for long, and nobody was watching. Shown once per
  // new batch on this device (Got it), never for a single quick blip, never for one seen live (App marks those).
  import {live} from "./api.svelte.js";
  import {view, save, go} from "./ui.svelte.js";
  import {clock} from "./util.js";
  let trouble = $derived(live.snap.adapterTrouble);
  let seen = $state((() => {try {return JSON.parse(localStorage.getItem("s2m-trouble-seen")) ?? 0} catch {return 0}})());
  let info = $state(false);
  let show = $derived(!!trouble && trouble.latest > seen);
  const seconds = ms => ms === undefined ? "" : ms < 90e3 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60e3)} min`;
  let title = $derived(!trouble ? "" : trouble.count === 1 ? `Zigbee adapter was out for ${seconds(trouble.longestMs)}` : `Zigbee adapter dropped out ${trouble.count} times in the last day`);
  let sub = $derived(!trouble ? "" : trouble.count === 1 ? "It's back now." : trouble.longestMs > 60e3 ? `Usually back in ${seconds(trouble.typicalMs)}; the longest was ${seconds(trouble.longestMs)}` : `Back each time in about ${seconds(trouble.typicalMs)}`);
  let weak = $derived(trouble?.cause?.rssi !== undefined && trouble.cause.rssi <= -85);
  function gotIt() {seen = trouble.latest; save("s2m-trouble-seen", seen)}
</script>
{#if show}
  <section class="trouble" aria-label="Zigbee adapter trouble">
    <div class="head">
      <svg class="warn" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9L2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
      <span class="words"><b>{title}</b><span class="muted">{sub}</span></span>
      <button class="info" aria-label="More detail" aria-expanded={info} onclick={() => info = !info}>i</button>
    </div>
    {#if trouble.cause}<p>Mostly while talking to <b>{trouble.cause.name}</b>{weak ? `, weak signal (${trouble.cause.rssi} dBm)` : ""}.{trouble.cause.resting ? " Swarm2MQTT now pauses its own checks on it." : ""}</p>{/if}
    {#if info}
      <ul class="detail">
        {#each trouble.drops as drop}<li>{clock(drop.ts)} · {drop.downMs !== undefined ? `back in ${seconds(drop.downMs)}` : "still out"}{drop.busyWith ? ` · sending to ${drop.busyWith}` : ""}</li>{/each}
        <li>The adapter stopped answering Swarm2MQTT, then started again. Devices couldn't be reached until it was back.</li>
      </ul>
    {/if}
    <div class="acts">
      {#if trouble.cause}<button class="pill" onclick={() => {go("home"); view.open = trouble.cause.ieee}}>Look at {trouble.cause.name}</button>{/if}
      <button class="pill ghost" onclick={gotIt}>Got it</button>
    </div>
    <span class="help">{trouble.cause && weak ? "What helps: a plug half-way between it and the adapter." : trouble.cause ? "What helps: check it has power, or remove it if it's gone." : "If it keeps happening, check the adapter's power and network cable."}</span>
  </section>
{/if}
<style>
  .trouble{display:flex;flex-direction:column;gap:8px;padding:14px;border-radius:16px;background:color-mix(in srgb,var(--amber) 12%,transparent);border:1px solid color-mix(in srgb,var(--amber) 50%,transparent)}
  .head{display:flex;align-items:flex-start;gap:10px}
  .warn{width:22px;height:22px;flex:none;fill:none;stroke:var(--amber);stroke-width:2;stroke-linecap:round;stroke-linejoin:round;margin-top:1px}
  .words{flex:1;display:flex;flex-direction:column;gap:2px}.words b{font-weight:500;font-size:15.5px}.words .muted{font-size:13.5px}
  .info{width:28px;height:28px;flex:none;border-radius:50%;border:1px solid var(--glass-border);font-style:italic;color:var(--muted)}
  p{margin:0;padding-left:32px;font-size:14px;line-height:1.45}p b{font-weight:500}
  .detail{margin:0 0 0 32px;padding-left:16px;font-size:13px;line-height:1.5;color:var(--muted)}
  .acts{display:flex;gap:8px;flex-wrap:wrap;padding-left:32px}
  .acts .pill:not(.ghost){background:var(--amber);color:#1f2937}
  .help{padding-left:32px;font-size:12.5px;color:var(--muted)}
</style>
