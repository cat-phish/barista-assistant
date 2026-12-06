// Where the server may send a person's webhook / push requests (SEC-50, SEC-52, S2).
// A member picks the URL, so without a check any account could aim the
// server at things only it can reach. Private-network addresses are refused
// unless ALLOW_PRIVATE_WEBHOOKS=true (self-hosting on a LAN); loopback,
// link-local (cloud metadata), multicast, IPv6 transition ranges and this
// stack's own service names are refused either way. DNS lookup failures fail
// closed, and the validated IPs are pinned via custom lookup so requests
// connect directly to them without a second DNS resolution.
// docs/api/notifications.md §1b "Where requests may go".
import type { LookupAddress } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";

export class OutboundBlockedError extends Error {}

const PRIVATE_HINT = "This server doesn't allow addresses on a private network. Whoever runs it can allow them with ALLOW_PRIVATE_WEBHOOKS=true in its .env.";
const NEVER = "That address can't be used: it points at the server itself or a reserved range.";
const UNRESOLVED = "That host couldn't be resolved.";

// Names of this stack's own services (docker-compose.yml) and the machine itself.
const SERVICE_NAMES = new Set(["localhost", "redis", "db", "backend", "worker", "frontend"]);
const PRIVATE_SUFFIXES = [".local", ".internal", ".lan", ".home.arpa", ".localdomain"];

type Kind = "public" | "private" | "never";

function classifyV4(ip: string): Kind {
  if (isIP(ip) !== 4) return "never";
  const [a, b] = ip.split(".").map(Number) as [number, number];
  if (a === 0 || a === 127 || a >= 224) return "never";
  if (a === 169 && b === 254) return "never";
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return "private";
  return "public";
}

// Parses any valid IPv6 literal (compressed, IPv4-embedded, or with zone ID)
// into eight 16-bit groups, or null if malformed.
function parseV6(raw: string): number[] | null {
  const ip = raw.split("%")[0]!.toLowerCase();
  const parts = ip.split("::");
  if (parts.length > 2) return null;
  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      if (tok.includes(".")) {
        if (i !== tokens.length - 1 || isIP(tok) !== 4) return null;
        const [a, b, c, d] = tok.split(".").map(Number) as [number, number, number, number];
        out.push((a << 8) | b, (c << 8) | d);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };
  const left = parseSide(parts[0]!);
  const right = parts.length === 2 ? parseSide(parts[1]!) : [];
  if (!left || !right) return null;
  if (parts.length === 1) return left.length === 8 ? left : null;
  const fill = 8 - left.length - right.length;
  if (fill < 1) return null;
  return [...left, ...Array<number>(fill).fill(0), ...right];
}

function classifyV6(ip: string): Kind {
  const g = parseV6(ip);
  if (!g) return "never";
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g as [number, number, number, number, number, number, number, number];
  // IPv4-mapped (::ffff:0:0/96): classify the embedded IPv4.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return classifyV4(`${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`);
  }
  // IPv4-compatible (::/96, includes :: and ::1).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return "never";
  // IPv4-translated / SIIT (::ffff:0:0:0/96).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) return "never";
  // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48).
  if (g0 === 0x0064 && g1 === 0xff9b) return "never";
  // Discard-only (100::/64).
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return "never";
  // 6to4 (2002::/16).
  if (g0 === 0x2002) return "never";
  // Teredo (2001:0000::/32) and documentation (2001:db8::/32).
  if (g0 === 0x2001 && (g1 === 0x0000 || g1 === 0x0db8)) return "never";
  // Link-local (fe80::/10) and multicast (ff00::/8).
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xff00) === 0xff00) return "never";
  // Unique local (fc00::/7).
  if ((g0 & 0xfe00) === 0xfc00) return "private";
  return "public";
}

export function classifyIp(ip: string): Kind {
  const family = isIP(ip);
  if (family === 4) return classifyV4(ip);
  if (family === 6) return classifyV6(ip);
  return "never";
}

function allowPrivate(): boolean {
  return process.env.ALLOW_PRIVATE_WEBHOOKS?.trim().toLowerCase() === "true";
}

export interface ResolvedOutbound {
  host: string;
  addresses: Array<{ address: string; family: 4 | 6 }>;
}

