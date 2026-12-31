export const BACKGROUND = {
  dark: {
    border: '#4c566a',
    halo: '#05070a',
    highway: '#1c2533',
    land: '#07090d',
    placeLabel: '#a3adbc',
    sea: '#12243a',
    street: '#141a24',
    streetLabel: '#7d8798',
    waterLabel: '#6f8bb0',
  },
  light: {
    border: '#7b879c',
    halo: '#f3f5f8',
    highway: '#cdd5e1',
    land: '#eceff4',
    placeLabel: '#2e3440',
    sea: '#cbd8e6',
    street: '#dde2eb',
    streetLabel: '#4c566a',
    waterLabel: '#365577',
  },
}

type RGB = [number, number, number]
type RGBA = [number, number, number, number]

export const INK_FLOOR: RGB = [26, 52, 79]

export const CRASH_COLOURS = {
  dark: {
    columnOpacity: 0.86,
    label: [236, 239, 244] as RGB,
    labelHalo: [5, 7, 10, 230] as RGBA,
    material: { ambient: 0.62, diffuse: 0.5, shininess: 12, specularColor: [40, 48, 60] as RGB },
    ramp: ['#2c4263', '#4a6d9c', '#6fa3c0', '#a5d8e3', '#f4fbfd'],
    ring: [208, 135, 112] as RGB,
    ringHalo: undefined,
  },
  light: {
    columnOpacity: 0.92,
    label: [16, 24, 42] as RGB,
    labelHalo: [243, 245, 248, 240] as RGBA,
    material: { ambient: 0.57, diffuse: 0.42, shininess: 12, specularColor: [20, 24, 30] as RGB },
    ramp: ['#2c496e', '#254367', '#1c365c', '#13264a', '#0a1730'],
    ring: [191, 97, 106] as RGB,
    ringHalo: [255, 255, 255] as RGB,
  },
}
