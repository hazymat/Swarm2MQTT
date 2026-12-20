import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {createServer} from "node:net";
import mqtt from "mqtt";
import {Aedes} from "aedes";
import {checkIns, batteryDaysLeft, health, FALLBACK_OFFLINE} from "../health.js";
import {payloadsFor, MqttBridge, SENT_KEPT} from "../mqtt.js";
import {pairingSection, searchModels} from "../pairing.js";
import {readZ2m, folderFiles, pickFiles} from "../importz2m.js";
import {translate} from "../errors.js";
import {App} from "../app.js";
import {stepFromLog, JoinWatch} from "../joinwatch.js";
import type {DeviceRow} from "../store.js";

const row = (fields: Partial<DeviceRow>): DeviceRow => Object.assign({ieee: "0x1", name: "Sensor", topic: "sensor", format: "json", renames: {}, status: "accepted", kind: "battery", supported: true, controls: [], hidden_controls: [], added_at: 0, state: {}, gaps: []} as DeviceRow, fields);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 8000) {const end = Date.now() + ms; while (!check()) {if (Date.now() > end) throw new Error("timed out"); await wait(50)}}

test("check-ins: fallback until learnt, then three missed check-ins", () => {
  assert.equal(checkIns(row({gaps: [600e3, 600e3]})).offlineAfterMs, FALLBACK_OFFLINE.battery);
  assert.equal(checkIns(row({gaps: Array(20).fill(30e3)})).source, "fallback"); // a motion burst isn't a rhythm
  const learnt = checkIns(row({gaps: Array(50).fill(3600e3)}));
  assert.equal(learnt.source, "learnt"); assert.equal(learnt.typicalMs, 3600e3); assert.equal(learnt.offlineAfterMs, 3 * 3600e3);
  assert.equal(checkIns(row({gaps: Array(200).fill(600e3)})).offlineAfterMs, 2 * 3600e3); // never sooner than a battery device's floor
  assert.equal(checkIns(row({gaps: Array(20).fill(600e3), offline_after_override: 5000})).offlineAfterMs, 5000);
});
test("battery: predicts days left from a falling trend, none from a flat one", () => {
  const day = 864e5, falling = Array.from({length: 10}, (_, index) => ({ts: index * day, value: 50 - index * 2}));
  assert.ok(Math.abs(batteryDaysLeft(falling)! - 16) < .5);
  assert.equal(batteryDaysLeft(Array.from({length: 10}, (_, index) => ({ts: index * day, value: 80}))), undefined);
  assert.equal(batteryDaysLeft(falling.slice(0, 3)), undefined);
});
test("health: a device behind a silent router is cut off, not just offline", () => {
  const now = Date.now(), device = row({last_seen: now - 30 * 3600e3});
  const result = health(device, now, ieee => ieee === "0x1" ? "0xrouter" : undefined, () => false, () => "Landing plug", [], 21, 10);
  assert.equal(result.status, "bad"); assert.equal(result.cutOffBy, "0xrouter"); assert.match(result.reason!, /Landing plug/);
});
test("MQTT payloads: one message, one topic per value, both, with renamed fields", () => {
  const values = {occupancy: true, battery: 80};
  assert.deepEqual(payloadsFor(row({format: "json"}), values, "base"), [["base/sensor", '{"occupancy":true,"battery":80}']]);
  assert.deepEqual(payloadsFor(row({format: "values", renames: {occupancy: "motion"}}), values, "base"), [["base/sensor/motion", "true"], ["base/sensor/battery", "80"]]);
  assert.equal(payloadsFor(row({format: "both"}), values, "base").length, 3);
});

