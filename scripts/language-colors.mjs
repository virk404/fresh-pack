/**
 * GitHub linguist colors (https://github.com/github-linguist/linguist/blob/main/lib/linguist/languages.yml).
 * Stored on each card at generation time so the browser needs no lookup table.
 */
export const LANGUAGE_COLORS = Object.freeze({
  'C': '#555555',
  'C#': '#178600',
  'C++': '#f34b7d',
  'CSS': '#663399',
  'Dart': '#00B4AB',
  'Dockerfile': '#384d54',
  'Elixir': '#6e4a7e',
  'Elm': '#60B5CC',
  'Erlang': '#B83998',
  'F#': '#b845fc',
  'GDScript': '#355570',
  'Go': '#00ADD8',
  'Haskell': '#5e5086',
  'HTML': '#e34c26',
  'Java': '#b07219',
  'JavaScript': '#f1e05a',
  'Julia': '#a270ba',
  'Jupyter Notebook': '#DA5B0B',
  'Kotlin': '#A97BFF',
  'Lean': '#c9a227',
  'Lua': '#000080',
  'Makefile': '#427819',
  'MDX': '#fcb32c',
  'Nim': '#ffc200',
  'Nix': '#7e7eff',
  'OCaml': '#3be133',
  'Objective-C': '#438eff',
  'Objective-C++': '#6866fb',
  'Odin': '#60AFFE',
  'PHP': '#4F5D95',
  'Perl': '#0298c3',
  'PowerShell': '#012456',
  'Python': '#3572A5',
  'R': '#198CE7',
  'Ruby': '#701516',
  'Rust': '#dea584',
  'Scala': '#c22d40',
  'Shell': '#89e051',
  'Solidity': '#AA6746',
  'Svelte': '#ff3e00',
  'Swift': '#F05138',
  'TeX': '#3D6117',
  'TypeScript': '#3178c6',
  'V': '#4f87c4',
  'Vue': '#41b883',
  'Zig': '#ec915c',
  'Astro': '#ff5a03',
  'Assembly': '#6E4C13',
  'Batchfile': '#C1F12E',
  'Blade': '#f7523f',
  'Clojure': '#db5855',
  'Crystal': '#000100',
  'Gleam': '#ffaff3',
  'Groovy': '#4298b8',
  'Haxe': '#df7900',
  'Markdown': '#083fa1',
  'Mojo': '#ff4c1f',
  'Pascal': '#E3F171',
  'Prolog': '#74283c',
  'Racket': '#3c5caa',
  'Reason': '#ff5847',
  'SCSS': '#c6538c',
  'Sass': '#a53b70',
  'Starlark': '#76d275',
  'Stylus': '#ff6347',
  'Templ': '#66D0DD',
  'Verilog': '#b2b7f8',
  'Vim Script': '#199f4b',
  'WebAssembly': '#04133b',
});

/** Stable, readable fallback color for a language that is not in the map. */
export function languageColor(language) {
  if (!language) return null;
  if (LANGUAGE_COLORS[language]) return LANGUAGE_COLORS[language];
  let hash = 0;
  for (let i = 0; i < language.length; i += 1) {
    hash = (hash * 31 + language.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue} 62% 62%)`;
}
