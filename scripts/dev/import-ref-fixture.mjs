#!/usr/bin/env node
/**
 * 离线夹具自检: 来源清单的 git ref 检出。不联网、不安装依赖、不读取 .env。
 *
 * 在系统临时目录建一个本地 git 仓库,用 file:// 地址调用 prepareGitSource,覆盖:
 *   1. 40 位提交 SHA: 不把 SHA 交给 clone --branch,而是克隆后分离检出并核对 HEAD;
 *   2. 分支 ref: 沿用浅克隆的 --branch 路径;
 *   3. 标签 ref: 沿用浅克隆的 --branch 路径;
 *   4. 缺省 ref: 检出默认分支 HEAD;
 *   5. 不存在的提交 SHA: 明确失败,不静默落到默认分支。
 *
 * 用法: node scripts/dev/import-ref-fixture.mjs
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isCommitRef, prepareGitSource } from '../import-plugins.mjs'

const root = mkdtempSync(join(tmpdir(), 'dsc-import-ref-fixture-'))
const origin = join(root, 'origin')

/** 在夹具仓库里执行一条 git 命令,失败直接抛出 */
function git(args, cwd = origin) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error('git ' + args.join(' ') + ' 失败: ' + (result.error ? result.error.message : (result.stderr || result.stdout)))
  }
  return String(result.stdout).trim()
}

/** 在夹具仓库提交当前工作树内容,返回提交 SHA */
function commit(message) {
  git(['add', '-A'])
  git([
    '-c', 'user.name=Fixture',
    '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false',
    'commit', '-q', '--no-verify', '-m', message,
  ])
  return git(['rev-parse', 'HEAD'])
}

/** 测试用 run: 只起本机 git,不继承构建环境,不读取任何环境文件 */
const run = async (command, args) => {
  assert.equal(command, 'git')
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(command + ' ' + args.join(' ') + ' 退出码 ' + result.status + ': ' + (result.stderr || result.stdout))
  }
  return String(result.stdout)
}

const moduleUrl = pathToFileURL(origin).href

/** 读取检出内容;只比较内容,不把不同 git 配置的换行差异当作失败 */
function readRevision(dir) {
  return readFileSync(join(dir, 'revision.txt'), 'utf8').trim()
}

try {
  mkdirSync(origin)
  git(['init', '-q'])
  writeFileSync(join(origin, 'revision.txt'), 'first\n', 'utf8')
  const first = commit('first')
  writeFileSync(join(origin, 'revision.txt'), 'second\n', 'utf8')
  const second = commit('second')
  git(['branch', 'stable', first])
  git(['tag', 'ref-fixture-v1', first])

  // 纯函数识别:只有 40 位十六进制才按提交 SHA 处理
  assert.equal(isCommitRef(first), true)
  assert.equal(isCommitRef(first.toUpperCase()), true)
  assert.equal(isCommitRef(first.slice(0, 12)), false)
  assert.equal(isCommitRef('stable'), false)
  assert.equal(isCommitRef(''), false)

  // 1. 提交 SHA 检出首次提交,而不是默认分支 HEAD
  {
    const dir = join(root, 'by-commit')
    const log = await prepareGitSource(moduleUrl, first, dir, run)
    assert.equal(git(['rev-parse', 'HEAD'], dir), first)
    assert.equal(readRevision(dir), 'first')
    assert.ok(log.includes(first))
    console.log('[夹具 1] 40 位提交 SHA 检出到对应提交:通过')
  }

  // 2. 分支 ref 沿用 --branch 浅克隆路径
  {
    const dir = join(root, 'by-branch')
    await prepareGitSource(moduleUrl, 'stable', dir, run)
    assert.equal(git(['rev-parse', 'HEAD'], dir), first)
    assert.equal(readRevision(dir), 'first')
    console.log('[夹具 2] 分支 ref 检出到对应提交:通过')
  }

  // 3. 标签 ref 沿用 --branch 浅克隆路径
  {
    const dir = join(root, 'by-tag')
    await prepareGitSource(moduleUrl, 'ref-fixture-v1', dir, run)
    assert.equal(git(['rev-parse', 'HEAD'], dir), first)
    assert.equal(readRevision(dir), 'first')
    console.log('[夹具 3] 标签 ref 检出到对应提交:通过')
  }

  // 4. 缺省 ref 取默认分支 HEAD
  {
    const dir = join(root, 'by-default')
    await prepareGitSource(moduleUrl, undefined, dir, run)
    assert.equal(git(['rev-parse', 'HEAD'], dir), second)
    assert.equal(readRevision(dir), 'second')
    console.log('[夹具 4] 缺省 ref 检出默认分支 HEAD:通过')
  }

  // 5. 不存在的 40 位 SHA 要明确失败,不能静默检出默认分支
  {
    const dir = join(root, 'by-missing')
    await assert.rejects(prepareGitSource(moduleUrl, '0'.repeat(40), dir, run))
    console.log('[夹具 5] 不存在的提交 SHA 明确失败:通过')
  }
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

console.log('来源 ref 检出夹具自检:全部通过')
