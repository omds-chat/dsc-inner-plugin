#!/usr/bin/env node
/**
 * 离线夹具自检:作用域名与目录名解耦。不联网、不装依赖、不需要 OpenSSL。
 *
 * 夹具是一份最小合集:plugins.json 登记完整名 @omds-chat/dsc-x,目录只有 dsc-x;
 * registry 用替身 fetchImpl,不发起任何真实请求。覆盖四项:
 *   1. collectInnerPlugins 按「作者 + 目录名」取回完整插件名,目录名单独给出;
 *   2. 作用域包按完整名查 registry(URL 里是 %40scope%2F),不误报 NPM_NAME_MISMATCH;
 *   3. 索引名与目录名对不上、或一个目录被多个名字占用时,给出可读的结构错误;
 *   4. verifyCollection 的 meta.json name 按完整插件名比对,目录名只用于定位。
 *
 * 用法: node scripts/dev/npm-check-fixture.mjs
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { verifyCollection } from '../lib/collection-verify.mjs'
import {
  NPM_NAME_AMBIGUOUS,
  NPM_NAME_DIR_MISMATCH,
  NPM_NAME_MISMATCH,
  NPM_PACKAGE_NOT_FOUND,
  checkNpmPackages,
  collectInnerPlugins,
} from '../lib/npm-package-check.mjs'

const SCOPED = '@omds-chat/dsc-x'
const BARE = 'dsc-y'
const root = mkdtempSync(join(tmpdir(), 'dsc-npm-scope-fixture-'))

/** 按相对路径写一份 JSON 夹具,父目录按需创建 */
function writeJson(relative, value) {
  const path = join(root, relative)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

/** 写一个插件目录:versions.json、版本目录的 meta.json 与 plugin.js */
function writePlugin(author, dirName, pluginName, version) {
  writeJson('plugins/' + author + '/' + dirName + '/versions.json', { latest: version, versions: [version] })
  writeJson('plugins/' + author + '/' + dirName + '/' + version + '/meta.json', {
    name: pluginName,
    version,
    license: 'Apache-2.0',
    description: { 'zh-CN': '夹具' },
    author,
    repo_link: 'https://github.com/' + author + '/' + dirName,
    dependencies: { dsc: '^2.0.0' },
  })
  const jsPath = join(root, 'plugins', author, dirName, version, 'plugin.js')
  mkdirSync(dirname(jsPath), { recursive: true })
  writeFileSync(jsPath, 'export async function activate(context) {\n  return { library: context.library }\n}\n', 'utf8')
}

/** 替身 registry:published 里的包存在,其余 404;requested 记录查询过的包名 */
function stubRegistry(published) {
  const requested = []
  const fetchImpl = async (url) => {
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\/+/, ''))
    requested.push({ name, url })
    if (published.includes(name)) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} } }),
      }
    }
    return { ok: false, status: 404, text: async () => JSON.stringify({ error: 'Not Found' }) }
  }
  return { requested, fetchImpl }
}

const codes = (problems) => problems.map((item) => item.level + ':' + item.code)

