import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(here, '..');
const repoRoot = path.resolve(frontendDir, '..');
const python =
  process.env.READSAGE_E2E_PYTHON ||
  path.join(repoRoot, 'backend', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const zipFixture = path.join(here, 'fixtures', 'sample-python-api.zip');

const SAMPLE_MARKDOWN = `# sample-python-api

A small FastAPI task API used as a ReadSage fixture.

## Installation

\`\`\`bash
pip install -r requirements.txt
\`\`\`

## Usage

Run \`uvicorn app.main:app --reload\`.

## Testing

\`\`\`bash
pytest -q
\`\`\`

## License

MIT
`;

test.beforeAll(() => {
  execFileSync(python, [path.join(repoRoot, 'scripts', 'make_sample_zip.py'), zipFixture], { stdio: 'inherit' });
});

async function nav(page: Page, label: string) {
  await page.getByRole('link', { name: label, exact: true }).click();
}

test('ReadSage end-to-end without an AI provider: import, analyse, explore, plan, audit, settings', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // ---- Dashboard -----------------------------------------------------------
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await expect(page.getByText('No AI provider configured yet')).toBeVisible();
  await expect(page.getByText('Recent projects')).toBeVisible();

  // ---- Import the sample ZIP through the real dialog -----------------------
  await page.getByRole('link', { name: 'Import project' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Import a repository')).toBeVisible();
  await dialog.getByLabel(/Project name/).fill('e2e-sample');
  const importButton = dialog.getByRole('button', { name: 'Import project' });
  await expect(importButton).toBeDisabled();
  await dialog.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipFixture);
  await expect(dialog.getByText('sample-python-api.zip')).toBeVisible();
  await importButton.click();

  // Import succeeds, auto-analyses the snapshot and navigates to the project workspace.
  await expect(page.getByRole('heading', { name: 'e2e-sample', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Project imported')).toBeVisible();
  await expect(page.getByText('Detected stack')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('FastAPI', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Detected API routes')).toBeVisible();

  // ---- Re-analysis from the UI --------------------------------------------
  await page.getByRole('button', { name: /Re-analyse/ }).click();
  await expect(page.getByText('Re-analysing…')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('Detected stack')).toBeVisible();

  // ---- Repository Explorer with the locally bundled Monaco editor ---------
  // The Explorer opens from the project workspace (it is not a sidebar item).
  await page.getByRole('link', { name: 'Explorer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Repository Explorer', level: 1 })).toBeVisible();
  const treeFile = page.getByRole('button', { name: 'main.py', exact: true });
  await expect(treeFile).toBeVisible({ timeout: 20_000 });
  await treeFile.click();
  await expect(page.getByText('app/main.py').first()).toBeVisible();
  // Monaco loads from the local bundle (no CDN) and renders the file contents.
  const viewLines = page.locator('.monaco-editor .view-lines').first();
  await expect(viewLines).toBeVisible({ timeout: 30_000 });
  await expect(viewLines).toContainText('FastAPI', { timeout: 30_000 });

  // ---- Documentation Studio: plan works, generation without a key fails cleanly
  await nav(page, 'Documentation Studio');
  await expect(page.getByRole('heading', { name: 'Documentation Studio', level: 1 })).toBeVisible();
  await expect(page.getByText('No AI provider configured')).toBeVisible();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(page.locator('text=Repository Analyst').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('3 stages')).toBeVisible();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.getByText('Could not preview the transmission')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // ---- Auditor: paste Markdown and run a real evidence-based audit --------
  await nav(page, 'Documentation Auditor');
  await expect(page.getByRole('heading', { name: 'Documentation Auditor', level: 1 })).toBeVisible();
  await page.getByLabel('Markdown to audit').fill(SAMPLE_MARKDOWN);
  await page.getByRole('button', { name: 'Run audit', exact: true }).click();
  await expect(page.getByText('Category scores')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('img', { name: /Quality score \d+ out of 100/ })).toBeVisible();
  await expect(page.getByText('Heuristic, evidence-limited audit')).toBeVisible();
  await expect(page.getByText('Findings', { exact: true })).toBeVisible();

  // ---- History is honestly empty without generations (Studio → History tab)
  await nav(page, 'Documentation Studio');
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.getByText('No generations recorded')).toBeVisible();

  // ---- Connections → AI Providers -----------------------------------------
  await nav(page, 'Connections');
  await expect(page.getByRole('heading', { name: 'Connections', level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: 'AI Providers' }).click();
  for (const label of ['OpenRouter', 'DeepSeek', 'OpenAI', 'Google Gemini', 'Anthropic Claude']) {
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
  }
  await expect(page.getByText('No provider configured').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Docs/ }).first()).toBeVisible();

  // ---- Templates gallery and live preview (Studio → Templates tab) --------
  await nav(page, 'Documentation Studio');
  await page.getByRole('tab', { name: 'Templates' }).click();
  await expect(page.getByRole('button', { name: /Minimal/ }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.markdown-body h1').first()).toBeVisible();
  await page.getByRole('button', { name: /Minimal/ }).first().click();
  await expect(page.getByRole('link', { name: /Use this template/ })).toBeVisible();

  // ---- Settings: preferences persist across reloads -----------------------
  await nav(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  const excluded = page.getByLabel('Excluded paths');
  await excluded.fill('vendor\ne2e-tmp');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Excluded paths')).toHaveValue('vendor\ne2e-tmp');
  await expect(page.getByRole('link', { name: /Download backup JSON/ })).toHaveAttribute('href', '/api/settings/backup');

  // ---- Color themes (Settings → Appearance) --------------------------------
  await page.getByRole('button', { name: /White/ }).click();
  await expect(page.locator('html')).toHaveClass(/theme-white/);
  await page.getByRole('button', { name: /Navy/ }).click();
  await expect(page.locator('html')).toHaveClass(/theme-navy/);

  // ---- Command palette -----------------------------------------------------
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByLabel('Search commands').fill('Documentation Auditor');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/auditor$/);

  expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