test("sent over MQTT: the last few messages, newest first, each a copy of what went out", () => {
  const bridge = new MqttBridge(() => ({url: "", baseTopic: "base", heartbeatSeconds: 0, retain: false}), () => {}, () => ({}), () => {}), published: string[] = [];
  const device = row({renames: {occupancy: "motion"}}), state: Record<string, unknown> = {occupancy: false, battery: 80};
  bridge.device(device, state);
  assert.equal(bridge.sent.size, 0, "nothing is recorded while not connected");
  bridge.connected = true; bridge.client = {publish: (topic: string) => {published.push(topic)}} as any;
  for (let step = 0; step < SENT_KEPT + 2; step++) {state.battery = 80 - step; bridge.device(device, state)}
  const sent = bridge.sent.get("0x1")!;
  assert.equal(sent.length, SENT_KEPT);
  assert.equal(sent[0].message.battery, 80 - SENT_KEPT - 1, "newest first");
  assert.equal(sent[0].message.motion, false, "renamed as published");
  assert.equal(sent[0].topic, "base/sensor");
  assert.equal(bridge.lastSent("0x1"), sent[0].ts);
  assert.equal(published.length, SENT_KEPT + 2);
});
test("errors: raw herdsman text becomes plain words", () => {
  assert.match(translate("zh:ember: Delivery of BROADCAST failed for '65532' clusterId 54").text, /routers/);
  assert.match(translate("connect ECONNREFUSED 10.0.0.5:6638").text, /network address/);
  assert.match(translate("weird thing", "Hall plug").text, /Hall plug/);
});
test("Zigbee2MQTT import reads network, names and groups without changing the folder", () => {
  const folder = mkdtempSync(`${tmpdir()}/z2m-`);
  writeFileSync(`${folder}/configuration.yaml`, "mqtt:\n  base_topic: zigbee2mqtt\n  server: mqtt://broker:1883\nserial:\n  port: tcp://stick:6638\n  adapter: ember\nadvanced:\n  network_key: '!secret.yaml network_key'\n  pan_id: 6754\n  channel: 15\ndevices:\n  '0xa1':\n    friendly_name: Kitchen sensor\ngroups:\n  '1':\n    friendly_name: Lights\n    devices: [Kitchen sensor]\n");
  writeFileSync(`${folder}/secret.yaml`, "network_key: [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]\n");
  writeFileSync(`${folder}/database.db`, '{"id":1,"type":"Coordinator","ieeeAddr":"0x00"}\n{"id":2,"type":"EndDevice","ieeeAddr":"0xa1","modelId":"TS0202"}\n');
  const result = readZ2m(folderFiles(folder));
  assert.deepEqual(Object.keys(pickFiles({"data/configuration.yaml": "a", "data/log/x.txt": "b"})), ["configuration.yaml"]);
  assert.equal(result.stick.channel, 15); assert.equal(result.stick.adapter, "ember"); assert.equal(result.stick.panId, 6754); assert.equal(result.stick.networkKey.length, 16);
  assert.deepEqual(result.devices.map(device => [device.name, device.topic, device.kind]), [["Kitchen sensor", "Kitchen sensor", "battery"]]);
  assert.deepEqual(result.groups[0].members, ["0xa1"]);
  assert.equal(result.mqtt.baseTopic, "zigbee2mqtt");
});

test("Zigbee2MQTT import: network as Zigbee2MQTT runs it; an old backup of another network is left out; a live mismatch stops it", () => {
  const config = "serial:\n  port: tcp://stick:6638\n  adapter: ember\nadvanced:\n  network_key: [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]\n  pan_id: 6754\n";
  const database = '{"id":1,"type":"Coordinator","ieeeAddr":"0x00"}\n';
  const staleBackup = JSON.stringify({pan_id: "1a62", extended_pan_id: "00124b00258cc1a8", network_key: {key: "0102"}});
  const files: Record<string, string> = {"data/configuration.yaml": config, "data/database.db": database, "data/old/coordinator_backup.json": "{}", "data/coordinator_backup.json": staleBackup};
  const picked = pickFiles(files);
  assert.equal(picked["coordinator_backup.json"], staleBackup); // the top-level one, not the copy in a subfolder
  const result = readZ2m(picked);
  assert.deepEqual(result.stick.extendedPanId, [0xdd, 0xdd, 0xdd, 0xdd, 0xdd, 0xdd, 0xdd, 0xdd]); assert.equal(result.stick.channel, 11);
  assert.equal(picked["coordinator_backup.json"], undefined); assert.match(result.note ?? "", /another network/);
  assert.throws(() => readZ2m({"configuration.yaml": config, "database.db": database, "bridge-info.json": JSON.stringify({network: {pan_id: 6754, channel: 15, extended_pan_id: "0xdddddddddddddddd"}})}), /don't match the network it's running/);
  assert.doesNotThrow(() => readZ2m({"configuration.yaml": config, "database.db": database, "bridge-info.json": JSON.stringify({network: {pan_id: 6754, channel: 11, extended_pan_id: "0xdddddddddddddddd"}})}));
  assert.match(translate("Error: ADAPTER_HOLDS_OTHER_NETWORK pan 1 channel 11").text, /stopped rather than wipe it/);
});

