/**
 * npm 包名强校验:内部插件索引与社区合集遵守同一条收录要求,
 * 插件必须先发布到 npm,且 npm 包名与插件名一致(dsc-xxx 对应 npm 包 dsc-xxx,
 * @scope/dsc-xxx 对应 @scope/dsc-xxx)。
 *
 * 数据来源是 plugins/ 目录形态:plugins/<作者>/<目录>/,目录名只是用来定位的目录段,
 * 不是检索名。检索名取完整插件名:按「作者 + 目录名」到 plugins.json 找回 plugin_name
 * (可能带 @scope/),索引里没有这个目录时才回落目录名。目录名恒为完整插件名去掉
 * @scope/ 的部分(与收录脚本 scripts/import-plugins.mjs 同一条规则),作用域名与
 * 目录名因此解耦:同一套目录布局既能收 dsc-xxx,也能收 @scope/dsc-xxx。
 * 本仓库索引全部由收录流程生成,没有手写 npm 登记,因此登记包名就是完整插件名本身;
 * 校验内容是逐插件到 registry 确认包存在。查不到按错误报出,报错带插件 id 与期望包名。
 *
 * 在线查询走 https registry(默认 https://registry.npmjs.org/)。CI 可联网,
 * 查询失败即错误;本地无网时不把网络故障当登记错误,输出「跳过在线检查」警告
 * (NPM_CHECK_OFFLINE)并跳过余下查询。判定结果只进 problems 数组,
 * 是否失败由调用方按 error 级问题决定。registry 查询支持注入 fetchImpl 与
 * registryUrl,便于离线夹具测试。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isPluginName, pluginDirName } from './plugin-name.mjs'

/** 默认 npm registry 地址 */
export const NPM_REGISTRY_URL = 'https://registry.npmjs.org/'

/** 登记包名与检索名(完整插件名)不一致 */
export const NPM_NAME_MISMATCH = 'NPM_NAME_MISMATCH'
/** registry 上查不到登记包名:插件还没有发布这个包 */
export const NPM_PACKAGE_NOT_FOUND = 'NPM_PACKAGE_NOT_FOUND'
/** 检索名与目录名对不上:目录名必须是完整插件名去掉 @scope/ 的部分 */
export const NPM_NAME_DIR_MISMATCH = 'NPM_NAME_DIR_MISMATCH'
/** 同一个目录被 plugins.json 的多个插件名占用,检索名无法确定 */
export const NPM_NAME_AMBIGUOUS = 'NPM_NAME_AMBIGUOUS'
/** registry 不可达,跳过在线检查(本地无网时只警告,不阻断) */
export const NPM_CHECK_OFFLINE = 'NPM_CHECK_OFFLINE'

/** 在线查询默认超时毫秒数 */
export const NPM_QUERY_TIMEOUT_MS = 15000

/** 构造一条问题记录,结构与 collection-verify 的 problems 一致 */
function problem(level, code, message, path) {
  return { level, code, message, path: path ?? null }
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * 读 plugins.json,按「作者小写/目录段」建检索名索引。
 * 同一目录被多个插件名占用时保留全部名称,由 checkNpmPackages 报歧义,不静默取其一。
 * 文件缺失、JSON 非法或顶层不是数组时返回空索引:这些结构问题由 collection-verify 负责报,
 * 本模块只做检索,重复报错会把同一处问题说两遍。
 * @param {string} root 合集根目录
 * @returns {Map<string, string[]>} 键为「作者小写/目录段」,值为该目录对应的完整插件名列表
 */
function readPluginsIndex(root) {
  const index = new Map()
  let text
  try {
    text = readFileSync(join(root, 'plugins.json'), 'utf8')
  } catch {
    return index
  }
  let entries
  try {
    entries = JSON.parse(text)
  } catch {
    return index
  }
  if (!Array.isArray(entries)) return index
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const pluginName = entry.plugin_name
    const author = entry.author
    // 不合法的 plugin_name 由 collection-verify 报,这里不拿它当检索名
    if (!isPluginName(pluginName)) continue
    if (typeof author !== 'string' || author.length === 0) continue
    const key = author.toLowerCase() + '/' + pluginDirName(pluginName)
    const names = index.get(key)
    if (names === undefined) index.set(key, [pluginName])
    else if (!names.includes(pluginName)) names.push(pluginName)
  }
  return index
}

/**
 * 枚举目录形态下的插件登记:plugins/<作者>/<目录>/。
 * 检索名 name 优先取 plugins.json 里按「作者 + 目录名」找回的完整插件名,可能带 @scope/;
 * 索引里没有这个目录时回落目录名,保持旧行为。dirName 只用于定位,调用方按需取用。
 * @param {string} root 合集根目录
 * @returns {Array<{name: string, dirName: string, author: string, pluginRel: string, indexNames: string[], indexed: boolean}>}
 */
