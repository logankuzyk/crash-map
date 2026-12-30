export default {
  ignoreFiles: ['dist/**', '.venv/**', '.wrangler/**', 'site/src/styles/tokens.css'],
  rules: {
    'color-no-hex': [true, { message: 'Define hex colours in site/src/styles/tokens.css.' }],
  },
}
