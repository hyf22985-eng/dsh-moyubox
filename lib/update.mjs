/**
 * update.mjs —— 更新通道（纯函数，不联网、不抛错、不碰文件）
 *
 * 设计 borrowed，代码自己写。参考的是 dsh-deepmoyu 的 lib/update.mjs：
 * 它踩过一次坑 —— 2026-10-21 的「一键升级」把本机源码分叉整包换成了 registry 版本，
 * 改动全没。所以这里的重点不是「能升级」，而是「先证明这次升级不会毁掉用户的东西」。
 *
 * 三道闸：
 *   ① 只有「registry 安装」才能自更新；链接 / 源码检出 / 找不到 → 锁死
 *   ② 有任务在跑不许升级（跑着的进程会读到半新半旧的代码）
 *   ③ 升级命令只允许 `plugin add <包名>`，profile 名要过正则
 */

export const PACKAGE_NAME = 'dsh-moyubox'
export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
export const MIRROR_REGISTRY = 'https://registry.npmmirror.com'
export const ACCEPT_PACKUMENT = 'application/vnd.npm.install-v1+json'

const num = (v, fallback = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

/** `1.2.3` / `1.2.3-beta.1` / `v1.2.3` → 可比较结构；非法返回 null */
export function parseVersion(raw) {
  const text = String(raw ?? '').trim().replace(/^v/i, '')
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] || '' }
}

/** a>b → 1，相等 0，a<b → -1。解析不出来的按 0.0.0，绝不因为解析失败就说「有新版」 */
export function compareVersions(a, b) {
  const L = parseVersion(a) || { major: 0, minor: 0, patch: 0, pre: '0' }
  const R = parseVersion(b) || { major: 0, minor: 0, patch: 0, pre: '0' }
  for (const k of ['major', 'minor', 'patch']) {
    if (L[k] !== R[k]) return L[k] > R[k] ? 1 : -1
  }
  if (L.pre === R.pre) return 0
  if (!L.pre) return 1
  if (!R.pre) return -1
  const ls = L.pre.split('.')
  const rs = R.pre.split('.')
  for (let i = 0; i < Math.max(ls.length, rs.length); i++) {
    const l = ls[i]
    const r = rs[i]
    if (l === undefined) return -1
    if (r === undefined) return 1
    if (l === r) continue
    const ln = /^\d+$/.test(l)
    const rn = /^\d+$/.test(r)
    if (ln && rn) return Number(l) > Number(r) ? 1 : -1
    if (ln) return -1
    if (rn) return 1
    return l > r ? 1 : -1
  }
  return 0
}

/** 从 npm packument 里挑要提示的版本：先看 dist-tags.latest，没有就取最高正式版 */
export function pickPublished(packument) {
  if (!packument || typeof packument !== 'object') return null
  const tags = packument['dist-tags'] && typeof packument['dist-tags'] === 'object' ? packument['dist-tags'] : {}
  const latest = String(tags.latest || '').trim()
  if (parseVersion(latest)) {
    const t = packument.time && typeof packument.time === 'object' ? String(packument.time[latest] || '') : ''
    return { version: latest, publishedAt: t, source: 'dist-tags.latest' }
  }
  const versions = packument.versions && typeof packument.versions === 'object' ? Object.keys(packument.versions) : []
  const stable = versions.filter((v) => parseVersion(v) && !parseVersion(v).pre)
  if (!stable.length) return null
  stable.sort(compareVersions)
  const v = stable[stable.length - 1]
  const t = packument.time && typeof packument.time === 'object' ? String(packument.time[v] || '') : ''
  return { version: v, publishedAt: t, source: 'highest-stable' }
}

/**
 * 这份安装能不能自更新。
 *   registry —— profile/node_modules/<包> 下的真实目录 → 可以
 *   link     —— 符号链接 / 目录联接（本机分叉的接法）→ 锁死
 *   source   —— 目录里有 .git，源码检出 → 锁死
 *   unknown  —— 在 profiles 里找不到 → 锁死
 *
 * 判据都是注入进来的，测试不需要真的 DSH。
 */