export function collectInnerPlugins(root) {
  const pluginsDir = join(root, 'plugins')
  const result = []
  if (!isDirectory(pluginsDir)) return result
  const index = readPluginsIndex(root)
  const byName = (left, right) => (left.name < right.name ? -1 : 1)
  for (const authorEntry of readdirSync(pluginsDir, { withFileTypes: true }).sort(byName)) {
    if (!authorEntry.isDirectory()) continue
    const author = authorEntry.name
    const authorDir = join(pluginsDir, author)
    for (const pluginEntry of readdirSync(authorDir, { withFileTypes: true }).sort(byName)) {
      if (!pluginEntry.isDirectory()) continue
      const dirName = pluginEntry.name
      const indexNames = index.get(author.toLowerCase() + '/' + dirName) ?? []
      result.push({
        name: indexNames.length === 1 ? indexNames[0] : dirName,
        dirName,
        author,
        pluginRel: 'plugins/' + author + '/' + dirName,
        indexNames: [...indexNames],
        indexed: indexNames.length === 1,
      })
    }
  }
  return result
}

/**
 * 查询 registry 上一个包是否存在。
 * registry 对从未发布过的包返回 404;对发布后又撤销(unpublish)的包返回 200,
 * 但 versions 为空,两种情形都判为「不存在」。
 * @param {string} name npm 包名
 * @param {object} [options] 选项
 * @param {string} [options.registryUrl] registry 地址,默认官方 registry
 * @param {number} [options.timeoutMs] 查询超时毫秒数
 * @param {typeof fetch} [options.fetchImpl] 注入的 fetch 实现,夹具测试用
 * @returns {Promise<{status: 'found'|'missing'|'unreachable', url: string, latest?: string|null, reason?: string}>}
 */
