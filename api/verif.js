// Relit le code d'un agent avant qu'il parte : le vérificateur de TypeScript passe sur tout Noteo, sans puis avec le changement.
// Seules les erreurs nouvelles comptent. C'est utile parce que la version test se construit même quand une fonction est mal appelée.
//   verify(files, version, edited) -> ["src/ui/levels.ts, ligne 81 : …"]   edited(file, old) : le nouveau texte d'un fichier (voir code.js)
//   audit(version) -> la même liste, pour tout le code tel qu'il est
//   pieces(version, files, edited) -> { files, big }   tous les fichiers de Noteo avec ce changement, pour l'essayer dans la page (voir essai.js)
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';

const REPO = process.env.GITHUB_REPO || 'ghbmusicpro-eng/project-noteo';
const API = process.env.GITHUB_API || 'https://api.github.com';
const RAW = process.env.GITHUB_RAW || 'https://raw.githubusercontent.com';
const CHECKER = process.env.TSC || join(process.cwd(), 'node_modules/@typescript/typescript-linux-x64/lib/tsc'); // voir includeFiles dans vercel.json
const MAX_ERRORS = 8;

// Les paquets de Noteo ne sont pas installés ici : on les déclare sans les décrire. Ces erreurs-là viennent de ce raccourci.
const FROM_SHORTCUT = /^TS(2503|2694|2709|2749)$/;
const shortcuts = pkg => [
  ...['*.css', '*.svg', '*.png', '*.mp3', '*.json', '*?raw', '*?url', '*?worker', '*?inline', 'virtual:*', 'vite/client', 'node:*'],
  ...Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).flatMap(name => [name, `${name}/*`])
].map(name => `declare module '${name}';`).join('\n') + '\ninterface ImportMeta { env: any; glob: any; hot: any }\n';
const SETTINGS = { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', lib: ['ES2022', 'DOM', 'DOM.Iterable'], strict: true, noImplicitAny: false, skipLibCheck: true, resolveJsonModule: true, isolatedModules: true, noEmit: true, types: [] };

const get = async (url, raw) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'noteo-team', ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`${res.status} pour ${url}`);
  return raw ? res.text() : res.json();
};

// Le code de Noteo à cette version. Les fichiers déjà lus restent en mémoire : la plupart ne changent jamais.
const texts = new Map();
async function sources(version) {
  const { sha: id, tree } = await get(`${API}/repos/${REPO}/git/trees/${version}?recursive=1`);
  const wanted = tree.filter(f => f.type === 'blob' && /^(src\/.+\.(ts|tsx|json|css)|package\.json)$/.test(f.path));
  const files = await Promise.all(wanted.map(async ({ path, sha }) => {
    if (!texts.has(sha)) texts.set(sha, await get(`${RAW}/${REPO}/${version}/${path}`, true));
    return [path, texts.get(sha)];
  }));
  return { id, before: Object.fromEntries(files) };
}

const write = (dir, files) => Promise.all(Object.entries(files).map(async ([path, text]) => {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), text);
}));

const run = dir => new Promise((resolve, reject) => execFile(CHECKER, ['-p', dir, '--pretty', 'false'], { cwd: dir, timeout: 40000, maxBuffer: 20e6 }, (error, out) => {
  if (error && typeof error.code !== 'number') return reject(error); // il n'a pas pu tourner. Un code 1 ou 2 veut dire « j'ai trouvé des erreurs »
  const found = [...out.matchAll(/^(src\/.+?)\((\d+),(\d+)\): error (TS\d+): (.+)$/gm)].map(([, path, line, col, code, message]) => ({ path, line: Number(line), col: Number(col), code, message }));
  resolve(found.filter(e => !FROM_SHORTCUT.test(e.code)));
}));

const known = new Map(); // les erreurs déjà présentes dans une version
const nameOf = e => `${e.path} ${e.code} ${e.message}`;
const describe = (errors, files) => errors.slice(0, MAX_ERRORS).map(e => {
  const line = (files[e.path] ?? '').split('\n')[e.line - 1] || '', from = Math.max(0, e.col - 90);
  return `${e.path}, ligne ${e.line} : ${e.message} Passage : « ${line.slice(from, e.col + 110).trim()} »`;
});

// Installe cette version dans un dossier provisoire, y relève les erreurs déjà connues, puis laisse travailler use(dir).
async function inCopy(version, use) {
  const { id, before } = await sources(version), dir = await mkdtemp(join(tmpdir(), 'noteo-'));
  try {
    await write(dir, { ...before, 'src/raccourcis.d.ts': shortcuts(JSON.parse(before['package.json'] || '{}')), 'tsconfig.json': JSON.stringify({ compilerOptions: SETTINGS, include: ['src'] }) });
    if (!known.has(id)) known.set(id, await run(dir));
    return await use(dir, before, known.get(id));
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function verify(files, version, edited) {
  const changed = files.filter(f => /^src\/(?!.*\.\.).+\.tsx?$/.test(f.path));
  if (!changed.length) return [];
  return inCopy(version, async (dir, before, already) => {
    const next = Object.fromEntries(changed.map(f => [f.path, edited(f, before[f.path] ?? null)])), old = already.map(nameOf);
    await write(dir, next);
    const fresh = (await run(dir)).filter(e => { const i = old.indexOf(nameOf(e)); if (i >= 0) old.splice(i, 1); return i < 0; });
    return describe(fresh, { ...before, ...next });
  });
}

const HEAVY = 250000; // ces données ne changent jamais : la page les prend elle-même sur GitHub, et le navigateur les garde
export async function pieces(version, files, edited) {
  const { before } = await sources(version), all = { ...before }, changed = new Set();
  for (const f of files || []) {
    if (f.base64) continue;
    const old = f.path in before ? before[f.path] : f.edits ? await get(`${RAW}/${REPO}/${version}/${f.path}`, true).catch(() => null) : null;
    all[f.path] = edited(f, old);
    changed.add(f.path);
  }
  const raws = Object.entries(all).flatMap(([path, text]) => [...text.matchAll(/['"](\.[^'"\n]+)\?raw['"]/g)].map(([, to]) => posix.join(posix.dirname(path), to)));
  await Promise.all([...new Set(raws)].filter(path => !(path in all)).map(async path => { const text = await get(`${RAW}/${REPO}/${version}/${path}`, true).catch(() => null); if (text !== null) all[path] = text; }));
  const big = Object.keys(all).filter(path => all[path].length > HEAVY && !changed.has(path));
  for (const path of big) delete all[path];
  return { files: all, big };
}

export const audit = version => inCopy(version, (dir, before, already) => describe(already, before));
