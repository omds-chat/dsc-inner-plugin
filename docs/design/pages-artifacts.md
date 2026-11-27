# Pages 发布内容职责

> 面向本仓库的维护者与接手者。本文回答两件事: `dist/` 里的每份产物由谁生成、由谁读取、是否进入整站签名、体积随什么增长;以及这些产物部署出去之后,Pages 站点整体长什么样、分支上是什么形态。机制与信任边界见 [收录与作者签名](collection-and-author-signing.md),索引目录规范见 [plugins/README.md](../../plugins/README.md),操作步骤见根目录 [README](../../README.md)。

## 一、判定口径

`dist/` 是唯一发布内容,它的文件来自四类互不重叠的来源: 前三类由 CI 串联执行,第四类只在开发期手工执行。

| 来源 | 动作 | 产物 |
|:---:|:---:|:---:|
| 构建阶段 `scripts/build-collection.mjs` | 校验合集后复制与写出 | 根索引三件、`certs/` 整树、`plugins/` 整树、`build-info.json` |
| 签名阶段 `scripts/sign-site.mjs` | 对 `dist/` 就地签名 | 逐文件 `.sig`、`web_files.json` 与其 `.sig`、`eec.pem` |
| 收录阶段的产物搬运 | `scripts/import-plugins.mjs` 此前写入源码树,构建时随目录整树搬入 | 版本目录、作者签名、作者公钥 |
| 开发期 `scripts/dev/gen-manifests.mjs` | 在已生成的 `dist/` 上写三层清单,只算哈希不签名 | 三层 `manifest.json`(L1/L2/L3);CI 不调用 |

签名覆盖面只由两条规则决定,不看文件用途:

| 判定 | 依据 | 结论 |
|:---:|:---:|:---:|
| 扩展名属于 `.html`、`.js`、`.css`、`.json` | [pki.mjs:51](../../scripts/pki.mjs) | 进入覆盖面 |
| 文件名等于 `web_files.json` | [sign-site.mjs:110](../../scripts/sign-site.mjs) | 排除,清单自身单独签名 |
| 扩展名为 `.sig`、`.pem`、`.crt`、`.pub`、`.md` | 不在覆盖面内 | 不参与整站签名 |

因此「参与整站签名」是扩展名的副产物,不是逐文件判断出来的。同一份素材换个扩展名,签发结论就会变。

体积有两个口径,不可混用:

- 签名文件与源文件大小无关。整站签名是 CMS 分离签名,固定 `-binary -md sha512 -outform DER -nocerts -noattr`([pki.mjs:365](../../scripts/pki.mjs)),单份只有签名值与算法标识;作者签名是 Ed25519 裸公钥签名([pki.mjs:442](../../scripts/pki.mjs)),长度同样与被签消息无关。
- 索引类 JSON 的体积由条目数决定,与文件内容长度无关。

## 二、Pages 环境文件结构

部署出去的站点就是 `dist/` 的原样发布,没有任何再组装: CI 在签名自检通过后把 `dist/` 整目录上传为 Pages 产物([build-and-deploy.yml:144](../../.github/workflows/build-and-deploy.yml) 至 [build-and-deploy.yml:146](../../.github/workflows/build-and-deploy.yml) 的 `path: dist`),再由部署步骤原样上线([build-and-deploy.yml:159](../../.github/workflows/build-and-deploy.yml))。站点根有 `certs/`,但里面只有本合集自己的公开证书材料(EEC 证书与配对公钥),没有根证书;站点根没有 `index.json`,没有版本快照目录: `dist/` 里有什么,站点上就是什么。

入口地址是 GitHub Pages 项目站点根,形如 `https://omds-chat.github.io/dsc-inner-plugin/`,即 [README.md](../../README.md) 市场校验表里的 `<base_url>`。站点根没有 `index.html`,没有面向浏览器的首页;每个路径都是市场与校验脚本按固定顺序直接取用的数据文件。

