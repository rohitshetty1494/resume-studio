// Font families an uploaded résumé may use, with the LaTeX package that sets
// the same (or a metric-compatible) face and a CSS stack for the live preview.
// Used by the "Original" template, which copies an uploaded résumé's look.

export const FONTS = {
  lmodern: { name: 'Latin Modern', kind: 'rm', tex: '\\usepackage{lmodern}', css: '"Latin Modern Roman", "CMU Serif", "Computer Modern Serif", "Times New Roman", serif' },
  lmsans: { name: 'Latin Modern Sans', kind: 'sf', tex: '\\usepackage{lmodern}\n\\renewcommand{\\familydefault}{\\sfdefault}', css: '"Latin Modern Sans", "CMU Sans Serif", Helvetica, Arial, sans-serif' },
  times: { name: 'Times', kind: 'rm', tex: '\\usepackage{tgtermes}', css: '"Times New Roman", Times, "Liberation Serif", "Nimbus Roman", "TeX Gyre Termes", serif' },
  helvetica: { name: 'Helvetica / Arial', kind: 'sf', tex: '\\usepackage{helvet}\n\\renewcommand{\\familydefault}{\\sfdefault}', css: 'Helvetica, Arial, "Liberation Sans", "Nimbus Sans", "TeX Gyre Heros", sans-serif' },
  calibri: { name: 'Calibri', kind: 'sf', tex: '\\usepackage[sfdefault,lining]{carlito}', css: 'Calibri, Carlito, "Segoe UI", Arial, sans-serif' },
  cambria: { name: 'Cambria', kind: 'rm', tex: '\\usepackage[lining]{caladea}', css: 'Cambria, Caladea, Georgia, serif' },
  charter: { name: 'Charter', kind: 'rm', tex: '\\usepackage{XCharter}', css: 'XCharter, Charter, "Bitstream Charter", "Charis SIL", Georgia, serif' },
  palatino: { name: 'Palatino', kind: 'rm', tex: '\\usepackage{tgpagella}', css: 'Palatino, "Palatino Linotype", "Book Antiqua", "TeX Gyre Pagella", serif' },
  garamond: { name: 'Garamond', kind: 'rm', tex: '\\usepackage{ebgaramond}', css: '"EB Garamond", Garamond, "Adobe Garamond Pro", serif' },
  georgia: { name: 'Georgia', kind: 'rm', tex: '\\usepackage{gelasio}', css: 'Georgia, Gelasio, serif' },
  bookman: { name: 'Bookman', kind: 'rm', tex: '\\usepackage{tgbonum}', css: '"Bookman Old Style", Bookman, "TeX Gyre Bonum", serif' },
  libertine: { name: 'Linux Libertine', kind: 'rm', tex: '\\usepackage{libertine}', css: '"Linux Libertine O", "Linux Libertine", "Libertinus Serif", Georgia, serif' },
  merriweather: { name: 'Merriweather', kind: 'rm', tex: '\\usepackage{merriweather}', css: 'Merriweather, Georgia, serif' },
  sourceserif: { name: 'Source Serif', kind: 'rm', tex: '\\usepackage{sourceserifpro}', css: '"Source Serif Pro", "Source Serif 4", Georgia, serif' },
  lato: { name: 'Lato', kind: 'sf', tex: '\\usepackage[default]{lato}', css: 'Lato, "Helvetica Neue", Arial, sans-serif' },
  roboto: { name: 'Roboto', kind: 'sf', tex: '\\usepackage[sfdefault]{roboto}', css: 'Roboto, "Helvetica Neue", Arial, sans-serif' },
  opensans: { name: 'Open Sans', kind: 'sf', tex: '\\usepackage[default]{opensans}', css: '"Open Sans", "Segoe UI", Arial, sans-serif' },
  sourcesans: { name: 'Source Sans', kind: 'sf', tex: '\\usepackage[default]{sourcesanspro}', css: '"Source Sans Pro", "Source Sans 3", Arial, sans-serif' },
  raleway: { name: 'Raleway', kind: 'sf', tex: '\\usepackage[default]{raleway}', css: 'Raleway, "Helvetica Neue", Arial, sans-serif' },
  fira: { name: 'Fira Sans', kind: 'sf', tex: '\\usepackage[sfdefault]{FiraSans}', css: '"Fira Sans", "Helvetica Neue", Arial, sans-serif' },
  montserrat: { name: 'Montserrat', kind: 'sf', tex: '\\usepackage[defaultfam]{montserrat}', css: 'Montserrat, "Helvetica Neue", Arial, sans-serif' },
  ptsans: { name: 'PT Sans', kind: 'sf', tex: '\\usepackage{PTSans}\n\\renewcommand{\\familydefault}{\\sfdefault}', css: '"PT Sans", Arial, sans-serif' },
  noto: { name: 'Noto Sans', kind: 'sf', tex: '\\usepackage[sfdefault]{noto-sans}', css: '"Noto Sans", "Segoe UI", Arial, sans-serif' },
  inter: { name: 'Inter', kind: 'sf', tex: '\\usepackage[sfdefault]{inter}', css: 'Inter, "Segoe UI", Arial, sans-serif' },
};

