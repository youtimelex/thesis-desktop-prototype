import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { runtimeMainGeneration } from '@vini-ds/tokens';
import { ThemeBrandProvider } from '@vini-ds/ui';

const colorways = ['blue', 'neutral', 'orange', 'custom'] as const;
export type AppearanceColorway = typeof colorways[number];
type Appearance = {
  language: 'ru' | 'en';
  theme: 'light' | 'dark';
  colorway: AppearanceColorway;
  customBrandColor: string;
  customBrandMain: boolean;
  presetBrandMain: boolean;
};

const key = 'thesis-vini-home-appearance-v1';
const defaults: Appearance = {
  language: 'ru',
  theme: 'dark',
  colorway: 'orange',
  customBrandColor: '#5B51E6',
  customBrandMain: false,
  presetBrandMain: false,
};
const Context = createContext({ ...defaults, saved: true, update: (_patch: Partial<Appearance>) => {} });

export function normalizeBrandHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const hex = value.trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(hex)) return `#${hex}`;
  if (/^[0-9A-F]{3}$/.test(hex)) return `#${Array.from(hex, digit => digit.repeat(2)).join('')}`;
}

function read(): Appearance {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    return {
      language: stored.language === 'en' ? 'en' : 'ru',
      theme: stored.theme === 'light' ? 'light' : 'dark',
      colorway: colorways.find(colorway => colorway === stored.colorway) ?? defaults.colorway,
      customBrandColor: normalizeBrandHex(stored.customBrandColor) ?? defaults.customBrandColor,
      customBrandMain: stored.customBrandMain === true,
      presetBrandMain: typeof stored.presetBrandMain === 'boolean' ? stored.presetBrandMain : defaults.presetBrandMain,
    };
  } catch {
    return defaults;
  }
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState(read);
  const [saved, setSaved] = useState(true);
  const customBrand = value.colorway === 'custom';
  const brandMain = customBrand ? value.customBrandMain : value.presetBrandMain;

  useLayoutEffect(() => {
    if (brandMain) return;
    // VINi falls back to orange Main when a custom accent clears the preset.
    // Explicitly use the published neutral Main palette whenever tint is off.
    const root = document.documentElement;
    const overrides = (['light', 'dark'] as const).flatMap(mode =>
      Object.entries(runtimeMainGeneration[mode].neutral).map(([role, step]) => ({
        name: `--vini-brand-main-${mode}-${role}`,
        color: `var(--vini-corecolor-${mode}-brand-vini-neutral-main-${step})`,
      })),
    );
    for (const { name, color } of overrides) root.style.setProperty(name, color);
    return () => {
      for (const { name } of overrides) root.style.removeProperty(name);
    };
  }, [brandMain]);

  function update(patch: Partial<Appearance>) {
    const next = { ...value, ...patch };
    setValue(next);
    if (new URLSearchParams(window.location.search).get('preview') === '1') {
      setSaved(false);
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }

  return <Context.Provider value={{ ...value, saved, update }}>
    <ThemeBrandProvider theme={value.theme} brand="vini"
      colorway={customBrand ? undefined : value.colorway}
      customBrandColor={customBrand ? value.customBrandColor : undefined}
      customBrandMain={customBrand && brandMain}
      typographyScope="desktop">
      {children}
    </ThemeBrandProvider>
  </Context.Provider>;
}

export const useAppearance = () => useContext(Context);

// VINi alpha.25 can generate a tinted primary fill with insufficient
// contrast against white text. Secondary uses Main's foreground instead.
export function usePrimaryActionVariant() {
  const { colorway, presetBrandMain, customBrandMain } = useAppearance();
  const tinted = colorway === 'custom' ? customBrandMain : presetBrandMain;
  return tinted ? 'secondary' : 'primary';
}
