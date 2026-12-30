import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'data', '.git', '.aistudio', 'coverage', 'private_uploads']);
const SKIP_EXTS = new Set(['.log', '.pdf', '.traineddata']);

function isEnvSecretFile(name: string): boolean {
  return name.startsWith('.env') && name !== '.env.example';
}

function addDirectoryToZip(zipRoot: JSZip, srcDir: string, zipPrefix: string): void {
  if (!fs.existsSync(srcDir)) return;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      addDirectoryToZip(zipRoot, path.join(srcDir, entry.name), `${zipPrefix}/${entry.name}`);
      continue;
    }
    if (!entry.isFile()) continue;
    if (isEnvSecretFile(entry.name)) continue;
    if (entry.name === '.DS_Store') continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (SKIP_EXTS.has(ext)) continue;

    const fullPath = path.join(srcDir, entry.name);
    const zipPath = `${zipPrefix}/${entry.name}`;

    // Rewrite cross-directory barrel imports inside frontend/src/ so frontend/ builds standalone on Vercel.
    if (
      zipPrefix.startsWith('Tetragon/frontend/src/') &&
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))
    ) {
      const text = fs.readFileSync(fullPath, 'utf8');
      const rewritten = text.replace(/\.\.\/\.\.\/\.\.\/backend\/shared\//g, '../shared/');
      zipRoot.file(zipPath, rewritten);
      continue;
    }

    zipRoot.file(zipPath, fs.readFileSync(fullPath));
  }
}

export async function buildTetragonFullStackZip(): Promise<Buffer | null> {
  const rootDir = process.cwd();
  if (!fs.existsSync(path.join(rootDir, 'backend')) || !fs.existsSync(path.join(rootDir, 'frontend'))) {
    return null;
  }
  const zip = new JSZip();

  // Standalone backend/ (deployable to Render)
  addDirectoryToZip(zip, path.join(rootDir, 'backend'), 'Tetragon/backend');

  // Standalone frontend/ (deployable to Vercel)
  addDirectoryToZip(zip, path.join(rootDir, 'frontend'), 'Tetragon/frontend');

  // Copy shared pure game/domain modules into frontend/src/shared/ so Vercel needs zero parent imports.
  addDirectoryToZip(zip, path.join(rootDir, 'backend', 'shared'), 'Tetragon/frontend/src/shared');

  // Prisma reference schema
  addDirectoryToZip(zip, path.join(rootDir, 'prisma'), 'Tetragon/prisma');

  // Root-level project & deployment files
  const rootFiles = [
    'README.md',
    'render.yaml',
    '.gitignore',
    '.env.example',
    'package.json',
    'server.ts',
    'tsconfig.json',
    'vite.config.ts',
    'favicon.ico',
  ];
  for (const name of rootFiles) {
    const fullPath = path.join(rootDir, name);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      zip.file(`Tetragon/${name}`, fs.readFileSync(fullPath));
    }
  }

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
