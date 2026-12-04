/**
 * dsh-moyubox —— 宿主半。
 *
 * 这个插件**不做任何宿主侧的事**：
 *   - 没有持久化（存档在浏览器 localStorage 里）
 *   - 没有 HTTP 路由（不需要）
 *   - 没有系统提示词段（跟对话无关）
 *
 * 它存在的唯一理由是：DSH 的插件需要宿主半这一半，
 * 客户端半才有一个「被挂上去的宿主」。
 *
 * 以后如果要做「图库共享」，这里会加路由；现在不加。
 *
 * @module dsh-moyubox
 */

export const name = 'moyubox'

export const inject = []

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function apply(ctx, config = {}) {
  // 故意的空。
  // 客户端半通过 package.json 的 exports["./client"] 被 DSH 模块系统加载，
  // 不依赖宿主侧做任何事。
}

export default { name, inject, apply }
