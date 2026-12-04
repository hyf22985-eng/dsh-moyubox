/**
 * pindou-core.js —— 拼豆核心（纯 JS，不依赖任何环境）
 *
 * 这个文件里**没有一行**跟 DSH / DOM / 浏览器有关。
 * 插件壳、网页壳、以后的 exe 壳，共用这一份。
 *
 * 挂到 globalThis.Pindou 上（普通脚本，不搞 ESM，省得到处配 type=module）
 *
 * ⚠ 色板说明：
 *   下面这套是「Hama 风格的近似色」。
 *   真实 PVC 拼豆的颜色受批次、染料、光照影响很大，网上流传的色值各家都不同。
 *   这里给的是**近似值**，用途是「在屏幕上看着像」，
 *   不冒充官方色号标准。真拿豆子拼的时候，以实物为准。
 *
 * ⚠ 熨 = 锁：
 *   熨过的那一批豆子记在 locked 里。
 *   锁住的豆：不能改色、不能擦、撤销撤不动、清空清不掉。
 *   要改就得先「撤销熨」。
 */
;(function (global) {
  'use strict'

  // ---------------------------------------------------------------- 色板

  /**
   * @typedef {{ id: string, name: string, hex: string, family: string }} Color
   */

  /** @type {Color[]} */
  const PALETTE = [
    // 白 / 黑 / 灰
    { id: '01', name: '纯白', hex: '#F7F7F7', family: '白' },
    { id: '02', name: '奶油白', hex: '#F0E8D0', family: '白' },
    { id: '70', name: '浅灰', hex: '#C8C8C8', family: '灰' },
    { id: '13', name: '灰', hex: '#9B9B9B', family: '灰' },
    { id: '71', name: '深灰', hex: '#6B6B6B', family: '灰' },
    { id: '14', name: '黑', hex: '#2B2B2B', family: '黑' },

    // 红系
    { id: '05', name: '正红', hex: '#D0332E', family: '红' },
    { id: '29', name: '深红', hex: '#8B1A1A', family: '红' },
    { id: '33', name: '洋红', hex: '#E0457B', family: '红' },
    { id: '06', name: '粉红', hex: '#EE8BAE', family: '红' },
    { id: '48', name: '浅粉', hex: '#F7C7D9', family: '红' },
    { id: '44', name: '浅红', hex: '#F5A0A0', family: '红' },
    { id: '35', name: '荧光红', hex: '#FF4D4D', family: '红' },

    // 橙 / 黄 / 褐
    { id: '04', name: '橙', hex: '#F08A24', family: '橙' },
    { id: '03', name: '正黄', hex: '#F7D117', family: '黄' },
    { id: '43', name: '浅黄', hex: '#FBEB8A', family: '黄' },
    { id: '34', name: '荧光黄', hex: '#E8FF3A', family: '黄' },
    { id: '12', name: '褐', hex: '#7A4B2A', family: '褐' },
    { id: '20', name: '红褐', hex: '#A0522D', family: '褐' },
    { id: '21', name: '浅褐', hex: '#C08A5A', family: '褐' },
    { id: '60', name: '焦糖', hex: '#B5794E', family: '褐' },
    { id: '75', name: '米色', hex: '#D9B382', family: '褐' },
    { id: '18', name: '米黄', hex: '#E8D8B8', family: '褐' },
    { id: '26', name: '肤色', hex: '#F5C9A8', family: '褐' },

    // 绿系
    { id: '10', name: '绿', hex: '#3E9B4F', family: '绿' },
    { id: '27', name: '深绿', hex: '#1F6B3A', family: '绿' },
    { id: '11', name: '浅绿', hex: '#8CC63F', family: '绿' },
    { id: '47', name: '淡绿', hex: '#A8E0A8', family: '绿' },
    { id: '38', name: '荧光绿', hex: '#6BFF6B', family: '绿' },

    // 蓝 / 青 / 紫
    { id: '08', name: '深蓝', hex: '#2A5CA8', family: '蓝' },
    { id: '28', name: '藏青', hex: '#1B3A6B', family: '蓝' },
    { id: '09', name: '天蓝', hex: '#6FB8E8', family: '蓝' },
    { id: '46', name: '淡蓝', hex: '#A8CDEB', family: '蓝' },
    { id: '49', name: '湖蓝', hex: '#5AC8F5', family: '蓝' },
    { id: '36', name: '荧光蓝', hex: '#4D9AFF', family: '蓝' },
    { id: '17', name: '青绿', hex: '#00A9A0', family: '青' },
    { id: '07', name: '紫', hex: '#7B4A9C', family: '紫' },
    { id: '45', name: '淡紫', hex: '#C7A8E0', family: '紫' },
  ]

  /** 色系列表（给「按色系筛」用） */
  const FAMILIES = ['白', '黑', '灰', '红', '橙', '黄', '褐', '绿', '蓝', '青', '紫']

  // ---------------------------------------------------------------- 状态

  const KEY = (x, y) => x + ',' + y

  /** 存进 localStorage 的撤销栈最多留多少步（太多会把存档撑大） */
  const MAX_SAVED_OPS = 600

  /**
   * 熨法。跟真实的拼豆一个意思：
   *   single 单面熨 —— 只熔接触面，正面平、中间那个孔还在
   *   double 双面熨 —— 两面都熔，孔闭合
   *   nohole 无孔烫 —— 烫透，连豆缝都看不出来
   *
   * radius / hole 都是相对「一格」的系数。
   */
  const IRON_MODES = {
    single: { radius: 0.62, hole: 0.11, seam: 0.10, label: '单面熨', desc: '一面平，孔还在' },
    double: { radius: 0.18, hole: 0.0, seam: 0.0, label: '双面熨', desc: '两面都平，孔闭合' },
    nohole: { radius: 0.04, hole: 0.0, seam: 0.0, label: '无孔烫', desc: '烫透，看不出豆缝' },
  }

  const IRON_MODE_KEYS = ['single', 'double', 'nohole']

  /**
   * 建一个新豆盘。
   * @param {number} grid 边长（16 / 32 / 48 / 64）
   */
  function createState(grid) {
    return {
      grid: grid | 0 || 32,
      beads: new Map(),   // "x,y" -> hex
      locked: new Set(),  // 熨过的格子（"x,y"）—— 锁住，改不动、撤不动
      modeOf: new Map(),  // "x,y" -> 'single' | 'double' | 'nohole'
      ironStack: [],      // 每次熨记一条：{ keys: ["x,y", ...], at: 时间戳 }
      past: [],           // 撤销栈：{type, x, y, before, s}
      future: [],         // 重做栈
      strokeSeq: 0,       // 已经画过几笔
      curStroke: 0,       // 当前正在画哪一笔（0 = 不在画）
      rev: 0,             // 版本号：豆盘每变一次 +1
    }
  }

  /** 存档用的对象 */
  function serialize(state) {
    return {
      v: 3,
      grid: state.grid,
      beads: Array.from(state.beads.entries()),
      locked: Array.from(state.locked),
      modeOf: Array.from(state.modeOf.entries()),
      ironStack: state.ironStack.map((r) => ({ keys: r.keys.slice(), at: r.at })),
      past: state.past.slice(-MAX_SAVED_OPS),
      future: state.future.slice(-MAX_SAVED_OPS),
      strokeSeq: state.strokeSeq || 0,
    }
  }

  function deserialize(obj) {
    const s = createState(obj && obj.grid ? obj.grid : 32)
    if (obj && Array.isArray(obj.beads)) {
      for (const [k, v] of obj.beads) s.beads.set(k, v)
    }
    if (obj && Array.isArray(obj.locked)) {
      for (const k of obj.locked) s.locked.add(k)
    }
    // 老存档（v1/v2）只有 melted —— 熨过的都锁上
    if (obj && typeof obj.melted === 'number' && obj.melted >= 1) {
      for (const k of s.beads.keys()) s.locked.add(k)
    }
    if (obj && Array.isArray(obj.modeOf)) {
      for (const [k, m] of obj.modeOf) s.modeOf.set(k, m)
    }
    if (obj && Array.isArray(obj.ironStack)) {
      s.ironStack = obj.ironStack.map((r) => ({ keys: (r.keys || []).slice(), at: r.at || 0 }))
    }
    if (obj && Array.isArray(obj.past)) s.past = obj.past
    if (obj && Array.isArray(obj.future)) s.future = obj.future
    if (obj && typeof obj.strokeSeq === 'number') s.strokeSeq = obj.strokeSeq
    return s
  }

  // ---------------------------------------------------------------- 操作

  function _record(state, op) {
    op.s = state.curStroke || 0
    state.rev = (state.rev || 0) + 1
    state.past.push(op)
    if (state.past.length > 200) state.past.shift()
    state.future.length = 0
  }

  function isLocked(state, x, y) {
    return state.locked.has(KEY(x, y))
  }

  /**
   * 放一颗豆（或覆盖成新颜色）
   * @returns {boolean} 有没有真的变
   */
  function setBead(state, x, y, hex) {
    if (x < 0 || y < 0 || x >= state.grid || y >= state.grid) return false
    const k = KEY(x, y)
    if (state.locked.has(k)) return false // 锁住的不给改
    const before = state.beads.get(k)
    if (before === hex) return false
    _record(state, { type: 'set', x, y, before })
    state.beads.set(k, hex)
    return true
  }

  /** 擦一颗 */
  function eraseBead(state, x, y) {
    if (x < 0 || y < 0 || x >= state.grid || y >= state.grid) return false
    const k = KEY(x, y)
    if (state.locked.has(k)) return false // 锁住的不给擦
    if (!state.beads.has(k)) return false
    const before = state.beads.get(k)
    _record(state, { type: 'erase', x, y, before })
    state.beads.delete(k)
    return true
  }

  /**
   * 清空（只清没锁的）。
   * @returns {{ok: boolean, reason?: string, left?: number}}
   */
  function clearAll(state) {
    const free = []
    for (const k of state.beads.keys()) {
      if (!state.locked.has(k)) free.push(k)
    }
    if (!free.length) {
      return {
        ok: false,
        reason: state.beads.size ? '剩下的豆都是熨过的（锁住了），先「撤销熨」' : '本来就是空的',
      }
    }
    const snapshot = free.map((k) => [k, state.beads.get(k)])
    state.past.push({ type: 'clear', snapshot: snapshot })
    if (state.past.length > 200) state.past.shift()
    state.future.length = 0
    for (const k of free) state.beads.delete(k)
    state.rev = (state.rev || 0) + 1
    return { ok: true, left: state.beads.size }
  }

  // ---------------------------------------------------------------- 笔

  function beginStroke(state) {
    state.strokeSeq += 1
    state.curStroke = state.strokeSeq
  }

  function endStroke(state) {
    state.curStroke = 0
  }

  /**
   * 撤掉最上面那一整笔（跳过锁住的）。
   * @returns {{ok: boolean, count: number, skipped: number}}
   */
  function undoStroke(state) {
    if (!state.past.length) return { ok: false, count: 0, skipped: 0 }
    const top = state.past[state.past.length - 1]
    const sid = top.s || 0

    if (!sid) {
      const ok = undo(state)
      return { ok: ok, count: ok ? 1 : 0, skipped: 0 }
    }

    let count = 0
    let skipped = 0
    while (state.past.length) {
      const op = state.past[state.past.length - 1]
      if ((op.s || 0) !== sid) break
      state.past.pop()
      if (op.type === 'set' || op.type === 'erase') {
        if (state.locked.has(KEY(op.x, op.y))) {
          skipped++
          continue // 锁住的跳过，也不进重做栈
        }
      }
      state.future.push(op)
      applyReverse(state, op)
      count++
    }
    if (count) state.rev = (state.rev || 0) + 1
    return { ok: count > 0, count: count, skipped: skipped }
  }

  /** 一步操作的反向执行（锁住的格子不动） */
  function applyReverse(state, op) {
    if (op.type === 'set') {
      const k = KEY(op.x, op.y)
      if (state.locked.has(k)) return
      if (op.before === undefined) state.beads.delete(k)
      else state.beads.set(k, op.before)
    } else if (op.type === 'erase') {
      const k = KEY(op.x, op.y)
      if (state.locked.has(k)) return
      state.beads.set(k, op.before)
    } else if (op.type === 'clear') {
      for (const [k, v] of op.snapshot) {
        if (state.locked.has(k)) continue
        state.beads.set(k, v)
      }
    }
  }

  /** 撤销一步（跳过锁住的） */
  function undo(state) {
    while (state.past.length) {
      const op = state.past[state.past.length - 1]
      if (op.type === 'set' || op.type === 'erase') {
        if (state.locked.has(KEY(op.x, op.y))) {
          state.past.pop() // 锁住了，这一条作废
          continue
        }
      }
      state.past.pop()
      state.future.push(op)
      applyReverse(state, op)
      state.rev = (state.rev || 0) + 1
      return true
    }
    return false
  }

  /** 重做 */
  function redo(state) {
    const op = state.future.pop()
    if (!op) return false
    state.past.push(op)
    if (op.type === 'set') {
      const k = KEY(op.x, op.y)
      if (!state.locked.has(k)) state.beads.set(k, op.hex)
    } else if (op.type === 'erase') {
      const k = KEY(op.x, op.y)
      if (!state.locked.has(k)) state.beads.delete(k)
    } else if (op.type === 'clear') {
      for (const k of state.beads.keys()) {
        if (!state.locked.has(k)) state.beads.delete(k)
      }
    }
    state.rev = (state.rev || 0) + 1
    return true
  }

  // ---------------------------------------------------------------- 熨 = 锁

  /**
   * 熨一次：把当前所有豆锁住，记一条。
   * 同时清掉撤销历史 —— 锁住之后那些记录已经没意义了。
   * @returns {{ok: boolean, count: number, total: number}}
   */
  function iron(state, mode) {
    const m = IRON_MODES[mode] ? mode : 'double'
    const fresh = []
    for (const k of state.beads.keys()) {
      if (!state.locked.has(k)) fresh.push(k)
    }
    if (!fresh.length) {
      return { ok: false, count: 0, total: state.locked.size }
    }
    for (const k of fresh) {
      state.locked.add(k)
      state.modeOf.set(k, m)
    }
    state.ironStack.push({ keys: fresh, mode: m, at: Date.now() })
    state.past.length = 0
    state.future.length = 0
    state.rev = (state.rev || 0) + 1
    return { ok: true, count: fresh.length, total: state.locked.size }
  }

  /**
   * 撤销上一次熨：只解锁那一批。
   * @returns {{ok: boolean, count: number, left: number}}
   */
  function undoIron(state) {
    const last = state.ironStack.pop()
    if (!last) return { ok: false, count: 0, left: state.locked.size }
    for (const k of last.keys) {
      state.locked.delete(k)
      state.modeOf.delete(k)
    }
    state.rev = (state.rev || 0) + 1
    return { ok: true, count: last.keys.length, left: state.locked.size }
  }

  /**
   * 撤销全部熨。
   * @returns {{ok: boolean, count: number, rounds: number}}
   */
  function undoAllIron(state) {
    if (!state.ironStack.length) return { ok: false, count: 0, rounds: 0 }
    const rounds = state.ironStack.length
    let count = 0
    for (const r of state.ironStack) count += r.keys.length
    state.ironStack.length = 0
    state.locked.clear()
    state.modeOf.clear()
    state.rev = (state.rev || 0) + 1
    return { ok: true, count: count, rounds: rounds }
  }

  /** 彻底重来：豆、锁、历史全清 */
  function resetAll(state) {
    state.beads.clear()
    state.locked.clear()
    state.modeOf.clear()
    state.ironStack.length = 0
    state.past.length = 0
    state.future.length = 0
    state.rev = (state.rev || 0) + 1
  }

  /** 兼容老名字 */
  function resetAfterMelt(state) {
    resetAll(state)
  }

  // ---------------------------------------------------------------- 搜索

  /**
   * 按关键词筛色板。
   * @returns {Color[]}
   */
  function searchColors(q) {
    const s = String(q || '').trim()
    if (!s) return PALETTE.slice()
    const low = s.toLowerCase()
    return PALETTE.filter((c) => {
      if (c.name.indexOf(s) >= 0) return true
      if (c.family.indexOf(s) >= 0) return true
      if (c.id === s) return true
      if (c.id.indexOf(low) >= 0) return true
      return false
    })
  }

  // ---------------------------------------------------------------- 导出

  function paint(ctx, state, opts) {
    const o = opts || {}
    const cell = o.cell || 16
    const grid = state.grid
    const size = cell * grid
    const bg = o.bg || '#F4F0E6'
    const bead = o.bead

    ctx.clearRect(0, 0, size, size)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)

    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const hex = state.beads.get(KEY(x, y))
        if (hex && bead) bead(ctx, x, y, hex, state.modeOf.get(KEY(x, y)) || null)
      }
    }
  }

  // ---------------------------------------------------------------- 导出

  global.Pindou = {
    PALETTE,
    FAMILIES,
    IRON_MODES,
    IRON_MODE_KEYS,
    KEY,
    createState,
    serialize,
    deserialize,
    setBead,
    eraseBead,
    clearAll,
    undo,
    redo,
    beginStroke,
    endStroke,
    undoStroke,
    isLocked,
    iron,
    undoIron,
    undoAllIron,
    resetAll,
    resetAfterMelt,
    searchColors,
    paint,
    VERSION: '0.8.0',
  }
})(typeof globalThis !== 'undefined' ? globalThis : this)
