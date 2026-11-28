import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'

it('rejects the unadmitted successor before inspecting inputs or staging a build', () => {
  const script = pathToFileURL(join(__dirname, '../scripts/build-single-installer.mjs')).href
  const result = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { buildSingleInstaller } from ${JSON.stringify(script)};
    try {
      await buildSingleInstaller({ installerPath: '/nonexistent/addon.exe', manifestPath: '/nonexistent/manifest.json' });
      throw new Error('unadmitted version was accepted');
    } catch (error) {
      if (error.message !== 'SINGLE_INSTALLER_UNADMITTED_RC_VERSION') throw error;
      console.log(error.message);
    }
  `], { encoding: 'utf8' })
  expect(result.trim()).toBe('SINGLE_INSTALLER_UNADMITTED_RC_VERSION')
})
