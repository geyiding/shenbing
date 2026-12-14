# 兵器锻造 3D Demo（网页版 · Three.js）

《神兵铺——我在武侠世界卖兵器》的 3D 兵器制作部分。它是**美术与手感的标杆**，之后整套移植到 UrhoX（Lua）。
总策划见 `../docs/策划案-我在武侠世界卖兵器.md`。

## 运行

```bash
npm install
npm run build        # 打包到 build/game.js（build/ 已提交，直接打开 index.html 也能玩）
```

用浏览器打开 `index.html`（竖屏，手机或桌面窄窗口）。开发时 `npm run dev` 监听改动。

## 流程

兵器架 → 备料（2D）→ 锻打 → 淬火 → 研磨 → 装具 → 亮剑 → 交付 / 入架 / 出售 → 赏兵；另有"品相对照"页。

## 调试参数（URL `?` 后）

| 参数 | 作用 |
|---|---|
| `stage=forge / quench / polish / fittings / reveal / viewer / compare / prep / rack` | 直接跳到某一环节（自动造好前置状态的坯料） |
| `w=dao` | 用刀（默认剑） |
| `steel=chao / guan / bin / han / yun`，`struct=mono / bailian / jia / huawen` | 直跳时的钢材 / 锻法 |
| `order=0..2` | 直跳时带一张委托 |
| `rune=frost / fire / thunder / wind` | 亮剑直跳时的灵纹 |
| `auto=1` | 亮剑直跳时自动出鞘 |
| `tab=guard / grip / pommel / tassel / scabbard / inscription / rune` | 装具直跳时的分页 |
| `compare`：`w=dao / aura`，`focus=0..4`，`t=秒` | 品相对照：刀 / 神兵谱，近看第几把，起始时间 |
| `bloom=0` | 关泛光 |
| `speed=2` | 时间加速 |
| `shot=1&manual=1` | 截图脚本模式：保留绘图缓冲，主循环只跑一帧，靠 `window.__step(dt, n)` 推进 |

例：`index.html?stage=reveal&steel=han&struct=huawen&rune=frost&auto=1` —— 一把寒铁花纹钢神兵出鞘。

## 无头截图 / 回归

```bash
node src/dev/shot.js /tmp/a.png "stage=compare" 3                  # 等 3 秒截图
node src/dev/shot.js /tmp/a.png "stage=compare&focus=3" 3 "" 390 844 2   # 2 倍像素
npm run sim                                                         # 锻打数值模拟（几锤、几次回炉、冷却时间）
```

`shot.js` 第 4 个参数是在页面里执行的一段 JS（可 `await`），常用 `window.__ctx`（全局上下文）、`window.__S`（当前环节状态，`shot=1` 时暴露）、`window.__step`。锻打环节有 `__ctx.stage.debugAuto()` 自动锻完。

## 目录

```
src/
  main.js            渲染器、ACES、泛光（阈值 5）、环节切换、输入、主循环
  env.js             摄影棚环境（灯带 + 窗棂纸窗，k ≤ 4.5）与工坊环境
  style.css          2D 国风 UI
  blade/             ★纯逻辑与烘焙（移植时逐行翻 Lua）
    data.js          数据表：兵器、钢材、锻法、淬液、回火、火色尺、装具、灵纹、品级、异象、委托
    noise.js         随机数、值噪声、fbm
    billet.js        坯料模拟：40 站、锤击（体积守恒）、加热冷却、折叠锻接、夹钢、成型评估、存档
    quality.js       淬火结算、五项属性、品级、鉴定词、命名、委托判定、异象来源
    presets.js       预置成品坯（师父旧作、品相对照、调试直跳；学徒量产也可用）
    geometry.js      剑身 / 刀身程序化网格（菱形 / 有背截面、微凸刃面）、图样虚线
    bake.js          CPU 烘贴图：花纹、刃纹、覆土、氧化皮、研磨、回火色、铭文、灵纹、裂纹
    weapon.js        3D 兵器：材质、炽热发光、装具、剑鞘、成品状态
  fx/
    aura.js          神兵异象（只给神兵）：光晕、扫光、星芒、剑气 / 煞气 / 寒气 / 星辉 / 雷霆 / 炎煞 / 风灵
    particles.js     火星、蒸汽、烟
    props.js         砧、锤、火钳、炉、风箱、水缸、磨石、兵器架
  stages/            各环节（rack 兵器架、prep 备料、forge 锻打、quench 淬火、polish 研磨、
                     fittings 装具、reveal 亮剑、viewer 赏兵、compare 品相对照、
                     furnace 炉与风箱、session 一炉的会话、kit 公用）
  core/              ui（DOM 与补间）、store（存档）、audio（Web Audio 合成音效）
  dev/               shot.js 截图、sim.js 数值模拟、fonts.py 字体子集
assets/fonts/        思源宋体 / 马善政毛笔楷子集 + OFL 许可证
```

## 硬性规则（改之前先读）

1. **只有神兵发光。** 宝器及以下完全写实，只有镜面反光。环境灯 k ≤ 4.5、泛光阈值 5.0 这组约定保证泛光只抓神兵；`Radiance`（`fx/aura.js`）只为品级 4 创建；灵纹在非神兵上只是刻线（`setRune(id, progress, 0)`）。
2. **不写自定义着色器。** 表面效果都在 `bake.js` 里烘成贴图，交给 `MeshStandardMaterial`——为了能移植 UrhoX。
3. **`blade/` 下除 `weapon.js`、`geometry.js` 外不依赖 three.js。**
4. 改了界面文案要重跑字体子集：`python3 src/dev/fonts.py <NotoSerifSC[wght].ttf> <MaShanZheng-Regular.ttf>`（字体从 google/fonts 仓库取）。
