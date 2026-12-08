# 启学三维 · 轻量化 3D 实验仿真平台

面向中学理科课堂的轻量化虚拟仿真实验平台：浏览器打开即用，无需安装客户端，支持 3D 交互实验、学习过程留痕与班级学情分析。

**在线演示（游客版，纯前端）**：https://renxian-2026.github.io/qixue-3d-demo/

技术栈：原生 JavaScript · Three.js · Spring Boot 2.7 · MySQL 5.7 · Java 17

> **内容来源说明**：54 门 3D 课件与首页实时 3D 演示模块来自开源项目「铜匠实验室 Tongjiang Lab」（CC BY-NC 4.0），本项目完成本地化部署、品牌化改造与学习行为埋点接入；站点框架（首屏 / 课程库 / 我的记录）、账号体系、班级系统、学情看板以及 Spring Boot 后端均为独立实现。详见文末「来源与许可」。

---

## 界面预览

以下截图都取自线上演示站的真实渲染（1440×900，无头 Chrome 实拍，未做修图美化）。

**首页首屏** — 5.5 万粒子的实时 3D 背景，按学科直达，右下角一行"向下探索"引导滚动：

![首页首屏](docs/screenshots/01-home.png)

**实时 3D 演示** — 不是视频，可以拖着转、拉着调参，公式和现象同步变化：

![实时 3D 演示](docs/screenshots/02-hands-on.png)

**54 门课件墙** — 化学 25 / 地理 14 / 物理 10 / 生物 5，每张封面点进去都是一门可交互的 3D 实验：

![课件墙](docs/screenshots/04-course-wall.png)

**课件内页** — 左侧是本步的引导问题与「应该看到」的现象，右侧中控台拖滑杆调参，顶部 7～9 步流程可任意跳步，末尾带考核。四门课各来一张：

| 化学 · 合成氨工业 | 物理 · 光电效应 |
| :---: | :---: |
| ![合成氨工业](docs/screenshots/06-course-haber.png) | ![光电效应](docs/screenshots/07-course-photoelectric.png) |
| **地理 · 河流地貌的发育** | **生物 · 观察根尖分生区组织细胞的有丝分裂** |
| ![河流地貌](docs/screenshots/08-course-river.png) | ![有丝分裂](docs/screenshots/09-course-mitosis.png) |

**移动端** — 同一套页面自适应，课堂上扫码即用：

<img src="docs/screenshots/10-mobile-home.png" width="300" alt="移动端首页">

---

## 这个项目解决什么问题

中学机房的现实约束很具体：还原卡把环境每次重置、装机数量有限、网络时好时坏。常见做法要么依赖专用客户端，要么依赖重型前端构建链，部署和运维成本都很高。

本项目把两端都压到最小：前端是「一个 HTML + 一个 JS」组成单页，走内网静态服务就能跑；后端是「一个 Spring Boot JAR + 一张 MySQL 库」，首次启动自动建表。学生浏览器里完成 3D 实验，学习行为自动留痕，教师端看到班级维度的学情。

## 核心能力

- **54 门实验课件 / 453 个交互步骤**，覆盖化学 25、地理 14、物理 10、生物 5
- 每门课件是**单文件 HTML**，内嵌 Three.js，拷到 U 盘或投屏电脑可脱离站点单独打开
- 3D 实验支持拖拽旋转、滑杆调参、公式与现象联动，每门课末尾带引导问题或考核
- **双端账号**：学生用学号、教师用手机号登录，首次登录强制改密
- **班级系统**：6 位邀请码加入、成员管理、邀请码重置
- **过程性评价**：课件内定时心跳上报学习时长，后端 UPSERT 幂等写入，教师端聚合成班级学情
- **离线兜底**：后端不可达时自动降级为 localStorage 单机模式，学习记录照样保存

## 技术架构

```mermaid
flowchart LR
  A["浏览器<br/>index.html + app.js"] -->|"fetch /api/*"| B["Spring Boot 2.7<br/>Controller → JdbcTemplate"]
  A -.->|"后端不可达"| C["localStorage<br/>单机模式"]
  B --> D[("MySQL 5.7<br/>users / classes / records / sessions")]
  A --> E["54 门课件 HTML<br/>内嵌 Three.js"]
```

认证用的是加盐 SHA-256 摘要 + 7 天有效期的 token 会话，会话落在 `sessions` 表，退出登录即删。

后端共 17 个接口，分四组：

| 分组 | 端点 |
| --- | --- |
| 认证 | `POST /api/auth/login`、`register`、`change-password`、`logout`，`GET /api/auth/me` |
| 班级 | `POST /api/classes`、`GET /api/classes`、`POST /api/classes/join`、`PUT /api/classes/{id}`、`DELETE /api/classes/{id}`、`POST /api/classes/{id}/code/reset`、`DELETE /api/classes/{id}/members/{uid}` |
| 学习记录 | `POST /api/records/beat`（心跳）、`GET /api/records/me`、`DELETE /api/records/me`、`GET /api/records/teacher/stats` |
| 健康检查 | `GET /api/health` |