// Font names as PDFs store them ("ABCDEF+Calibri-Bold", "TimesNewRomanPSMT",
// "LMRoman10-Regular", "CMBX12"…), most specific first.
const RULES = [
  [/^(LMSans|LMSS|CMSS|SFSS|SFSX|SFSI|SFSO|ECSS|LatinModernSans)/i, 'lmsans'],
  [/^(LMRoman|LMRomanCaps|LMRomanSlant|CM(R|BX|TI|SL|CSC|B|U|MI|SY|EX|TT)|SF(RM|BX|TI|SL|CC|XC|BI|TT)|EC(RM|BX|TI|SL|CC)|LatinModern|CMU)/i, 'lmodern'],
  [/calibri|carlito/i, 'calibri'],
  [/cambria|caladea/i, 'cambria'],
  [/charter/i, 'charter'],
  [/palatino|pagella|palladio|bookantiqua|book ?antiqua/i, 'palatino'],
  [/garamond/i, 'garamond'],
  [/georgia|gelasio/i, 'georgia'],
  [/bookman|bonum/i, 'bookman'],
  [/libertin/i, 'libertine'],
  [/merriweather/i, 'merriweather'],
  [/source ?serif/i, 'sourceserif'],
  [/source ?sans/i, 'sourcesans'],
  [/lato/i, 'lato'],
  [/roboto/i, 'roboto'],
  [/open ?sans|segoe/i, 'opensans'],
  [/raleway/i, 'raleway'],
  [/fira ?sans/i, 'fira'],
  [/montserrat/i, 'montserrat'],
  [/pt ?sans|ptsans/i, 'ptsans'],
  [/noto ?sans/i, 'noto'],
  [/^inter\b|inter-|interdisplay/i, 'inter'],
  [/times|termes|tinos|nimbus ?rom|liberation ?serif|newtx|mathptmx|ptm/i, 'times'],
  [/helvetica|arial|arimo|heros|nimbus ?sans|liberation ?sans|verdana|tahoma|trebuchet|avenir|futura|gill ?sans|century ?gothic|franklin/i, 'helvetica'],
];

// Maps a PDF font name to a family key, or null for icon and symbol fonts.
export function fontFamilyOf(fontName = '', serif = null) {
  const n = fontName.replace(/^[A-Z]{6}\+/, '');
  if (!n || /awesome|icons?\b|academicons|dingbat|wingding|symbol|marvosym|^CMSY|^CMMI|^CMEX|^MSAM|^MSBM|zapf/i.test(n)) return null;
  for (const [re, key] of RULES) if (re.test(n)) return key;
  if (serif === true) return 'times';
  if (serif === false) return 'helvetica';
  return null;
}
