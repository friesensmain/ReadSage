// Starts the FastAPI backend with an isolated, freshly wiped data directory for
// Playwright. Serves the production build from frontend/dist on 127.0.0.1:8765.
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(here, '..');
const repoRoot = path.resolve(frontendDir, '..');
const backendDir = path.join(repoRoot, 'backend');
const dataDir = path.join(frontendDir, 'e2e', '.tmp-data');

if (!existsSync(path.join(frontendDir, 'dist', 'index.html'))) {
  console.error('frontend/dist is missing. Run "npm run build" in frontend/ first.');
  process.exit(1);
}

rmSync(dataDir, { recursive: true, force: true });

// READSAGE_E2E_PYTHON may point at any Python with the backend requirements
// installed (useful in CI where no virtualenv is created).
const venvPython = path.join(backendDir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = process.env.READSAGE_E2E_PYTHON || venvPython;
if (!process.env.READSAGE_E2E_PYTHON && !existsSync(python)) {
  console.error(`Backend virtualenv not found at ${python}. See README setup instructions, or set READSAGE_E2E_PYTHON.`);
  process.exit(1);
}

const child = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8765'], {
  cwd: backendDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    READSAGE_DATA_DIR: dataDir,
    READSAGE_DISABLE_KEYRING: 'true',
    READSAGE_LOG_LEVEL: 'warning',
    // Make sure no ambient GitHub OAuth client id changes the UI under test.
    READSAGE_GITHUB_CLIENT_ID: '',
  },
});

const stop = () => {
  child.kill();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
child.on('exit', (code) => process.exit(code ?? 0));
