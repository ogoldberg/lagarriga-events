// Fetch visitor-supplied pages without giving them access to the runner's private network.
import { lookup } from "node:dns";
import { get as http } from "node:http";
import { get as https } from "node:https";
import { BlockList, isIP } from "node:net";

const privateV4 = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 3],
]) privateV4.addSubnet(address, bits, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const reservedV6 = new BlockList();
for (const [address, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]])
  reservedV6.addSubnet(address, bits, "ipv6");

const publicAddress = (address, family) => family === 4
  ? !privateV4.check(address, "ipv4")
  : globalV6.check(address, "ipv6") && !reservedV6.check(address, "ipv6");
const privateLink = () => new Error("The event link must point to a public address");

// Validate the exact address handed to the socket, including any DNS answer on a redirect.
export function publicLookup(host, options, callback) {
  lookup(host, { all: true }, (err, addresses) => {
    if (err) return callback(err);
    const allowed = addresses.filter(({ address, family }) => publicAddress(address, family));
    if (!allowed.length) return callback(privateLink());
    if (options.all) return callback(null, allowed);
    const { address, family } = allowed[0];
    callback(null, address, family);
  });
}

export async function getPublicText(link) {
  let url = new URL(link);
  const signal = AbortSignal.timeout(25000);
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw privateLink();
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const family = isIP(host);
    if (family ? !publicAddress(host, family) : !host.replace(/\.$/, "").includes(".")) throw privateLink();

    const send = url.protocol === "https:" ? https : http;
    const response = await new Promise((resolve, reject) => {
      send(url, {
        agent: false, lookup: publicLookup, signal,
        headers: { "user-agent": "AgendaLaGarriga-ingester (+https://agendalagarriga.org)" },
      }, resolve).on("error", reject);
    });
    if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
      response.destroy();
      url = new URL(response.headers.location, url);
      continue;
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      response.destroy();
      throw new Error(`The event link answered ${response.statusCode}`);
    }

    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) throw new Error("The event page is too large");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new Error("The event link redirected too many times");
}