// Validates the URL and resolves its IP(s), failing closed on any DNS error or
// blocked IP range. Returns the validated addresses so callers can pin them.
export async function resolveOutboundAllowed(raw: string): Promise<ResolvedOutbound> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new OutboundBlockedError("not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new OutboundBlockedError("only http and https URLs");
  }
  // The URL parser has already turned 2130706433, 0x7f000001 etc. into dotted form.
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  let worst: Kind = "public";
  const merge = (a: Kind, b: Kind): Kind => (a === "never" || b === "never" ? "never" : a === "private" || b === "private" ? "private" : "public");

  let addresses: Array<{ address: string; family: 4 | 6 }>;
  const ipFamily = isIP(host);
  if (ipFamily) {
    worst = merge(worst, classifyIp(host));
    addresses = [{ address: host, family: ipFamily === 4 ? 4 : 6 }];
  } else {
    if (SERVICE_NAMES.has(host)) worst = "never";
    else if (host === "host.docker.internal" || !host.includes(".") || PRIVATE_SUFFIXES.some((s) => host.endsWith(s))) worst = "private";
    if (worst === "never") throw new OutboundBlockedError(NEVER);
    if (worst === "private" && !allowPrivate()) throw new OutboundBlockedError(PRIVATE_HINT);

    let found: LookupAddress[];
    try {
      found = await dnsLookup(host, { all: true });
    } catch {
      throw new OutboundBlockedError(UNRESOLVED);
    }
    if (!found.length) throw new OutboundBlockedError(UNRESOLVED);
    for (const a of found) worst = merge(worst, classifyIp(a.address));
    addresses = found.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));
  }

  if (worst === "never") throw new OutboundBlockedError(NEVER);
  if (worst === "private" && !allowPrivate()) throw new OutboundBlockedError(PRIVATE_HINT);
  return { host, addresses };
}

// Throws OutboundBlockedError (its message is safe to show) when the URL
// shouldn't be requested.
export async function assertOutboundAllowed(raw: string): Promise<void> {
  await resolveOutboundAllowed(raw);
}

// Custom net/tls lookup pinned to the validated IP(s) from resolveOutboundAllowed,
// preventing DNS rebinding (TOCTOU) between validation and connection.
export function createPinnedLookup(resolved: ResolvedOutbound): LookupFunction {
  return (hostname, options, callback) => {
    const cb = typeof options === "function" ? options : callback;
    const all = typeof options === "object" && options !== null && Boolean(options.all);
    const family = typeof options === "object" && options !== null ? options.family : undefined;
    const normalized = hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
    if (normalized !== resolved.host) {
      cb(new OutboundBlockedError("Host mismatch during pinned lookup"), "", 4);
      return;
    }
    const matching = family === 4 || family === 6
      ? resolved.addresses.filter((a) => a.family === family)
      : resolved.addresses;
    if (!matching.length) {
      const err = new Error(`No validated IPv${family} address for ${resolved.host}`) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      cb(err, "", 4);
      return;
    }
    if (all) {
      (cb as (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)(null, matching);
      return;
    }
    const first = matching[0]!;
    cb(null, first.address, first.family);
  };
}

export function createPinnedHttpsAgent(resolved: ResolvedOutbound): https.Agent {
  return new https.Agent({ lookup: createPinnedLookup(resolved), keepAlive: false });
}

export interface PinnedPostResult {
  ok: boolean;
  status: number;
  statusText: string;
}

// HTTP(S) POST connecting directly to the validated IP(s) with no redirects
// and preserved TLS SNI / Host header.
export function pinnedPost(
  rawUrl: string,
  resolved: ResolvedOutbound,
  opts: { headers: Record<string, string>; body: string; timeoutMs: number },
): Promise<PinnedPostResult> {
  const url = new URL(rawUrl);
  const isHttps = url.protocol === "https:";
  const lookup = createPinnedLookup(resolved);
  const payload = Buffer.from(opts.body, "utf8");
  const headers: Record<string, string | number> = {
    ...opts.headers,
    "Content-Length": payload.byteLength,
  };
  const signal = AbortSignal.timeout(opts.timeoutMs);

  return new Promise<PinnedPostResult>((resolve, reject) => {
    const req = isHttps
      ? https.request(url, { method: "POST", agent: false, headers, lookup, servername: isIP(resolved.host) ? undefined : resolved.host, signal }, onResponse)
      : http.request(url, { method: "POST", agent: false, headers, lookup, signal }, onResponse);
    function onResponse(res: http.IncomingMessage): void {
      res.resume(); // drain and discard body so the socket closes cleanly
      const status = res.statusCode ?? 0;
      resolve({ ok: status >= 200 && status < 300, status, statusText: res.statusMessage ?? "" });
    }
    req.on("error", reject);
    req.end(payload);
  });
}
