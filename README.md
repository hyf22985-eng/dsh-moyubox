# 摸鱼盒子 · dsh-moyubox

**等模型回你的时候，右下角有个小盒子能玩。**

四个小游戏，加起来 **784 KB** —— 比一张手机照片还小。

不用注册，不用登录，不联网，不打断你。
点开就能玩，按 Esc 就关，关了循环停、声音停，不留后台。

---

## 四个游戏

| 游戏 | 一句话 |
|---|---|
| **拼豆豆** | 选一张你自己的图，自动转成图纸，一格一格拼，拼完烫一下定住 |
| **拯救克劳德** | 从大门打进去，每道门三种算式，挑对了兵变多；走廊救 Gemini，电梯救 GPT，顶层才救得出克劳德 |
| **白饭逃生** | 天上掉白饭，也掉辣椒；接饭、躲辣椒，二十关越往后越快 |
| **守饭** | 塔防（还在做） |

**—— 第四个位置留空了 —— 你可以在 Issues 里写下想要什么游戏。**

---

## 装

在 DSH 里，把下面这一行整个复制发给它：

```
帮我安装这个插件：https://github.com/hyf22985-eng/dsh-moyubox
```

装完重启 DSH，在「设置」里能找到「摸鱼盒子」。

**手动装：**

```bash
npm install github:hyf22985-eng/dsh-moyubox
```

---

## 为什么只有 784 KB

```
所有图都是代码画的（canvas），没有一张位图素材
所有声音都是程序算出来的（Web Audio），没有音频文件
存档在浏览器 localStorage，不需要服务端
```

**—— 所以它断网也能跑，而且不占你一个字节的模型 token。**

---

## 它不做什么

```
✗ 不联网          —— 没有网络请求
✗ 不花 token      —— 跟模型完全无关
✗ 不留后台        —— Esc 关掉，循环停、声音停
✗ 不抢焦点        —— 你在右下角玩，左边聊天照样能用
```

---

## 兼容

```
Node    >= 20
DSH     >= 0.2.0-rc.1
```

---

## 许可

MIT。图、声音、代码都是这个项目里现生成的，没有第三方素材。

---

# dsh-moyubox (English)

**Four tiny games for the moment you're waiting on a model reply.**

784 KB total — smaller than a single phone photo. No signup, no network, no token cost.
Press Esc and it's gone.

| Game | What it is |
|---|---|
| **Pindou** | Turn any image into a bead pattern, place beads one by one, iron it to set |
| **Rescue Claude** | Fight up an office tower: three equations per door, pick right to grow your squad |
| **Rice Escape** | Catch falling rice, dodge the chili peppers, 20 levels of increasing speed |
| **Shoufan** | Tower defense (work in progress) |

**Install:** `帮我安装这个插件：https://github.com/hyf22985-eng/dsh-moyubox`

No assets: every image is drawn on canvas, every sound is synthesized with Web Audio,
saves live in localStorage. That's why it's 784 KB and works offline.

MIT licensed.