test("end to end with the simulator: MQTT out and in, holding area, undo, heartbeat", {timeout: 60e3}, async () => {
  const broker = await Aedes.createBroker(), server = createServer(broker.handle);
  await new Promise<void>(resolve => server.listen(0, resolve));
  const port = (server.address() as any).port, url = `mqtt://127.0.0.1:${port}`;
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), true);
  app.store.put("mqtt", {url, baseTopic: "s2m", heartbeatSeconds: 1});
  const seen = new Map<string, string>(), watcher = mqtt.connect(url);
  watcher.on("message", (topic, payload) => seen.set(topic, payload.toString()));
  await new Promise(resolve => watcher.on("connect", resolve)); watcher.subscribe("s2m/#");
  await app.start();
  try {
    await until(() => seen.get("s2m/bridge/state") === '{"state":"online"}');
    await until(() => seen.has("s2m/bridge/tele"));
    assert.equal(JSON.parse(seen.get("s2m/bridge/tele")!).adapter, "up");
    await until(() => app.store.devices().length === 10);
    // map: a route note from normal traffic moves a device at once; a plug that misses a check keeps the routes through it, marked as seen earlier
    const stick = (app.radio as any).stick, door = "0x00158d0000000107", climate = "0x00158d0000000108";
    await app.scanNow();
    app.routeSeen([climate, "0xa4c1380000000102", stick], 150);
    assert.equal(app.parents().get(climate), "0xa4c1380000000102");
    await (app.radio as any).set("0xa4c1380000000101", {_power: false}); await app.scanNow();
    const latest = app.store.linksAt(), carried = latest.links.find(link => link.child === "0xa4c1380000000101")!;
    assert.ok(carried && carried.seen < latest.ts, "the plug that didn't answer keeps its last known route");
    const behind = latest.links.find(link => link.child === door)!; // the simulator sometimes moves battery devices: either still behind the silent plug (carried) or freshly seen elsewhere
    assert.ok(behind.parent === "0xa4c1380000000101" ? behind.seen < latest.ts : behind.seen === latest.ts);
    (app.radio as any).devices.find((device: any) => device.ieee === "0xa4c1380000000101").off = false;
    const plug = app.store.device("0xa4c1380000000101")!;
    await until(() => seen.has(`s2m/${plug.topic}`));
    // rename moves the topic; undo puts it back
    await app.rename(plug.ieee, "Hall plug");
    assert.equal(app.store.device(plug.ieee)!.topic, "hall_plug");
    await app.undo();
    assert.equal(app.store.device(plug.ieee)!.topic, plug.topic);
    await app.redo();
    // commands in over MQTT
    watcher.publish("s2m/hall_plug/set", '{"state":"OFF"}');
    await until(() => app.store.device(plug.ieee)!.state.state === "OFF");
    watcher.publish("s2m/hall_plug/state/set", "ON");
    await until(() => app.store.device(plug.ieee)!.state.state === "ON");
    // a change is pending until the device itself reports it; a plug that's off at the wall never confirms
    const pendingSet = app.setValues(plug.ieee, {state: "OFF"});
    assert.equal(app.pending.get(plug.ieee)!.state.phase, "sending"); await pendingSet;
    await until(() => app.pending.get(plug.ieee)?.state?.phase === "set");
    await (app.radio as any).set(plug.ieee, {_power: false});
    await assert.rejects(app.setValues(plug.ieee, {state: "ON"})); assert.equal(app.pending.get(plug.ieee)!.state.phase, "failed");
    (app.radio as any).devices.find((device: any) => device.ieee === plug.ieee).off = false;
    // a new device waits and sends nothing until accepted
    await app.join(60);
    await until(() => app.store.devices().some(device => device.status === "waiting"), 15e3);
    const newcomer = app.store.devices().find(device => device.status === "waiting")!;
    await wait(3000);
    assert.ok(!Array.from(seen.keys()).some(topic => topic === `s2m/${newcomer.topic}`), "waiting device must not publish");
    app.accept(newcomer.ieee);
    await until(() => seen.has(`s2m/${newcomer.topic}`));
    // removing is undone by a guided rejoin that restores the old settings
    await app.rename(newcomer.ieee, "Porch switch");
    await app.removeDevice(newcomer.ieee);
    assert.equal(app.store.device(newcomer.ieee), undefined);
    await app.undo();
    assert.ok(app.rejoinRows.has(newcomer.ieee));
    // heartbeat can be changed and turned off
    app.setSetting("mqtt", {heartbeatSeconds: 0}, "test");
    assert.equal(app.mqttSettings.heartbeatSeconds, 0);
  } finally {
    await app.stop(); watcher.end(true); server.close(); broker.close();
  }
});