```text
<base_url>/                 站点根,即 dist/ 的原样发布
├── eec.pem                 签名材料: 网页 EEC 证书副本,签名阶段复制(sign-site.mjs:215)
├── web_files.json          清单: 签名阶段生成,列出全部被整站签名的文件(sign-site.mjs:211)
├── web_files.json.sig      签名文件: 清单自身的 CMS 分离签名(sign-site.mjs:212)
├── meta.json               索引: 人写,构建原样复制(build-collection.mjs 的 ROOT_DIST_FILES)
├── plugins.json            索引: 收录脚本维护条目,构建原样复制(build-collection.mjs 的 ROOT_DIST_FILES)
├── tags.json               索引: 人写标签词表,构建原样复制(build-collection.mjs 的 ROOT_DIST_FILES)
├── build-info.json         构建产物: 构建阶段汇总写出,宿主不读(build-collection.mjs 的 writeDist)
├── certs/                  构建产物: 构建阶段整树复制,只装本合集自己的公开证书材料(build-collection.mjs 的 DIST_TREES)
│   └── <来源 id>/
│       ├── <来源 id>-eec.crt        签名材料: 本合集的网页 EEC 证书,市场按 certs/<来源 id>/<来源 id>-eec.crt 取证书
│       └── <来源 id>-eec-secret.pub  签名材料: 与该 EEC 私钥配对的公开公钥(ECDSA P-256)
├── manifest.json           L1 清单: 仅开发期脚本写出,CI 不产(scripts/dev/gen-manifests.mjs)
├── plugins/                构建产物: 构建阶段整树复制(build-collection.mjs 的 writeDist)
│   ├── README.md                  人写说明,不参与整站签名(.md 不在覆盖面)
│   ├── author_manifest.json       索引: 收录脚本登记(import-plugins.mjs 的 planAuthorManifest)
│   └── <author>/
│       ├── plugin_manifest.json   索引: 收录脚本维护(import-plugins.mjs 的 planPluginManifest)
│       ├── author_pub.pem         签名材料: 第 1 位签名者的 Ed25519 公钥,收录复制(import-plugins.mjs 的 collectAuthorArtifacts)
│       ├── author_pub.<n>.pem     签名材料: 第 n 位签名者的公钥,可选
│       ├── manifest.json          L2 清单: 仅开发期脚本写出,CI 不产
│       └── <plugin>/
│           ├── versions.json      索引: 收录脚本维护(import-plugins.mjs 的 planVersions)
│           ├── manifest.json      L3 清单: 仅开发期脚本写出,CI 不产
│           └── <x.y.z>/
│               ├── meta.json      插件构建产物: 插件仓库构建,收录原样复制(import-plugins.mjs 的 importOne)
│               ├── plugin.js      插件构建产物: 运行时脚本,受整站签名与作者签名双重覆盖(import-plugins.mjs 的 importOne)
│               └── plugin.js.author.sig(.<n>)  签名材料: 作者 Ed25519 分离签名,不参与整站签名(import-plugins.mjs 的 importOne)
└── <文件>.sig               签名文件: 每个被整站签名的 .html/.js/.css/.json 各一份(sign-site.mjs:206)
```

树按完整收录后的形态画: 作者公钥与作者签名只在收录到该产物时存在,收录脚本缺作者签名时只警告不补文件;树的节点标注与第三、四、五、六节的逐文件表格一一对应。

树里的三层 `manifest.json` 是例外: 它们只有手工跑过 `pnpm dev:manifests`(`scripts/dev/gen-manifests.mjs`)才存在,L1 在站点根、L2 在 `plugins/<author>/`、L3 在 `plugins/<author>/<plugin>/`,各层只列本层普通文件的 `path` 与 SHA-512,层间不写指针,脚本只算哈希、不签名。CI 不调用这个脚本,所以正式发布的产物默认没有这三份清单;本地联调需要它们的原因与用法见 [README](../../README.md) 的「本地联调」一节。

### 版本化路径的存在形态

本仓没有组织主线仓库 dsce 的归档分支机制。dsce 的发布流水线把 `dist-history`、`certs`、`trusted-manifest` 三条归档分支的 `version/` 释放合并进页面包,站点上的 `version/<tag>/` 是该版本完整快照(构建产物、`certs/`、`index.json`);本仓没有归档分支,站点上没有 `version/<tag>/`,没有站点级历史快照,插件收录直接落到当前路径,不经过版本快照。

