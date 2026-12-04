/**
 * pindou-ui.js —— 网页壳（v0.6）
 *
 * 布局：左边豆盘（可缩放 / 可拖动），右边小地图 + 图纸 + 色板。
 *
 * 交互：
 *   滚轮          以鼠标为中心缩放
 *   右键拖动       平移
 *   左键 / 拖动     放豆
 *   Shift+左键     擦豆
 *   点小地图       跳过去
 */
;(function (global) {
  'use strict'

  const P = global.Pindou
  const PATTERNS = global.PINDOU_PATTERNS || []
  const STORE_KEY = 'pindou.save.v1'

  // ---------------------------------------------------------------- 作用域
  //
  // 网页版跑在 document 上；DSH 插件版跑在 Shadow DOM 里（CSS 不外漏）。
  // 所以「去哪找元素」必须能换 —— 全走 scopeRef.root。

  const scopeRef = { root: null }

  const doc = () => (scopeRef.root && scopeRef.root.ownerDocument) || document
  const $ = (sel) => scopeRef.root.querySelector(sel)
  const byId = (id) => scopeRef.root.querySelector('#' + id)

  const CELL0 = 26
  const GAP = 2
  const MIN_SCALE = 0.15
  const MAX_SCALE = 5

  // ---------------------------------------------------------------- 画

  // ---------------------------------------------------------------- 色板工具

  /** 所有色板颜色的 RGB（算最近色用） */
  const PALETTE_RGB = P.PALETTE.map((c) => {
    const h = c.hex.replace('#', '')
    return {
      id: c.id,
      hex: c.hex,
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    }
  })

  /** 「红均值」加权距离 —— 比纯欧氏更接近人眼 */
  function dist2(a, r, g, b) {
    const rm = (a.r + r) / 2
    const dr = a.r - r
    const dg = a.g - g
    const db = a.b - b
    return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db
  }

  function nearestColor(r, g, b) {
    let best = PALETTE_RGB[0]
    let bd = Infinity
    for (const c of PALETTE_RGB) {
      const d = dist2(c, r, g, b)
      if (d < bd) {
        bd = d
        best = c
      }
    }
    return best
  }

  function isNearWhite(hex) {
    const h = hex.replace('#', '')
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    return r > 238 && g > 232 && b > 224
  }

  /**
   * 把一张图转成拼豆图纸。
   * @param {HTMLImageElement} img
   * @param {number} grid
   * @param {{dropWhite?: boolean}} opts
   * @returns {{x:number,y:number,id:string}[]}
   */
  function imageToPattern(img, grid, opts) {
    const o = opts || {}
    const dropWhite = o.dropWhite !== false

    const c = doc().createElement('canvas')
    c.width = grid
    c.height = grid
    const ctx = c.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    // 保比例、居中
    const iw = img.naturalWidth || img.width
    const ih = img.naturalHeight || img.height
    const k = Math.min(grid / iw, grid / ih)
    const w = Math.max(1, Math.round(iw * k))
    const h = Math.max(1, Math.round(ih * k))
    ctx.drawImage(img, Math.round((grid - w) / 2), Math.round((grid - h) / 2), w, h)

    const data = ctx.getImageData(0, 0, grid, grid).data
    const cells = new Map()
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const i = (y * grid + x) * 4
        if (data[i + 3] < 110) continue
        const c2 = nearestColor(data[i], data[i + 1], data[i + 2])
        if (dropWhite && isNearWhite(c2.hex)) continue
        cells.set(x + ',' + y, c2.id)
      }
    }

    // ---- 限色：只留用得最多的 N 种，其余并到最近的
    // （豆子种类越少越好买、越好拼 —— 这是真实玩家会在意的）
    if (o.maxColors && o.maxColors > 0) {
      const freq = new Map()
      for (const [, id] of cells) freq.set(id, (freq.get(id) || 0) + 1)
      if (freq.size > o.maxColors) {
        const keep = [...freq.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, o.maxColors)
          .map(([id]) => id)
        const palById = new Map(P.PALETTE.map((cc) => [cc.id, cc]))
        const rgb = (id) => {
          const c0 = palById.get(id)
          if (!c0) return null
          const h = String(c0.hex || '').replace('#', '')
          return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
        }
        const keepRgb = keep.map((id) => [id, rgb(id)]).filter((x) => x[1])
        for (const [k2, id] of cells) {
          if (keep.indexOf(id) >= 0) continue
          const c3 = rgb(id)
          if (!c3) continue
          let bi = keep[0]
          let bd = Infinity
          for (const [kid, krgb] of keepRgb) {
            const d0 = (krgb[0] - c3[0]) ** 2 + (krgb[1] - c3[1]) ** 2 + (krgb[2] - c3[2]) ** 2
            if (d0 < bd) { bd = d0; bi = kid }
          }
          cells.set(k2, bi)
        }
      }
    }

    // 去杂色：孤零零一颗（周围没同色）就并到最多的邻居
    const out = new Map(cells)
    for (const [k2, id] of cells) {
      const [x, y] = k2.split(',').map(Number)
      let same = 0
      const cnt = new Map()
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (!dx && !dy) continue
          const n = cells.get(x + dx + ',' + (y + dy))
          if (!n) continue
          if (n === id) same++
          else cnt.set(n, (cnt.get(n) || 0) + 1)
        }
      }
      if (same === 0 && cnt.size) {
        let bi = id
        let bc = -1
        for (const [n, v] of cnt) if (v > bc) { bc = v; bi = n }
        out.set(k2, bi)
      }
    }

    const beads = []
    for (const [k2, id] of out) {
      const [x, y] = k2.split(',').map(Number)
      beads.push({ x: x, y: y, id: id })
    }
    beads.sort((a, b) => a.y - b.y || a.x - b.x)
    return beads
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2))
    ctx.beginPath()
    ctx.moveTo(x + rr, y)
    ctx.lineTo(x + w - rr, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr)
    ctx.lineTo(x + w, y + h - rr)
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
    ctx.lineTo(x + rr, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr)
    ctx.lineTo(x, y + rr)
    ctx.quadraticCurveTo(x, y, x + rr, y)
    ctx.closePath()
  }

  function hexOf(id) {
    const c = P.PALETTE.find((p) => p.id === id)
    return c ? c.hex : '#000'
  }

  /**
   * 画一颗豆。
   * melted = 0 → 圆、有缝；melted = 1 → 方、无缝（真的铺满整格）
   */
  /**
   * 熨法 → 外观参数。
   * @param {string|null} mode  'single' | 'double' | 'nohole' | null
   * @param {number} progress   0..1（熨的动画用；undefined = 直接按终态）
   */
  function beadStyle(mode, progress) {
    const from = { inset: GAP / 2 + 0.5, radius: 0.5, hole: 0.17 }
    if (!mode) return from
    const M = P.IRON_MODES[mode] || P.IRON_MODES.double
    const to = { inset: 0, radius: M.radius, hole: M.hole }
    const t = typeof progress === 'number' ? Math.max(0, Math.min(1, progress)) : 1
    return {
      inset: from.inset + (to.inset - from.inset) * t,
      radius: from.radius + (to.radius - from.radius) * t,
      hole: from.hole + (to.hole - from.hole) * t,
    }
  }

  /**
   * 画一颗豆。
   * @param {string|null} mode   熨法（null = 没熨）
   * @param {number} [progress]  0..1 熨的动画进度
   */
  function drawBead(ctx, x, y, hex, mode, cell, alpha, progress) {
    const st = beadStyle(mode, progress)
    const cx = x * cell
    const cy = y * cell
    const inset = st.inset
    const s = cell - inset * 2
    const r = (s / 2) * st.radius

    ctx.globalAlpha = alpha === undefined ? 1 : alpha
    ctx.fillStyle = hex
    roundRect(ctx, cx + inset, cy + inset, s, s, r)
    ctx.fill()

    // 孔（单面熨还留着）
    if (st.hole > 0.01) {
      ctx.beginPath()
      ctx.arc(cx + cell / 2, cy + cell / 2, s * st.hole, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0,0,0,0.15)'
      ctx.fill()
    }

    ctx.globalAlpha = 1
  }
  // ---------------------------------------------------------------- 主

  /**
   * 挂载。在哪儿找元素由 root 决定（默认 document）。
   * @param {ParentNode} [root]
   */
  // 同一个 root 只 boot 一次。
  // 原因：网页版里 autoBoot() 和外面的引导脚本会各 boot 一次，
  // 两套状态挂在一块画布上 —— 滚轮时互相覆盖（刚导入的图会被上一张盖回去）。
  // DSH 里关掉面板再打开，shadow root 是新的，所以照常会 boot。
  let lastBootRoot = null

  function boot(root) {
    const _r = root || document
    if (lastBootRoot === _r) {
      return
    }
    lastBootRoot = _r

    scopeRef.root = root || document
    const cv = $('#board')
    const box = cv.parentElement
    const mini = $('#mini')
    const paletteEl = $('#palette')
    const statusEl = $('#status')
    const searchEl = $('#search')
    const countEl = $('#count')
    const patternSel = $('#pattern')

    let state = load() || P.createState(32)
    let color = P.PALETTE.find((c) => c.id === '08').hex
    let template = null
    /** 当前图纸对象：{name, grid, beads, level} —— 内置的和拖进来的都放这儿 */
    let curPattern = null
    /** 闪烁定位：{x, y, t0} */
    let flash = null
    /** 色板里要框出来提示的颜色 id */
    let hintColorId = null
    /** 最近一次检查的错处 [{x,y,mine,want}] */
    let wrongList = []
    /** 红框警告：{cells:[{x,y}], t0} */
    let redFlash = null
    /** 上次警告时豆盘的版本号 —— 改过豆就失效，要重新警告 */
    let warnedRev = -1
    /** 熨斗扫过的进度 0..1 —— 只影响「正在被熨的那批」的预览 */
    let meltProgress = 0
    /** 当前选的熨法 */
    let ironMode = 'double'
    /** 用户用过「检查」没有 —— 用过的话，之后每次提笔都自动重算 */
    let checkUsed = false

    const view = { s: 1, tx: 0, ty: 0 }

    // ---- 尺寸

    function cssW() {
      return cv.width / (window.devicePixelRatio || 1)
    }
    function cssH() {
      return cv.height / (window.devicePixelRatio || 1)
    }
    function boardPx() {
      return state.grid * CELL0
    }

    function resize() {
      const dpr = window.devicePixelRatio || 1
      // 宽度：跟着容器走，不再硬套 380（窄屏会被撑出去、出现横向滚动条）
      const boxW = box.clientWidth || 360
      const w = Math.max(240, Math.round(boxW))
      // 高度：不超过视口的一大半，也不小于 240
      const h = Math.max(240, Math.min(780, Math.round(window.innerHeight * 0.64)))
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      cv.style.width = w + 'px'
      cv.style.height = h + 'px'
      box.style.height = h + 'px'

      // ⚠ 关键：尺寸变了，但「缩放和位置」不能被重置。
      // 以前这里无条件 fit()，结果用户滚出来的缩放会被
      // settleTick / ResizeObserver 的下一次回调擦掉 ——「滚一下就没了」。
      if (!hasFitOnce || !userAdjusted) {
        fit() // 还没适应过，或者用户还没动过 —— 跟着容器走，铺满居中
      } else {
        paint() // 用户已经调过视图 —— 只按新尺寸重画，绝不动他的缩放和位置
      }
    }

    let hasFitOnce = false
    // 用户有没有自己调过缩放/平移 —— 动过之后，别让 resize 把他调好的视图擦掉
    let userAdjusted = false

    function fit() {
      hasFitOnce = true
      fitCalls += 1
      try {
        window.__FITS__ = window.__FITS__ || []
        window.__FITS__.push({
          n: fitCalls,
          stack: (new Error()).stack.split('\n').slice(2, 6).map((x) => x.trim().replace(/^at\s+/, '')).join(' | '),
        })
        if (window.__FITS__.length > 20) window.__FITS__.shift()
      } catch (_) {}
      try {
        const st = (new Error()).stack.split('\n').slice(2, 5).join(' | ')
        fitLog.push(st)
      } catch (_) {}
      const b = boardPx()
      const s = Math.min(cssW() / b, cssH() / b) * 0.92
      view.s = s
      view.tx = (cssW() - b * s) / 2
      view.ty = (cssH() - b * s) / 2
      paint()
    }

    // ---- 存档

    function save() {
      try {
        localStorage.setItem(
          STORE_KEY,
          JSON.stringify(
            Object.assign(P.serialize(state), {
              patternName: patternSel.value,
              curPattern: curPattern ? { name: curPattern.name, grid: curPattern.grid, beads: curPattern.beads } : null,
            }),
          ),
        )
      } catch (e) {
        setStatus('保存失败：' + (e && e.message ? e.message : e))
      }
    }

    function load() {
      try {
        const raw = localStorage.getItem(STORE_KEY)
        if (!raw) return null
        const o = JSON.parse(raw)
        const st = P.deserialize(o)
        st.__patternName = o.patternName || ''
        st.__curPattern = o.curPattern || null
        return st
      } catch (e) {
        return null
      }
    }

    function setStatus(t) {
      statusEl.textContent = t
    }

    function refreshCount() {
      countEl.textContent = state.beads.size + ' 颗'
    }

    // ---- 图纸

    function applyPatternObj(p) {
      if (!p || !p.beads || !p.beads.length) {
        curPattern = null
        template = null
        return
      }
      curPattern = p
      if (p.grid !== state.grid) {
        const kept = new Map()
        for (const [k, v] of state.beads) {
          const [x, y] = k.split(',').map(Number)
          if (x < p.grid && y < p.grid) kept.set(k, v)
        }
        state = P.createState(p.grid)
        state.beads = kept
        const gs = byId('grid-sel')
        if (gs) gs.value = String(state.grid)
      }
      template = new Map()
      for (const b of p.beads) template.set(P.KEY(b.x, b.y), b.id)
      patternSel.value = ''
    }

    function applyPattern(name) {
      const p = PATTERNS.find((x) => x.name === name)
      if (!p) {
        curPattern = null
        template = null
        return
      }
      if (p.grid !== state.grid) {
        const kept = new Map()
        for (const [k, v] of state.beads) {
          const [x, y] = k.split(',').map(Number)
          if (x < p.grid && y < p.grid) kept.set(k, v)
        }
        state = P.createState(p.grid)
        state.beads = kept
        scopeRef.root.querySelectorAll('[data-grid]').forEach((b) => {
          b.classList.toggle('on', parseInt(b.getAttribute('data-grid'), 10) === state.grid)
        })
      }
      curPattern = p
      template = new Map()
      for (const b of p.beads) template.set(P.KEY(b.x, b.y), b.id)
    }

    // ---- 绘制

    // 自愈只允许一次 —— 不然 paint → resize → fit → paint 会无限套娃，直接爆栈白屏
    let healing = false
    let fitCalls = 0
    let paintCalls = 0
    const fitLog = []
    let healCount = 0
    let wheelCount = 0
    let lastHeal = null

    // 只读调试口：测试要能看见「豆盘画在哪」，不然只能靠肉眼截图
    try {
      window.__PDBG__ = {
        view: () => ({ s: view.s, tx: view.tx, ty: view.ty }),
        heal: () => ({ count: healCount, last: lastHeal, wheels: wheelCount }),
        colors: () => {
          const set = new Set()
          if (template) for (const id of template.values()) set.add(id)
          return set.size
        },
        pattern: () => ({
          template: template ? template.size : -1,
          beads: state.beads.size,
          grid: state.grid,
          curName: curPattern ? curPattern.name : null,
        }),
        canvas: () => ({ w: cv.width, h: cv.height, cssW: cssW(), cssH: cssH() }),
        board: () => boardPx(),
      }
    } catch (e) {}

    function paint(ironK) {
      paintCalls += 1
      // 自愈：只要画布跟容器对不上，就先重量一次再画。
      // 不依赖「时机」—— 任何一次重画都会把尺寸修回来。
      if (!healing) {
        const needW = Math.max(240, Math.round(box && box.clientWidth ? box.clientWidth : 0))
        const needH = Math.max(240, Math.min(780, Math.round(window.innerHeight * 0.64)))
        if (Math.abs(cv.clientWidth - needW) > 2 || Math.abs(cv.clientHeight - needH) > 2) {
          healing = true
          healCount += 1
          lastHeal = { needW: needW, needH: needH, haveW: cv.clientWidth, haveH: cv.clientHeight }
          try {
            resize() // resize 内部会重新 fit + paint
          } finally {
            healing = false
          }
          return
        }
      }
      const dpr = window.devicePixelRatio || 1
      const W = cssW()
      const H = cssH()

      const ctx = cv.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)

      ctx.fillStyle = '#EDE9DF'
      ctx.fillRect(0, 0, W, H)

      const b = boardPx()

      ctx.save()
      ctx.translate(view.tx, view.ty)
      ctx.scale(view.s, view.s)

      ctx.fillStyle = '#F4F0E6'
      ctx.fillRect(0, 0, b, b)

      ctx.strokeStyle = 'rgba(0,0,0,0.07)'
      ctx.lineWidth = 1 / view.s
      for (let i = 0; i <= state.grid; i++) {
        const p = i * CELL0
        ctx.beginPath()
        ctx.moveTo(p, 0)
        ctx.lineTo(p, b)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(0, p)
        ctx.lineTo(b, p)
        ctx.stroke()
      }

      if (template) {
        for (const [k, id] of template) {
          if (state.beads.has(k)) continue
          const [x, y] = k.split(',').map(Number)
          drawBead(ctx, x, y, hexOf(id), null, CELL0, 0.3)
        }
      }

      for (let y = 0; y < state.grid; y++) {
        for (let x = 0; x < state.grid; x++) {
          const hex = state.beads.get(P.KEY(x, y))
          if (hex) {
            const kk = P.KEY(x, y)
            const mode = state.modeOf.get(kk) || null
            if (mode) drawBead(ctx, x, y, hex, mode, CELL0, 1)
            else if (meltProgress > 0) drawBead(ctx, x, y, hex, ironMode, CELL0, 1, meltProgress)
            else drawBead(ctx, x, y, hex, null, CELL0, 1)
          }
        }
      }

      // 熨过之后，整片盖一层柔光 —— 按锁住的比例给
      const SHEEN = state.beads.size ? state.locked.size / state.beads.size : 0
      if (SHEEN > 0.02) {
        const g2 = ctx.createLinearGradient(0, 0, b, b)
        g2.addColorStop(0, 'rgba(255,255,255,' + (0.30 * SHEEN).toFixed(3) + ')')
        g2.addColorStop(0.42, 'rgba(255,255,255,' + (0.05 * SHEEN).toFixed(3) + ')')
        g2.addColorStop(0.58, 'rgba(0,0,0,0)')
        g2.addColorStop(1, 'rgba(0,0,0,' + (0.11 * SHEEN).toFixed(3) + ')')
        ctx.fillStyle = g2
        ctx.fillRect(0, 0, b, b)
      }

      // 红框警告（熨之前发现错了）
      if (redFlash) {
        const age = performance.now() - redFlash.t0
        // 三下：每下 380ms
        const on = Math.sin((age / 380) * Math.PI) > 0
        if (on) {
          ctx.strokeStyle = 'rgba(214,52,44,0.95)'
          ctx.lineWidth = 3.2 / view.s
          for (const c of redFlash.cells) {
            roundRect(ctx, c.x * CELL0 + 1.5, c.y * CELL0 + 1.5, CELL0 - 3, CELL0 - 3, 6)
            ctx.stroke()
          }
        }
      }

      // 定位光：那一格自己亮起来（柔和，慢慢呼吸）
        // 定位框：跟色板里那个琥珀框同一套
        // （#f2b01e ↔ #fff3c4 之间呼吸，往外 2.5px 描边，宽 3px）
        if (flash) {
          // 跟色板的 CSS 动画同周期：0.9s 一次，用绝对时间算相位
          const pulse = 0.5 + 0.5 * Math.sin((performance.now() / 900) * Math.PI * 2)

          const cr = Math.round(0xf2 + (0xff - 0xf2) * pulse)
          const cg = Math.round(0xb0 + (0xf3 - 0xb0) * pulse)
          const cb = Math.round(0x1e + (0xc4 - 0x1e) * pulse)

          const pad = 2.5
          const bx = flash.x * CELL0 - pad
          const by = flash.y * CELL0 - pad
          const bw = CELL0 + pad * 2
          const bh2 = CELL0 + pad * 2
          const rad = CELL0 * 0.30

          // 贴着框的一层柔光（让框「亮」，但不往外散）
          ctx.save()
          ctx.shadowColor = 'rgba(242,176,30,' + (0.55 + 0.35 * pulse).toFixed(3) + ')'
          ctx.shadowBlur = (7 + 4 * pulse) / view.s
          ctx.strokeStyle = 'rgba(255,255,255,0.92)'
          ctx.lineWidth = 1 / view.s
          roundRect(ctx, bx, by, bw, bh2, rad)
          ctx.stroke()
          ctx.restore()

          // 正经的描边框
          ctx.strokeStyle = 'rgb(' + cr + ',' + cg + ',' + cb + ')'
          ctx.lineWidth = 3 / view.s
          roundRect(ctx, bx, by, bw, bh2, rad)
          ctx.stroke()
        }
      ctx.restore()

      // 熨斗在屏幕坐标里画 —— 不管缩到多小，它都是一个看得清的大小
      if (typeof ironK === 'number' && ironK >= 0 && ironK < 1) {
        drawIron(ctx, ironK, view.tx, view.ty, b * view.s)
      }

      ctx.strokeStyle = 'rgba(0,0,0,0.16)'
      ctx.lineWidth = 1
      ctx.strokeRect(view.tx, view.ty, b * view.s, b * view.s)

      refreshCount()
      paintMini()
    }

    /**
     * 熨斗（屏幕坐标）。
     * @param {number} k   0..1 扫到哪儿了
     * @param {number} bx  豆盘左边的屏幕 x
     * @param {number} by  豆盘上边的屏幕 y
     * @param {number} bw  豆盘在屏幕上的边长
     */
    function drawIron(ctx, k, bx, by, bw) {
      const h = 54
      const y = by - 70 + k * (bw + 140)
      const w = Math.max(160, bw * 0.86)
      const x = bx + (bw - w) / 2

      ctx.save()

      // 热气带
      const band = ctx.createLinearGradient(0, y + h, 0, y + h + 90)
      band.addColorStop(0, 'rgba(255,236,200,0.34)')
      band.addColorStop(1, 'rgba(255,236,200,0)')
      ctx.fillStyle = band
      ctx.fillRect(x, y + h, w, 90)

      // 影子
      ctx.globalAlpha = 0.22
      ctx.fillStyle = '#000'
      roundRect(ctx, x + 5, y + 12, w, h, 17)
      ctx.fill()

      // 机身
      ctx.globalAlpha = 1
      const g = ctx.createLinearGradient(0, y, 0, y + h)
      g.addColorStop(0, '#F2F3F6')
      g.addColorStop(0.45, '#C7CBD4')
      g.addColorStop(1, '#878C97')
      ctx.fillStyle = g
      roundRect(ctx, x, y, w, h, 17)
      ctx.fill()
      ctx.strokeStyle = 'rgba(30,34,44,0.42)'
      ctx.lineWidth = 3
      ctx.stroke()

      // 底部热边
      ctx.beginPath()
      ctx.moveTo(x + 12, y + h - 4)
      ctx.lineTo(x + w - 12, y + h - 4)
      ctx.strokeStyle = 'rgba(240,120,60,0.55)'
      ctx.lineWidth = 5
      ctx.stroke()

      // 把手
      ctx.fillStyle = '#575C67'
      roundRect(ctx, x + w * 0.31, y - 32, w * 0.38, 34, 14)
      ctx.fill()

      // 指示灯
      ctx.fillStyle = 'rgba(255,255,255,0.85)'
      for (let i = 0; i < 3; i++) {
        ctx.beginPath()
        ctx.arc(x + w - 34 + i * 10, y + h / 2, 2.4, 0, Math.PI * 2)
        ctx.fill()
      }

      ctx.restore()
    }

    // ---- 小地图

    function paintMini() {
      const dpr = window.devicePixelRatio || 1
      const size = Math.max(120, Math.round(mini.clientWidth || 240))
      if (mini.width !== Math.round(size * dpr)) {
        mini.width = Math.round(size * dpr)
        mini.height = Math.round(size * dpr)
        mini.style.height = size + 'px'
      }
      const ctx = mini.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, size, size)

      ctx.fillStyle = '#F4F0E6'
      ctx.fillRect(0, 0, size, size)

      const c = size / state.grid

      if (template) {
        ctx.globalAlpha = 0.22
        for (const [k, id] of template) {
          const [x, y] = k.split(',').map(Number)
          ctx.fillStyle = hexOf(id)
          ctx.fillRect(x * c, y * c, c, c)
        }
        ctx.globalAlpha = 1
      }

      for (let y = 0; y < state.grid; y++) {
        for (let x = 0; x < state.grid; x++) {
          const hex = state.beads.get(P.KEY(x, y))
          if (!hex) continue
          ctx.fillStyle = hex
          ctx.fillRect(x * c, y * c, c, c)
        }
      }

      const bx = -view.tx / view.s
      const by = -view.ty / view.s
      const bw = cssW() / view.s
      const bh = cssH() / view.s
      const toMini = (v) => (v / boardPx()) * size

      ctx.strokeStyle = '#4C86E0'
      ctx.lineWidth = 2
      ctx.strokeRect(toMini(bx), toMini(by), toMini(bw), toMini(bh))
    }

    // ---- 坐标

    function toBoard(clientX, clientY) {
      const r = cv.getBoundingClientRect()
      return {
        px: (clientX - r.left - view.tx) / view.s,
        py: (clientY - r.top - view.ty) / view.s,
      }
    }

    function cellAt(clientX, clientY) {
      const { px, py } = toBoard(clientX, clientY)
      const x = Math.floor(px / CELL0)
      const y = Math.floor(py / CELL0)
      if (x < 0 || y < 0 || x >= state.grid || y >= state.grid) return null
      return { x, y }
    }

    // ---- 鼠标

    let mode = null
    let panStart = null
    let erasing = false

    cv.addEventListener('contextmenu', (e) => e.preventDefault())

    cv.addEventListener('pointerdown', (e) => {
      if (e.button === 2) {
        mode = 'pan'
        panStart = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty }
        cv.setPointerCapture(e.pointerId)
        cv.style.cursor = 'grabbing'
        return
      }
      if (e.button !== 0) return
      mode = 'paint'
      erasing = e.shiftKey
      cv.setPointerCapture(e.pointerId)
      P.beginStroke(state)
      paintAt(e)
    })

    cv.addEventListener('pointermove', (e) => {
      if (mode === 'pan' && panStart) {
        userAdjusted = true
        view.tx = panStart.tx + (e.clientX - panStart.x)
        view.ty = panStart.ty + (e.clientY - panStart.y)
        paint()
        return
      }
      if (mode === 'paint') paintAt(e)
    })

    function endPointer(e) {
      if (mode === 'paint') {
        P.endStroke(state)
        save()
        // 用过「检查」的话，每次提笔都重新算一遍 —— 列表和红框跟着刷新
        if (checkUsed && template) doCheck(true)
      }
      mode = null
      panStart = null
      cv.style.cursor = 'crosshair'
      try {
        cv.releasePointerCapture(e.pointerId)
      } catch (_) {}
    }
    cv.addEventListener('pointerup', endPointer)
    cv.addEventListener('pointercancel', endPointer)

    function paintAt(e) {
      const c = cellAt(e.clientX, e.clientY)
      if (!c) return
      const changed = erasing ? P.eraseBead(state, c.x, c.y) : P.setBead(state, c.x, c.y, color)
      if (changed) {
        clearHint()
        paint()
      }
    }

    // ---- 缩放

    cv.addEventListener(
      'wheel',
      (e) => {
        wheelCount += 1
        userAdjusted = true
        e.preventDefault()
        const r = cv.getBoundingClientRect()
        const mx = e.clientX - r.left
        const my = e.clientY - r.top
        const bx = (mx - view.tx) / view.s
        const by = (my - view.ty) / view.s
        const k = Math.exp(-e.deltaY * 0.0016)
        const ns = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.s * k))
        view.tx = mx - bx * ns
        view.ty = my - by * ns
        view.s = ns
        paint()
      },
      { passive: false },
    )

    // ---- 小地图点击

    mini.addEventListener('click', (e) => {
      const r = mini.getBoundingClientRect()
      const bpx = ((e.clientX - r.left) / r.width) * boardPx()
      const bpy = ((e.clientY - r.top) / r.height) * boardPx()
      view.tx = cssW() / 2 - bpx * view.s
      view.ty = cssH() / 2 - bpy * view.s
      paint()
    })

    // ---- 提示行（「这一格应该是 X」）

    function showHint(text) {
      const el = byId('hint-line')
      if (!el) return
      if (!text) {
        el.hidden = true
        el.textContent = ''
        return
      }
      el.innerHTML = ''
      el.appendChild(doc().createTextNode(text))
      el.hidden = false
    }

    /** 豆盘动了，之前那个「应该是 X」的提示就过期了 */
    function clearHint() {
      if (!hintColorId && !flash) return
      hintColorId = null
      flash = null
      showHint('')
      renderPalette(searchEl.value)
      paint()
    }

    // ---- 色板

    function renderPalette(q) {
      const list = P.searchColors(q)
      paletteEl.innerHTML = ''
      if (!list.length) {
        const d = doc().createElement('div')
        d.className = 'empty'
        d.textContent = '没有匹配的颜色'
        paletteEl.appendChild(d)
        return
      }
      for (const c of list) {
        const b = doc().createElement('button')
        b.className = 'sw'
        b.title = c.name + ' · H' + c.id + ' · ' + c.family + '系'
        b.style.background = c.hex
        if (c.hex === color) b.classList.add('on')
        if (hintColorId && c.id === hintColorId) b.classList.add('hint')
        b.addEventListener('click', () => {
          color = c.hex
          setStatus('选了 ' + c.name + '（H' + c.id + '）')
          renderPalette(searchEl.value)
        })
        paletteEl.appendChild(b)
      }
    }

    searchEl.addEventListener('input', () => renderPalette(searchEl.value))

    // ---- 图纸下拉

    function renderPatternOptions() {
      patternSel.innerHTML = ''
      const none = doc().createElement('option')
      none.value = ''
      none.textContent = '自由拼（无图纸）'
      patternSel.appendChild(none)
      const order = ['简单', '普通', '困难', '地狱']
      const sorted = PATTERNS.slice().sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))
      for (const p of sorted) {
        const o = doc().createElement('option')
        o.value = p.name
        o.textContent = p.name + ' · ' + p.beads.length + ' 颗'
        patternSel.appendChild(o)
      }
    }

    patternSel.addEventListener('change', () => {
      applyPattern(patternSel.value)
      paint()
      save()
      if (patternSel.value) setStatus('图纸：' + patternSel.value)
      else setStatus('自由拼')
    })

    // ---- 熨

    let melting = false

    function runIron() {
      if (melting) return
      if (!state.beads.size) return setStatus('先放几颗豆再熨')
      if (state.locked.size >= state.beads.size) {
        return setStatus('所有豆都熨过了。想改就点「熨 ▾ → 撤销熨」。')
      }

      // ---- 熨之前先查错 ----
      // 规则：有错 → 闪三下红框，不熨；不改动再点一次 → 直接熨
      if (template) {
        const res = doCheck(true)
        const bad = wrongList.length
        if (bad > 0 && warnedRev !== state.rev) {
          warnedRev = state.rev
          flashRed()
          return
        }
      }

      melting = true
      setStatus('熨斗过去了…')

      const DUR = 2400
      const t0 = performance.now()

      function step(now) {
        const k = Math.min(1, (now - t0) / DUR)
        meltProgress = k
        paint(k)
        if (k < 1) {
          requestAnimationFrame(step)
        } else {
          meltProgress = 0
          const res = P.iron(state, ironMode)
          melting = false
          paint()
          save()
          cv.animate(
            [
              { transform: 'translateY(0) rotate(0deg)' },
              { transform: 'translateY(-10px) rotate(-0.9deg)' },
              { transform: 'translateY(-3px) rotate(0.6deg)' },
              { transform: 'translateY(0) rotate(0deg)' },
            ],
            { duration: 500, easing: 'ease-out' },
          )
          warnedRev = -1
          const mm = P.IRON_MODES[ironMode] || {}
          addWork()
          setStatus('熨好了（' + mm.label + '）。锁住 ' + res.count + ' 颗，一共 ' + res.total + ' 颗锁着。')
        }
      }
      requestAnimationFrame(step)
    }

    // ---- 我的作品
    // 熨一次存一张小图（base64），最多留 24 张 —— 不占地方，也不怕 localStorage 爆

    const WORKS_KEY = 'pindou.works.v1'
    const WORKS_MAX = 24

    function readWorks() {
      try {
        const raw = localStorage.getItem(WORKS_KEY)
        const arr = raw ? JSON.parse(raw) : []
        return Array.isArray(arr) ? arr : []
      } catch (e) {
        return []
      }
    }

    function writeWorks(arr) {
      try {
        localStorage.setItem(WORKS_KEY, JSON.stringify(arr.slice(0, WORKS_MAX)))
      } catch (e) {
        // 存不下就丢最老的再试一次
        try {
          localStorage.setItem(WORKS_KEY, JSON.stringify(arr.slice(0, 8)))
        } catch (e2) {}
      }
    }

    /** 把当前豆盘缩成一张小图存起来 */
    function addWork() {
      if (!state.beads.size) return
      try {
        const b = Math.max(1, boardPx())
        const small = doc().createElement('canvas')
        const side = 160
        small.width = side
        small.height = side
        const g = small.getContext('2d')
        g.fillStyle = '#F4F0E6'
        g.fillRect(0, 0, side, side)
        const cell = side / state.grid
        for (const [k, hex] of state.beads) {
          const [x, y] = k.split(',').map(Number)
          g.fillStyle = hex
          g.fillRect(x * cell, y * cell, Math.ceil(cell), Math.ceil(cell))
        }
        const thumb = small.toDataURL('image/png')
        const arr = readWorks()
        arr.unshift({
          at: Date.now(),
          grid: state.grid,
          n: state.beads.size,
          iron: ironMode,
          thumb: thumb,
        })
        writeWorks(arr)
        renderWorks()
      } catch (e) {
        // 存不下来不影响熨
      }
    }

    function renderWorks() {
      const box = byId('works')
      const card = byId('works-card')
      if (!box || !card) return
      const arr = readWorks()
      if (!arr.length) {
        card.hidden = true
        return
      }
      card.hidden = false
      box.innerHTML = ''
      for (let i = 0; i < arr.length; i++) {
        const w = arr[i]
        const cell = doc().createElement('button')
        cell.className = 'work'
        cell.title = w.grid + '×' + w.grid + ' · ' + w.n + ' 颗 · 点一下存成 PNG'
        const img = doc().createElement('img')
        img.src = w.thumb
        img.alt = '作品 ' + (i + 1)
        cell.appendChild(img)
        cell.addEventListener('click', function () {
          const a = doc().createElement('a')
          a.href = w.thumb
          a.download = '拼豆_' + w.grid + 'x' + w.grid + '_' + w.n + '颗.png'
          doc().body.appendChild(a)
          a.click()
          doc().body.removeChild(a)
          setStatus('存下来了：' + a.download)
        })
        box.appendChild(cell)
      }
    }

    /** 定位框的呼吸循环：全局只跑一个 */
    let flashLoopOn = false
    function startFlashLoop() {
      if (flashLoopOn) return
      flashLoopOn = true
      let lastDraw = 0
      ;(function tick() {
        if (!flash) {
          flashLoopOn = false
          return
        }
        const now = performance.now()
        if (now - lastDraw >= 45) {
          lastDraw = now
          paint()
        }
        requestAnimationFrame(tick)
      })()
    }

    /** 有错的时候：错处闪三下红框，不熨 */
    function flashRed() {
      const bad = wrongList.length
      // 错太多就只框前 160 个，免得糊成一片红
      const cells = wrongList.slice(0, 160).map((w) => ({ x: w.x, y: w.y }))
      redFlash = { cells: cells, t0: performance.now() }

      setStatus(
        '还有 ' + bad + ' 处和图纸对不上（红框）。' +
          (bad > 160 ? '只框了前 160 处。' : '') +
          '再点一次「熨」就直接熨。',
      )

      const t0 = performance.now()
      ;(function tick2() {
        paint()
        if (performance.now() - t0 > 1200) {
          redFlash = null
          paint()
          return
        }
        requestAnimationFrame(tick2)
      })()
    }

    // ---- 检查

    function doCheck(quiet) {
      if (!template) return setStatus('先选一张图纸，才知道要检查什么')
      let missing = 0
      let extra = 0
      wrongList = []

      for (const [k, id] of template) {
        const mine = state.beads.get(k)
        const [x, y] = k.split(',').map(Number)
        if (!mine) {
          missing++
          wrongList.push({ x: x, y: y, mine: null, want: id })
        } else if (mine !== hexOf(id)) {
          wrongList.push({ x: x, y: y, mine: idOfHex(mine), want: id })
        }
      }
      for (const k of state.beads.keys()) {
        if (template.has(k)) continue
        extra++
        const [x, y] = k.split(',').map(Number)
        wrongList.push({ x: x, y: y, mine: idOfHex(state.beads.get(k)), want: null })
      }

      const total = template.size
      const right = total - missing - (wrongList.length - missing - extra)
      const pct = total ? Math.max(0, Math.round((right / total) * 100)) : 0

      // 排个序：先按行，再按列
      wrongList.sort((a, b) => a.y - b.y || a.x - b.x)

      renderWrongList()

      if (!quiet) {
        if (!wrongList.length) {
          setStatus('全对。还原度 100% —— ' + total + ' 颗豆，一颗不差。可以熨了。')
          hideCheckMore()
        } else {
          setStatus(
            '还原度 ' + pct + '% · 对 ' + right + '/' + total + ' 颗 · 错处 ' + wrongList.length +
            '（缺 ' + missing + ' · 错色 ' + (wrongList.length - missing - extra) + ' · 多放 ' + extra + '）',
          )
        }
      }
      return { pct: pct, total: total, right: right }
    }

    function idOfHex(hex) {
      const c = P.PALETTE.find((p) => p.hex === hex)
      return c ? c.id : '14'
    }

    function renderWrongList() {
      const box2 = byId('wrong-list')
      const panel = byId('check-more')
      const head = byId('wrong-head')
      if (!box2 || !panel) return

      box2.innerHTML = ''
      if (!wrongList.length) {
        if (head) head.textContent = template ? '全对了，没有错的' : '先选一张图纸'
        return
      }

      if (head) head.textContent = '错了 ' + wrongList.length + ' 处 —— 点一条飞过去'

      // 只画前 200 条（太多会卡）
      const shown = wrongList.slice(0, 200)
      for (const w of shown) {
        const row = doc().createElement('div')
        row.className = 'wrong-row'

        const pos = doc().createElement('span')
        pos.className = 'wrong-pos'
        pos.textContent = '(' + w.x + ',' + w.y + ')'

        // 一对：你的颜色 ▸ 该放的颜色，包在一个胶囊里
        const pair = doc().createElement('span')
        pair.className = 'wrong-pair'

        const mineSw = doc().createElement('span')
        mineSw.className = 'wrong-sw'
        if (w.mine) mineSw.style.background = hexOf(w.mine)
        else mineSw.classList.add('wrong-empty')

        const arrow = doc().createElement('span')
        arrow.className = 'wrong-arrow'
        arrow.textContent = '▸'

        const wantSw = doc().createElement('span')
        wantSw.className = 'wrong-sw is-want'
        if (w.want) wantSw.style.background = hexOf(w.want)
        else wantSw.classList.add('wrong-extra')

        pair.appendChild(mineSw)
        pair.appendChild(arrow)
        pair.appendChild(wantSw)

        const label = doc().createElement('span')
        label.className = 'wrong-label'
        if (w.want) {
          const cc = P.PALETTE.find((p) => p.id === w.want) || {}
          label.textContent = (w.mine ? '' : '缺 ') + (cc.name || '') + ' H' + w.want
        } else {
          label.textContent = '多放'
        }

        row.appendChild(pos)
        row.appendChild(pair)
        row.appendChild(label)

        row.addEventListener('click', () => focusOnWrong(w))
        box2.appendChild(row)
      }

      if (wrongList.length > shown.length) {
        const more = doc().createElement('div')
        more.className = 'wrong-head'
        more.textContent = '还有 ' + (wrongList.length - shown.length) + ' 处没列出来，先把上面这些改了吧'
        box2.appendChild(more)
      }
    }

    /** 飞到那一格 + 闪烁 + 色板提示 */
    function focusOnWrong(w) {
      hideCheckMore()

      const targetS = Math.max(view.s, 1.15)
      const cx = (w.x + 0.5) * CELL0
      const cy = (w.y + 0.5) * CELL0
      view.s = targetS
      view.tx = cssW() / 2 - cx * targetS
      view.ty = cssH() / 2 - cy * targetS

      flash = { x: w.x, y: w.y, t0: performance.now() }
      hintColorId = w.want || null
      renderPalette(searchEl.value)

      if (hintColorId) {
        const el = paletteEl.querySelector('.sw.hint')
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }

      if (w.mine && w.want) {
        const cc = P.PALETTE.find((p) => p.id === w.want) || {}
        showHint('这一格应该是：' + cc.name + '（H' + w.want + '）')
        setStatus('(' + w.x + ',' + w.y + ') 这里应该是 ' + cc.name)
      } else if (!w.mine) {
        const cc = P.PALETTE.find((p) => p.id === w.want) || {}
        showHint('这一格是空的，应该补：' + cc.name + '（H' + w.want + '）')
        setStatus('(' + w.x + ',' + w.y + ') 还缺一颗')
      } else {
        showHint('这一格多放了一颗，应该擦掉')
        setStatus('(' + w.x + ',' + w.y + ') 这儿多放了一颗')
      }

      // 一直闪到「提示被清掉」为止（跟色板那个框同时停）
      startFlashLoop()
    }

    // ---- 检查的扩展菜单

    const checkMore = byId('check-more')
    const checkWrap = byId('check-more-wrap')

    function showCheckMore() {
      if (checkMore) checkMore.hidden = false
      if (checkWrap) checkWrap.classList.add('open')
    }
    function hideCheckMore() {
      if (checkMore) checkMore.hidden = true
      if (checkWrap) checkWrap.classList.remove('open')
    }

    // ---- 按钮

    $('#btn-undo').addEventListener('click', () => {
      if (P.undo(state)) {
        clearHint()
        paint()
        save()
        if (checkUsed && template) doCheck(true)
        setStatus('撤销了一步')
      } else setStatus('没有可撤销的了')
    })

    $('#btn-undo-stroke').addEventListener('click', () => {
      const r = P.undoStroke(state)
      if (r.ok) {
        paint()
        save()
        setStatus('撤掉了一整笔（' + r.count + ' 颗）' + (r.skipped ? '，跳过 ' + r.skipped + ' 颗熨过的' : ''))
      } else setStatus(r.skipped ? '这一笔全是熨过的豆，撤不动' : '没有可撤的笔了')
      hideMore()
    })

    $('#btn-redo').addEventListener('click', () => {
      if (P.redo(state)) {
        paint()
        save()
        setStatus('重做了一步')
      } else setStatus('没有可重做的了')
    })

    $('#btn-clear').addEventListener('click', () => {
      if (!state.beads.size) return setStatus('本来就是空的')
      const free = state.beads.size - state.locked.size
      if (!free) return setStatus('剩下的豆都熨过了（锁住了）—— 先点「熨 ▾ → 撤销熨」')
      if (!armConfirm('clear', '清空 ' + free + ' 颗没熨的豆')) return
      const r = P.clearAll(state)
      if (r.ok) {
        paint()
        save()
        setStatus('清掉了 ' + free + ' 颗' + (r.left ? '，还剩 ' + r.left + ' 颗熨过的' : ''))
      } else setStatus(r.reason || '没清掉')
    })

    $('#btn-check').addEventListener('click', () => {
      checkUsed = true
      const r = doCheck()
      if (r && wrongList.length) showCheckMore()
    })

    const checkMoreBtn = byId('btn-check-more')
    if (checkMoreBtn) {
      checkMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        checkUsed = true
        doCheck(true)
        if (checkMore && checkMore.hidden) showCheckMore()
        else hideCheckMore()
      })
    }
    $('#btn-iron').addEventListener('click', runIron)

    // 熨法选择
    scopeRef.root.querySelectorAll('[data-iron-mode]').forEach((btn) => {
      const m = btn.getAttribute('data-iron-mode')
      btn.classList.toggle('on', m === ironMode)
      btn.addEventListener('click', () => {
        ironMode = m
        scopeRef.root.querySelectorAll('[data-iron-mode]').forEach((b) => {
          b.classList.toggle('on', b.getAttribute('data-iron-mode') === m)
        })
        const mm = P.IRON_MODES[m] || {}
        setStatus('熨法：' + mm.label + ' —— ' + mm.desc)
      })
    })

    const btnUniron = byId('btn-uniron')
    if (btnUniron) {
      btnUniron.addEventListener('click', () => {
        const r = P.undoIron(state)
        if (r.ok) {
          paint()
          save()
          setStatus('撤销了一次熨：解锁 ' + r.count + ' 颗，还剩 ' + r.left + ' 颗锁着')
        } else setStatus('没有熨过的记录')
        hideIronMore()
      })
    }

    const btnUnironAll = byId('btn-uniron-all')
    if (btnUnironAll) {
      btnUnironAll.addEventListener('click', () => {
        const r = P.undoAllIron(state)
        if (r.ok) {
          paint()
          save()
          setStatus('撤销了全部 ' + r.rounds + ' 次熨：解锁 ' + r.count + ' 颗')
        } else setStatus('没有熨过的记录')
        hideIronMore()
      })
    }

    // 熨的 ▾ 菜单
    const ironMore = byId('iron-more')
    const ironWrap = byId('iron-more-wrap')
    function hideIronMore() {
      if (ironMore) ironMore.hidden = true
    }
    const btnIronMore = byId('btn-iron-more')
    if (btnIronMore) {
      btnIronMore.addEventListener('click', (e) => {
        e.stopPropagation()
        if (!ironMore) return
        ironMore.hidden = !ironMore.hidden
      })
    }
    doc().addEventListener('click', (e) => {
      if (ironMore && !ironMore.hidden && ironWrap && !ironWrap.contains(e.target)) hideIronMore()
    })

    $('#btn-reset').addEventListener('click', () => {
      if (!state.beads.size && !state.locked.size) {
        hideMoreMenu()
        return setStatus('豆盘本来就是空的')
      }
      if (!armConfirm('reset', '清空整盘')) return
      P.resetAll(state)
      paint()
      save()
      setStatus('豆盘清空了，可以重新拼')
    })

    $('#btn-fit').addEventListener('click', () => {
      userAdjusted = false // 点了「适应窗口」= 重新交给自动居中
      fit()
      setStatus('已适应窗口')
      hideMoreMenu()
    })

    $('#btn-saveas').addEventListener('click', exportPNG)

    // ---- ⋯ 更多菜单

    const moreMenu = byId('more-menu')
    const moreWrap2 = byId('more-wrap')
    const btnMore = byId('btn-more')

    function hideMoreMenu() {
      if (moreMenu) moreMenu.hidden = true
    }

    if (btnMore) {
      btnMore.addEventListener('click', (e) => {
        e.stopPropagation()
        if (!moreMenu) return
        moreMenu.hidden = !moreMenu.hidden
      })
    }
    doc().addEventListener('click', (e) => {
      if (moreMenu && !moreMenu.hidden && moreWrap2 && !moreWrap2.contains(e.target)) hideMoreMenu()
    })

    const doneClose = byId('done-close')
    if (doneClose) {
      doneClose.addEventListener('click', () => {
        const m = byId('done-modal')
        if (m) m.hidden = true
      })
    }

    const doneWrong = byId('done-wrong')
    if (doneWrong) {
      doneWrong.addEventListener('click', () => {
        const m = byId('done-modal')
        if (m) m.hidden = true
        if (wrongList.length) showCheckMore()
        else setStatus('没有出错的地方')
      })
    }

    $('#btn-save').addEventListener('click', () => {
      save()
      setStatus('已保存（关掉再打开还在）')
    })

    const gridSel = byId('grid-sel')

    function changeGrid(g) {
      if (g === state.grid) return
      // 同样不能用 confirm —— 会被 Electron 吞掉
      // 超出边界的豆直接丢掉，状态栏说清楚丢了几颗
      const kept = new Map()
      for (const [k, v] of state.beads) {
        const [x, y] = k.split(',').map(Number)
        if (x < g && y < g) kept.set(k, v)
      }
      state = P.createState(g)
      state.beads = kept
      template = null
      curPattern = null
      patternSel.value = ''
      if (gridSel) gridSel.value = String(g)
      fit()
      save()
      const lost = Object.keys(state.beads || {}).length
      setStatus('豆盘换成 ' + g + '×' + g + '（超出边界的豆已丢掉）')
    }

    if (gridSel) gridSel.addEventListener('change', () => changeGrid(parseInt(gridSel.value, 10)))

    // ---- 拖图进来变图纸

    // 拖进来的图可能是几千万像素 —— 直接丢给主线程 drawImage 会卡死整个界面。
    // createImageBitmap 在后台线程解码，还能当场缩到 512 以内。
    const MAX_SIDE = 512

    function loadImageFromFile(file) {
      if (!file || !/^image\//.test(file.type)) {
        return Promise.reject(new Error('不是图片文件'))
      }
      // 太大的文件先劝退 —— 几十兆的图转出来也就是几十颗豆，不值当
      if (file.size > 30 * 1024 * 1024) {
        return Promise.reject(new Error('这张图太大了（超过 30 MB），换一张小点的'))
      }

      if (typeof createImageBitmap === 'function') {
        return createImageBitmap(file, {
          resizeWidth: MAX_SIDE,
          resizeHeight: MAX_SIDE,
          resizeQuality: 'high',
        }).catch(() => {
          // 有的浏览器不认 resize 参数 —— 退回普通解码，再自己缩
          return createImageBitmap(file)
        })
      }

      // 老浏览器兜底
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file)
        const img = new Image()
        img.onload = () => {
          URL.revokeObjectURL(url)
          resolve(img)
        }
        img.onerror = () => {
          URL.revokeObjectURL(url)
          reject(new Error('这张图打不开'))
        }
        img.src = url
      })
    }

    // 下一帧再干活 —— 让「正在转…」这行字来得及画出来
    // 二次确认（不用原生 confirm —— Electron 里会被吞掉，按钮就变成「点了没反应」）
    const armed = {}
    function armConfirm(key, label) {
      const now = Date.now()
      if (armed[key] && now - armed[key] < 3000) {
        delete armed[key]
        return true // 已经确认过，放行
      }
      armed[key] = now
      setStatus('再点一次' + label + '（3 秒内有效）')
      setTimeout(() => {
        if (armed[key] && Date.now() - armed[key] >= 3000) delete armed[key]
      }, 3200)
      return false
    }

    // 让出一帧：先让状态栏的字画出来，再把值原样传下去
    // ⚠ 一定要把 v 传回去 —— 不传的话下一环拿到 undefined（本鱼踩过）
    function nextTick(v) {
      return new Promise((r) => setTimeout(() => r(v), 0))
    }

    // 把一张图转成图纸 —— 选图按钮走这条路
    // 注意：这里不能有 confirm()。DSH 是 Electron，confirm 常被吞掉返回 false，
    // 一返回 false 整个流程就静默结束，界面看起来像「点了没反应」。
    function convertFileToPattern(file) {
      if (!file) {
        setStatus('没拿到文件')
        return
      }
      setStatus('正在读图（' + Math.round(file.size / 1024) + ' KB）…')
      loadImageFromFile(file)
        .then(nextTick)
        .then((img) => {
          if (!img) {
            setStatus('转图纸失败：图片没解开（浏览器没给出图）')
            return
          }
          const grid = state.grid
          const iw = img.width || img.naturalWidth || 0
          const ih = img.height || img.naturalHeight || 0
          setStatus('读到了 ' + iw + '×' + ih + '，正在算 ' + grid + '×' + grid + ' 的图纸…')
          const colorSel = byId('img-colors')
          const whiteChk = byId('img-dropwhite')
          const beads = imageToPattern(img, grid, {
            maxColors: colorSel ? Number(colorSel.value) || 0 : 0,
            dropWhite: whiteChk ? whiteChk.checked : true,
          })
          if (!beads.length) {
            setStatus('这张图转出来是空的 —— 可能整张都是白底，或者主体太小')
            return
          }
          applyPatternObj({
            name: '我的图（' + grid + '×' + grid + '）',
            grid: grid,
            beads: beads,
            level: 'DIY',
          })
          paint()
          save()
          setStatus('图纸换好了：' + beads.length + ' 颗豆。按「检查」可以看错了几颗。')
        })
        .catch((err) => {
          const msg = err && err.message ? err.message : String(err)
          setStatus('转图纸失败：' + msg)
          console.error('[pindou] 转图纸失败', err)
        })
    }

    // 主路径：选一张图（不产生拖拽事件，宿主完全碰不到）
    const pickInput = byId('pick-img')
    if (pickInput) {
      pickInput.addEventListener('change', () => {
        const f = pickInput.files && pickInput.files[0]
        pickInput.value = '' // 同一张图选两次也要能触发
        convertFileToPattern(f)
      })
    }


    // 拖拽功能已移除：插件活在宿主页面里，宿主的全屏拖放遮罩会先接住，
    // 遮罩卡住时整页像死机。选图只用上面的按钮，不碰任何拖拽事件。

    // ⚠ 不要在这里挂 window 级的 dragover/drop。
    // 插件活在宿主的页面里，宿主自己有一个全屏拖放遮罩；
    // 两条全局监听会一直跟它抢事件，遮罩卡住时整页就像死机。
    // 拖放只在本面板内部接（下面 box 的那两个监听就够了）。

    // ---- 另存为：无网格 PNG + 用色报告

    function colorUsage() {
      // 有图纸：按图纸算（没放的地方也算进去，那才是「这一盘要用的颜色」）
      // 没图纸：只算实际放下去的豆
      const usage = new Map()
      // ⚠ state.beads 里存的是**十六进制**，图纸里存的是**色号** —— 都得先统一成色号
      if (template) {
        for (const [k, id] of template) {
          const mineHex = state.beads.get(k)
          const useId = mineHex ? idOfHex(mineHex) : id
          usage.set(useId, (usage.get(useId) || 0) + 1)
        }
      } else {
        for (const [, hex] of state.beads) {
          const useId = idOfHex(hex)
          usage.set(useId, (usage.get(useId) || 0) + 1)
        }
      }
      const rows = []
      for (const [id, n] of usage) {
        const c = P.PALETTE.find((p) => p.id === id)
        rows.push({ id: id, name: c ? c.name : '?', hex: c ? c.hex : '#000', count: n })
      }
      rows.sort((a, b) => b.count - a.count)
      return rows
    }

    function exportPNG() {
      if (!state.beads.size) return setStatus('豆盘是空的，没什么可存的')

      const CELL = 20
      const GAP = 2
      const n = state.grid
      const size = n * CELL + 40
      const c = doc().createElement('canvas')
      const dpr = 1
      c.width = size * dpr
      c.height = size * dpr
      const ctx = c.getContext('2d')

      // 米白底，不放网格
      ctx.fillStyle = '#F4F0E6'
      ctx.fillRect(0, 0, size, size)

      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const hex = state.beads.get(P.KEY(x, y))
          if (!hex) continue
          const cx = 20 + x * CELL
          const cy = 20 + y * CELL
          const s = CELL - GAP
          const mode = state.modeOf.get(P.KEY(x, y)) || null
          const M = mode ? P.IRON_MODES[mode] : null
          const r = M ? (s / 2) * M.radius : (s / 2) * 0.5
          const rr = Math.max(0, Math.min(r, s / 2))
          ctx.beginPath()
          ctx.moveTo(cx + rr, cy)
          ctx.lineTo(cx + s - rr, cy)
          ctx.quadraticCurveTo(cx + s, cy, cx + s, cy + rr)
          ctx.lineTo(cx + s, cy + s - rr)
          ctx.quadraticCurveTo(cx + s, cy + s, cx + s - rr, cy + s)
          ctx.lineTo(cx + rr, cy + s)
          ctx.quadraticCurveTo(cx, cy + s, cx, cy + s - rr)
          ctx.lineTo(cx, cy + rr)
          ctx.quadraticCurveTo(cx, cy, cx + rr, cy)
          ctx.closePath()
          ctx.fillStyle = hex
          ctx.fill()
          if (M && M.hole > 0.01) {
            ctx.beginPath()
            ctx.arc(cx + s / 2, cy + s / 2, s * M.hole, 0, Math.PI * 2)
            ctx.fillStyle = 'rgba(0,0,0,0.15)'
            ctx.fill()
          }
        }
      }

      const stamp = new Date()
      const pad = (v) => (v < 10 ? '0' + v : '' + v)
      const fname =
        '拼豆_' + n + 'x' + n + '_' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
        '_' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + '.png'

      c.toBlob((blob) => {
        if (!blob) return setStatus('导出失败')
        const a = doc().createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = fname
        doc().body.appendChild(a)
        a.click()
        setTimeout(() => {
          URL.revokeObjectURL(a.href)
          a.remove()
        }, 1500)
      }, 'image/png')

      // 用色报告
      const rows = colorUsage()
      const total = rows.reduce((a, b) => a + b.count, 0)
      const box2 = byId('report')
      if (box2) {
        box2.innerHTML = ''
        const h = doc().createElement('div')
        h.className = 'rep-head'
        h.textContent = '这一盘用了 ' + rows.length + ' 种颜色，共 ' + total + ' 颗豆'
        box2.appendChild(h)

        for (const r of rows) {
          const line = doc().createElement('div')
          line.className = 'rep-row'
          const sw = doc().createElement('span')
          sw.className = 'rep-sw'
          sw.style.background = r.hex
          const nm = doc().createElement('span')
          nm.className = 'rep-name'
          nm.textContent = r.name + ' H' + r.id
          const ct = doc().createElement('span')
          ct.className = 'rep-count'
          ct.textContent = r.count + ' 颗'
          line.appendChild(sw)
          line.appendChild(nm)
          line.appendChild(ct)
          box2.appendChild(line)
        }
        box2.hidden = false
        const rc = byId("report-card")
        if (rc) rc.hidden = false
      }

      // 算一遍还原度（有图纸才算得出来）
      const res = template ? doCheck(true) : null

      // 报告卡顶部补一行还原度
      if (box2 && box2.firstChild) {
        const line = doc().createElement('div')
        line.className = 'rep-pct'
        line.textContent = res
          ? '还原度 ' + res.pct + '%　对了 ' + res.right + '/' + res.total + ' 颗'
          : '自由拼，没有图纸可以对照'
        box2.insertBefore(line, box2.firstChild)
      }

      showDoneModal(fname, rows, total, res)
      setStatus('存好了（' + fname + '）。')
    }

    // ---- 「这一盘完成了」窗口

    function showDoneModal(fname, rows, total, res) {
      const modal = byId('done-modal')
      if (!modal) return

      const set = (id, text) => {
        const el = byId(id)
        if (el) el.textContent = text
      }

      set('done-title', res ? '这一盘完成了' : '存好了')
      set('done-file', fname)

      if (res) {
        set('done-pct', '还原度 ' + res.pct + '%')
        const wrong = res.total - res.right
        set(
          'done-sub',
          '对了 ' + res.right + ' / ' + res.total + ' 颗' + (wrong ? '　错了 ' + wrong + ' 处' : '　一颗不差'),
        )
        const pctBar = byId('done-bar')
        if (pctBar) pctBar.style.width = res.pct + '%'
        const btnWrong = byId('done-wrong')
        if (btnWrong) btnWrong.hidden = wrong === 0
        set('done-colors-head', '这一盘用了 ' + rows.length + ' 种颜色，共 ' + total + ' 颗豆')
      } else {
        set('done-pct', '自由拼')
        set('done-sub', '没选图纸，所以没有还原度')
        const pctBar = byId('done-bar')
        if (pctBar) pctBar.style.width = '100%'
        const btnWrong = byId('done-wrong')
        if (btnWrong) btnWrong.hidden = true
        set('done-colors-head', '这一盘用了 ' + rows.length + ' 种颜色，共 ' + total + ' 颗豆')
      }

      const list = byId('done-colors')
      if (list) {
        list.innerHTML = ''
        for (const r of rows) {
          const line = doc().createElement('div')
          line.className = 'rep-row'
          const sw = doc().createElement('span')
          sw.className = 'rep-sw'
          sw.style.background = r.hex
          const nm = doc().createElement('span')
          nm.className = 'rep-name'
          nm.textContent = r.name + ' H' + r.id
          const ct = doc().createElement('span')
          ct.className = 'rep-count'
          ct.textContent = r.count + ' 颗'
          line.appendChild(sw)
          line.appendChild(nm)
          line.appendChild(ct)
          list.appendChild(line)
        }
      }

      modal.hidden = false
    }

    // ---- 撤销的扩展菜单

    const more = $('#undo-more')
    const moreWrap = $('#undo-more-wrap')

    function showMore() {
      more.hidden = false
      moreWrap.classList.add('open')
    }
    function hideMore() {
      more.hidden = true
      moreWrap.classList.remove('open')
    }

    $('#btn-undo-more').addEventListener('click', (e) => {
      e.stopPropagation()
      if (more.hidden) showMore()
      else hideMore()
    })

    doc().addEventListener('click', (e) => {
      if (!more.hidden && !moreWrap.contains(e.target)) hideMore()
      if (checkMore && !checkMore.hidden && checkWrap && !checkWrap.contains(e.target)) hideCheckMore()
    })

    // ---- 启动

    renderPatternOptions()
    if (state.__curPattern) {
      applyPatternObj(state.__curPattern)
    } else if (state.__patternName) {
      patternSel.value = state.__patternName
      applyPattern(state.__patternName)
    }
    if (gridSel) gridSel.value = String(state.grid)
    renderPalette('')
    resize()
    fit()
    setStatus('滚轮缩放 · 右键拖动 · Shift+点擦豆')
    renderWorks()

    window.addEventListener('resize', () => {
      resize() // 里面已经会重新 fit + paint
    })

    // 面板展开有个过程：boot 那一刻量到的宽度往往还很小。
    // 头一秒多量几次，等布局稳了再交给 ResizeObserver。
    let settleN = 0
    const settleTick = () => {
      resize()
      if (++settleN < 15) requestAnimationFrame(settleTick)
    }
    requestAnimationFrame(settleTick)

    // 面板被打开的那一瞬间容器是 0 宽 —— 靠 window.resize 永远等不到。
    // 用 ResizeObserver 盯住它自己，一变就重量一次。
    if (typeof ResizeObserver !== 'undefined' && box) {
      let lastW = 0
      let lastH = 0
      const ro = new ResizeObserver((entries) => {
        for (const en of entries) {
          const cr = en.contentRect
          if (!cr) continue
          if (Math.abs(cr.width - lastW) < 2 && Math.abs(cr.height - lastH) < 2) continue
          lastW = cr.width
          lastH = cr.height
          resize()
        }
      })
      ro.observe(box)
    }
  }

  function showError(e) {
    const msg = (e && e.stack ? e.stack : String(e)) || '未知错误'
    console.error('[pindou]', e)
    const box = doc().createElement('pre')
    box.style.cssText =
      'position:fixed;left:0;right:0;top:0;z-index:9999;margin:0;padding:12px 16px;' +
      'background:#8B1A1A;color:#fff;font:12px/1.5 ui-monospace,Consolas,monospace;' +
      'max-height:60vh;overflow:auto;white-space:pre-wrap'
    box.textContent = '拼豆豆出错了（把这段截图给大肥鱼）：\n\n' + msg
    doc().body.appendChild(box)
  }

  function safeBoot() {
    try {
      boot()
    } catch (e) {
      showError(e)
    }
  }

  // 不监听全局 error —— 那会把 DSH 里别人的错误也报成「拼豆豆出错了」
  // （网页版要排查时，看 Console 里的 [pindou] 就行）

  // 对外暴露 —— 插件壳自己决定什么时候挂、挂到哪儿
  window.PindouUI = {
    mount: function (root) {
      try {
        boot(root || document)
      } catch (e) {
        showError(e)
      }
    },
  }

  // 网页版：页面上有 #board 就自动开
  function autoBoot() {
    if (!document.querySelector('#board')) return
    safeBoot()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoBoot)
  else autoBoot()
})(window)
