import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const out = resolve(process.argv[2] ?? join(root, 'dist', name + '-' + version))
const npm = process.env.npm_execpath
if (!npm) throw Error('请使用 npm run portable 运行。')
if (existsSync(out)) throw Error('目标目录已经存在，请指定新路径：' + out)

const run = (program, args, cwd) => execFileSync(program, args, { cwd, stdio: 'inherit', windowsHide: true })
run(process.execPath, [npm, 'pack', '--offline'], root)
const archive = join(root, name + '-' + version + '.tgz')
mkdirSync(dirname(out), { recursive: true })
mkdirSync(out)
run('tar', ['-xzf', archive, '--strip-components=1'], out)
copyFileSync(join(root, 'package-lock.json'), join(out, 'package-lock.json'))
run(process.execPath, [npm, 'ci', '--offline', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], out)
const url = pathToFileURL(join(out, 'lib/index.js')).href
const { Config } = await import(url)
const { defaultMode, limit, minMatches, aiTool, replyMode, loadIcons } = Config({})
writeFileSync(
  join(out, '加载示例.yml'),
  [
    '# 添加到扩展组的 config 列表中。移动目录后请重新生成文件 URL。',
    '- id: wangzherongyao-data',
    '  name: ' + JSON.stringify(url),
    '  config:',
    '    replyMode: ' + replyMode,
    '    loadIcons: ' + loadIcons,
    '    defaultMode: ' + defaultMode,
    '    limit: ' + limit,
    '    minMatches: ' + minMatches,
    '    aiTool: ' + aiTool,
    ''
  ].join('\n')
)
console.log('离线目录已生成', out)
