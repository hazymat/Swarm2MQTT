// Finish adding devices: close joining, then point out each device added this time with a pulsing border on the list
import {act, live} from "./api.svelte.js";
import {view} from "./ui.svelte.js";
export function finishJoin() {
  const list = view.joinAdded.filter(ieee => live.snap.devices.some(device => device.ieee === ieee));
  act("join", {seconds: 0}).catch(() => {});
  view.joinAdded = [];
  if (!list.length) return;
  view.highlight = list;
  setTimeout(() => document.getElementById("dev-" + list[0])?.scrollIntoView({block: "center", behavior: "smooth"}), 300);
  setTimeout(() => {if (view.highlight === list) view.highlight = []}, 6000);
}