try {
  writeJson('meta.json', { DOWNLOAD_COUNT_ENABLE: false })
  writeJson('tags.json', ['core'])
  writeJson('plugins.json', [
    { plugin_name: SCOPED, author: 'omds-chat', tag: ['core'] },
    { plugin_name: BARE, author: 'omds-chat', tag: ['core'] },
  ])
  writeJson('plugins/author_manifest.json', [{ username: 'omds-chat', profile: 'https://github.com/omds-chat' }])
  writeJson('plugins/omds-chat/plugin_manifest.json', [SCOPED, BARE])
  writePlugin('omds-chat', 'dsc-x', SCOPED, '1.0.0')
  writePlugin('omds-chat', 'dsc-y', BARE, '1.1.0')

  // 1. 检索名取完整插件名,目录名与目录相对路径单独给出
  {
    const plugins = collectInnerPlugins(root)
    assert.equal(plugins.length, 2)
    const scoped = plugins.find((item) => item.dirName === 'dsc-x')
    assert.equal(scoped.name, SCOPED, '作用域插件的检索名必须是完整插件名')
    assert.equal(scoped.pluginRel, 'plugins/omds-chat/dsc-x', '目录相对路径按目录名给出')
    assert.deepEqual(scoped.indexNames, [SCOPED])
    assert.equal(scoped.indexed, true)
    const bare = plugins.find((item) => item.dirName === 'dsc-y')
    assert.equal(bare.name, BARE, '裸名插件的检索名保持原样')
    assert.equal(bare.indexed, true)
    console.log('[夹具 1] collectInnerPlugins 取回完整插件名并给出目录路径:通过')
  }

  // 2. 作用域包按完整名查 registry,不误报 NPM_NAME_MISMATCH
  {
    const registry = stubRegistry([SCOPED, BARE])
    const problems = []
    const stats = await checkNpmPackages({
      plugins: collectInnerPlugins(root),
      problems,
      fetchImpl: registry.fetchImpl,
      registryUrl: 'http://registry.invalid/',
    })
    assert.deepEqual(codes(problems), [], '作用域形态下不应产生任何问题:' + JSON.stringify(problems))
    assert.equal(stats.registered, 2)
    assert.equal(stats.scoped, 1)
    assert.equal(stats.mismatched, 0, '完整名与 registry 名一致时不得报 NPM_NAME_MISMATCH')
    assert.equal(stats.dirMismatched, 0)
    assert.equal(stats.found, 2)
    assert.equal(stats.missing, 0)
    assert.equal(registry.requested.length, 2)
    const scopedQuery = registry.requested.find((item) => item.name === SCOPED)
    assert.ok(scopedQuery, 'registry 查询必须用完整插件名')
    assert.ok(scopedQuery.url.includes(encodeURIComponent(SCOPED)), '作用域包名在 URL 里按 @scope%2Fname 转义')
    console.log('[夹具 2] 作用域包按完整名查询且不误报 NPM_NAME_MISMATCH:通过')
  }

  // 3. 作用域包未发布时,报错带完整名与目录路径
  {
    const registry = stubRegistry([BARE])
    const problems = []
    const stats = await checkNpmPackages({
      plugins: collectInnerPlugins(root),
      problems,
      fetchImpl: registry.fetchImpl,
      registryUrl: 'http://registry.invalid/',
    })
    assert.deepEqual(codes(problems), ['error:' + NPM_PACKAGE_NOT_FOUND])
    assert.equal(stats.missing, 1)
    const message = problems[0].message
    assert.ok(message.includes('期望包名 "' + SCOPED + '"'), '报错必须指出期望的完整包名:' + message)
    assert.ok(message.includes('plugins/omds-chat/dsc-x'), '报错必须指出目录路径:' + message)
    assert.equal(problems[0].path, 'plugins/omds-chat/dsc-x')
    console.log('[夹具 3] 作用域包未发布时报完整包名与目录路径:通过')
  }

  // 4. 索引名与目录名对不上:可读报错;同一目录被多个名字占用:报歧义
  {
    const registry = stubRegistry([SCOPED])
    const problems = []
    await checkNpmPackages({
      plugins: [{ name: SCOPED, dirName: 'dsc-z', author: 'omds-chat', pluginRel: 'plugins/omds-chat/dsc-z' }],
      problems,
      fetchImpl: registry.fetchImpl,
      registryUrl: 'http://registry.invalid/',
    })
    assert.deepEqual(codes(problems), ['error:' + NPM_NAME_DIR_MISMATCH])
    const message = problems[0].message
    assert.ok(message.includes('与目录名 "dsc-z" 对应不上'), message)
    assert.ok(message.includes('期望目录 "dsc-x"'), message)
    assert.equal(codes(problems).includes('error:' + NPM_NAME_MISMATCH), false, '名实不符与目录错位是两件事,不重复报')

    const ambiguousProblems = []
    const ambiguousRegistry = stubRegistry(['dsc-x', SCOPED])
    await checkNpmPackages({
      plugins: [{ name: 'dsc-x', dirName: 'dsc-x', author: 'omds-chat', pluginRel: 'plugins/omds-chat/dsc-x', indexNames: ['dsc-x', SCOPED] }],
      problems: ambiguousProblems,
      fetchImpl: ambiguousRegistry.fetchImpl,
      registryUrl: 'http://registry.invalid/',
    })
    assert.deepEqual(codes(ambiguousProblems), ['error:' + NPM_NAME_AMBIGUOUS])
    assert.ok(ambiguousProblems[0].message.includes(JSON.stringify(['dsc-x', SCOPED])))
    console.log('[夹具 4] 索引名与目录名对不上、目录被多名占用均报可读错误:通过')
  }

  // 5. 索引里没有条目时回落目录名,包不存在时点明回落
  {
    const registry = stubRegistry([])
    const problems = []
    await checkNpmPackages({
      plugins: [{ name: 'dsc-z', dirName: 'dsc-z', author: 'omds-chat', pluginRel: 'plugins/omds-chat/dsc-z', indexNames: [], indexed: false }],
      problems,
      fetchImpl: registry.fetchImpl,
      registryUrl: 'http://registry.invalid/',
    })
    assert.deepEqual(codes(problems), ['error:' + NPM_PACKAGE_NOT_FOUND])
    assert.ok(problems[0].message.includes('检索名已回落目录名'), '无索引条目时要说明回落:' + problems[0].message)
    console.log('[夹具 5] 索引缺条目时回落目录名并在报错中点明:通过')
  }

  // 6. verifyCollection 的 meta.json name 按完整插件名比对,目录名只用于定位
  {
    const result = verifyCollection(root)
    assert.equal(result.errorCount, 0, '作用域夹具应当零错误:' + JSON.stringify(result.problems))
    assert.equal(result.problems.some((item) => item.code === 'PLUGIN_META_MISMATCH'), false)
    assert.equal(result.stats.plugins, 2)
    assert.equal(result.stats.versions, 2)

    // 把 meta.json 的 name 写成目录名:按完整插件名比对时必须报 PLUGIN_META_MISMATCH
    const metaPath = join(root, 'plugins', 'omds-chat', 'dsc-x', '1.0.0', 'meta.json')
    writeJson('plugins/omds-chat/dsc-x/1.0.0/meta.json', { name: 'dsc-x', version: '1.0.0' })
    const mismatched = verifyCollection(root)
    const metaProblem = mismatched.problems.find((item) => item.code === 'PLUGIN_META_MISMATCH')
    assert.ok(metaProblem, 'meta.json 的 name 用目录名顶替完整名时必须报错:' + JSON.stringify(mismatched.problems))
    assert.ok(metaProblem.message.includes(SCOPED), '报错要给出完整插件名:' + metaProblem.message)
    assert.equal(metaProblem.path, 'plugins/omds-chat/dsc-x/1.0.0/meta.json')
    rmSync(metaPath, { force: true })
    writePlugin('omds-chat', 'dsc-x', SCOPED, '1.0.0')
    console.log('[夹具 6] meta.json 的 name 按完整插件名比对,目录名只用于定位:通过')
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}

console.log('作用域名夹具自检:全部通过')
