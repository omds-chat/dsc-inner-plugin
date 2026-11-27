/**
 * 插件名的唯一出处:完整插件名的合法形态,以及「完整名 → 收录目录名」的换算。
 *
 * 作用域名与目录名解耦:登记名可能是 @scope/dsc-xxx,npm 包名、plugins.json 的
 * plugin_name、plugin_manifest.json 的条目与 meta.json 的 name 一律用完整名;
 * 收录目录 plugins/<作者>/<目录> 只取完整名去掉 @scope/ 的目录段。
 * 收录脚本、索引校验与 npm 包名校验共用本模块,同一条规则不在三处各写一份,
 * 否则改了一处而漏另一处,作用域形态下就会把裸名当检索名去查 registry。
 */

/** 完整插件名的合法形态:裸名 dsc-xxx,或作用域名 @scope/dsc-xxx */
export const PLUGIN_NAME_PATTERN = /^(?:dsc-[a-z0-9][a-z0-9._-]*|@[a-z0-9][a-z0-9._-]*\/dsc-[a-z0-9][a-z0-9._-]*)$/

/**
 * 完整插件名的目录段:@scope/dsc-xxx 取 dsc-xxx,裸名原样返回。
 * @param {string} pluginName 完整插件名
 * @returns {string} 收录目录名
 */
export function pluginDirName(pluginName) {
  const parts = String(pluginName).split('/')
  return parts[parts.length - 1]
}

/**
 * 是否为合法的完整插件名。
 * @param {unknown} name 待判定的名称
 * @returns {boolean}
 */
export function isPluginName(name) {
  return typeof name === 'string' && PLUGIN_NAME_PATTERN.test(name)
}
