// Jest transformer: import a .txt file as its raw string contents.
// Mirrors esbuild's `text` loader used for the Lambda bundle, so the wordlist
// files load identically under test and at runtime.
module.exports = {
  process(sourceText) {
    return { code: `module.exports = ${JSON.stringify(sourceText)};` };
  },
};