站点上唯一的版本维度是插件版本目录 `plugins/<author>/<plugin>/<x.y.z>/`: 一个版本目录就是该插件一个版本的完整快照(运行时脚本、版本元数据、作者签名),历史版本随收录在 `main` 上累积,收录脚本不清理既有版本目录;插件有哪些历史版本由同目录的 `versions.json` 声明。证书分两类: 本合集自己的网页 EEC 证书与配对公钥随产物发布(`certs/<来源 id>/`),根证书与信任清单不随本仓库发布,分别放在 dsce 仓库的 `certs` 分支与 `trusted-manifest` 分支,见 [README](../../README.md) 的「市场如何校验本来源」一节。

## 三、面向宿主侧

这一组是市场与引擎按既有读取顺序直接取用的文件。读取顺序见 [README](../../README.md) 的「市场如何校验本来源」一节: 证书与签名在前,索引数据在中,运行时脚本在最后。

| 路径 | 生成者 | 消费者 | 整站签名 | 体积随什么增长 |
|:---:|:---:|:---:|:---:|:---:|
| `dist/certs/<来源 id>/<来源 id>-eec.crt`、`<来源 id>-eec-secret.pub` | 构建阶段整树复制源码树 `certs/`([build-collection.mjs](../../scripts/build-collection.mjs) 的 `DIST_TREES`) | 市场(按 `certs/<来源 id>/<来源 id>-eec.crt` 取本合集的网页 EEC 证书,再沿链验到根证书) | 不参与(`.crt`、`.pub` 都不在覆盖面) | 恒定: 一张证书与一把公钥,与插件数无关 |
| `dist/meta.json` | 人写根目录 `meta.json`;构建原样复制([build-collection.mjs](../../scripts/build-collection.mjs) 的 `ROOT_DIST_FILES`) | 市场(下载计数开关);自洽性校验读同一份字段([collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的「二、合集元数据」) | 参与(`.json`) | 恒定: 合集级开关字段,与插件数无关(启用计数时多一个接口地址) |
| `dist/plugins.json` | 收录脚本写入条目([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `planPluginsIndex`);`tag` 由维护者手工补 | 市场(决定显示哪些插件);自洽性校验([collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的「四、插件目录索引」);构建统计条目数([build-collection.mjs](../../scripts/build-collection.mjs) 的 `collectIndex`) | 参与(`.json`) | 与插件条目数线性: 每条含插件名、作者、标签数组 |
| `dist/plugins/<作者>/<插件>/versions.json` | 收录脚本([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `planVersions`) | 市场(版本列表);自洽性校验([collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的 `inspectPlugin`);构建汇总版本数([build-collection.mjs](../../scripts/build-collection.mjs) 的 `collectIndex`) | 参与(`.json`) | 与该插件历史版本数线性: 每个版本号一条 |
| `dist/plugins/<作者>/<插件>/<x.y.z>/meta.json` | 插件仓库构建产出,收录原样复制([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `importOne`) | 市场(插件展示与运行时元数据);自洽性校验核对 `name` 与 `version`([collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的 `inspectVersionMeta`) | 参与(`.json`) | 恒定: 随插件自身字段规模,与版本数无关 |
| `dist/plugins/<作者>/<插件>/<x.y.z>/plugin.js` | 插件仓库构建产出,收录原样复制([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `importOne`) | 市场(预运行插件时的运行时脚本) | 参与(`.js`),同时受作者签名覆盖 | 插件自身代码体积,与索引规模无关 |
| `dist/plugins/<作者>/<插件>/<x.y.z>/plugin.js.author.sig`、`.author.sig.<n>` | 插件仓库构建,收录原样复制([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `importOne`) | 市场(逐位签名者校验作者归属);自洽性校验([collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的 `inspectVersionAuthorSignatures`) | 不参与(`.sig`),且不属于整站签名: 孤儿签名清理会跳过它([sign-site.mjs:193](../../scripts/sign-site.mjs)) | 与签名者人数线性: 单份长度固定,与被签的 `plugin.js` 体积无关 |
| `dist/plugins/<作者>/author_pub.pem`、`author_pub.<n>.pem` | 插件仓库构建,收录原样复制([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `collectAuthorArtifacts`) | 市场(验作者签名);自洽性校验([collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的 `inspectAuthor`) | 不参与(`.pem`) | 与签名者人数线性: 单份是一把 Ed25519 公钥,长度固定 |

三点补充:

- 根 `meta.json` 与版本 `meta.json` 同名不同职。前者是索引级开关(下载计数),由本仓库维护;后者是单版本插件元数据,只能来自插件仓库的构建产物。二者在 `dist/` 里层级不同,但同名,读文件时看路径不看文件名。
- 在插件目录这一层,作者公钥与作者签名是「宿主读取却不参与整站签名」的一组(同类还有 `eec.pem` 与 `certs/` 下的证书副本,见第五节)。它们的锚点在自身([collection-and-author-signing.md 第 9.4 节](collection-and-author-signing.md)记录了这一状态未定稿)。
- `plugin.js` 被两层覆盖: 字节由整站签名固定,归属由作者签名回答。两层都不通过时,前者阻断发布,后者只警告。

## 四、面向第三方工具与作者自查

这一组是给人和工具看的索引与统计,不是宿主安装通道。它们参与整站签名,是因为扩展名落在覆盖面内,而不是因为宿主会读。

| 路径 | 生成者 | 消费者 | 整站签名 | 体积随什么增长 |
|:---:|:---:|:---:|:---:|:---:|
| `dist/build-info.json` | 构建阶段由索引汇总写出([build-collection.mjs](../../scripts/build-collection.mjs) 的 `writeDist`) | 仓库内没有任何消费者;本仓库文档记载的市场读取顺序也不含它 | 参与(`.json`) | 与作者数、插件数、各插件版本数之和线性: 每个插件一条,带 `latest` 与完整版本数组 |
| `dist/tags.json` | 人写根目录 `tags.json`;构建原样复制([build-collection.mjs](../../scripts/build-collection.mjs) 的 `ROOT_DIST_FILES`) | 维护者挑标签(收录流程第三步);自洽性校验用它拒绝未声明标签([collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的「三、预设标签」) | 参与(`.json`) | 与预设标签条数线性: 每条一个字符串 |
| `dist/plugins/author_manifest.json` | 收录脚本在来源项给出 `profile` 时写入([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `planAuthorManifest`),也可手改 | 自洽性校验(登记与重复检查,[collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的「五、作者清单」) | 参与(`.json`) | 与作者数线性: 每位作者一条用户名与主页 |
| `dist/plugins/<作者>/plugin_manifest.json` | 收录脚本([import-plugins.mjs](../../scripts/import-plugins.mjs) 的 `planPluginManifest`) | 自洽性校验(交叉核对 `plugins.json` 条目是否在该作者名下,[collection-verify.mjs](../../scripts/lib/collection-verify.mjs) 的 `inspectPlugin`) | 参与(`.json`) | 与该作者的插件数线性 |
| `dist/plugins/README.md`、`dist/plugins/<作者>/<插件>/README.md` | 人手写,构建随 `plugins/` 整树复制([build-collection.mjs](../../scripts/build-collection.mjs) 的 `writeDist`) | 只用浏览器看的人;没有任何脚本读取 | 不参与(`.md`) | 人工文本: 与索引规模无关,但每多一个插件目录就多一份 |

`build-info.json` 的字段值得单独说明,它只做统计,不做分发:

| 字段 | 含义 | 与索引数据的关系 |
|:---:|:---:|:---:|
| `collection` | 合集名,默认取合集目录名,可用 `--collection-name` 覆盖 | 不来自任何索引文件 |
| `plugin_count` | `plugins.json` 中合格条目数 | `plugins.json` 的派生量 |
| `author_count` | 上述条目的去重作者数 | `plugins.json` 的派生量 |
| `plugins` | 每项 `{ name, author, latest, versions }` | `plugins.json` 加各 `versions.json` 的派生量 |

它是唯一一份「把索引数据再抄一遍」的产物: 同样的信息已经分别存在于 `plugins.json` 与 `versions.json`,而这两份才是宿主读取的那一份。它没有 schema 版本号,也没有任何校验脚本读取它,因此不能作为对外契约使用。

## 五、面向站点自身

这一组回答「这份页面是不是本组织发布的」。它们不由构建阶段产出,而是签名阶段在已定型的 `dist/` 上就地生成。

| 路径 | 生成者 | 消费者 | 整站签名 | 体积随什么增长 |
|:---:|:---:|:---:|:---:|:---:|
| `dist/<文件>.sig`(每个 `.html`、`.js`、`.css`、`.json`) | 签名阶段逐文件生成([sign-site.mjs:205](../../scripts/sign-site.mjs)) | 签名自检([verify-site.mjs:159](../../scripts/verify-site.mjs));市场按清单逐个校验 | 它就是整站签名本身,但不签自己 | 单份固定,与源文件大小无关;总份数等于被签名文件数 |
| `dist/web_files.json` | 签名阶段写出([sign-site.mjs:210](../../scripts/sign-site.mjs)),内容为 `{ schemaVersion, files }` | 签名自检([verify-site.mjs:142](../../scripts/verify-site.mjs));市场先验清单再验逐文件签名 | 不在自己的 `files` 内;单独签一份 `.sig` | 与被签名文件数线性: 每份一行路径 |
| `dist/web_files.json.sig` | 签名阶段对清单单独签名([sign-site.mjs:212](../../scripts/sign-site.mjs)) | 签名自检([verify-site.mjs:145](../../scripts/verify-site.mjs));市场 | 它就是清单的签名,不签自己 | 固定 |
| `dist/eec.pem` | 签名阶段从 `--eec` 或 `DSC_INNER_PLUGIN_EEC` 复制([sign-site.mjs:214](../../scripts/sign-site.mjs));证书本身由离线环节签发,本仓库不产证书,只存放公开副本 `certs/<来源 id>/<来源 id>-eec.crt` | 市场(取证书、验到根证书);签名自检的证书链入口([verify-site.mjs:119](../../scripts/verify-site.mjs)) | 不参与(`.pem`,信任材料不进清单) | 固定: 单张证书 |

清单与逐文件签名是同一件事的两半,顺序不能换:

- 先签每个目标文件,再写清单,最后签清单([sign-site.mjs:205](../../scripts/sign-site.mjs) 至 [sign-site.mjs:212](../../scripts/sign-site.mjs))。清单记录的是这一轮实际签过哪些文件,不是目录里有什么文件。
- 自检两个方向都查: 清单列出的文件必须存在且签名通过,目录内的签名目标必须都出现在清单里([verify-site.mjs:149](../../scripts/verify-site.mjs) 至 [verify-site.mjs:166](../../scripts/verify-site.mjs))。
- 孤儿签名在签名前清理,只清 `<文件>.sig`,跳过作者签名([sign-site.mjs:192](../../scripts/sign-site.mjs) 至 [sign-site.mjs:199](../../scripts/sign-site.mjs))。这条跳过规则是作者签名层与整站签名层唯一会互相看见的地方。

`eec.pem` 不在覆盖面内是刻意的: 它由市场直接读取并验到根证书。这里要把两种证书分清,它们是两条不同的分发路径:

- 本合集自己的网页 EEC 证书进产物: 根目录 `eec.pem` 由签名阶段从 `--eec` 复制,`certs/<来源 id>/<来源 id>-eec.crt` 由构建阶段整树复制,两份是同一张证书,只是位置不同。删掉 `certs/` 这一棵目录,市场按 `certs/<来源 id>/<来源 id>-eec.crt` 取证书会直接 404。
- 根证书不进产物,也不进本仓库: 根证书与公钥放在 dsce 仓库的 `certs` 分支,信任清单放在 dsce 仓库的 `trusted-manifest` 分支,清单里的 `rootCa` 指向根证书。

两处证书副本都不在整站签名的覆盖面内(`.pem`、`.crt`、`.pub` 都不是签名目标),它们是被签数据的信任输入。本仓库发布的是签名数据与本合集自己的证书副本,信任锚仍然不随本仓库发布。

## 六、宿主通道与统计清单的分界

一句话分界: 宿主读的东西决定「装什么」,统计清单只描述「装了多少」。

| 角色 | 文件 | 判据 |
|:---:|:---:|:---:|
| 宿主通道 | 根 `meta.json`、`plugins.json`、各 `versions.json`、各版本 `meta.json`、`plugin.js`、作者签名与作者公钥、`eec.pem` 与 `certs/<来源 id>/<来源 id>-eec.crt`、`web_files.json` 与逐文件 `.sig` | 出现在市场读取顺序中,被读取即被使用 |
| 统计清单 | `build-info.json`、`tags.json`、`author_manifest.json`、`plugin_manifest.json`、各 `README.md` | 不改变宿主的安装与显示结果 |

三层 `manifest.json` 不在上表的分界里: 它是开发期脚本 `scripts/dev/gen-manifests.mjs`(`pnpm dev:manifests`)的产物,CI 不产,正式发布的站点默认没有;本地联调时市场会读它,发布链路不读。

四条支撑这个分界的理由:

- `build-info.json` 的每个字段都能从 `plugins.json` 与 `versions.json` 现场算出,不携带新事实。它重复的那两份文件已经被整站签名覆盖,再加一份副本只会多一处可能不同步的位置。
- `tags.json` 是标签词表,不是标签数据。标签本身写在 `plugins.json` 条目的 `tag` 数组里,宿主读的是那一份;词表只用于发布前拒绝未声明标签。
- `author_manifest.json` 与 `plugin_manifest.json` 是索引自洽的中间材料,自洽性校验读它们,宿主不需要: 市场从 `plugins/<作者>/` 的目录结构和 `versions.json` 就能定位文件。
- 统计清单与统计口径一旦被当作宿主契约,就不能再自由增删字段。保持「不是通道」这一点,等于保住了改动它们时不必兼容旧版本的自由。

## 七、当前体量与覆盖实测

以下数字取自当前工作区的只读盘点,用于给出量级,不是规格:

| 项 | 实测 | 说明 |
|:---:|:---:|:---:|
| `dist/` 文件总数(签名前) | 8 | 6 个 JSON、2 个 Markdown |
| 被整站签名的目标数 | 6 | `verify-site.mjs` 按扩展名统计的结果 |
| `dist/build-info.json` | 98 字节 | 空索引时的基数 |
| `dist/plugins.json` | 3 字节 | 空数组 |
| `dist/tags.json` | 46 字节 | 4 条预设标签 |
| `dist/meta.json` | 61 字节 | 两个开关字段 |

本索引当前没有收录任何插件,所以体积只能给出基数。插件的增长路径是确定的: 每收录一个版本,`versions.json` 加一条、`build-info.json` 的 `versions` 数组加一项、`web_files.json` 加两行(`meta.json` 与 `plugin.js`)、逐文件签名加两份;每收录一个插件,`plugins.json` 加一条、`build-info.json` 加一个对象、`plugin_manifest.json` 加一项。

## 八、未对齐之处

以下四项是盘点中发现的口径不一致,本文只记录,不改代码与产物。

| 项 | 现状 | 影响 |
|:---:|:---:|:---:|
| `plugins/` 下的 Markdown 进 `dist/` 却不签名 | 构建整树复制,签名只覆盖四类扩展名 | 发布出去的是未签名说明文本;`verify-site` 不把它算作签名目标,也不会因此失败 |
| `build-info.json` 被称为「分发索引」 | [README](../../README.md) 的「目录结构」一节措辞 | 容易被读成宿主读取的索引;它实际没有任何读取者 |
| `build-info.json` 无 schema 版本 | 只有四个顶层字段,无版本号 | 若将来给宿主读,接口已无版本位可扩展 |
| `eec.pem` 与 `certs/` 下的证书不进清单 | 扩展名在覆盖面外 | 清单只记路径不记证书指纹;证书轮换后清单内容不变,无法从清单看出是哪张证书签的 |

## 九、相关文件

| 文件 | 与本篇的关系 |
|:---:|:---:|
| [收录与作者签名](collection-and-author-signing.md) | 信任模型、两层签名的分工与未定稿项 |
| [构建脚本](../../scripts/build-collection.mjs) | 生成 `dist/` 索引与 `build-info.json` |
| [整站签名](../../scripts/sign-site.mjs) | 生成逐文件签名、清单、清单签名与 `eec.pem` |
| [签名自检](../../scripts/verify-site.mjs) | 逐文件与清单的读取方 |
| [PKI 封装](../../scripts/pki.mjs) | 覆盖面、清单名、签名参数的定义位置 |
| [自洽性校验](../../scripts/lib/collection-verify.mjs) | 索引数据与作者签名的读取方 |
| [发布流程](../../.github/workflows/build-and-deploy.yml) | 构建、签名、自检、发布的实际顺序 |