export function detectInstallMode({ pluginDir, dshHome, packageName = PACKAGE_NAME, fs } = {}) {
  const dir = String(pluginDir || '')
  if (!dir || !fs) return { updatable: false, mode: 'unknown', reason: '拿不到插件目录，无法判断安装方式', profile: '' }
  let real = dir
  try {
    real = fs.realpathSync(dir)
  } catch {
    /* 读不了就按原样比 */
  }
  let linked = false
  try {
    linked = fs.lstatSync(dir).isSymbolicLink()
  } catch {
    linked = false
  }
  if (fs.existsSync(fs.join(dir, '.git'))) {
    return {
      updatable: false,
      mode: 'source',
      profile: '',
      real,
      reason: '这是源码检出（目录里有 .git），自更新会用 registry 版本覆盖你的改动；请 git pull 后重启 DSH',
    }
  }
  if (linked) {
    return {
      updatable: false,
      mode: 'link',
      profile: '',
      real,
      reason: '这是链接安装（包目录指向别处，本机开发就是这样接的），自更新会把指向的目录换掉；请手动覆盖或重新链接',
    }
  }
  const home = String(dshHome || '')
  const profilesDir = home ? fs.join(home, 'profiles') : ''
  let names = []
  try {
    names = profilesDir ? fs.readdirSync(profilesDir) : []
  } catch {
    names = []
  }
  for (const name of names) {
    const candidate = fs.join(profilesDir, name, 'node_modules', packageName)
    let candidateReal = ''
    try {
      candidateReal = fs.realpathSync(candidate)
    } catch {
      continue
    }
    if (candidateReal !== real) continue
    let isLink = false
    try {
      isLink = fs.lstatSync(candidate).isSymbolicLink()
    } catch {
      isLink = false
    }
    if (isLink) {
      return {
        updatable: false,
        mode: 'link',
        profile: name,
        real,
        reason: `profile「${name}」里这个包是链接安装（可能指向本机源码），自更新会替换掉它；请手动处理`,
      }
    }
    return { updatable: true, mode: 'registry', profile: name, real, reason: '' }
  }
  return {
    updatable: false,
    mode: 'unknown',
    profile: '',
    reason: '没在 DSH 的 profiles 里找到这份安装（可能是手动放的或另装了一份），为避免误覆盖，自更新已锁定',
  }
}

