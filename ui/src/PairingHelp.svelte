<script>
  // How to put a device in pairing mode (or reset it), from its page on zigbee2mqtt.io. With no model yet, a search
  // ("What are you adding?") over every model the device library knows; pick one and its steps show here.
  import {call} from "./api.svelte.js";
  import {markdown} from "./markdown.js";
  import Pic from "./Pic.svelte";
  let {model = "", title = "Pairing steps"} = $props();
  let text = $state(""), results = $state([]), chosen = $state(null), info = $state(null), loading = $state(false), searchTimer;
  $effect(() => {if (model) pick({model})});
  function search() {clearTimeout(searchTimer); const query = text.trim(); if (query.length < 2) {results = []; return} searchTimer = setTimeout(() => call("modelSearch", {text: query}).then(found => results = found).catch(() => results = []), 200)}
  async function pick(row) {
    chosen = row; results = []; info = null; loading = true;
    try {info = await call("pairing", {model: row.model})} catch {info = {model: row.model, page: `https://www.zigbee2mqtt.io/devices/${encodeURIComponent(row.model.replace(/[/ ]/g, "_"))}.html`}}
    loading = false;
  }
</script>
<div class="pairing">
  {#if !model}
    {#if !chosen}
      <label class="find"><span class="muted">What are you adding?</span><input class="text" type="search" placeholder="Model or make, e.g. TRVZB, IKEA bulb" bind:value={text} oninput={search}></label>
      {#if results.length}<div class="results" role="listbox" aria-label="Matching devices">{#each results as row (row.model)}<button role="option" aria-selected="false" class="result" onclick={() => pick(row)}><Pic device={{model: row.model}} size={34}/><span class="words"><b>{row.vendor} {row.model}</b><span class="muted">{row.description}</span></span></button>{/each}</div>
      {:else if text.trim().length >= 2}<p class="muted small">No match yet. Try the model printed on the device or its box.</p>{/if}
    {:else}
      <div class="picked"><Pic device={{model: chosen.model}} size={34}/><b>{info?.vendor ?? chosen.vendor ?? ""} {chosen.model}</b><button class="link" onclick={() => {chosen = null; info = null}}>Change</button></div>
    {/if}
  {/if}
  {#if chosen}
    {#if loading}<p class="muted small">Looking up its steps…</p>
    {:else if info?.steps}
      <div class="steps-text">{#if model}<b class="title">{title}</b>{/if}{@html markdown(info.steps)}</div>
      <p class="credit">From the device's page on zigbee2mqtt.io, written by people who own one. <a href={info.page} target="_blank" rel="noopener">Full page ↗</a></p>
    {:else if info}
      <p class="small">No pairing notes for this one yet. Usually: hold its button until it blinks, or for a bulb, switch it off and on 5 times. <a href={info.page} target="_blank" rel="noopener">Its page on zigbee2mqtt.io ↗</a></p>
    {/if}
  {/if}
</div>
<style>
  .pairing{display:flex;flex-direction:column;gap:8px;font-size:14px}
  .find{display:flex;flex-direction:column;gap:4px}
  .results{display:flex;flex-direction:column;gap:4px;max-height:280px;overflow-y:auto}
  .result{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:12px;text-align:left;border:1px solid transparent}
  .result:hover{background:var(--glass-hover);border-color:var(--glass-border)}
  .words{display:flex;flex-direction:column;min-width:0}.words .muted{font-size:12.5px}
  .picked{display:flex;align-items:center;gap:10px}.picked .link{margin-left:auto}
  .steps-text{padding:10px 12px;border-radius:12px;background:var(--well);border:1px solid var(--glass-border);line-height:1.5}
  .steps-text :global(p){margin:0 0 8px}.steps-text :global(ul),.steps-text :global(ol){margin:0 0 8px;padding-left:1.3em}.steps-text :global(li){margin:3px 0}
  .steps-text :global(code){font-size:.92em;padding:1px 5px;border-radius:5px;background:var(--glass)}
  .steps-text .title{display:block;margin-bottom:6px}
  .credit{font-size:12.5px;color:var(--muted);margin:0}
  .small{font-size:13.5px;margin:0}
  .link{color:var(--accent)}
</style>
