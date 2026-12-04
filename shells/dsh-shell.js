/**
 * DSH 小游戏盒子 —— 插件壳（纯 DOM 版）
 *
 * 为什么不用 React 渲染：
 *   之前用 React + Portal，但 react-dom 在这个插件里不一定能 require 到；
 *   拿不到 Portal 就退回原位渲染 → 被塞进带 transform 的容器 →
 *   position:fixed 失效、被 DSH 标题栏和别的浮窗压住、点不到。
 *
 * 现在：apply() 里直接 createElement 建一个全屏透明容器挂到 body，
 * 自己注样式、自己处理开关和拖动。React 只负责「不渲染」的那部分。
 */

const PLUGIN_ID = 'dsh-pindou'

window.__ModuleLoader__.load({
  id: PLUGIN_ID,
  factory: (require) => {
    const module = { exports: {} }

    const GAMES = __PINDOU_GAMES__

    // ------------------------------------------------------------------ 样式

    const shellCss = `
      #dsh-games-root {
        position: fixed;
        inset: 0;
        z-index: 99990;
        pointer-events: none;
        font-family: "Microsoft YaHei UI", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
      }
      #dsh-games-root * { box-sizing: border-box; }

      .pd-fab {
        position: absolute;
        right: 22px;
        bottom: 92px;
        height: 54px;
        min-width: 54px;
        border-radius: 27px;
        border: 1px solid rgba(0,0,0,0.14);
        background: #fff;
        box-shadow: 0 6px 22px rgba(0,0,0,0.24);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 0 17px 0 15px;
        pointer-events: auto;
        transition: transform .12s ease, background .12s, border-color .12s;
      }
      .pd-fab:hover { transform: translateY(-2px) scale(1.03); }
      .pd-fab.open { background: #4c86e0; border-color: #4c86e0; }
      .pd-fab-ico { font-size: 17px; line-height: 1; }
      .pd-fab-txt {
        font-size: 13px; font-weight: 600; letter-spacing: 0.6px;
        color: #1e222c; white-space: nowrap;
      }
      .pd-fab.open .pd-fab-txt { color: #fff; }

      .pd-panel {
        position: absolute;
        background: #fff;
        border-radius: 14px;
        box-shadow: 0 18px 60px rgba(0,0,0,0.36);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        border: 1px solid rgba(0,0,0,0.1);
        pointer-events: auto;
      }
      .pd-panel[hidden] { display: none; }

      .pd-head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        background: linear-gradient(#f7f9fd, #eef2f8);
        border-bottom: 1px solid rgba(0,0,0,0.08);
        cursor: move;
        user-select: none;
        flex: 0 0 auto;
      }
      .pd-dots { font-size: 13px; color: #b8bec9; letter-spacing: 1px; }
      .pd-title {
        font-size: 12.5px; font-weight: 600; color: #1e222c;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        max-width: 340px;
      }
      .pd-grip { flex: 1 1 auto; }
      .pd-head button {
        font: inherit; font-size: 12px; line-height: 1;
        padding: 4px 9px; border-radius: 7px;
        border: 1px solid rgba(0,0,0,0.11);
        background: #fff; cursor: pointer; color: #444;
      }
      .pd-head button:hover { background: #eef1f6; }
      .pd-head button[hidden] { display: none; }
      .pd-x { font-size: 14px !important; padding: 3px 10px !important; }

      .pd-body {
        flex: 1 1 auto; overflow: auto; -webkit-overflow-scrolling: touch;
        position: relative; background: #fff;
      }
      .pd-host { display: block; width: 100%; height: 100%; }

      .pd-list { padding: 5px 6px 4px; }
      .pd-list-h {
        font-size: 10.5px; color: #9aa0a6; margin: 3px 0 3px; padding: 0 8px;
        letter-spacing: 0.3px;
      }
      .pd-rows { display: flex; flex-direction: column; gap: 0; }
      .pd-row {
        display: flex; align-items: center; gap: 8px; width: 100%;
        border: 0; background: transparent; padding: 7px 9px;
        border-radius: 6px; cursor: pointer; font: inherit;
        font-size: 12.5px; color: #1e222c; text-align: left;
        transition: background .1s;
      }
      .pd-row:hover { background: #eef1f6; }
      .pd-row-name { flex: 1 1 auto; }
      .pd-row-arrow { color: #c8ccd4; font-size: 10px; }

      .pd-preview {
        position: absolute; width: 190px; height: 190px;
        border-radius: 9px; overflow: hidden;
        box-shadow: 0 10px 34px rgba(0,0,0,0.34);
        border: 1px solid rgba(0,0,0,0.12);
        background: #F4F0E6; pointer-events: none;
        opacity: 0; transition: opacity .12s ease;
      }
      .pd-preview.show { opacity: 1; }
      .pd-preview[hidden] { display: none; }
      .pd-preview img { display: block; width: 100%; height: 100%; object-fit: cover; }

      .pd-foot {
        font-size: 10px; color: #b0b5bd; padding: 5px 12px 3px;
        line-height: 1.5; border-top: 1px solid rgba(0,0,0,0.05);
        margin-top: 4px;
      }

      .pd-empty { font-size: 12px; color: #8a8f99; padding: 20px 4px; }

      /* ---- 右键菜单（悬浮窗管理）---- */
      .pd-ctx {
        position: fixed; z-index: 100000; min-width: 176px;
        background: #fff; border-radius: 9px; padding: 5px;
        box-shadow: 0 12px 40px rgba(0,0,0,0.3);
        border: 1px solid rgba(0,0,0,0.1);
        font-family: "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif;
      }
      .pd-ctx[hidden] { display: none; }
      .pd-ctx-head {
        font-size: 10.5px; color: #9aa0a6; padding: 3px 9px 5px;
        letter-spacing: 0.3px;
      }
      .pd-ctx-row {
        display: flex; align-items: center; gap: 8px; width: 100%;
        border: 0; background: transparent; padding: 7px 9px;
        border-radius: 6px; cursor: pointer; font: inherit;
        font-size: 12.5px; color: #1e222c; text-align: left;
      }
      .pd-ctx-row:hover { background: #eef1f6; }
      .pd-ctx-name { flex: 1 1 auto; }
      .pd-ctx-state { font-size: 10.5px; color: #4c86e0; }
      /* 已隐藏：整行暗淡 —— 一眼看出谁被藏了 */
      .pd-ctx-row.off { opacity: 0.42; }
      .pd-ctx-row.off .pd-ctx-name { color: #8a8f99; }
      .pd-ctx-row.off .pd-ctx-state { color: #8a8f99; }
      .pd-ctx-empty { font-size: 11.5px; color: #a3a8b1; padding: 6px 9px 8px; }
      .pd-ctx-reset { margin-top: 4px; border-top: 1px solid rgba(0,0,0,0.05); border-radius: 0 0 6px 6px; }
      .pd-ctx-reset .pd-ctx-name { color: #4c86e0; }
      .pd-ctx-pick { margin-top: 4px; }
      .pd-ctx-pick .pd-ctx-name { color: #4c86e0; }

      /* 选择模式的高亮框 */
      .pd-pick-box {
        position: fixed; z-index: 200001; pointer-events: none;
        border: 2px solid #4c86e0; background: rgba(76,134,224,0.12);
        border-radius: 4px; box-sizing: border-box;
      }
      .pd-pick-box[hidden] { display: none; }
      .pd-ctx-foot {
        font-size: 10px; color: #b0b5bd; padding: 6px 9px 3px;
        border-top: 1px solid rgba(0,0,0,0.05); margin-top: 4px;
      }
      .pd-err { color: #8B1A1A; font-size: 12px; padding: 16px; white-space: pre-wrap; }
    `

    const loaded = {}

    function ensureGameLoaded(game) {
      if (loaded[game.id] === true) return true
      try {
        // eslint-disable-next-line no-new-func
        new Function(game.src)()
        loaded[game.id] = true
        return true
      } catch (e) {
        console.error('[dsh-games] 游戏脚本执行失败：' + game.id, e)
        loaded[game.id] = 'error: ' + (e && e.message ? e.message : String(e))
        return false
      }
    }

    /**
     * 把一个游戏挂到 host 上。
     *
     * 约定：每个游戏的脚本运行后往
     *   window.__DSH_GAMES__[id] = function (root) { ... }
     * 注册自己的挂载函数，root 是一个 ShadowRoot。
     *
     * 拼豆豆是早期写的，用的是 window.PindouUI.mount —— 留作兜底。
     */
    function mountGame(game, shadow) {
      if (!ensureGameLoaded(game)) {
        const err = document.createElement('div')
        err.className = 'pd-err'
        err.textContent = '这个游戏没加载起来：\n' + String(loaded[game.id])
        shadow.appendChild(err)
        return
      }

      const reg = window.__DSH_GAMES__ || {}
      const fn = reg[game.id]

      if (typeof fn === 'function') {
        try {
          return fn(shadow) // 游戏会返回一个清理函数 —— 必须留住
        } catch (e) {
          console.error('[dsh-games] 挂载失败：' + game.id, e)
          const err = document.createElement('div')
          err.className = 'pd-err'
          err.textContent = '挂载失败：\n' + (e && e.stack ? e.stack : String(e))
          shadow.appendChild(err)
          return
        }
      }

      // 兜底：拼豆豆的旧接口
      if (window.PindouUI && typeof window.PindouUI.mount === 'function') {
        return window.PindouUI.mount(shadow)
      }

      const err = document.createElement('div')
      err.className = 'pd-err'
      err.textContent =
        '这个游戏没有注册挂载函数。\n约定：脚本运行后往 window.__DSH_GAMES__["' +
        game.id +
        '"] 放一个 function(root){}。'
      shadow.appendChild(err)
    }

    // ------------------------------------------------------------------ 建界面

    const PANEL_W = 860
    const PANEL_H = 700

    function buildWidget() {
      if (document.getElementById('dsh-games-root')) return

      if (!document.getElementById('dsh-games-shell-css')) {
        const st = document.createElement('style')
        st.id = 'dsh-games-shell-css'
        st.textContent = shellCss
        document.head.appendChild(st)
      }

      const root = document.createElement('div')
      root.id = 'dsh-games-root'
      document.body.appendChild(root)

      const fab = document.createElement('button')
      fab.className = 'pd-fab'
      fab.title = '摸鱼 · 点开小游戏 / 按住可拖动 / 右键归位'

      const fabIco = document.createElement('span')
      fabIco.className = 'pd-fab-ico'
      fabIco.textContent = '🎮'

      const fabTxt = document.createElement('span')
      fabTxt.className = 'pd-fab-txt'
      fabTxt.textContent = '摸鱼'

      fab.appendChild(fabIco)
      fab.appendChild(fabTxt)
      root.appendChild(fab)

      // ---- 🎮 可以拖走（万一挡住你要点的东西）
      const FAB_POS_KEY = 'dsh-games-fab-pos'
      let fabPos = null
      try {
        const raw = localStorage.getItem(FAB_POS_KEY)
        if (raw) {
          const o = JSON.parse(raw)
          if (o && typeof o.x === 'number' && typeof o.y === 'number') fabPos = o
        }
      } catch (_) {}

      function applyFabPos() {
        if (!fabPos) {
          fab.style.left = ''
          fab.style.top = ''
          fab.style.right = '22px'
          fab.style.bottom = '92px'
          return
        }
        const maxX = window.innerWidth - 60
        const maxY = window.innerHeight - 60
        const x = Math.min(maxX, Math.max(4, fabPos.x))
        const y = Math.min(maxY, Math.max(4, fabPos.y))
        fab.style.right = 'auto'
        fab.style.bottom = 'auto'
        fab.style.left = x + 'px'
        fab.style.top = y + 'px'
      }
      applyFabPos()

      let fabDrag = null
      let fabMoved = false

      fab.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return
        const r = fab.getBoundingClientRect()
        fabDrag = { dx: e.clientX - r.left, dy: e.clientY - r.top }
        fabMoved = false
        try {
          fab.setPointerCapture(e.pointerId)
        } catch (_) {}
      })

      fab.addEventListener('pointermove', (e) => {
        if (!fabDrag) return
        const x = Math.min(window.innerWidth - 60, Math.max(4, e.clientX - fabDrag.dx))
        const y = Math.min(window.innerHeight - 60, Math.max(4, e.clientY - fabDrag.dy))
        if (Math.abs(x - fab.offsetLeft) > 3 || Math.abs(y - fab.offsetTop) > 3) fabMoved = true
        fab.style.right = 'auto'
        fab.style.bottom = 'auto'
        fab.style.left = x + 'px'
        fab.style.top = y + 'px'
      })

      fab.addEventListener('pointerup', (e) => {
        if (!fabDrag) return
        fabDrag = null
        try {
          fab.releasePointerCapture(e.pointerId)
        } catch (_) {}
        if (fabMoved) {
          fabPos = { x: fab.offsetLeft, y: fab.offsetTop }
          try {
            localStorage.setItem(FAB_POS_KEY, JSON.stringify(fabPos))
          } catch (_) {}
        }
      })

      // 右键：回到右下角
      fab.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        fabPos = null
        try {
          localStorage.removeItem(FAB_POS_KEY)
        } catch (_) {}
        applyFabPos()
      })

      window.addEventListener('resize', applyFabPos)

      const panel = document.createElement('div')
      panel.className = 'pd-panel'
      panel.hidden = true
      root.appendChild(panel)

      // 标题栏
      const head = document.createElement('div')
      head.className = 'pd-head'
      panel.appendChild(head)

      const dots = document.createElement('span')
      dots.className = 'pd-dots'
      dots.textContent = '⠿'
      head.appendChild(dots)

      const backBtn = document.createElement('button')
      backBtn.textContent = '← 返回'
      backBtn.hidden = true
      head.appendChild(backBtn)

      const title = document.createElement('span')
      title.className = 'pd-title'
      title.textContent = '小游戏'
      head.appendChild(title)

      const grip = document.createElement('span')
      grip.className = 'pd-grip'
      head.appendChild(grip)

      const closeBtn = document.createElement('button')
      closeBtn.className = 'pd-x'
      closeBtn.title = '收起'
      closeBtn.textContent = '×'
      head.appendChild(closeBtn)

      const body = document.createElement('div')
      body.className = 'pd-body'
      panel.appendChild(body)

      // 悬停预览小图（挂在 root 上，浮在面板旁边）
      const previewBox = document.createElement('div')
      previewBox.className = 'pd-preview'
      previewBox.hidden = true
      const previewImg = document.createElement('img')
      previewImg.alt = ''
      previewBox.appendChild(previewImg)
      root.appendChild(previewBox)

      const PV = 200

      function showPreview(g, rowEl) {
        if (!g || !g.preview) return
        previewImg.src = g.preview
        previewBox.hidden = false

        const pr = panel.getBoundingClientRect()
        const rr = rowEl.getBoundingClientRect()

        let left = pr.right + 10
        if (left + PV > window.innerWidth - 8) left = pr.left - PV - 10
        if (left < 8) left = Math.max(8, window.innerWidth - PV - 8)

        let top = rr.top - 6
        if (top + PV > window.innerHeight - 8) top = window.innerHeight - PV - 8
        if (top < 8) top = 8

        previewBox.style.left = left + 'px'
        previewBox.style.top = top + 'px'
        requestAnimationFrame(function () {
          previewBox.classList.add('show')
        })
      }

      function hidePreview() {
        previewBox.classList.remove('show')
        setTimeout(function () {
          if (!previewBox.classList.contains('show')) previewBox.hidden = true
        }, 140)
      }

      // 两种尺寸：列表模式窄小（随内容），游戏模式按游戏画布比例开
      const HEAD_H = 42 // 标题栏大约这么高

      function setSize(mode, game) {
        if (mode === 'list') {
          panel.style.width = '248px'
          panel.style.height = 'auto'
          panel.style.maxHeight = Math.max(200, window.innerHeight - 220) + 'px'
          return
        }

        // 游戏声明了画布尺寸（比如 520×680）→ 面板就按这个比例开
        // 这样画布正好填满，既不裁掉上下，也不留白边
        if (game && game.w && Number(game.h)) {
          const ratio = Number(game.w) / Number(game.h)
          const availH = Math.max(360, window.innerHeight - 150)
          const availW = Math.max(320, window.innerWidth - 80)
          let bodyH = Math.min(PANEL_H - HEAD_H, availH - HEAD_H)
          let bodyW = Math.round(bodyH * ratio)
          if (bodyW > availW) {
            bodyW = availW
            bodyH = Math.round(bodyW / ratio)
          }
          panel.style.width = bodyW + 'px'
          panel.style.height = bodyH + HEAD_H + 'px'
          panel.style.maxHeight = 'none'
          return
        }

        // 没标尺寸的（拼豆豆是自适应布局）→ 原来的大面板
        panel.style.width = Math.min(PANEL_W, Math.max(560, window.innerWidth - 80)) + 'px'
        panel.style.height = Math.min(PANEL_H, Math.max(420, window.innerHeight - 230)) + 'px'
        panel.style.maxHeight = 'none'
      }

      // 默认位置：贴着 🎮 摆（🎮 拖到哪儿，面板就在哪儿附近出现）
      function placeDefault() {
        const w = panel.offsetWidth || 248
        const h = panel.offsetHeight || 160
        const fr = fab.getBoundingClientRect()
        // 默认：面板底边对齐 🎮 上方，右边对齐 🎮 右边
        let left = fr.right - w
        if (left < 8) left = 8
        if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8
        let top = fr.top - h - 10
        if (top < 8) top = Math.min(window.innerHeight - h - 8, fr.bottom + 10)
        if (top < 8) top = 8
        panel.style.left = left + 'px'
        panel.style.top = top + 'px'
      }

      // 当前挂着的游戏的清理函数 —— 关面板 / 换游戏时必须叫它，
      // 否则游戏的 requestAnimationFrame 会在后台一直跑（声音也一直在响）
      let currentCleanup = null

      function stopCurrentGame() {
        if (typeof currentCleanup === 'function') {
          try {
            currentCleanup()
          } catch (_) {}
        }
        currentCleanup = null
      }

      // 上次玩的是哪个游戏 —— 记着，重开面板直接回去
      const LAST_GAME_KEY = 'pindou.lastGame.v1'
      let lastGameId = null
      try {
        lastGameId = localStorage.getItem(LAST_GAME_KEY) || null
      } catch (_) {}

      function findGame(id) {
        if (!id) return null
        for (const g of GAMES) if (g.id === id) return g
        return null
      }

      // Esc 关面板（摸鱼盒子）
      // 捕获阶段抢在宿主前面；面板没开就把 Esc 还回去
      window.addEventListener(
        'keydown',
        function (e) {
          if (e.key !== 'Escape') return
          if (panel.hidden) return
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
        },
        true,
      )

      function setOpen(v) {
        panel.hidden = !v
        fab.classList.toggle('open', v)
        fabIco.textContent = v ? '×' : '🎮'
        if (v) {
          // 上次在玩某个游戏 → 直接回到它（用游戏尺寸，不会变窄）
          const g = findGame(lastGameId)
          if (g) {
            openGame(g)
          } else {
            setSize('list')
            placeDefault()
          }
        } else {
          hidePreview()
          stopCurrentGame() // 关了就是关了 —— 别让游戏在后台继续跑
        }
      }

      fab.addEventListener('click', (e) => {
        // 刚才是在拖，不是在点
        if (fabMoved) {
          fabMoved = false
          e.preventDefault()
          e.stopPropagation()
          return
        }
        setOpen(panel.hidden)
      })
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        setOpen(false)
      })

      // 拖动
      let drag = null
      head.addEventListener('pointerdown', (e) => {
        if (e.target === closeBtn || e.target === backBtn) return
        const r = panel.getBoundingClientRect()
        drag = { x0: r.left, y0: r.top, px: e.clientX, py: e.clientY }
        try {
          head.setPointerCapture(e.pointerId)
        } catch (_) {}
      })
      head.addEventListener('pointermove', (e) => {
        if (!drag) return
        const w = panel.offsetWidth
        const nx = Math.min(window.innerWidth - 90, Math.max(90 - w, drag.x0 + e.clientX - drag.px))
        const ny = Math.min(window.innerHeight - 60, Math.max(8, drag.y0 + e.clientY - drag.py))
        panel.style.left = nx + 'px'
        panel.style.top = ny + 'px'
      })
      head.addEventListener('pointerup', (e) => {
        drag = null
        try {
          head.releasePointerCapture(e.pointerId)
        } catch (_) {}
      })

      // 列表
      function showList() {
        backBtn.hidden = true
        lastGameId = null
        try {
          localStorage.removeItem(LAST_GAME_KEY)
        } catch (_) {}
        title.textContent = '小游戏'
        body.innerHTML = ''
        setSize('list')
        placeDefault()

        const wrap = document.createElement('div')
        wrap.className = 'pd-list'

        const h1 = document.createElement('div')
        h1.className = 'pd-list-h'
        h1.textContent = '选一个玩'
        wrap.appendChild(h1)

        const s1 = document.createElement('div')
        s1.className = 'pd-list-s'
        s1.hidden = true
        wrap.appendChild(s1)

        if (!GAMES.length) {
          const e1 = document.createElement('div')
          e1.className = 'pd-empty'
          e1.textContent = '还没装游戏'
          wrap.appendChild(e1)
        } else {
          const rows = document.createElement('div')
          rows.className = 'pd-rows'
          for (const g of GAMES) {
            const c = document.createElement('button')
            c.className = 'pd-row'

            const nm = document.createElement('span')
            nm.className = 'pd-row-name'
            nm.textContent = g.name

            const ar = document.createElement('span')
            ar.className = 'pd-row-arrow'
            ar.textContent = '▸'

            c.appendChild(nm)
            c.appendChild(ar)

            c.addEventListener('click', () => {
              hidePreview()
              openGame(g)
            })
            c.addEventListener('pointerenter', () => showPreview(g, c))
            c.addEventListener('pointerleave', hidePreview)

            rows.appendChild(c)
          }
          wrap.appendChild(rows)
        }

        const foot = document.createElement('div')
        foot.className = 'pd-foot'
        foot.textContent = '等大肥鱼干活的时候随便玩，关掉也不会丢。'
        wrap.appendChild(foot)

        body.appendChild(wrap)
      }

      // 打开一个游戏
      function openGame(g) {
        backBtn.hidden = false
        lastGameId = g.id
        try {
          localStorage.setItem(LAST_GAME_KEY, g.id)
        } catch (_) {}
        setSize('game', g)
        placeDefault()
        title.textContent = g.icon + ' ' + g.name
        body.innerHTML = ''

        const host = document.createElement('div')
        host.className = 'pd-host'
        host.style.height = '100%'
        body.appendChild(host)

        // 换游戏之前，先把上一个停掉（不然它的 rAF 一直在后台跑）
        stopCurrentGame()

        const shadow = host.attachShadow({ mode: 'open' })

        const st = document.createElement('style')
        st.textContent =
          g.css +
          '\n' +
          ':host{display:block;}' +
          '.pindou-root{background:#fff;color:#1e222c;' +
          'font-family:"Microsoft YaHei UI","Microsoft YaHei",system-ui,-apple-system,sans-serif;}' +
          '.pindou-root .app{max-width:none;min-height:0;padding:8px 10px 14px;}' +
          '.pindou-root h1{font-size:15px;margin:0 0 1px;}' +
          '.pindou-root .sub{font-size:11px;margin-bottom:6px;}' +
          '.pindou-root .foot{font-size:10px;margin-top:8px;}'
        shadow.appendChild(st)

        const wrapEl = document.createElement('div')
        wrapEl.className = 'pindou-root'
        wrapEl.innerHTML = g.markup
        shadow.appendChild(wrapEl)

        currentCleanup = mountGame(g, shadow) || null
      }

      backBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        showList()
      })

      showList()

      window.addEventListener('resize', () => {
        if (panel.hidden) return
        const r = panel.getBoundingClientRect()
        if (r.right > window.innerWidth || r.bottom > window.innerHeight) {
          panel.style.left = Math.max(16, window.innerWidth - panel.offsetWidth - 24) + 'px'
          panel.style.top = Math.max(8, window.innerHeight - panel.offsetHeight - 100) + 'px'
        }
      })

      // ---- 右键：悬浮窗管理
      buildFloatingMenu(root, panel, fab)

      console.log('[dsh-games] 🎮 已挂到 body · 游戏 ' + GAMES.length + ' 个')
    }

    // ------------------------------------------------------------------ 悬浮窗管理

    /**
     * 右键 → 列出桌面上所有插件悬浮窗，点一下切显示/隐藏。
     *
     * 为什么要 MutationObserver：
     *   别的插件会自己重渲染，把 display:none 冲掉。
     *   所以本鱼盯着 body，一发现被藏的元素又冒出来，就再按回去。
     */
    const HIDE_KEY = 'dsh-ui-hidden-windows'

    /** 认识的悬浮窗：关键字 → 显示名 */
    const KNOWN = [
      // deepmoyu 的桌宠：一个 0×0 的锚点，内容从里面溢出来
      { key: 'pet-deepmoyu', label: '桌宠', sel: '[data-bd-pet-host]' },
      // dsh-pet 的桌宠：真正的根类名是 .dsh-pet-root
      // （之前写成 [class*="dsh-pet-"]，会匹配到菜单/计分框这些子元素）
      { key: 'pet-dshpet', label: '桌宠（dsh-pet）', sel: '.dsh-pet-root' },
      { key: 'voice', label: '语音模式', sel: '[class*="dshvm"]' },
    ]

    function readHidden() {
      try {
        const raw = localStorage.getItem(HIDE_KEY)
        const arr = raw ? JSON.parse(raw) : []
        // 丢掉上一版兜底扫描留下的 auto:* 记录 —— 那些可能指向 DSH 自己的容器
        // 只保留字符串，别的都不要
        const clean = arr.filter((k) => typeof k === 'string')
        if (clean.length !== arr.length) {
          try {
            localStorage.setItem(HIDE_KEY, JSON.stringify(clean))
          } catch (e2) {}
        }
        return new Set(clean)
      } catch (e) {
        return new Set()
      }
    }

    const PICK_KEY = 'dsh-ui-picked'

    function readPicked() {
      try {
        const raw = localStorage.getItem(PICK_KEY)
        const arr = raw ? JSON.parse(raw) : []
        return Array.isArray(arr) ? arr : []
      } catch (e) {
        return []
      }
    }

    function writePicked(arr) {
      try {
        localStorage.setItem(PICK_KEY, JSON.stringify(arr))
      } catch (e) {}
    }

    /** 给一个元素算一个尽量稳的 CSS 路径 */
    function cssPath(el) {
      const parts = []
      let n = el
      let guard = 0
      while (n && n !== document.body && guard++ < 5) {
        if (n.id) {
          parts.unshift('#' + n.id)
          break
        }
        let s = n.tagName ? n.tagName.toLowerCase() : 'div'
        const cn = typeof n.className === 'string' ? n.className.trim().split(/\s+/)[0] : ''
        if (cn) s += '.' + cn
        parts.unshift(s)
        n = n.parentElement
      }
      return parts.join(' > ')
    }

    function writeHidden(set) {
      try {
        localStorage.setItem(HIDE_KEY, JSON.stringify([...set]))
      } catch (e) {}
    }

    /**
     * 这个元素是不是「DSH 主界面」那种大东西？
     *   有输入框（写作框）或者包着我们自己的摸鱼 → 一律不许碰。
     *
     * 为什么不用尺寸判断：桌宠容器是 0×0 的锚点，量尺寸会漏掉它；
     *                    而主界面是满屏的，两种都不适合用尺寸区分。
     */
    function looksLikeAppShell(el) {
      try {
        if (!el.querySelector) return true
        if (el.querySelector('textarea')) return true
        if (el.querySelector('#dsh-games-root')) return true
        return false
      } catch (e) {
        return true
      }
    }

    /** 扫出现在屏幕上浮着的东西（排除我们自己） */
    function discoverFloating(self) {
      const out = []
      const seen = new Set()

      const labelCount = {}

      function addOne(kv, node, baseKey) {
        if (!node || node === self || seen.has(node)) return
        if (!node.isConnected) return

        // 已经在列表里的元素，它的子孙就不再单列（免得父子都列一遍）
        for (const x of out) {
          if (x.el.contains(node)) return
        }

        // 「DSH 主界面」绝对不碰
        if (looksLikeAppShell(node)) return

        // 同名多个 → 加序号
        const c = (labelCount[kv.label] || 0) + 1
        labelCount[kv.label] = c
        const label = c === 1 ? kv.label : kv.label + '（' + c + '）'
        const key = c === 1 ? baseKey : baseKey + '#' + c

        seen.add(node)
        out.push({ key: key, label: label, el: node })
      }

      for (const kv of KNOWN) {
        // ⚠ 一个 querySelector 只给第一个 —— 桌宠有两个就漏一个。
        //   这里全查出来。
        let list = []
        try {
          list = Array.from(document.querySelectorAll(kv.sel))
        } catch (e) {
          list = []
        }
        // 去掉被别的匹配项包含的（只留最外那层）
        for (const node of list) {
          const insideAnother = list.some((o) => o !== node && o.contains(node))
          if (insideAnother) continue
          addOne(kv, node, kv.key)
        }
      }

      // 兜底扫描 —— 但带一道**硬安全阀**：
      //
      //   只要一个元素占了视口 60% 以上，一律不碰。
      //   主界面必然覆盖满屏 → 永远不会被选中（上次黑屏就是漏了这条，
      //   把 DSH 最外层容器扫进去了）。
      //   浮窗都是小的（桌宠、药丸按钮、小面板）→ 都能被选中。
      const vw = window.innerWidth || 1
      const vh = window.innerHeight || 1
      const BAN = ['dshwv-', 'pd-', 'dsh-games', 'dsh-ctx', 'dsh-toast', '__']
      const names = new Map()

      for (const el of Array.from(document.body.children)) {
        if (el === self || seen.has(el)) continue
        if (el.id === 'dsh-games-shell-css') continue

        const raw = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')
        if (!raw.trim()) continue
        if (BAN.some((p) => raw.indexOf(p) >= 0)) continue

        let cs
        let r
        try {
          cs = getComputedStyle(el)
          r = el.getBoundingClientRect()
        } catch (e) {
          continue
        }
        if (cs.position !== 'fixed' && cs.position !== 'absolute') continue
        if (cs.display === 'none' || cs.visibility === 'hidden') continue
        if (r.width < 12 || r.height < 12) continue

        // ★ 安全阀：是主界面 → 绝不碰
        if (looksLikeAppShell(el)) continue

        const z = parseInt(cs.zIndex, 10)
        if (!(z >= 3000)) continue

        const nm = (el.id || (typeof el.className === 'string' ? el.className.split(' ')[0] : '') || '').trim()
        if (!nm) continue
        // ⚠ 按元素去重，不按名字 —— 同名的第二个也是真的
        for (const x of out) {
          if (x.el.contains(el)) continue
        }
        const c = (names.get(nm) || 0) + 1
        names.set(nm, c)
        const label = c === 1 ? nm : nm + '（' + c + '）'

        seen.add(el)
        out.push({ key: 'auto:' + nm + (c === 1 ? '' : '#' + c), label: label, el: el })
      }

      return out
    }

    function applyHidden() {
      const hidden = readHidden()
      const list = discoverFloating(document.getElementById('dsh-games-root'))
      for (const item of list) {
        const hide = hidden.has(item.key)
        if (hide && item.el.style.display !== 'none') item.el.style.display = 'none'
        if (!hide && item.el.style.display === 'none' && item.el.dataset.pdHidden === '1') {
          item.el.style.display = ''
        }
        item.el.dataset.pdHidden = hide ? '1' : ''
      }
    }

    function buildFloatingMenu(root, panel, fab) {
      // 菜单
      const menu = document.createElement('div')
      menu.className = 'pd-ctx'
      menu.hidden = true
      document.body.appendChild(menu)

      let open = false

      function close() {
        menu.hidden = true
        open = false
      }

      function render() {
        menu.innerHTML = ''
        const head = document.createElement('div')
        head.className = 'pd-ctx-head'
        head.textContent = '悬浮窗'
        menu.appendChild(head)

        const list = discoverFloating(root)
        if (!list.length) {
          const e = document.createElement('div')
          e.className = 'pd-ctx-empty'
          e.textContent = '没有找到别的悬浮窗'
          menu.appendChild(e)
          return
        }

        const hidden = readHidden()
        for (const item of list) {
          const row = document.createElement('button')
          row.className = 'pd-ctx-row'
          const off = hidden.has(item.key)
          if (off) row.classList.add('off')

          const nm = document.createElement('span')
          nm.className = 'pd-ctx-name'
          nm.textContent = item.label

          const st = document.createElement('span')
          st.className = 'pd-ctx-state'
          st.textContent = off ? '已隐藏' : '显示中'

          row.appendChild(nm)
          row.appendChild(st)
          row.addEventListener('click', (ev) => {
            ev.stopPropagation()
            const h = readHidden()
            if (h.has(item.key)) h.delete(item.key)
            else h.add(item.key)
            writeHidden(h)
            applyHidden()
            render()
          })
          menu.appendChild(row)
        }

        // 用户自己点过的窗口
        for (const p of readPicked()) {
          let el = null
          try {
            el = document.querySelector(p.sel)
          } catch (e) {
            el = null
          }
          if (!el) continue
          const row = document.createElement('button')
          row.className = 'pd-ctx-row'
          const off = hidden.has(p.key)
          if (off) row.classList.add('off')

          const nm = document.createElement('span')
          nm.className = 'pd-ctx-name'
          nm.textContent = p.label

          const st = document.createElement('span')
          st.className = 'pd-ctx-state'
          st.textContent = off ? '已隐藏' : '显示中'

          row.appendChild(nm)
          row.appendChild(st)

          // 直接改元素，不经中间层 —— 中间层一出异常，菜单就卡住不动了
          row.addEventListener('click', (ev) => {
            ev.stopPropagation()
            const willHide = !off
            try {
              const h = readHidden()
              if (willHide) h.add(p.key)
              else h.delete(p.key)
              writeHidden(h)
            } catch (e) {
              console.warn('[dsh-games] 写状态失败', e)
            }
            setPicked(p, willHide)
            render()
          })

          // 右键 = 从列表里删掉这一条（点错了用的）
          row.addEventListener('contextmenu', (ev) => {
            ev.preventDefault()
            ev.stopPropagation()
            try {
              writePicked(readPicked().filter((x) => x.key !== p.key))
              const h = readHidden()
              h.delete(p.key)
              writeHidden(h)
            } catch (e) {}
            setPicked(p, false)
            render()
          })

          menu.appendChild(row)
        }

        // ＋ 选一个窗口
        const pick = document.createElement('button')
        pick.className = 'pd-ctx-row pd-ctx-pick'
        const pn = document.createElement('span')
        pn.className = 'pd-ctx-name'
        pn.textContent = '＋ 选一个窗口…'
        pick.appendChild(pn)
        pick.addEventListener('click', (ev) => {
          ev.stopPropagation()
          close()
          startPicking()
        })
        menu.appendChild(pick)

        // 一键复位
        const reset = document.createElement('button')
        reset.className = 'pd-ctx-row pd-ctx-reset'
        const rn = document.createElement('span')
        rn.className = 'pd-ctx-name'
        rn.textContent = '全部显示'
        reset.appendChild(rn)
        reset.addEventListener('click', (ev) => {
          ev.stopPropagation()
          try {
            writeHidden(new Set())
          } catch (e) {}
          // 把之前被藏的都放出来 —— 一个不留
          try {
            document.querySelectorAll('[data-pd-hidden="1"]').forEach((el) => {
              el.style.display = ''
              el.dataset.pdHidden = ''
            })
          } catch (e) {}
          for (const p of readPicked()) setPicked(p, false)
          try {
            applyHidden()
          } catch (e) {}
          render()
        })
        menu.appendChild(reset)

        const foot = document.createElement('div')
        foot.className = 'pd-ctx-foot'
        foot.textContent = '点一下切换 · 亮的是显示中'
        menu.appendChild(foot)
      }

      function showAt(x, y) {
        render()
        menu.hidden = false
        open = true
        const r = menu.getBoundingClientRect()
        const left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x))
        const top = Math.min(window.innerHeight - r.height - 8, Math.max(8, y))
        menu.style.left = left + 'px'
        menu.style.top = top + 'px'
      }

      // ---- 选择模式：鼠标变十字，点谁藏谁
      let picking = false
      let hoverEl = null
      let hoverBox = null

      function startPicking() {
        if (picking) return
        picking = true

        hoverBox = document.createElement('div')
        hoverBox.className = 'pd-pick-box'
        hoverBox.hidden = true
        document.body.appendChild(hoverBox)

        document.documentElement.style.cursor = 'crosshair'

        function onMove(e) {
          const el = document.elementFromPoint(e.clientX, e.clientY)
          if (!el || el === hoverBox) return
          if (el === fab || panel.contains(el) || el.closest('.pd-ctx')) return
          hoverEl = el
          const r = el.getBoundingClientRect()
          hoverBox.hidden = false
          hoverBox.style.left = r.left + 'px'
          hoverBox.style.top = r.top + 'px'
          hoverBox.style.width = r.width + 'px'
          hoverBox.style.height = r.height + 'px'
        }

        function onPick(e) {
          e.preventDefault()
          e.stopPropagation()
          const el = hoverEl
          stop()
          if (!el) return

          // ★ 最后一道闸：主界面不接受，你亲手点也不行。
          //   不然藏了它、记录还会持久化，重启继续黑屏 —— 就是「诈尸」。
          if (looksLikeAppShell(el)) {
            alert('这个是 DSH 主界面，不能藏。\n\n请点那个浮着的小窗口本身。')
            return
          }

          // 本鱼自己和 DSH 的内部件也不接 —— 点了也当没点
          const raw = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')
          if (['dshwv-', 'pd-', 'dsh-games', 'dsh-ctx', 'dsh-toast'].some((p) => raw.indexOf(p) >= 0)) {
            alert('这一块是 DSH 自己的界面（不是插件浮窗），藏了会出问题。\n\n请点那个浮着的小窗口本身。')
            return
          }
          const sel = cssPath(el)
          const label = (el.id || (typeof el.className === 'string' ? el.className.split(' ')[0] : '') || '窗口').trim()
          const list = readPicked()
          const key = 'pick:' + sel
          if (!list.some((x) => x.key === key)) {
            list.push({ key: key, sel: sel, label: label })
            writePicked(list)
          }
          // 立刻藏起来
          const h = readHidden()
          h.add(key)
          writeHidden(h)
          applyPicked()
          applyHidden()
        }

        function onEsc(e) {
          if (e.key === 'Escape') {
            e.preventDefault()
            stop()
          }
        }

        function stop() {
          picking = false
          document.documentElement.style.cursor = ''
          document.removeEventListener('pointermove', onMove, true)
          document.removeEventListener('click', onPick, true)
          document.removeEventListener('keydown', onEsc, true)
          if (hoverBox && hoverBox.parentElement) hoverBox.parentElement.removeChild(hoverBox)
          hoverBox = null
          hoverEl = null
        }

        document.addEventListener('pointermove', onMove, true)
        setTimeout(function () {
          document.addEventListener('click', onPick, true)
          document.addEventListener('keydown', onEsc, true)
        }, 60)
      }

      /**
     * 这个元素「像不像一个浮在桌面上的窗口」？
     *
     * 为什么要这层判断：存的是 CSS 选择器，类名一通用，
     * 以后所有同类的面板都会被藏 —— 弹窗、对话框、充值页都可能是同一个类。
     * 所以真动手之前先验一遍。
     */
    function isFloatingWindow(el) {
      try {
        if (!el || !el.isConnected || el === document.body) return false

        // 对话框 / 弹层 —— 一律不碰
        if (el.getAttribute && (el.getAttribute('role') === 'dialog' || el.getAttribute('aria-modal'))) {
          return false
        }
        const cls = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')
        if (/modal|dialog|popup|drawer|overlay|dialog/i.test(cls)) return false

        // 主界面也不碰
        if (looksLikeAppShell(el)) return false

        // 必须在 body 这层附近，而且真的浮着
        const cs = getComputedStyle(el)
        if (cs.position !== 'fixed' && cs.position !== 'absolute') return false

        // 挂在 body 直接子级，或者往上两层以内
        let n = el
        let depth = 0
        while (n.parentElement && n.parentElement !== document.body && depth < 3) {
          n = n.parentElement
          depth++
        }
        if (n.parentElement !== document.body) return false

        return true
      } catch (e) {
        return false
      }
    }

    /** 直接对某个「已选窗口」设显示状态 —— 不依赖任何中间状态 */
    function setPicked(p, hide) {
      let el = null
      try {
        el = document.querySelector(p.sel)
      } catch (e) {
        el = null
      }
      if (!el) return
      // 要藏的时候先验一遍；要恢复的时候无条件执行
      if (hide && !isFloatingWindow(el)) return
      try {
        el.style.display = hide ? 'none' : ''
        el.dataset.pdHidden = hide ? '1' : ''
      } catch (e) {}
    }

    /** 把用户点过的窗口按存储里的 display 状态应用一遍 */
      function applyPicked() {
        const hidden = readHidden()
        for (const p of readPicked()) {
          let el = null
          try {
            el = document.querySelector(p.sel)
          } catch (e) {
            el = null
          }
          if (!el) continue
          const hide = hidden.has(p.key)
          if (hide) el.style.display = 'none'
          else el.style.display = ''
          el.dataset.pdHidden = hide ? '1' : ''
        }
      }

      // ---- 右键打开
      //
      // ⚠ 两个坑：
      //   ① root 是 pointer-events:none，空白处收不到事件 → 只能挂 fab / panel
      //   ② 挂在元素上时，别的插件在冒泡阶段 stopPropagation 就能截走
      //      → 所以改挂 document 的**捕获阶段**，谁也拦不住
      function insideWidget(t) {
        return t === fab || t === panel || fab.contains(t) || panel.contains(t)
      }

      document.addEventListener(
        'contextmenu',
        function (e) {
          try {
            if (!insideWidget(e.target)) return
            const t = e.target
            if (t !== fab && t.closest && t.closest('button, input, textarea, a')) return
            e.preventDefault()
            e.stopPropagation()
            showAt(e.clientX, e.clientY)
          } catch (err) {
            console.error('[dsh-games] 右键菜单出错', err)
          }
        },
        true,
      )

      // ---- 备用入口：按住「摸鱼」按钮 0.7 秒也打开
      let holdTimer = null
      let holdFired = false

      fab.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return
        holdFired = false
        holdTimer = setTimeout(function () {
          holdFired = true
          showAt(e.clientX, e.clientY)
        }, 700)
      })
      function cancelHold() {
        if (holdTimer) clearTimeout(holdTimer)
        holdTimer = null
      }
      fab.addEventListener('pointerup', cancelHold)
      fab.addEventListener('pointerleave', cancelHold)
      // 长按已经弹出菜单了，就别再当成点击
      fab.addEventListener(
        'click',
        function (e) {
          if (holdFired) {
            holdFired = false
            e.preventDefault()
            e.stopPropagation()
          }
        },
        true,
      )

      // 点别处关掉
      document.addEventListener('pointerdown', (e) => {
        if (!open) return
        if (menu.contains(e.target)) return
        close()
      })
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close()
      })

      // 别的插件重渲染会把 display 冲掉 → 盯着
      try {
        const mo = new MutationObserver(() => applyHidden())
        mo.observe(document.body, { childList: true, subtree: false })
      } catch (e) {}

      // 启动时：清掉所有指向「现在找不到」的旧记录。
      // 上一版可能藏了 DSH 主界面，那些 key 现在不该再生效。
      try {
        const h = readHidden()
        if (h.size) {
          const alive = new Set(discoverFloating(root).map((x) => x.key))
          const kept = [...h].filter((k) => alive.has(k))
          if (kept.length !== h.size) writeHidden(new Set(kept))
        }
      } catch (e) {
        console.warn('[dsh-games] 清理旧隐藏记录失败', e)
      }

      applyPicked()
      applyHidden()
      // 开局补一次（有些插件起得晚）
      setTimeout(applyHidden, 1200)
      setTimeout(applyHidden, 3000)
    }

    // ------------------------------------------------------------------ 注册

    const name = 'pindou'
    const inject = []

    function apply(ctx) {
      try {
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', buildWidget)
        } else {
          buildWidget()
        }
      } catch (e) {
        console.error('[dsh-games] 挂载失败', e)
      }
    }

    module.exports = { apply, inject, name }
    return module.exports
  },
})
