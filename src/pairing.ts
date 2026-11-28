// How to put a device in pairing mode (and reset it): the "Pairing" notes from its page on zigbee2mqtt.io,
// written by people who own the device (GPL-3.0, the same licence as Swarm2MQTT). Fetched once, then kept in the data folder.
// Searching uses dist/models.json, a list of every model the device library knows, made at build time.
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";

type ModelRow = [model: string, vendor: string, description: string, also?: string];
export interface Pairing {model: string; vendor?: string; description?: string; steps?: string; page: string; source: "zigbee2mqtt.io"}
const REFRESH_MS = 30 * 864e5, PAGE = "https://www.zigbee2mqtt.io/devices/", RAW = "https://raw.githubusercontent.com/Koenkk/zigbee2mqtt.io/master/docs/devices/";
let models: ModelRow[] | undefined;
function allModels(): ModelRow[] {
  if (models) return models;
  const file = resolve(dirname(fileURLToPath(import.meta.url)), "models.json");
  try {models = JSON.parse(readFileSync(file, "utf8"))} catch {models = []}
  return models!;
}
const fileName = (model: string) => model.replace(/[/ ]/g, "_");

// "sonoff valve", "TRVZB", "ikea bulb": every word has to match somewhere in the model, make, description or other names
export function searchModels(text: string, limit = 8) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: {row: ModelRow; score: number}[] = [];
  for (const row of allModels()) {
    const model = row[0].toLowerCase(), haystack = row.join(" ").toLowerCase();
    if (!words.every(word => haystack.includes(word))) continue;
    scored.push({row, score: (model === words.join(" ") ? 0 : model.startsWith(words[0]) ? 1 : 2) * 1000 + model.length});
  }
  return scored.sort((first, second) => first.score - second.score).slice(0, limit).map(({row}) => ({model: row[0], vendor: row[1], description: row[2], also: row[3]}));
}

// The page's "Pairing" section, up to the next heading of the same or a higher level, or the end of the notes
export function pairingSection(markdown: string): string | undefined {
  const notes = markdown.split("<!-- Notes END")[0], lines = notes.split("\n");
  const start = lines.findIndex(line => /^#{3,4}\s.*\b(pair|pairing|reset)\b/i.test(line));
  if (start < 0) return undefined;
  const level = lines[start].match(/^#+/)![0].length, out: string[] = [];
  for (const line of lines.slice(start + 1)) {const heading = line.match(/^(#+)\s/); if (heading && heading[1].length <= level) break; out.push(line)}
  const text = out.join("\n").trim();
  return text || undefined;
}

export async function pairingFor(dataDir: string, model: string): Promise<Pairing> {
  const row = allModels().find(candidate => candidate[0] === model), name = fileName(model);
  const info: Pairing = {model, vendor: row?.[1], description: row?.[2], page: PAGE + encodeURIComponent(name) + ".html", source: "zigbee2mqtt.io"};
  const folder = `${dataDir}/pairing`, file = `${folder}/${name.replace(/[^A-Za-z0-9._-]/g, "_")}.md`;
  const cached = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (cached !== undefined && Date.now() - statSync(file).mtimeMs < REFRESH_MS) return Object.assign(info, {steps: pairingSection(cached)});
  try {
    const response = await fetch(RAW + encodeURIComponent(name) + ".md", {signal: AbortSignal.timeout(8000)});
    if (response.status === 404) {mkdirSync(folder, {recursive: true}); writeFileSync(file, ""); return info}
    if (!response.ok) throw new Error(String(response.status));
    const markdown = await response.text();
    mkdirSync(folder, {recursive: true}); writeFileSync(file, markdown);
    return Object.assign(info, {steps: pairingSection(markdown)});
  } catch {return Object.assign(info, {steps: cached ? pairingSection(cached) : undefined})} // offline: the last copy, if any
}