test("an adapter that can't be reached never stops the service", {timeout: 30e3}, async () => {
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), false);
  app.store.put("stick", {path: "tcp://127.0.0.1:1", adapter: "ember", panId: 1, extendedPanId: [1, 2, 3, 4, 5, 6, 7, 8], channel: 20, networkKey: Array(16).fill(1)});
  await app.start();
  try {
    await until(() => !app.radioStatus.up && !/^(Starting|Connecting)/.test(app.radioStatus.reason ?? ""), 20e3);
    assert.ok(app.retryTimer, "a retry is scheduled");
    assert.ok(app.snapshot().devices, "the page still gets a snapshot");
  } finally {clearTimeout(app.retryTimer); await app.stop().catch(() => {})}
});

test("join steps read from the library's log, in either spelling it uses", () => {
  assert.equal(stepFromLog("Interview - got 'modelId' for device '0x00124b0000000001'")?.step, "identified");
  assert.equal(stepFromLog("Interview - got 'modelID' for device '0x00124b0000000001'")?.step, "identified");
  assert.equal(stepFromLog("Interview - got active endpoints for device '0x00124b0000000001'")?.step, "endpoints");
});

test("a later join step means the earlier ones happened; a failure lands after the furthest step reached", () => {
  const watch = new JoinWatch(); watch.step("0x1", "endpoints");
  assert.ok(watch.reports.get("0x1")!.done.joined && watch.reports.get("0x1")!.done.secured);
  watch.failed("0x1", "asleep"); assert.equal(watch.reports.get("0x1")!.failing!.step, "identified");
});

test("pairing steps: the Pairing notes from a device page, and a model search over the whole library", () => {
  const page = "# X\n<!-- Notes BEGIN -->\n## Notes\n\n### Pairing\nHold the button 5 s.\n\n#### Tip\nKeep it close.\n### Other\nNot this.\n<!-- Notes END -->\nGenerated";
  assert.equal(pairingSection(page), "Hold the button 5 s.\n\n#### Tip\nKeep it close.");
  assert.equal(pairingSection("## Notes\nNothing about it"), undefined);
  const found = searchModels("sonoff valve");
  assert.ok(found.some(row => row.model === "TRVZB"), "finds by make and words in the description");
  assert.equal(searchModels("TRVZB")[0].model, "TRVZB", "an exact model comes first");
});

test("health: a device that left the network says so until it's heard again", () => {
  const now = Date.now(), device = row({kind: "router", last_seen: now - 60e3, left_at: now - 30e3});
  const left = health(device, now, () => undefined, () => true, () => "", [], 21, 10);
  assert.equal(left.status, "bad"); assert.equal(left.online, false); assert.match(left.reason!, /left the network/);
  device.last_seen = now - 5e3;
  assert.equal(health(device, now, () => undefined, () => true, () => "", [], 21, 10).status, "ok", "heard after leaving: back to normal");
});

