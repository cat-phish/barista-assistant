// Guards against drift between docker-compose.yml and docker-compose.release.yml.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const readRoot = (name: string) => readFileSync(fileURLToPath(new URL(name, ROOT)), "utf8");

interface ParsedService {
  image: string | null;
  env: string[];
  secrets: string[];
  stopGracePeriod: string | null;
}

// Lightweight parser for our flat Compose service blocks (no external YAML dep).
function parseComposeServices(yaml: string): Record<string, ParsedService> {
  const services: Record<string, ParsedService> = {};
  let inServices = false;
  let service: string | null = null;
  let section: "env" | "secrets" | null = null;

  for (const rawLine of yaml.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = rawLine.length - rawLine.trimStart().length;

    if (indent === 0) {
      inServices = trimmed === "services:";
      service = null;
      section = null;
      continue;
    }
    if (!inServices) continue;

    if (indent === 2 && trimmed.endsWith(":")) {
      service = trimmed.slice(0, -1);
      services[service] = { image: null, env: [], secrets: [], stopGracePeriod: null };
      section = null;
      continue;
    }
    if (!service) continue;
    const cur = services[service]!;

    if (indent === 4) {
      section = null;
      if (trimmed === "environment:") section = "env";
      else if (trimmed === "secrets:") section = "secrets";
      else if (trimmed.startsWith("image:")) cur.image = trimmed.slice("image:".length).trim();
      else if (trimmed.startsWith("stop_grace_period:")) cur.stopGracePeriod = trimmed.slice("stop_grace_period:".length).trim();
      continue;
    }
    if (indent >= 6 && trimmed.startsWith("- ")) {
      const item = trimmed.slice(2).trim();
      if (section === "env") {
        const eq = item.indexOf("=");
        cur.env.push(eq >= 0 ? item.slice(0, eq) : item);
      } else if (section === "secrets") {
        cur.secrets.push(item);
      }
    }
  }
  return services;
}

describe("docker-compose.yml and docker-compose.release.yml parity", () => {
  const dev = parseComposeServices(readRoot("docker-compose.yml"));
  const release = parseComposeServices(readRoot("docker-compose.release.yml"));

  it("defines the same services, env keys, secrets, and grace periods", () => {
    expect(Object.keys(release).sort()).toEqual(Object.keys(dev).sort());
    for (const name of Object.keys(dev)) {
      expect(release[name]!.env.slice().sort(), `${name} environment keys`).toEqual(dev[name]!.env.slice().sort());
      expect(release[name]!.secrets.slice().sort(), `${name} secrets`).toEqual(dev[name]!.secrets.slice().sort());
      expect(release[name]!.stopGracePeriod, `${name} stop_grace_period`).toBe(dev[name]!.stopGracePeriod);
    }
  });

  it("pins db and redis image tags and sets worker stop_grace_period", () => {
    expect(dev.db?.image).toBe(release.db?.image);
    expect(dev.db?.image).toMatch(/^mariadb:\d+\.\d+/);
    expect(dev.redis?.image).toBe(release.redis?.image);
    expect(dev.redis?.image).toMatch(/^redis:\d+(\.\d+)?-alpine$/);
    expect(dev.worker?.stopGracePeriod).toBe("3m");
  });

  it("uses :- fallback on OPENAI_MODEL in both compose files", () => {
    for (const file of ["docker-compose.yml", "docker-compose.release.yml"]) {
      const text = readRoot(file);
      expect(text, file).toContain("OPENAI_MODEL=${OPENAI_MODEL:-}");
      expect(text, file).not.toMatch(/OPENAI_MODEL=\$\{OPENAI_MODEL\}/);
    }
  });
});
