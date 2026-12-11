# 尺卷装裱台·卷径余长复核

蓟屏展陈工作室的四位装裱员备料时会先查架上已开封的装饰膜。备料员用卡尺沿两个垂直方向量料卷与卷芯，核对同款膜连底纸的厚度，再由复核员按展板长度和裁边余量判定能否排进当天的工作单。

## 业务模块

1. 余料工作台
2. 卷径与膜厚台账
3. 连续余长复核
4. 裁料交接
5. 演算对照
6. 架位盘点（并发登记、卷芯号点查与工位排程）

核心数据包括 装饰膜盘卷、卷芯与覆膜截面、展板连续裁切段。

## 浏览器计算

把卷外和卷芯分别按两向直径估算椭圆面积，用面积差除以带底纸的膜厚求连续长度。按卡尺余量和厚度范围推算保守上下界，再扣去须丢弃的首尾。只有下界达到所需长度时才列入裁切。计算适用于紧密且无拼接的盘卷，松卷与中途拼接须展开复核。

预置方案和演示资料由 `src/domain/` 提供。记录、演算快照和交接凭证存入当前站点的浏览器存储。每次演算保存输入名称、参数和结果，已有签发记录可随结果导出 JSON。首次打开时装载样例，刷新时保留浏览器状态。

## 架位盘点与并发登记

「架位盘点」处理同一台电脑开着两份盘点页面、两人同时提交架位的场景，核心规则在与框架无关的 `src/domain/inventory/engine.ts`：

- **只追加事件，不做后报覆盖**：北架的外标凭证和南架的卷芯号回条都保留为 `claim` 事件，各自带着工位、凭证类型、声称架位和卷芯号。查松影灰时两处架位“各凭什么登记”同时可见。
- **乐观并发控制**：每次提交携带客户端基线版本 `baseRevision`。移动架位、改派工位基于版本判定，迟到的旧页面（如从盘点开始没关过的南架页）无法把已移到备料架的杏色绢纹膜改回原架；登记与核实类事件只追加、不拒绝。
- **可直接裁扣除未核实卷**：只有卷芯号与实卷对上、状态为已核实的卷才计入可直接裁；登记冲突或架上未找到实卷的卷在找到前扣除，核实后自动恢复。
- **唯一工位排程**：两单不能同时占一个工位，页面显示工位当前留给哪一单、以及这样安排会耽误哪一单（窄幅字带等料 10 分钟 vs 装裱单已有料）。
- **卷芯号 O(1) 点查**：600 卷台账按卷芯号建立 `Map` 索引，点查不扫描全表。连续点查 20 个不同卷芯号，读数从短到长排序后第 19 个不超过 150 毫秒。
- **跨标签页同步**：两份页面共享站点存储，任一标签页提交后，其它标签页通过 `storage` 事件自动拿到最新台账。

验证命令（Node.js 22 直接运行 TypeScript，无需额外依赖）：

```sh
npm run test:inventory   # 五条业务规则的纯函数回归
npm run bench:inventory  # 20 次连续点查，第 19 个读数 ≤ 150 ms
```

`scripts/cdp-smoke.mjs` 与 `scripts/cdp-cross-tab.mjs` 通过 Chrome DevTools Protocol 驱动 headless Chromium，验证真实浏览器中的按钮交互、localStorage 持久化与跨标签页同步（需先以 `--remote-debugging-port=9222` 启动 Chromium 并运行 `npm run dev`）。

## 使用方式

```sh
docker compose up -d --build --wait
```

访问 http://localhost:18884。可在命令前添加 `FRONTEND_PORT=其他端口`。容器运行生产版静态页面，NGINX 对前端路由做回落。结束使用后执行 `docker compose down`。

本地开发使用 Node.js 22.23.4。执行 `npm ci` 和 `npm run dev`，生产构建执行 `npm run build`。

| 演示身份 | 录入记录 | 运行演算 | 签发 | 导出签发凭证 |
|---|---|---|---|---|
| 录入员 | 是 | 是 | 否 | 是 |
| 复核员 | 否 | 是 | 是 | 是 |
| 访客 | 否 | 否 | 否 | 否 |

这些身份用于离线演示流程和页面权限。同一浏览器站点上的人可通过页面切换身份，生产部署需要另行引入身份验证才能强制实施访问控制。