## 快速开始

前置：JDK 17、Maven 3.8+、MySQL 5.7+

**1. 建库与授权**

```sql
CREATE DATABASE qixue3d DEFAULT CHARSET utf8mb4;
CREATE USER 'qixue_demo'@'localhost' IDENTIFIED BY '你的密码';
GRANT ALL ON qixue3d.* TO 'qixue_demo'@'localhost';
```

**2. 配置数据库连接**（任选一种）

- 设环境变量 `DB_USER`、`DB_PASSWORD`、`DB_URL`
- 或直接改 `backend/src/main/resources/application.yml`

**3. 启动后端**

```bash
cd backend
mvn spring-boot:run
```

首次启动会自动执行 `schema.sql`：建 5 张表并写入演示账号。

**4. 打开前端**

浏览器访问 `http://127.0.0.1:8080/`。后端已托管静态站点，不需要另起前端服务。

若只想预览前端（不连后端），在该目录执行 `python -m http.server 8080`，系统会自动进入离线单机模式。

**5. 演示账号**

| 角色 | 账号 | 初始密码 |
| --- | --- | --- |
| 学生 | `202400000001` | `Qixue@2026` |
| 教师 | `13900000000` | `Qixue@2026` |

首次登录会强制修改密码。也可以在登录页自行注册。

## 目录结构

```
.
├── index.html / app.js        # 单页前端：路由、账号、班级、学情看板
├── catalog.js / catalog.json  # 54 门课程元数据（学科 / 步骤 / 封面 / 教材出处）
├── courses/                   # 54 个单文件课件，内嵌 Three.js
├── covers/                    # 课程封面
├── assets/                    # 首屏粒子、3D 模型、样式
├── scripts/                   # 浏览器自动化自检脚本
├── 启动系统.bat                # Windows 一键启动（自动挑选空闲端口）
└── backend/
    ├── src/main/java/com/qixue/lab/      # 认证 / 班级 / 记录 / 健康 四组接口
    ├── src/main/java/com/qixue/lab/config # 拦截器、静态资源映射
    ├── src/main/resources/schema.sql     # 建表 + 演示种子数据（幂等）
    └── src/main/resources/application.yml
```

## 设计取舍

- **前端不上构建链**：没有 webpack/vite，改一行刷新即生效，低配机器也能开发，部署只是拷文件
- **Three.js 内嵌而非 CDN**：断网或机房内网也能跑，代价是单个课件体积偏大（1MB 上下）
- **心跳 + UPSERT**：学生直接关浏览器不会丢时长，重复上报也不会重复计数
- **后端不可达自动降级**：网络抖动时体验不断，前端仍可用本地存储；后端恢复后回到在线模式
- **课件可独立分发**：单文件 HTML 便于教师单独取用某一节课，不必暴露整套系统

## 已知限制

- 当前定位是 HTTP 内网部署，公开部署需要前置 HTTPS（会话 token 走请求头，避免明文 Cookie 风险）
- 密码为加盐 SHA-256，够用于教学场景；生产环境建议换 bcrypt / Argon2 并加登录限流
- 首页「学科演示」引用第三方在线实验入口，授权参数已移除，加载失败会自动走本地兜底
- 教师端学情是单班级聚合，未做跨学期归档与导出

## 来源与许可

本仓库包含两部分不同来源的内容，许可各自独立：

| 部分 | 内容 | 许可 |
| --- | --- | --- |
| 站点与后端 | `index.html`、`app.js`、`catalog.*`、`scripts/`、`backend/`、文档 | MIT |
| 课件与 3D 演示模块 | `courses/` 下 54 门课件、`assets/hero.js` 等演示模块 | CC BY-NC 4.0 |

- **课件内容**原出自开源项目「铜匠实验室 Tongjiang Lab」（https://lab.tongjiang.app），采用 **CC BY-NC 4.0**（署名 · 非商业性使用）发布。本项目在此基础上完成本地化部署、站内导航接入与学习行为埋点，未改动课件本身的实验逻辑与教学内容。
- **MIT 许可仅覆盖本项目自行编写的代码**，不改变第三方内容的原有许可。若需商业使用课件内容，请另行取得原作者授权。
- 站点页脚与「关于」面板中保留了原作者署名与许可声明。

## License

本项目自有代码采用 MIT（见 [LICENSE](./LICENSE)）；`courses/` 与 `assets/hero.js` 遵循 CC BY-NC 4.0。