/** 问 registry 要 packument（只读，有超时和体积上限） */
export async function fetchPackument({
  registry = DEFAULT_REGISTRY,
  packageName = PACKAGE_NAME,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000,
  maxBytes = 2 * 1024 * 1024,
} = {}) {
  if (typeof fetchImpl !== 'function') return { ok: false, code: 'NO_FETCH', error: '当前环境没有 fetch，无法检查更新' }
  const base = String(registry || DEFAULT_REGISTRY).replace(/\/+$/, '')
  const url = `${base}/${encodeURIComponent(packageName).replace('%40', '@')}`
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  if (timer && timer.unref) timer.unref()
  try {
    const res = await fetchImpl(url, {
      headers: { accept: ACCEPT_PACKUMENT, 'user-agent': `${packageName}-update-check` },
      redirect: 'follow',
      signal: ctrl ? ctrl.signal : undefined,
    })
    if (res.status === 404)
      return { ok: false, code: 'NOT_PUBLISHED', error: 'registry 上还没有这个包，暂时无法检查更新', registry: base }
    if (!res.ok) return { ok: false, code: 'HTTP_' + res.status, error: `registry 返回 HTTP ${res.status}`, registry: base }
    const text = await res.text()
    if (text.length > maxBytes) return { ok: false, code: 'TOO_LARGE', error: 'registry 响应过大，已放弃', registry: base }
    let body
    try {
      body = JSON.parse(text)
    } catch {
      return { ok: false, code: 'BAD_JSON', error: 'registry 返回的不是合法 JSON', registry: base }
    }
    return { ok: true, body, registry: base }
  } catch (err) {
    const aborted = err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')
    return {
      ok: false,
      code: aborted ? 'TIMEOUT' : 'NETWORK',
      error: aborted ? `连 registry 超时（${Math.round(timeoutMs / 1000)} 秒）` : `连不上 registry：${err?.message || err}`,
      registry: base,
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 组检查结果。纯函数。读不到最新版时 ok:false，但**不当成「已经最新」** */
export function buildUpdateReport({
  current,
  published,
  install,
  registry = DEFAULT_REGISTRY,
  checkedAt = Date.now(),
  error = '',
} = {}) {
  const cur = String(current || '')
  const hasCur = Boolean(parseVersion(cur))
  const latest = published && parseVersion(published.version) ? String(published.version) : ''
  const outdated = Boolean(hasCur && latest && compareVersions(latest, cur) > 0)
  const ahead = Boolean(hasCur && latest && compareVersions(cur, latest) > 0)
  const canUpgrade = Boolean(outdated && install && install.updatable === true)
  let hint = ''
  if (error) hint = error
  else if (!latest) hint = '暂时读不到 registry 上的版本，稍后再试'
  else if (ahead) hint = `当前 ${cur} 比 registry 上的 ${latest} 还新（本地开发版或未发布提交）`
  else if (!outdated) hint = '已经是最新版本'
  else if (!install || install.updatable !== true) hint = (install && install.reason) || '当前安装方式不支持自更新，请手动升级'
  else hint = `可以升级到 ${latest}；升级后要完全重启 DSH 才生效`
  return {
    ok: !error,
    package: PACKAGE_NAME,
    current: cur,
    latest,
    outdated,
    ahead,
    canUpgrade,
    install: install || { updatable: false, mode: 'unknown', profile: '', reason: '无法判断安装方式' },
    registry: String(registry || DEFAULT_REGISTRY).replace(/\/+$/, ''),
    publishedAt: published ? String(published.publishedAt || '') : '',
    checkedAt: num(checkedAt, 0),
    hint,
    error: error || '',
  }
}

/** 检查一次（永不抛错） */
export async function checkForUpdate({
  current,
  pluginDir,
  dshHome,
  registry = DEFAULT_REGISTRY,
  fetchImpl = globalThis.fetch,
  packageName = PACKAGE_NAME,
  timeoutMs = 8000,
  checkedAt = Date.now(),
  fs,
} = {}) {
  const install = detectInstallMode({ pluginDir, dshHome, packageName, fs })
  const got = await fetchPackument({ registry, packageName, fetchImpl, timeoutMs })
  if (!got.ok) {
    return { ...buildUpdateReport({ current, published: null, install, registry, checkedAt, error: got.error }), code: got.code }
  }
  const published = pickPublished(got.body)
  if (!published) {
    return {
      ...buildUpdateReport({ current, published: null, install, registry, checkedAt, error: 'registry 上的版本信息不完整' }),
      code: 'NO_VERSIONS',
    }
  }
  return buildUpdateReport({ current, published, install, registry, checkedAt })
}

/** 升级命令：只允许 `plugin add <包名>`，profile 名要过正则，不接受任意参数 */
export function upgradeCommand({ dshCli, profile, packageName = PACKAGE_NAME, electron = false, registry = '', execPath } = {}) {
  const cli = String(dshCli || '')
  if (!cli)
    return { ok: false, code: 'NO_DSH_CLI', error: `找不到 dsh 命令行，无法自动升级；请在终端手动执行 dsh plugin add ${packageName}` }
  const name = String(profile || '')
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(name))
    return { ok: false, code: 'NO_PROFILE', error: '不知道这份安装属于哪个 profile，无法安全升级' }
  const env = { DSH_UPDATE_AT: String(Date.now()) }
  if (electron) env.ELECTRON_RUN_AS_NODE = '1'
  const reg = String(registry || '').trim()
  if (reg) {
    if (!/^https?:\/\/[^\s]+$/i.test(reg)) return { ok: false, code: 'BAD_REGISTRY', error: 'registry 地址无效' }
    env.npm_config_registry = reg
  }
  return {
    ok: true,
    command: execPath || process.execPath,
    args: [cli, 'plugin', '--profile', name, 'add', packageName],
    env,
    profile: name,
    packageName,
  }
}

/** 升级前必须满足的条件；返回拒绝原因或空串 */
export function upgradeBlocker({ report, busy = {}, upgrading = false } = {}) {
  if (upgrading) return '已经有一个升级在进行，等它结束'
  if (!report || report.ok === false) return '还没成功检查到可用版本，先检查一次'
  if (!report.outdated) return report.ahead ? '当前版本比 registry 上的新，不需要升级' : '已经是最新版本'
  if (!report.canUpgrade) return (report.install && report.install.reason) || '当前安装方式不支持自更新'
  const active = Object.entries(busy || {})
    .filter(([, v]) => v === true)
    .map(([k]) => k)
  if (active.length) return `有任务在运行（${active.join(' / ')}），结束之后再升级`
  return ''
}

/** 把 npm 的输出翻成人话 */
export function summarizeUpgrade({ code, output = '', timedOut = false, latest = '' } = {}) {
  const text = String(output || '')
  if (timedOut) return { ok: false, code: 'TIMEOUT', message: '升级超时（可能网络慢），看日志；已装的版本不会被删' }
  const clean = text.replace(/\[[-=]{4,}\]/g, '').trim()
  if (code === 0) return { ok: true, code: 'DONE', message: `已装好${latest ? ' ' + latest : '新版本'}；完全重启 DSH 后生效` }
  const known = [
    [/E404|404 Not Found/i, 'registry 上找不到这个版本（可能还没发成功）'],
    [/E401|E403|ENEEDAUTH|Unauthorized/i, '没有权限，检查 npm 登录状态'],
    [/EBUSY|EPERM|EACCES/i, '文件被占用（通常是 DSH 还在用旧文件）；完全退出 DSH 后重试'],
    [/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|network/i, '连不上 registry，可换镜像或稍后再试'],
    [/EINTEGRITY|integrity/i, '包完整性校验失败，可能镜像缓存脏了，清缓存重试'],
  ]
  for (const [re, msg] of known) if (re.test(clean)) return { ok: false, code: 'FAILED', message: msg }
  const tail = clean.split(/\r?\n/).filter(Boolean).slice(-4).join(' / ').slice(0, 300)
  return { ok: false, code: 'FAILED', message: `升级没成功（退出码 ${code}）${tail ? '：' + tail : ''}` }
}

/** 升级之后自检：目录还像不像一份完整安装（防止把半截目录当成功） */
export function looksLikeInstall(dir, fs) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false
    return ['package.json', 'index.js', 'client.js'].every((n) => fs.existsSync(fs.join(dir, n)))
  } catch {
    return false
  }
}