test("a device that stops answering gets a rest from background traffic, longer each time, and is back once heard", async () => {
  const {HerdsmanRadio} = await import("../radio/herdsman.js");
  const radio = new HerdsmanRadio({path: "tcp://127.0.0.1:1", adapter: "ember", panId: 1, extendedPanId: [1, 2, 3, 4, 5, 6, 7, 8], channel: 11, networkKey: Array(16).fill(1)}, mkdtempSync(`${tmpdir()}/s2m-`));
  const rested: string[] = []; radio.on("resting", ieee => rested.push(ieee));
  radio.noteDelivery("0x1", false); radio.noteDelivery("0x1", false);
  assert.equal(radio.resting("0x1"), false, "two misses are not enough");
  radio.noteDelivery("0x1", false);
  assert.equal(radio.resting("0x1"), true); assert.deepEqual(rested, ["0x1"]);
  const first = radio.rest.get("0x1")!.until; radio.noteDelivery("0x1", false);
  assert.ok(radio.rest.get("0x1")!.until > first, "each miss rests it longer"); assert.equal(rested.length, 1, "said once");
  await assert.rejects(radio.ping("0x1"), /rest/);
  radio.heard("0x1");
  assert.equal(radio.resting("0x1"), false, "hearing it ends the rest");
  assert.equal(radio.unreachable("0x1"), true, "but it still can't be reached: no replies to its reports");
  const before = radio.rest.get("0x1")!.fails; radio.noteDelivery("0x1", false);
  assert.equal(radio.resting("0x1"), true, "heard but still unreachable: straight back to resting"); assert.equal(radio.rest.get("0x1")!.fails, before + 1, "and for longer"); assert.equal(rested.length, 1, "still said once");
  radio.noteDelivery("0x1", true);
  assert.equal(radio.resting("0x1"), false, "an answer ends the rest"); assert.equal(radio.rest.get("0x1"), undefined, "and clears the count"); assert.equal(radio.unreachable("0x1"), false);
});

test("library events also run the device's own setup, so private clusters (Sonoff TRVZB) are known before writing", async () => {
  const {HerdsmanRadio} = await import("../radio/herdsman.js");
  const radio = new HerdsmanRadio({path: "tcp://127.0.0.1:1", adapter: "ember", panId: 1, extendedPanId: [1, 2, 3, 4, 5, 6, 7, 8], channel: 11, networkKey: Array(16).fill(1)}, mkdtempSync(`${tmpdir()}/s2m-`));
  const seen: string[] = [], device = {ieeeAddr: "0xtrv", customClusters: {}, manufacturerID: 0, modelID: "TRVZB"};
  (radio as any).definitions.set("0xtrv", {onEvent: (event: any) => {seen.push(event.type); assert.equal(event.data.device, device)}});
  radio.libraryEvent("start", device);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(seen, ["start"]);
});

test("Finish waits for a device that has only just joined to finish its handshake, then closes", {timeout: 30e3}, async () => {
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), true);
  await app.start();
  try {
    await app.join(240);
    app.recentJoins.set("0xnew", Date.now()); app.joinWatch.report("0xnew");
    await app.join(0);
    assert.ok(app.closing, "still open while it finishes"); assert.ok(app.joinEndsAt > Date.now());
    app.joinWatch.report("0xnew").outcome = "ready";
    const started = Date.now(); while (app.joinEndsAt && Date.now() - started < 8000) await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(app.joinEndsAt, 0, "closed once it was ready"); assert.equal(app.closing, undefined);
  } finally {await app.stop()}
});

