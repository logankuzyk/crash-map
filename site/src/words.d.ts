// words.toml, which vite.config.ts checks and turns into an object.
declare module '@words' {
  const words: import('./words-shape').Words
  export default words
}
