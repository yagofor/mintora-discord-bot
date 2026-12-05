import { ComponentType } from 'discord.js';

/**
 * Inspects a Components V2 payload against Discord's limits:
 *  - at most 40 components in total (nested ones included)
 *  - at most 4000 characters across all text displays
 *  - at most 5 components per action row, custom ids ≤ 100 chars
 */
export function inspectPayload(payload) {
  const json = (payload.components ?? []).map((component) =>
    typeof component.toJSON === 'function' ? component.toJSON() : component,
  );
  let count = 0;
  let textLength = 0;
  const problems = [];
  const customIds = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    count++;
    if (node.type === ComponentType.TextDisplay) textLength += String(node.content ?? '').length;
    if (node.custom_id) {
      customIds.push(node.custom_id);
      if (node.custom_id.length > 100) problems.push(`custom_id too long: ${node.custom_id}`);
    }
    if (node.type === ComponentType.ActionRow && (node.components?.length ?? 0) > 5) {
      problems.push('action row with more than 5 components');
    }
    for (const child of node.components ?? []) walk(child);
    if (node.accessory) walk(node.accessory);
  };
  for (const node of json) walk(node);
  if (count > 40) problems.push(`too many components: ${count}`);
  if (textLength > 4000) problems.push(`text too long: ${textLength}`);
  const duplicates = customIds.filter((id, index) => customIds.indexOf(id) !== index);
  if (duplicates.length) problems.push(`duplicate custom ids: ${[...new Set(duplicates)].join(', ')}`);
  return { ok: problems.length === 0, count, textLength, problems, json };
}