## 业务演练

1. 08:45 列出松影灰、杏色绢纹和其他几卷已开封余料。
2. 沿两个垂直方向量外卷径和卷芯外径。
3. 查出每卷含底纸的膜厚，量出外层损坏的长度。
4. 用窄幅字带方案计算连续余量和估计上下界。
5. 切换到长展板贴面，确认哪些卷不能保证一刀裁足。
6. 把余长有把握的卷号和需展开的盘卷交给裁切台。

## 技术栈

Vue 3.5.47, Vue Router 5.6.1, Pinia 4.1.0, Element Plus 2.14.9, Vite 8.4.1, TypeScript 6.0.3, Node.js 22.23.4, Web Storage, NGINX, Docker Compose

## 目录结构

```text
src/                         浏览器端应用
  main.ts                    挂载 Vue、Pinia、路由和 Element Plus 组件
  Shell.vue                  全局导航与演示身份切换
  router.ts                  五个业务页面的路由与默认跳转
  store.ts                   Pinia 工作区状态与更新订阅
  library.ts                 Element Plus 按钮与状态标签封装
  library-components.d.ts    全局组件的模板类型声明
  domain/                    本项目的业务数据和计算
    records.ts               「卷径与膜厚台账」的录入字段与初始样例
    controls.ts              「连续余长复核」的参数与对比方案
    analysis.ts              由卷芯内外截面和材料厚度估计连续余长及区间
    inventory/               架位盘点：并发事件引擎、存储与 Pinia 状态
      engine.ts              只追加事件、乐观并发控制、卷芯号 Map 索引与工位排程（纯函数）
      storage.ts             盘库台账的站点隔离存储
      store.ts               跨标签页 storage 同步与提交/重置
  pages/                     路由页面
    Overview.vue             「余料工作台」的示例图与当前进度
    Records.vue              「卷径与膜厚台账」的维护、检索和分组筛选
    Workbench.vue            「连续余长复核」的参数调整、选样与复核结果
    Handoff.vue              「裁料交接」的历史、签发与凭证下载
    Compare.vue              「演算对照」对照两次演算的参数、输入、指标和发现
    Inventory.vue            「架位盘点」的双凭证冲突、点查计时、可直接裁扣除与工位排程
  components/                跨页面的界面组件
    FieldInput.vue           按字段类型显示数值、文本或选项输入
    MetricsStrip.vue         显示关键指标及读数口径
    PlotPanel.vue            把计算结果绘制成条形图或几何图
    RecordEditor.vue         编辑记录与确认删除
    RecordTable.vue          显示业务明细并进入编辑
    ResultPanel.vue          组织计算结论、指标、图表与逐项发现
    ScenarioPicker.vue       切换业务预设
    SectionHead.vue          统一页面标题与操作区
  core/                      共享数据模型与本地工作流
    types.ts                 录入记录、计算结果、快照和身份类型
    workspace.ts             项目信息、路由路径、角色权限与数字显示
    state.ts                 协调记录更新、演算与交接签发
    storage.ts               站点隔离存储、样例装载与读写保护
    validation.ts            字段范围、选项和输入转换规则
    records.ts               记录查找、分组与选样
    exports.ts               创建和下载交接 JSON
  styles/                    界面样式
    base.css                 配色、字体、表单元素与通用样式
    layout.css               导航、页面栅格和响应式布局
    results.css              指标、分析图和复核结果的样式
    inventory.css            架位盘点的凭证卡片、点查计时与工位排程样式
scripts/                     Node 侧回归、150ms 基准与 CDP 浏览器验证
brief.json                   场景信息、页面标题、主题色与演示流程
index.html                   Vite 应用入口文档
package.json                 运行脚本与锁定的直接依赖
package-lock.json            npm ci 使用的完整依赖锁
vite.config.ts               Vue 插件及生产构建配置
tsconfig.json                TypeScript 和 Vue 模板类型检查配置
Dockerfile                   Node.js 构建与 NGINX 静态发布
compose.yaml                 前端服务、监听端口与健康检查
nginx.conf                   静态资源缓存、健康检查和前端路由回落
.env.example                 前端端口 FRONTEND_PORT 的配置样例
.dockerignore                排除依赖、日志和本地构建目录
.gitignore                   排除本地开发产物与环境文件
```
