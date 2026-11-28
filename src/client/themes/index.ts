// The themes, and installTheme(): it runs once at start-up, before the art is generated.

import { OBJECTS } from '../art/objects.ts';
import { OPERATORS } from '../art/palette.ts';
import { addIsoObjects } from '../iso/iso-objects.ts';
import { PADDOCK } from './paddock/index.ts';
import { BUNKER, setTheme, type Theme } from './theme.ts';

export const THEMES: Theme[] = [BUNKER, PADDOCK];

const KEY = 'bunker.theme';

/** ?theme=<id>, else the last one picked with the THEME button, else the bunker. */
export function pickTheme(): Theme {
  let id: string | null = null;
  try { id = new URLSearchParams(location.search).get('theme') ?? localStorage.getItem(KEY); } catch { /* storage blocked */ }
  return THEMES.find((t) => t.id === id) ?? BUNKER;
}

/** Makes t the active theme: its art joins the catalogues, its texts go on the page. */
export function installTheme(t: Theme): Theme {
  setTheme(t);
  if (t.kits) OPERATORS.splice(0, OPERATORS.length, ...t.kits);
  if (t.objects) Object.assign(OBJECTS, t.objects);
  if (t.isoObjects) addIsoObjects(t.isoObjects);
  document.body.dataset.theme = t.id;
  if (t.title) document.title = t.title;
  const brand = document.querySelector('.brand b'), sub = document.querySelector('.brand small');
  if (brand && t.brand) brand.textContent = t.brand;
  if (sub && t.sub) sub.textContent = t.sub;
  const btn = document.getElementById('btn-theme');
  if (btn) {
    btn.textContent = `THEME: ${t.label}`;
    btn.onclick = () => {
      const next = THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
      try { localStorage.setItem(KEY, next.id); } catch { /* storage blocked: the ?theme= below still works */ }
      const params = new URLSearchParams(location.search);
      params.set('theme', next.id);
      location.href = `${location.pathname}?${params.toString()}`;
    };
  }
  t.shell?.();
  return t;
}
