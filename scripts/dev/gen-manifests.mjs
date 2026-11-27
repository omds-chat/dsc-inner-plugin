#!/usr/bin/env node
/**
 * 开发期工具: 生成三层哈希清单 manifest.json。不签名,CI 不使用。
 *
 * L1 合集根、L2 每个作者目录、L3 每个插件目录各一份清单,层与层之间不写指针,
 * 任何一层都可单独核对。清单形状与社区合集产物一致: 只描述本层实际存在的普通文件,
 * 条目按 path 字典序排列,revision 取 --revision 且不自动递增,重复运行结果一致。
 *
 * 只写 manifest.json,不生成 .sig,脚本内没有任何签名动作。
 *
 * 用法:
 *   node scripts/dev/gen-manifests.mjs --dir dist
 *   node scripts/dev/gen-manifests.mjs --dir dist --revision 2
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** 与社区合集 collection-pipeline.md 一致: schemaVersion、层内文件名与三层覆盖范围 */
const SCHEMA_VERSION = 1
const MANIFEST_FILE = 'manifest.json'
const LAYER1_FILES = ['meta.json', 'plugins.json', 'plugins/author_manifest.json']
const LAYER1_OPTIONAL_FILES = ['tags.json']
const LAYER2_FILES = ['author_pub.pem', 'plugin_manifest.json']
const LAYER3_FILES = ['versions.json']

function usage() {
  process.stdout.write([
    '用法: node scripts/dev/gen-manifests.mjs [选项]',
    '',
    '选项:',
    '  --dir <目录>       产物目录,默认 dist',
    '  --revision <n>     清单 revision,正整数,默认 1',
    '  --help             显示本说明',
    '',
    '只写 manifest.json,不写 .sig;本脚本不参与 CI 发布流程。',
    '',
  ].join('\n'))
}

function parseArgs(argv) {
  const options = { dir: 'dist', revision: 1, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const separator = arg.indexOf('=')
    const flag = separator === -1 ? arg : arg.slice(0, separator)
    const inline = separator === -1 ? null : arg.slice(separator + 1)
    const take = () => {
      if (inline !== null) return inline
      index += 1
      const value = argv[index]
      if (value === undefined) throw new Error(flag + ' 缺少取值')
      return value
    }
    switch (flag) {
      case '--dir': options.dir = take(); break
      case '--revision': {
        const raw = take()
        const value = Number(raw)
        if (!Number.isInteger(value) || value < 1) throw new Error('--revision 必须是正整数,实际为 ' + raw)
        options.revision = value
        break
      }
      case '--help':
      case '-h': options.help = true; break
      default: throw new Error('未知参数 ' + arg)
    }
  }
  return options
}

/** 普通文件判定: 目录、符号链接目标缺失或其它异常一律不算 */
function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** 列出子目录名,按字典序排序;目录不存在时返回空数组 */
function listDirNames(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

/** 读 versions.json 的版本列表,读不到或结构不对时返回空数组 */
function readVersionList(path) {
  if (!existsSync(path)) return []
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (!Array.isArray(data.versions)) return []
    return data.versions.filter((item) => typeof item === 'string')
  } catch {
    process.stderr.write('[警告] ' + path + ' 不是合法 JSON,该版本的 meta.json 不进入 L3 清单\n')
    return []
  }
}

/** 文件 SHA-512,小写十六进制 */
function sha512Of(path) {
  return createHash('sha512').update(readFileSync(path)).digest('hex')
}

/** 把层内相对路径转成清单条目: 跳过不存在的条目,按 path 字典序排列 */
function layerEntries(layerDir, relativePaths) {
  const entries = []
  for (const rel of relativePaths) {
    const filePath = join(layerDir, ...rel.split('/'))
    if (!isFile(filePath)) continue
    entries.push({ path: rel, sha512: sha512Of(filePath) })
  }
  entries.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  return entries
}

/** 列出三层各自的目录与覆盖范围;L3 的覆盖范围随 versions.json 展开 */
function collectLayers(root) {
  const layers = [{ layer: 'L1', dir: root, rel: '', files: [...LAYER1_FILES, ...LAYER1_OPTIONAL_FILES] }]
  for (const author of listDirNames(join(root, 'plugins'))) {
    const authorDir = join(root, 'plugins', author)
    const authorRel = 'plugins/' + author
    layers.push({ layer: 'L2', dir: authorDir, rel: authorRel, files: [...LAYER2_FILES] })
    for (const plugin of listDirNames(authorDir)) {
      const pluginDir = join(authorDir, plugin)
      const files = [...LAYER3_FILES]
      for (const version of readVersionList(join(pluginDir, 'versions.json'))) {
        files.push(version + '/meta.json')
      }
      layers.push({ layer: 'L3', dir: pluginDir, rel: authorRel + '/' + plugin, files })
    }
  }
  return layers
}

/** 写一层清单: 内容相同则不重写,保证重复运行的字节与 mtime 都稳定 */
function writeManifest(dir, revision, entries) {
  const path = join(dir, MANIFEST_FILE)
  const text = JSON.stringify({ schemaVersion: SCHEMA_VERSION, revision, files: entries }, null, 2) + '\n'
  const previous = existsSync(path) ? readFileSync(path, 'utf8') : null
  if (previous !== text) writeFileSync(path, text, 'utf8')
  return { path, changed: previous !== text }
}

function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    process.stderr.write('生成失败:' + error.message + '\n\n')
    usage()
    return 2
  }
  if (options.help) {
    usage()
    return 0
  }

  const root = resolve(options.dir)
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    process.stderr.write('[错误] 产物目录不存在或不是目录: ' + root + '\n')
    return 1
  }

  let layers = 0
  let files = 0
  for (const layer of collectLayers(root)) {
    const entries = layerEntries(layer.dir, layer.files)
    if (entries.length === 0) {
      process.stderr.write('[跳过] ' + layer.layer + ' ' + (layer.rel || '.') + ' 没有可覆盖的文件\n')
      continue
    }
    const result = writeManifest(layer.dir, options.revision, entries)
    const state = result.changed ? '' : ' (内容一致,未重写)'
    process.stdout.write('[' + layer.layer + '] ' + entries.length + ' 个文件 -> ' + result.path + state + '\n')
    layers += 1
    files += entries.length
  }

  if (layers === 0) {
    process.stderr.write('[错误] 目录下没有可覆盖的文件,未写出任何清单: ' + root + '\n')
    return 1
  }
  process.stdout.write('合计 ' + layers + ' 层清单,覆盖 ' + files + ' 个文件,revision ' + options.revision + '\n')
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  process.stderr.write('生成失败:' + (error && error.message ? error.message : String(error)) + '\n')
  process.exitCode = 1
}