test("adapter drop-outs: worth telling only when repeated or long, with what it was busy with; updates don't count", () => {
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), false), now = Date.now();
  const add = (ago: number, level: string, text: string) => (app.store as any).db.prepare("INSERT INTO events(ts,level,ieee,text) VALUES(?,?,NULL,?)").run(now - ago, level, text);
  add(50 * 60e3, "bad", "Lost the Zigbee adapter."); add(50 * 60e3 - 4e3, "info", "Zigbee adapter connected.");
  assert.equal(app.adapterTrouble(), undefined, "one quick blip isn't news");
  add(40 * 60e3, "info", "Updating Swarm2MQTT to 0.1.99…"); add(40 * 60e3 - 3e3, "bad", "Lost the Zigbee adapter."); add(40 * 60e3 - 9e3, "info", "Zigbee adapter connected.");
  add(30 * 60e3, "bad", "Lost the Zigbee adapter."); add(30 * 60e3 - 5e3, "info", "Zigbee adapter connected.");
  assert.equal(app.adapterTrouble(), undefined, "an update's restart doesn't count, so still only two");
  app.store.put("adapterDrops", [{ts: now - 20 * 60e3, busyWith: "0xabc"}]);
  add(20 * 60e3, "bad", "Lost the Zigbee adapter."); add(20 * 60e3 - 6e3, "info", "Zigbee adapter connected.");
  const trouble = app.adapterTrouble()!;
  assert.equal(trouble.count, 3); assert.equal(trouble.typicalMs, 5000); assert.equal(trouble.drops[2].busyWith, "0xabc");
});

test("Find it: a plug blinks at once, a sleeping valve blinks when it next wakes, a stop clears it", {timeout: 30e3}, async () => {
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), true);
  await app.start();
  try {
    const devices = app.snapshot().devices as any[], plug = devices.find(device => device.kind === "router" && device.findable), valve = devices.find(device => device.kind === "battery" && device.findable);
    assert.ok(plug && valve, "the sim has both kinds");
    assert.equal(devices.some(device => device.kind === "battery" && !device.findable), true, "a sensor that can't blink gets no button");
    const blinking = await app.identify(plug!.ieee, 15) as any; assert.ok(blinking.until > Date.now());
    assert.ok((app.snapshot().devices as any[]).find(device => device.ieee === plug!.ieee).find?.until);
    await app.identify(plug!.ieee, 0); assert.equal((app.snapshot().devices as any[]).find(device => device.ieee === plug!.ieee).find, undefined);
    assert.deepEqual(await app.identify(valve!.ieee, 15), {waiting: true});
    const started = Date.now(); while (!app.findState(valve!.ieee)?.until && Date.now() - started < 12000) await new Promise(resolve => setTimeout(resolve, 200));
    assert.ok(app.findState(valve!.ieee)?.until, "blinked once it woke");
  } finally {await app.stop()}
});

test("a device that's heard but mostly can't be reached is a warning, with the counts on its page; a repeated line is logged once", async () => {
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), true);
  await app.start();
  try {
    const plug = (app.snapshot().devices as any[]).find(device => device.kind === "router")!, row = app.store.device(plug.ieee)!;
    row.last_seen = Date.now(); app.store.saveDevice(row);
    for (let i = 0; i < 4; i++) app.noteSend(plug.ieee, true);
    for (let i = 0; i < 5; i++) app.noteSend(plug.ieee, false);
    assert.equal(app.healthOf(app.store.device(plug.ieee)!).status, "ok", "a few misses are not enough");
    app.noteSend(plug.ieee, false); app.noteSend(plug.ieee, false);
    const health = app.healthOf(app.store.device(plug.ieee)!);
    assert.equal(health.status, "warn"); assert.match(health.reason!, /7 of 11 messages/);
    assert.deepEqual((app.snapshot().devices as any[]).find(device => device.ieee === plug.ieee).sends, {ok: 4, failed: 7});
    // stuck on a weak router with a stronger one about: name both and say what to do
    const others = (app.snapshot().devices as any[]).filter(device => device.kind === "router" && device.ieee !== plug.ieee), sensor = (app.snapshot().devices as any[]).find(device => device.kind === "battery")!;
    const weak = others[0], strong = others[1];
    for (const ieee of [weak.ieee, strong.ieee, sensor.ieee]) {const other = app.store.device(ieee)!; other.last_seen = Date.now(); app.store.saveDevice(other)}
    app.signals.set(weak.ieee, {rssi: -93, at: Date.now()}); app.signals.set(strong.ieee, {rssi: -50, at: Date.now()});
    for (let i = 0; i < 8; i++) app.noteSend(sensor.ieee, false);
    const stuck = app.healthOf(app.store.device(sensor.ieee)!, new Map([[sensor.ieee, weak.ieee]]));
    const quietRow = app.store.device(weak.ieee)!; quietRow.last_seen = Date.now() - 8 * 3600e3; app.store.saveDevice(quietRow);
    const quiet = app.healthOf(app.store.device(sensor.ieee)!, new Map([[sensor.ieee, weak.ieee]]));
    assert.equal(quiet.stuckOn, undefined, "no advice about a router that's gone quiet"); assert.equal(quiet.better, strong.ieee, "but still which plug to add it again through");
    quietRow.last_seen = Date.now(); app.store.saveDevice(quietRow);
    assert.equal(stuck.stuckOn, weak.ieee); assert.equal(stuck.better, strong.ieee); assert.equal(stuck.unreachable, true);
    assert.match(stuck.reason!, new RegExp(`stuck talking through ${weak.name} \\(weak\\)\\. Switch that off`));
    const first = app.log("warn", "same line", plug.ieee), second = app.log("warn", "same line", plug.ieee);
    assert.equal(first.id, second.id);
  } finally {await app.stop()}
});

