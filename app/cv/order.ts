import type { Draft } from './draft';

export function reorder<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = items.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function moveSkill(groups: Draft['groups'], origin: number, from: number, target: number, to: number) {
  const item = groups[origin]?.items[from];
  if (item === undefined || !groups[target]) return groups;
  if (target === origin) return groups.map((group, i) => i === origin
    ? { ...group, items: reorder(group.items, from, to) } : group);
  return groups.map((group, i) => {
    if (i === origin) return {...group, items: group.items.filter((_, j) => j !== from)};
    if (i !== target) return group;
    const items = group.items.slice();
    items.splice(to, 0, item);
    return {...group, items};
  });
}
