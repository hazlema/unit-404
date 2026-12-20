// Voices you saved: a named copy of the voice and its sliders, kept in localStorage as a list sorted by name.

import { VOICES } from './speech.js';
import { NEURAL_DEFAULTS } from './neural.js';

const KEY = 'u404-voices';
const SAM_DEFAULTS = VOICES['Stock SAM'];
const isNeural = voice => voice.startsWith('neural:');
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The numbers `defaults` names, from `from`; whatever is missing or no number keeps its default. */
const numbers = (from, defaults) => Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, Number.isFinite(from?.[k]) ? from[k] : v]));

/** Current settings -> a voice to save, or null without a name. */
export function capture(name, S) {
  name = name.trim().slice(0, 40);
  return name ? { name, ...settingsOf(S) } : null;
}

/** The part of a saved voice (or of the settings) that makes the voice: to be assigned over the settings. */
export const settingsOf = v => (isNeural(v.voice)
  ? { voice: v.voice, neural: numbers(v.neural, NEURAL_DEFAULTS) }
  : { voice: v.voice, ...numbers(v, SAM_DEFAULTS) });

export const findVoice = (list, name) => list.find(v => same(v.name, name));
export const dropVoice = (list, name) => list.filter(v => !same(v.name, name));
export const putVoice = (list, v) => [...dropVoice(list, v.name), v].sort((a, b) => a.name.localeCompare(b.name));

export function readVoices(store) {
  try {
    const list = JSON.parse(store.getItem(KEY));
    return Array.isArray(list) ? list.filter(v => v && typeof v.name === 'string' && v.name.trim() && typeof v.voice === 'string') : [];
  } catch (e) { return []; }
}
/** false when the browser will not store it (private mode, blocked, full). */
export function writeVoices(store, list) {
  try { store.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
}