export async function queryNpmPackage(name, options = {}) {
  const registryUrl = options.registryUrl || NPM_REGISTRY_URL
  const timeoutMs = options.timeoutMs ?? NPM_QUERY_TIMEOUT_MS
  const doFetch = options.fetchImpl || fetch
  const url = registryUrl.replace(/\/+$/, '') + '/' + encodeURIComponent(name)
  let response
  try {
    response = await doFetch(url, {
      headers: { accept: 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    return { status: 'unreachable', url, reason: error && error.message ? error.message : String(error) }
  }
  if (response.status === 404) return { status: 'missing', url }
  if (!response.ok) return { status: 'unreachable', url, reason: 'HTTP ' + response.status }
  let data
  try {
    data = JSON.parse(await response.text())
  } catch (error) {
    return { status: 'unreachable', url, reason: 'registry 响应不是合法 JSON:' + (error && error.message ? error.message : String(error)) }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { status: 'unreachable', url, reason: 'registry 响应顶层不是对象' }
  }
  const versions = data.versions
  if (!versions || typeof versions !== 'object' || Array.isArray(versions) || Object.keys(versions).length === 0) {
    return { status: 'missing', url }
  }
  const distTags = data['dist-tags']
  return { status: 'found', url, latest: distTags && typeof distTags.latest === 'string' ? distTags.latest : null }
}

/**
 * 校验目录形态下每个插件的 npm 包名:检索名(完整插件名)与 registry 登记名一致(inner 恒等),
 * 且 registry 上存在。检索名与目录名是两件事:完整名去掉 @scope/ 必须等于目录名,
 * 否则说明索引与目录对不上,报 NPM_NAME_DIR_MISMATCH;作用域形态下完整名与 registry 名一致即通过。
 * 同名包只查一次 registry;registry 不可达时输出一条「跳过在线检查」警告并停止余下查询。
 * @param {object} context 上下文
 * @param {Array<{name: string, dirName?: string, author: string, pluginRel: string, npm?: string, indexNames?: string[], indexed?: boolean}>} context.plugins 插件登记记录,name 是完整插件名
 * @param {Array<object>} context.problems 问题收集数组
 * @param {string} [context.registryUrl] registry 地址
 * @param {number} [context.timeoutMs] 查询超时毫秒数
 * @param {typeof fetch} [context.fetchImpl] 注入的 fetch 实现,夹具测试用
 * @param {boolean} [context.skip] 为 true 时整体跳过,只记一条统计
 * @returns {Promise<{registered: number, scoped: number, mismatched: number, dirMismatched: number, ambiguous: number, queried: number, found: number, missing: number, offlineSkipped: number, skipped: boolean}>}
 */
export async function checkNpmPackages(context = {}) {
  const { plugins = [], problems } = context
  const stats = {
    registered: plugins.length,
    scoped: 0,
    mismatched: 0,
    dirMismatched: 0,
    ambiguous: 0,
    queried: 0,
    found: 0,
    missing: 0,
    offlineSkipped: 0,
    skipped: false,
  }
  if (context.skip === true) {
    stats.skipped = true
    return stats
  }
  const registryUrl = context.registryUrl || NPM_REGISTRY_URL
  const results = new Map()
  let offline = false
  for (const [index, plugin] of plugins.entries()) {
    // name 是检索名(完整插件名);目录名只用于定位与一致性判定,缺省时从完整名推出
    const fullName = plugin.name
    const dirName = typeof plugin.dirName === 'string' && plugin.dirName.length > 0 ? plugin.dirName : pluginDirName(fullName)
    const registered = typeof plugin.npm === 'string' && plugin.npm.length > 0 ? plugin.npm : fullName
    const id = '插件 ' + fullName + '(作者 ' + plugin.author + ',' + plugin.pluginRel + ')'
    const indexNames = Array.isArray(plugin.indexNames) ? plugin.indexNames : []
    if (fullName.startsWith('@')) stats.scoped += 1
    if (indexNames.length > 1) {
      // 一个目录被多个插件名占用:查哪个名字都可能是错的,按结构错误报,不猜
      stats.ambiguous += 1
      problems.push(
        problem(
          'error',
          NPM_NAME_AMBIGUOUS,
          id + ' 的目录 ' + JSON.stringify(dirName) + ' 在 plugins.json 中被多个插件名占用:' + JSON.stringify(indexNames) +
            ';目录名必须是完整插件名去掉 @scope/ 的部分,一个目录只能对应一个插件名',
          plugin.pluginRel,
        ),
      )
    } else if (pluginDirName(fullName) !== dirName) {
      stats.dirMismatched += 1
      problems.push(
        problem(
          'error',
          NPM_NAME_DIR_MISMATCH,
          id + ' 的检索名 ' + JSON.stringify(fullName) + ' 与目录名 ' + JSON.stringify(dirName) + ' 对应不上:' +
            '完整插件名去掉 @scope/ 的部分必须是目录名,期望目录 ' + JSON.stringify(pluginDirName(fullName)) +
            ';请核对 plugins.json 的 plugin_name 与收录目录',
          plugin.pluginRel,
        ),
      )
    }
    if (registered !== fullName) {
      stats.mismatched += 1
      problems.push(
        problem(
          'error',
          NPM_NAME_MISMATCH,
          id + ' 的登记 npm 包名 ' + JSON.stringify(registered) + ' 与插件名不一致:期望包名 ' + JSON.stringify(fullName) +
            ',实际登记包名 ' + JSON.stringify(registered) + ';npm 包名必须与插件名完全一致(作用域名同样按 @scope/dsc-xxx 全名比对)',
          plugin.pluginRel,
        ),
      )
    }
    if (offline) continue
    let verdict = results.get(registered)
    if (verdict === undefined) {
      stats.queried += 1
      verdict = await queryNpmPackage(registered, { registryUrl, timeoutMs: context.timeoutMs, fetchImpl: context.fetchImpl })
      results.set(registered, verdict)
    }
    if (verdict.status === 'found') {
      stats.found += 1
      continue
    }
    if (verdict.status === 'missing') {
      stats.missing += 1
      // 索引里没有这个目录时检索名是目录名,包名对不上多半是作用域名没登记,如实点出来
      const fallbackNote = plugin.indexed === false && indexNames.length === 0
        ? ';该目录在 plugins.json 中没有对应条目,检索名已回落目录名 ' + JSON.stringify(fullName) +
          ',作用域插件必须以完整插件名登记'
        : ''
      problems.push(
        problem(
          'error',
          NPM_PACKAGE_NOT_FOUND,
          id + ' 的 npm 包不存在:期望包名 ' + JSON.stringify(fullName) + ',实际登记包名 ' + JSON.stringify(registered) +
            ';内部插件同样要求先发布到 npm,包名与插件名一致,请在发布后重新收录(查询 ' + verdict.url + ')' + fallbackNote,
          plugin.pluginRel,
        ),
      )
      continue
    }
    // registry 不可达:本地无网时按警告跳过,不把网络故障当登记错误
    offline = true
    stats.offlineSkipped = plugins.length - index - 1
    problems.push(
      problem(
        'warning',
        NPM_CHECK_OFFLINE,
        'npm registry 不可达,跳过在线检查(' + verdict.url + ':' + String(verdict.reason) + ');' +
          '余下 ' + stats.offlineSkipped + ' 个插件不再发起在线查询,登记结构判定照常进行;CI 环境联网时会完整校验',
        null,
      ),
    )
  }
  return stats
}
