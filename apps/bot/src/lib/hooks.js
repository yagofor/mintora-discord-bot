import { installProgressionHooks } from './progression-hooks.js';

/**
 * Cross-cutting hooks executed around every successful command / component
 * (XP for activity, quest progress, notices). Modules append to this list.
 */
const installers = [installProgressionHooks];

export function onRegistry(installer) {
  installers.push(installer);
}

export function registerHooks(registry) {
  for (const install of installers) install(registry);
}
