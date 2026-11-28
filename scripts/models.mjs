// Build step: a small list of every device model the device library knows (model, make, description, other names),
// so "What are you adding?" can search it without loading the whole library into memory at run time.
import {readdirSync, writeFileSync} from "node:fs";
import {createRequire} from "node:module";
const require = createRequire(import.meta.url), folder = new URL("../node_modules/zigbee-herdsman-converters/dist/devices/", import.meta.url).pathname, models = [];
for (const file of readdirSync(folder).filter(name => name.endsWith(".js"))) {
  for (const definition of require(folder + file).definitions ?? []) {
    const also = (definition.whiteLabel ?? []).map(label => [label.vendor ?? definition.vendor, label.model].join(" ")).join(", ");
    models.push(also ? [definition.model, definition.vendor, definition.description, also] : [definition.model, definition.vendor, definition.description]);
  }
}
writeFileSync(new URL("../dist/models.json", import.meta.url), JSON.stringify(models));
console.log(`models.json: ${models.length} models`);
