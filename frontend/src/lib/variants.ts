// Things that can be a variant of another of their kind (drinks, recipes):
// each points at its parent, at any depth.
export interface Variant {
  id: string;
  name: string;
  parent: { id: string } | null;
}

// Depth-first: each item followed by its variants, by name at every level
// (Z–A when descending). An item whose parent isn't in the list counts as top level.
export function nestVariants<T extends Variant>(items: T[], descending = false): Array<{ item: T; depth: number }> {
  const ids = new Set(items.map((d) => d.id));
  const byName = [...items].sort((a, b) => (descending ? -1 : 1) * a.name.localeCompare(b.name));
  const children = new Map<string | null, T[]>();
  for (const d of byName) {
    const parent = d.parent && ids.has(d.parent.id) ? d.parent.id : null;
    children.set(parent, [...(children.get(parent) ?? []), d]);
  }
  const out: Array<{ item: T; depth: number }> = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const item of children.get(parent) ?? []) {
      if (seen.has(item.id)) continue; // a loop can't happen (the API refuses), but don't hang if it did
      seen.add(item.id);
      out.push({ item, depth });
      walk(item.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// An item and all its variants, at any depth: what it can't become a variant of.
export function selfAndDescendants(items: Variant[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of items) {
      if (d.parent && out.has(d.parent.id) && !out.has(d.id)) {
        out.add(d.id);
        grew = true;
      }
    }
  }
  return out;
}
