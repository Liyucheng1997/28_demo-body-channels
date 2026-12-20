# 经络穴位图谱 · Meridian Atlas

一个用于学习经络循行和穴位定位的交互式三维图谱，使用 Three.js、Vite 和 three-mesh-bvh。收录十二正经、任脉、督脉的部分穴位及经外奇穴，共 **132 个穴位条目**。计入双侧和四神聪的四个位置后，模型上共有 **243 个标记**。另保留 **36 首针灸方**供学习。

![图谱总览](docs/atlas.jpg)

[穴位详情](docs/point.jpg) · [手机端青铜视图](docs/mobile.jpg) · [水墨底图与生成说明](docs/artwork.md)

## 快速开始

```bash
npm ci
npm run dev
npm test
npm run build -- --base=./
npm run preview
```

构建结果在 `dist/`。请通过 HTTP 服务器访问，需要支持 WebGL 2 的浏览器。GitHub Pages 使用相对资源路径。收藏保存在当前浏览器的 localStorage 中，不跨域或跨设备同步。

在装有 Chrome 和 Python Playwright 的环境中，可选运行 `python scripts/check-pointer.py http://localhost:5173/`，把地址换成正在运行的 Vite 开发地址。该检查覆盖四种设备像素比、侧栏收起、窗口变化、悬停和实际点击。

## 使用方法

- **从全身到局部**　拖动旋转，右键平移，滚轮或双指缩放。选择经络可查看「循行与要点」。点图上的标记、引线文字或目录条目进入详情。左右以人体自身为准。双侧穴位可以在详情中切换左右。
- **检索**　按 `/` 搜索，输入汉字、拼音、带声调拼音、穴性或代码，例如 `太渊`、`taiyuan`、`原穴`、`LU9`。回车优先匹配完整代码。按 Esc 关闭详情。手机上用左上角的目录按钮切换侧栏。
- **图层**　切换白瓷或青铜材质。可控制人体、经线、标记、穴名引线和针灸演示。只显示当前视角可见的标记，引线按空间抽样。关闭人体后可观察背面的标记。
- **复习**　详情提供定位、部分术语的白话提示、传统功用、主治和古籍摘录。上下穴按本图谱的收录顺序跳转。选中经络后自测会从本经抽取五题，全身总览则从全库抽取。
- **配穴示例**　选择针灸方可切换辨证分型，叠加随症配穴，点穴名查看详情，再返回原方。原始数据中有 8 个点刺条目缺少方向，点刺时只显示位置。其余针具和艾炷动画均为示意。

## 模型与代码

| 文件 | 用途 |
| --- | --- |
| `public/models/3D铜人.glb` | 保留原始铜人，约 62.7 MB、191 万个三角面 |
| `scripts/model.mjs` | 执行 `npm run model` 重新生成模型。焊接接缝、简化网格、平滑局部、烘焙顶点环境光遮蔽，再以 Meshopt 压缩 |
| `public/models/atlas.glb` | 网页使用的模型，约 3.06 MB、279,990 个三角面。已包含在仓库中，无需每次构建时生成 |
| `vite.config.js` | 生产构建只发布当前模型。若添加新的 public 资源，请同步更新复制规则 |
| `src/surface.js` | 体表标志点、路径控制点、局部投射、曲线吸附、聚焦视线检测 |
| `src/main.js`、`src/stage.js` | 场景、经线、选穴、镜头、灯光及视口尺寸 |
| `src/overlay.js` | 体表遮挡检测、引线和点击拾取 |
| `src/ui.js`、`src/style.css` | 目录、详情、收藏、自测、适配手机的界面 |
| `src/needles.js` | 针具和艾炷的示意动画 |
| `src/data/` | 经络、穴位、辨证配穴原始资料 |

模型站立，脚底高度为 0，头顶为 1，面向 +Z，身体左侧为 +X。`surface.js` 的模型标志点以身高的千分之一为单位，优先于原始资料中的归一化坐标。更换模型时需要重新校准标志点和路径。三维位置及针具尺寸不能当作临床尺度。

`npm test` 读取实际 GLB，检查代码唯一性、体表贴合、左右侧、聚焦可见性、曲线与网格的距离以及处方引用。几何测试无法验证医学准确性。

## 学习范围与参考

经线只展示选取穴位之间的近似体表走向，未完整绘出分支及内行路线。原有定位、方义、古籍引文、主治和操作数据未经逐条专业审校。传统主治不代表经证实的治疗效果。本项目仅供学习，不用于诊断、处方、真实取穴或进针。请勿自行施针。

可对照 [GB/T 12346—2021《经穴名称与定位》](https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=397548AE7248D3D87DD15E0AB8107185)、[WHO 西太平洋地区标准针灸穴位定位](https://iris.who.int/bitstream/handle/10665/353407/9789290613831-eng.pdf?sequence=1) 和 [NCCIH 针灸安全资料](https://www.nccih.nih.gov/health/acupuncture-effectiveness-and-safety)。

## 致谢 / 模型版权

- 针灸铜人 `3D铜人.glb` 由项目作者自备（Tripo 生成）。
- 旧模型 `Xbot.glb` 来自 [three.js](https://github.com/mrdoob/three.js) 示例资源（源自 Adobe Mixamo）；
  `CesiumMan.glb` 来自 [Khronos glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets)。二者现已不再引用。
- 渲染基于 [three.js](https://threejs.org/)，体表吸附加速基于 [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh)。
