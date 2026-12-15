import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

// better-sqlite3 按 Electron 的原生模块版本编译，测试也要使用同一个运行时。
const vitest = fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json')))
const result = spawnSync(electron, [vitest, 'run', '--pool=threads', ...process.argv.slice(2)], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit'
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
