# 小傻子 & 肯肯 · Windows 桌宠

基于 **Electron + Three.js** 的透明桌面宠物：两只真实猫咪的贴图动画角色，可走动、互动、吃饭、上厕所，道具按需出现。

| 角色 | 性格亮点 |
|------|----------|
| **小傻子** | 橘白虎斑、白袜子；爱抢猫粮、爱跳上零食盒霸占 |
| **肯肯** | 奶橘奶油短腿圆墩；会舔空盆、背后偷袭、翻肚皮求安慰 |

---

## 功能一览

- **出场切换**：只叫小傻子 / 只叫肯肯 / 两只都来
- **形象**：Q 版 / 写实 3D 贴图风格
- **尺寸**：小 96px · 中 128px · 大 256px
- **精灵动画**：走、坐、睡、舔毛、翻肚皮、扑、吃饭等循环帧 + 过渡帧
- **双猫互动**（可菜单触发，也可自主触发）
  - 小傻子抢猫粮
  - 肯肯背后偷袭
  - 贴贴互相舔毛
  - 对峙轻拍
- **道具（默认隐藏，用到才出现，用完自动收起；同一时间只出现一个。当前道具流程结束前，新道具会排队等待，不会打断）**
  - **自动喂食机**：饭盆按猫左右翻面；有粮 / 空盆两套贴图
  - **零食盒**：小傻子跑来跳上盖子坐下，跳下后盒子再消失
  - **猫砂桶**：出现后肯肯走过去跳上桶顶、钻进桶里上厕所，完事从上方钻出、用右前脚扒拉桶缘，最后跳下、猫砂桶淡出消失
- **拖拽**：可拖动猫；空白区域鼠标穿透，点到猫/道具可交互
- **安静模式**：减少自主走动与互动

---

## 环境要求

- Windows 10+
- [Node.js](https://nodejs.org/) 18+（建议 LTS）

---

## 安装与启动

```bash
cd 桌宠/desktop-pet
npm install
npm start
```

开发时也可用：

```bash
npm run dev
```

启动后托盘会出现「小傻子 & 肯肯」图标；右键托盘或右键猫身可打开菜单。

---

## 操作说明

| 操作 | 说明 |
|------|------|
| 拖拽猫 | 按住移动，松手落地 |
| 右键猫 / 道具 | 弹出与托盘相同的菜单 |
| 托盘菜单 → 出场 / 形象 / 尺寸 | 切换在场猫、贴图风格、体型 |
| 托盘菜单 → 互动 | 喂粮、喂零食、双猫剧本、一起舔毛/翻肚皮 |
| 托盘菜单 → 安静模式 | 勾选后减少自主行为 |
| 托盘菜单 → 退出桌宠 | 关闭应用 |
| 点击自动喂食机 | 等同喂猫粮 |
| 点击零食盒 | 等同喂零食 |
| 点击弄脏的猫砂桶 | 「已铲」，提前收起 |

---

## 目录结构

```
desktop-pet/
├── electron/
│   ├── main.cjs          # 主进程：透明全屏窗、托盘菜单、IPC
│   └── preload.cjs       # 预加载桥接
├── src/
│   ├── index.html
│   ├── styles.css
│   ├── app.js            # 道具、喂食/零食/猫砂生命周期、主循环
│   ├── core/
│   │   ├── config.js     # 角色元数据、尺寸预设
│   │   ├── CatAgent.js   # 单猫状态机（走、吃、跳盒等）
│   │   ├── DuoDirector.js# 双猫剧本
│   │   └── PresenceDirector.js
│   └── render/
│       ├── PetRenderer.js           # 正交像素相机 + 同步
│       ├── createRealCatBillboard.js
│       ├── spriteAnim.js            # 剪辑表、过渡、crossfade
│       └── chromaTexture.js         # 绿幕抠图
├── assets/
│   ├── cats/
│   │   ├── poses/                   # 四套姿势包（*_q / *_realistic3d）
│   │   └── …jpg                     # 托盘等静态图
│   └── props/
│       ├── feeder.png               # 有粮喂食机
│       ├── feeder_empty.png         # 空盆喂食机
│       ├── snack.png
│       └── litter.png
└── package.json
```

---

## 技术要点

- **透明置顶窗口**：无边框、穿透空白区域，仅猫与道具可点
- **渲染**：Three.js **正交相机**按屏幕像素对齐，猫脚与道具共用地线
- **动画**：绿幕 JPG 帧序列 → 运行时抠透明；动作切换带过渡剪辑与 crossfade
- **道具**：按需显示且互斥（喂食机 / 零食盒 / 猫砂桶同时最多一个）；新道具须等当前道具流程与淡出结束后再出现；吃饭/坐零食盒/用猫砂期间 sticky 锁定

---

## 素材说明

姿势帧命名约定见：`assets/cats/poses/贴图动画素材需求.md`。

常见剪辑：`walk`、`sit`、`sleep`、`groom`、`belly`、`pounce`、`eat`，以及 `sit_to_walk`、`walk_to_sit`、`sit_to_sleep`、`sleep_to_sit`、`sit_to_belly`、`belly_to_sit` 等过渡。

道具贴图为透明 PNG，建议保持近似正方形构图，底部对齐「地面」。

---

## 打包安装包（Windows）

```bash
npm install
npm run dist
```

生成文件在 `release/`：

| 文件 | 说明 |
|------|------|
| `小傻子与肯肯-Setup-0.2.0.exe` | NSIS 安装包（可改安装目录、创建桌面/开始菜单快捷方式） |
| `release/win-unpacked/` | 免安装解压版目录，可直接运行其中的 exe |

可选：

```bash
npm run pack            # 只打出 win-unpacked，不生成安装器
npm run dist:portable   # 便携版单文件 exe
```

> 首次打包会下载 Electron / NSIS 工具，需联网；未配置代码签名时 Windows 可能提示「未知发布者」，属正常现象。

---

## 脚本

| 命令 | 作用 |
|------|------|
| `npm start` / `npm run dev` | 启动 Electron 桌宠 |
| `npm run dist` | 打包 Windows NSIS 安装包到 `release/` |
| `npm run pack` | 仅生成未压缩目录 `release/win-unpacked/` |
| `npm run dist:portable` | 打包便携版 exe |

---

## 许可与隐私

本地桌面应用，默认不联网。角色形象与道具素材仅供本项目使用。