test("a device messages keep failing to reach: repeated requests are held and merged, sent with backoff, the latest value once it gets through", async () => {
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), true);
  await app.start();
  try {
    const plug = (app.snapshot().devices as any[]).find(device => device.kind === "router")!, radio = app.radio as any, sent: Record<string, unknown>[] = [];
    let fail = true; radio.set = async (ieee: string, values: Record<string, unknown>) => {sent.push(values); if (fail) throw new Error("Delivery failed")};
    for (let i = 0; i < 3; i++) app.noteSend(plug.ieee, false);
    for (let i = 0; i < 20; i++) await app.setValues(plug.ieee, {state: i % 2 ? "ON" : "OFF", brightness: i});
    assert.equal(sent.length, 0, "nothing sent per request while it's failing");
    assert.deepEqual(app.held.get(plug.ieee)!.values, {state: "ON", brightness: 19}, "latest value of each wins");
    assert.equal(app.pending.get(plug.ieee)!.brightness.wanted, 19, "the page shows what's wanted");
    await app.flushHeld(plug.ieee);
    assert.equal(sent.length, 1, "one try"); assert.equal(app.held.get(plug.ieee)!.tries, 1, "still held, waiting longer");
    await app.setValues(plug.ieee, {brightness: 50}); assert.equal(sent.length, 1);
    fail = false; app.noteSend(plug.ieee, true); app.held.get(plug.ieee)!.lastTry = 0; app.heldHeard(plug.ieee);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(sent[1], {state: "ON", brightness: 50}, "heard: everything wanted goes at once"); assert.equal(app.held.has(plug.ieee), false);
    await app.setValues(plug.ieee, {brightness: 60}); assert.equal(sent.length, 3, "back to normal");
  } finally {await app.stop()}
});

test("a button press goes out once: later check-ins don't repeat the old action", () => {
  const app = new App(mkdtempSync(`${tmpdir()}/s2m-`), true), published: Record<string, unknown>[] = [];
  app.store.saveDevice(row({ieee: "0xknob", name: "Knob", topic: "knob", state: {action: "toggle", battery: 90}}));
  app.mqtt.device = (_device: DeviceRow, values: Record<string, unknown>) => {published.push(structuredClone(values))};
  app.onState("0xknob", {action: "rotate_right", action_step_size: 12});
  app.onState("0xknob", {battery: 89});
  assert.deepEqual(published[0], {battery: 90, action: "rotate_right", action_step_size: 12});
  assert.deepEqual(published[1], {battery: 89}, "a battery check-in carries no old press");
  assert.equal("action" in app.store.device("0xknob")!.state, false, "presses aren't kept as state");
});
