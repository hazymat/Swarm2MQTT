// A little Markdown, safely: pairing notes from device pages. Everything is escaped first; only paragraphs, lists,
// bold, italics, code and http(s) links come back as HTML. Pictures and raw HTML are dropped.
const escape = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function inline(text, base) {
  return escape(text)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, label, href) => {const url = /^https?:\/\//.test(href) ? href : href.startsWith("/") ? base + href : ""; return url ? `<a href="${url}" target="_blank" rel="noopener">${label}</a>` : label})
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/Zigbee2MQTT/g, "Swarm2MQTT");
}
export function markdown(source, base = "https://www.zigbee2mqtt.io") {
  const out = [], lines = source.replace(/<[^>]+>/g, "").split("\n");
  let list = null, paragraph = [];
  const flush = () => {if (paragraph.length) {out.push(`<p>${inline(paragraph.join(" "), base)}</p>`); paragraph = []} if (list) {out.push(`<${list.tag}>${list.items.map(item => `<li>${inline(item, base)}</li>`).join("")}</${list.tag}>`); list = null}};
  for (const raw of lines) {
    const line = raw.trim(), bullet = line.match(/^[-*]\s+(.*)/), number = line.match(/^\d+[.)]\s+(.*)/), heading = line.match(/^#+\s+(.*)/);
    if (!line) {flush(); continue}
    if (heading) {flush(); out.push(`<p><b>${inline(heading[1], base)}</b></p>`); continue}
    if (bullet || number) {
      const tag = bullet ? "ul" : "ol";
      if (paragraph.length) {out.push(`<p>${inline(paragraph.join(" "), base)}</p>`); paragraph = []}
      if (!list || list.tag !== tag) {if (list) flush(); list = {tag, items: []}}
      list.items.push((bullet ?? number)[1]); continue;
    }
    if (list && raw.startsWith("  ")) {list.items[list.items.length - 1] += " " + line; continue}
    if (list) flush();
    paragraph.push(line);
  }
  flush();
  return out.join("");
}
