<script>
  // Find it: the device blinks (or beeps) for 15 s so you can see which one it is. Only for devices that can (the Identify cluster).
  // A sleeping battery device gets it when it next wakes; one that isn't answering says so instead of pretending.
  import {call} from "./api.svelte.js";
  import {view} from "./ui.svelte.js";
  import Icon from "./Icon.svelte";
  let {device} = $props();
  let busy = $state(false), failed = $state("");
  let left = $derived(device.find?.until ? Math.max(0, Math.ceil((device.find.until - view.now) / 1000)) : 0);
  let waiting = $derived(!left && !!device.find?.waiting && device.find.waiting > view.now);
  async function find(seconds) {busy = true; failed = ""; try {await call("identify", {ieee: device.ieee, seconds})} catch (error) {failed = error.message} busy = false}
</script>
{#if device.findable}
  {#if left}
    <div class="find on" role="status">
      <span class="blink" aria-hidden="true"></span>
      <span class="words"><b>Blinking now · {left} s left</b><span class="muted">Look for its light flashing</span></span>
      <span class="btns">
        <button class="pill ghost" disabled={busy} onclick={() => find(15)}>More time</button>
        <button class="pill ghost" disabled={busy} onclick={() => find(0)}>Stop</button>
      </span>
    </div>
  {:else if waiting}
    <div class="find on" role="status">
      <span class="blink slow" aria-hidden="true"></span>
      <span class="words"><b>Waiting for it to wake</b><span class="muted">It blinks when it next wakes, usually within a few minutes. Pressing its button wakes it now.</span></span>
      <span class="btns">
        <button class="pill ghost" disabled={busy} onclick={() => find(0)}>Cancel</button>
      </span>
    </div>
  {:else}
    <button class="find go" disabled={busy} onclick={() => find(15)}><Icon name="search"/>{busy ? "Asking it…" : "Find it"}</button>
    <span class="note" class:bad={failed}>{failed || "Makes its light blink for 15 seconds, so you can see where it is."}</span>
  {/if}
{/if}
<style>
  .find{display:flex;align-items:center;gap:10px;min-height:44px;border-radius:14px;font:inherit;color:var(--text)}
  .find.go{justify-content:center;gap:8px;width:100%;font-size:15px;border:1px solid color-mix(in srgb,var(--sky) 55%,transparent);background:linear-gradient(135deg,color-mix(in srgb,var(--sky) 35%,transparent),color-mix(in srgb,var(--sky) 15%,transparent));cursor:pointer}
  .find.go:disabled{opacity:.6}
  .find.on{flex-wrap:wrap;padding:8px 12px;border:1px solid color-mix(in srgb,var(--amber) 55%,transparent);background:color-mix(in srgb,var(--amber) 12%,transparent)}
  .btns{display:flex;gap:8px;margin-left:auto}
  .blink{width:14px;height:14px;flex:none;border-radius:50%;background:var(--amber);animation:findblink 1s steps(2,start) infinite}
  .blink.slow{animation-duration:2.4s}
  @keyframes findblink{50%{opacity:.25}}
  @media (prefers-reduced-motion:reduce){.blink{animation:none}}
  .words{flex:1 1 180px;min-width:0;display:flex;flex-direction:column;gap:2px}.words b{font-weight:500;font-size:15px}.words .muted{font-size:13px}
  .note{display:block;margin-top:-4px;font-size:13px;color:var(--muted);text-align:center}.note.bad{color:var(--red)}
</style>
