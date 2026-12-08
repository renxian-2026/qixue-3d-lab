# 启学三维 · VS Code 开发说明

> 技术栈：**前端** 原生 HTML/CSS/JS（VS Code 编辑）｜ **后端** Java 17 + Spring Boot 2.7 ｜ **数据库** MySQL 5.7

## 目录结构

```
启学三维（最新版）/
├─ index.html                 前端单页应用（首页/课程库/我的记录/班级/学情看板/登录）
├─ catalog.js / catalog.json  54 门课程元数据
├─ courses/                   54 个 3D 课件（独立单文件 HTML，已埋学习记录上报）
├─ covers/                    课程封面
├─ backend/                   Java 后端（Spring Boot + MySQL）
│  ├─ pom.xml
│  ├─ src/main/java/com/qixue/lab/
│  │  ├─ QixueApplication.java          启动类
│  │  ├─ AuthService.java               加盐哈希 / 会话 / 邀请码
│  │  ├─ AuthController.java            登录 / 注册 / 改密 / me
│  │  ├─ ClassController.java           建班 / 加入 / 花名册 / 移出 / 解散
│  │  ├─ RecordController.java          埋点上报 / 我的记录 / 教师学情聚合
│  │  ├─ HealthController.java          /api/health
│  │  └─ config/                        静态资源托管、鉴权拦截器、根路径转发
│  ├─ src/main/resources/
│  │  ├─ application.yml                端口 / 数据源配置（数据库密码在这里改）
│  │  └─ schema.sql                     建表 + 种子账号（每次启动幂等执行）
│  ├─ scripts/api-test.mjs              API 全流程回归测试（36 项）
│  └─ run.log                           运行日志
├─ 启动系统.bat                一键编译+启动后端并打开浏览器
└─ 启动本地预览.bat            纯静态预览（无后端的离线兜底模式）
```

## 环境要求（本机已具备）

| 组件 | 版本 | 位置 |
|---|---|---|
| Java | 17.0.2 | `C:\Program Files\Common Files\Oracle\Java\javapath` |
| Maven | 3.9.16 | `(任意 Maven 安装目录)` |
| MySQL | 5.7.17（服务 MySQL57，root/<你的密码>） | `(MySQL 默认安装路径)` |

数据库 `qixue3d` 需存在（已创建）。若换机器，先执行：
```sql
CREATE DATABASE IF NOT EXISTS qixue3d DEFAULT CHARACTER SET utf8mb4;
```
表结构与种子账号由后端启动时自动执行 `schema.sql`（幂等）。

## 运行方式

**方式一（推荐，一键）**：双击 `启动系统.bat` → 自动打开 http://127.0.0.1:8080/
（8080 被占用时脚本会自动顺延到 8081~8090，以窗口显示地址为准）

**方式二（命令行）**：
```bash
cd backend
mvn package -DskipTests
java -jar target/qixue3d-backend-1.0.0.jar --server.port=8080
```

**方式三（VS Code 调试）**：用 VS Code 打开 `backend/` 文件夹（装 *Extension Pack for Java*），直接运行/调试 `QixueApplication`，或在 Run 配置里加 `--server.port=8080`。

> 注意：某些环境下若存在环境变量 `SERVER__PORT`，会覆盖 application.yml 的端口，命令行传 `--server.port=8080` 优先级最高。

前端无需构建：**后端把站点目录整体同源托管**（`WebConfig.java`），改完 `index.html` 或课件后刷新浏览器即可。也可以用 VS Code 的 Live Server 单独预览（此时为离线模式，无后端数据）。

## 双模式设计

前端启动时探测 `/api/health`：
- **在线模式**：后端可达 → 登录/班级/记录/学情全部走 MySQL，学生在任意电脑登录数据互通；
- **离线模式**：后端不可达（如单独双击课件、Live Server 预览）→ 自动回退 localStorage 单机逻辑，页面顶部有黄/绿提示条。

课件埋点同理：有登录 token 时上报 `/api/records/beat`，否则写本机。

## 种子账号（首次登录强制改密）

| 端 | 账号 | 初始密码 |
|---|---|---|
| 学生端（学号） | 202400000001 | Qixue@2026 |
| 教师端（手机号） | 13900000000 | Qixue@2026 |

## API 一览（均返回 JSON；除 login/register/health 外需 `Authorization: Bearer <token>`）

```
POST   /api/auth/login                     {role: student|teacher, account, password}
                                           → {status: ok|mustChange, token, user}
POST   /api/auth/register                  {role, account, name, password}
POST   /api/auth/change-password           {newPassword}（成功后全部会话失效）
POST   /api/auth/logout
GET    /api/auth/me

POST   /api/classes                        教师建班 {name} → 含 6 位邀请码
GET    /api/classes                        教师=含花名册；学生=已加入班级
POST   /api/classes/join                   学生加入 {code}（大小写不敏感）
DELETE /api/classes/{id}/members/{uid|me}  教师移出学生 / 学生自助退班
POST   /api/classes/{id}/code/reset        重置邀请码（旧码失效）
PUT    /api/classes/{id}                   重命名 {name}
DELETE /api/classes/{id}                   解散班级

POST   /api/records/beat                   课件埋点 {slug, title, visits?, seconds?}
GET    /api/records/me                     我的记录
DELETE /api/records/me                     清空我的记录
GET    /api/records/teacher/stats          教师学情聚合（仅教师）
```

## 回归测试

```bash
# 后端启动后执行（36 项，覆盖认证/班级/记录/权限全流程）
node backend/scripts/api-test.mjs
```
