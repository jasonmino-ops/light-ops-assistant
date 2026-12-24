import { execFile } from 'node:child_process'
import { link, open, rename, unlink } from 'node:fs/promises'
import { dirname, win32 } from 'node:path'
import { promisify } from 'node:util'
import { logger } from '../logger'

// Add-Type is named with its module on purpose. A bare Add-Type makes Windows PowerShell analyse every
// installed module when the account's module analysis cache is cold, which took 10-15 s per call on
// Windows Server 2025 and is what a cashier account that never ran PowerShell would see. The qualified
// name imports only Microsoft.PowerShell.Utility.
const moveOnWindows = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Microsoft.PowerShell.Utility\Add-Type -Namespace EShop -Name DurableFile -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode, SetLastError=true, ExactSpelling=true)]
private static extern bool MoveFileExW(string source, string target, uint flags);
public static int Move(string source, string target, uint flags) {
    if (MoveFileExW(source, target, flags)) return 0;
    int error = System.Runtime.InteropServices.Marshal.GetLastWin32Error();
    return error == 0 ? 31 : error;
}
'@
# MOVEFILE_WRITE_THROUGH, optionally combined with MOVEFILE_REPLACE_EXISTING.
$flags = if ($env:ESHOP_MOVE_REPLACE -eq '1') { 9 } else { 8 }
exit ([EShop.DurableFile]::Move($env:ESHOP_MOVE_SOURCE, $env:ESHOP_MOVE_TARGET, $flags))
`

export async function syncDirectory(directory: string) {
  const handle = await open(directory, 'r')
  try { await handle.sync() } finally { await handle.close() }
}

export async function renameWithRetry(from: string, to: string) {
  const delays = process.platform === 'win32' ? [25, 75, 150, 300] : [0]
  let lastError: unknown
  for (const delay of delays) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    try {
      await rename(from, to)
      return
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error('rename failed')
}

// Both names belong to our private activation directory. No secret payload is sent to the helper.
// Where Windows policy or antivirus stops the helper, activation must still work: fall back to an ordinary
// atomic rename, which gives up only the write-through guarantee. `strict` callers accept no fallback.
export async function durableMove(source: string, target: string, replace = true, strict = false) {
  if (dirname(source) !== dirname(target)) throw new Error('ACTIVATION_MOVE_DIRECTORY_MISMATCH')
  if (process.platform !== 'win32') {
    if (replace) {
      await rename(source, target)
    } else {
      await link(source, target)
    }
    await syncDirectory(dirname(target))
    if (!replace) await unlink(source)
    return
  }

  try {
    await moveWithHelper(source, target, replace)
  } catch (error) {
    if (strict) throw error
    logger.warn('activation.durable-move-fallback', { reason: String((error as { code?: unknown }).code ?? 'UNAVAILABLE') })
    if (replace) {
      await renameWithRetry(source, target)
    } else {
      await link(source, target)
      await unlink(source)
    }
  }
}

async function moveWithHelper(source: string, target: string, replace: boolean) {
  const root = process.env.SystemRoot
  if (!root || !/^[a-z]:\\/i.test(root)) throw new Error('WINDOWS_DURABLE_MOVE_UNAVAILABLE')
  const system = win32.join(root, 'System32')
  const shell = win32.join(system, 'WindowsPowerShell', 'v1.0')
  const run = promisify(execFile)
  for (let attempt = 0; ; attempt++) {
    try {
      await run(win32.join(shell, 'powershell.exe'), [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(moveOnWindows, 'utf16le').toString('base64'),
      ], {
        cwd: system, windowsHide: true, timeout: 15_000, maxBuffer: 16_384,
        env: { SystemRoot: root, WINDIR: root, PATH: system, PSModulePath: win32.join(shell, 'Modules'),
          TEMP: process.env.TEMP, TMP: process.env.TMP,
          ESHOP_MOVE_REPLACE: replace ? '1' : '0', ESHOP_MOVE_SOURCE: win32.toNamespacedPath(source), ESHOP_MOVE_TARGET: win32.toNamespacedPath(target) },
      })
      return
    } catch (error) {
      const code = (error as { code?: number }).code
      // Only the documented sharing and lock violations are transient.
      if (attempt >= 2 || (code !== 32 && code !== 33)) throw Object.assign(new Error('WINDOWS_DURABLE_MOVE_FAILED'), { code })
      await new Promise(resolve => setTimeout(resolve, 75 * (attempt + 1)))
    }
  }
}
