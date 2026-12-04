# PrimebotX

A comprehensive platform designed for better Primebot control.

PrimebotX 是一个浏览器端智能机器人交互平台。首页提供实时 3D 机器人、表情与动作演示、角色设定、AI 对话、语音朗读、账号状态保存和动作卡片管理。

## 索引

[界面概览](#界面概览) · [项目结构](#项目结构) · [快速开始](#快速开始) · [环境要求](#环境要求) · [首次安装](#首次安装) · [运行方式](#运行方式) · [常见问题](#常见问题)

## 界面概览

### 主舞台

<img src="docs/screenshots/main-stage.png" alt="主舞台" width="780">

画面正中是浏览器实时渲染的 3D 机器人，背景是随主题变色的点阵与光晕。机器人上层叠着对话框与输入区，左右栏收起时只留一条图标列，指针靠近才展开，舞台因此占满整个视口。

### 顶栏

<img src="docs/screenshots/topbar.png" alt="顶栏" width="780">

左端是品牌标志，只作识别、不响应点击。右侧分三组：视角托盘里有眼睛形状的视角条和回转箭头，前者展开水平与俯仰调节，后者一键复位机器人姿态；四向连接图标是仿真入口，单独占一条托盘，点开官方模型验收页；最右是账号胶囊，显示头像与登录状态，点开向下长成账号面板，含设置、隐私、联系与退出。三组共用同一套底盘、投影与指针磁吸。

### 底栏

<img src="docs/screenshots/bottom-bar.png" alt="底栏" width="620">

固定在视口底部居中的对话输入区。上方两枚推荐指令，点一下直接发出。输入框左侧的菜单打开历史会话，右侧依次是语音输入、朗读开关、模型与思考档位选择、发送按钮。左右栏展开时整块输入区向下让位。

### 左边栏

工作区，两页，图标列里从上到下依次是人像与对话框。

**AI 角色**

<img src="docs/screenshots/left-persona.png" alt="左边栏 AI 角色" width="540">

四枚预设角色卡，PrimebotX 温柔知性、学习搭档、灵感导演、冷静顾问，点一下切换人设。下方依次是角色名称、表达风格、标记色、缩写与角色设定长文本。右上角加号新建角色，改动随账号状态同步。

**对话**

<img src="docs/screenshots/left-chat.png" alt="左边栏对话" width="540">

面板直接铺成完整对话页：机器人先发一句问候，消息气泡按角色标记色着色，底部输入框就地续聊，右上角齿轮打开会话设置。

### 右边栏

工具区，五页，图标列里从上到下依次是服装、动作、表情、指令与铅笔。

**服装**

<img src="docs/screenshots/right-costume.png" alt="右边栏服装" width="540">

十二款皮肤，首格是原模型，其余为奶蛙、冰川、暮紫、珊瑚、漆扇、夜辉、橙纹、墨青等配色与联名造型，选中格用主题色反白。右上角加号新建皮肤。

**动作**

<img src="docs/screenshots/right-motions.png" alt="右边栏动作" width="540">

十二张动作卡，挥手、双手挥、敬礼、比心、加油、伸懒腰、惊讶、拥抱、摆手拒绝、捧腹大笑、鞠躬致谢、开心小舞步。点卡片直接播放，也可以拖到机器人身上。

**表情**

<img src="docs/screenshots/right-emotions.png" alt="右边栏表情" width="540">

表情屏预览，每格是一套眼睛与嘴型，点一下机器人脸上立即切换。选中格反白，下方可继续滚动查看其余表情。

**指令**

<img src="docs/screenshots/right-shortcuts.png" alt="右边栏指令" width="540">

快捷指令按动作与对话两类分区，卡片带序号、名称、简介与预计时长。点卡片按顺序执行，编辑过的自定义流程也存回这里。

**编辑**

<img src="docs/screenshots/right-edit.png" alt="右边栏编辑" width="540">

顶部切换动作与对话两种类型，名称与简介并排输入。流程区用动作、表情、等待、循环四类积木拼装，点积木之间的空隙选插入位置，也可以直接拖。底部重置清空，添加存成卡片；栏底那支铅笔就是这个页面的入口。

### 仿真验收页

<img src="docs/screenshots/simulation.png" alt="仿真验收页" width="780">

从顶栏仿真入口进入的独立页面，深色布局。中间是 STL 模型，按住部件调关节、拖空白转视角。真机在线时只读显示遥测，本地调节入口暂时锁定。

<img src="docs/screenshots/simulation-topbar.png" alt="仿真页顶栏" width="780">

顶栏在深色底上独立一套：左侧品牌，中间是页面标题，右侧依次为模型切换、版本号、活动关节数、模型加载状态与真机连接入口。切换模型会恢复对应模型的默认姿态。

**左栏 · 关节限位**

<img src="docs/screenshots/sim-left.png" alt="仿真页左栏" width="400">

按身体部位分组，腰部 2 个自由度、左臂与右臂各 4 个，每条滑杆给出当前角度与上下限。拖动滑杆只改当前手动姿态，不写回动作原始参数，也不会下发给机器人；右上角回转箭头恢复默认站姿。

**右栏 · 动作验收**

<img src="docs/screenshots/sim-right.png" alt="仿真页右栏" width="400">

顶部是停止按钮与播放进度，下面是兼容动作列表，每一条给出名称、动作说明与时长。点一条即播放，带 BASE 的动作会单独显示机身轨迹；Q1 当前开放 15 个兼容动作。

## 项目结构

| 路径 | 内容 |
| --- | --- |
| `frontend/` | 页面、样式、3D 机器人、动作数据、对话和交互逻辑 |
| `backend/` | C++17 HTTP 后端、账号认证、用户状态与浏览器动作接口 |
| `backend/ai/` | 本地 AI 与语音服务 |
| `bridge/` | Ubuntu/ROS 2 只读 Q1 遥测桥接 |
| `assistant/` | AI 动作能力清单 |
| `run.py` | 跨平台一键启动器 |
| `scripts/` | 依赖下载、后端构建和本地启动脚本 |
| `backend/tests/` | 后端接口、认证和会话测试 |
| `docs/` | 界面截图与前端来源说明 |

`backend-build/`、`.venv/`、`third_party/`、`data/` 和 `.env` 均为本地内容，不会提交到 Git。

## 快速开始

完成首次安装后，在项目根目录执行：

```bash
python run.py
```

启动器会自动完成以下工作：

1. 启动本地 AI 与语音服务；
2. 启动 C++ 后端；
3. 等待两个服务通过健康检查；
4. 自动打开 <http://127.0.0.1:8080/ui/PrimebotX.html>；
5. 按 `Ctrl+C` 同时停止本次启动的服务。

如果端口被修改，可以执行：

```bash
python run.py --port 8081 --ai-port 8093
```

只启动服务、不自动打开浏览器：

```bash
python run.py --no-browser
```

> 首次使用、缺少 Python 环境或没有后端程序时，请先完成首次安装。

## 环境要求

| 用途 | 需要 |
| --- | --- |
| 打开网页 | 支持 WebGL 2 的 Chrome、Edge 或其他现代浏览器 |
| 编译后端 | Git、C++17 工具链、CMake、Ninja、SQLite3、libsodium |
| 运行 AI 服务 | Python 3.11/3.12 |
| 使用模型对话 | 可用的模型 API Key |

项目不依赖 Conda。SQLite 和 libsodium 的获取方式取决于本机工具链；如果编译时提示缺失，请先安装对应开发库。

## 首次安装

### 1. 获取代码

```powershell
git clone https://github.com/HiKLPA/PrimebotX.git
cd PrimebotX
```

### 2. 创建 Python 环境

```powershell
python -m venv .venv
```

Windows：

```powershell
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\ai\requirements.txt
```

macOS / Linux：

```bash
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r backend/ai/requirements.txt
```

后续可以直接使用 `python run.py`，启动器会优先找到项目内的 `.venv` 环境。

### 3. 配置 AI

```powershell
Copy-Item .env.example .env
notepad .env
```

macOS / Linux 使用：

```bash
cp .env.example .env
```

`.env` 已被 Git 忽略，不要提交真实 API Key。未配置 Key 时，登录、3D 展示、动作演示和账号状态仍可使用，AI 对话不可用。

### 4. 准备后端程序

在 Git Bash 中执行：

```bash
bash scripts/fetch_deps.sh
bash scripts/build_backend.sh
```

构建成功后应存在以下文件之一：

```text
backend-build/primebotx_backend.exe
backend-build/primebotx_backend
```

## 运行方式

### 一键启动

```bash
python run.py
```

`run.py` 会优先使用项目内的 `.venv` Python 环境和 `backend-build` 中的后端程序。若服务已经在线，它会复用现有服务；若本次由它启动，`Ctrl+C` 会一并清理。

### 分开启动（开发调试）

需要分别查看两个进程日志时，可以手动启动：

```powershell
.\.venv\Scripts\python.exe backend\ai\deepseek_bridge.py --port 8091
```

```powershell
.\backend-build\primebotx_backend.exe `
  --port 8080 `
  --web-root frontend `
  --db-path runtime-data\primebotx.db `
  --ai-url http://127.0.0.1:8091
```

页面必须通过 <http://127.0.0.1:8080/ui/PrimebotX.html> 打开，不能直接双击 HTML 文件。

### 只启动后端

在 Git Bash 中执行：

```bash
bash scripts/run_local.sh
```

也可以通过环境变量修改端口：

```bash
PORT=8081 bash scripts/run_local.sh
```

### 修改端口

```bash
python run.py --port 8081 --ai-port 8093
```

### 只查看前端

不需要登录、AI 对话或后端 API 时，可以跳过 C++ 后端：

```powershell
python run.py --frontend-only
```

打开 <http://127.0.0.1:8080/PrimebotX.html>。官方模型验收页也可直接打开
<http://127.0.0.1:8080/Simulation.html>。

### 账号体验页

```powershell
.\backend-build\primebotx_backend.exe `
  --port 8080 `
  --web-root frontend `
  --db-path runtime-data\primebotx.db
```

打开 <http://127.0.0.1:8080/ui/experience.html>。

### Q1 真机姿态映射

官方模型验收页支持只读连接 Q1 真机。ROS 2 通信必须由 Linux 电脑上的桥接服务
转发为 WebSocket；Windows 浏览器不能直接访问 FastDDS。完整环境、启动和安全
要求见 [bridge/README.md](bridge/README.md)。

连接后页面只显示真机上报的 22 个活动关节、IMU 与电池状态，不会发送关节、
动作或速度控制命令；左侧关节限位和右侧动作验收会暂时收起。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 找不到 `primebotx_backend` | 运行 `bash scripts/fetch_deps.sh && bash scripts/build_backend.sh` |
| 编译提示缺少 SQLite3 或 sodium | 确认 `third_party/sqlite` 与 `third_party/libsodium` 完整，然后运行 `python run.py --rebuild` |
| 暂时无法编译 C++ 后端 | 运行 `python run.py --frontend-only` 查看前端和官方模型验收页 |
| 页面显示但 AI 对话不可用 | 使用 `python run.py` 启动会自动连接本地 AI 服务；随后检查 `.env` 或页面中的模型配置 |
| 登录接口不可用 | 确认页面从 `http://127.0.0.1:8080` 打开，且后端正在运行 |
| 3D 模型没有显示 | 确认完整保留了 `frontend/model/` 与 `frontend/lib/three/` |
| 端口被占用 | 执行 `python run.py --port 8081 --ai-port 8093`，或检查 `8080`、`8091` 的占用程序 |
| 直接双击 HTML 无法连接 | 网页必须通过 `http://127.0.0.1:8080` 打开 |

## 动作与 AI 能力

- 首页机器人模型位于 `frontend/model/q1_ff.glb`。
- 浏览器端动作数据位于 `frontend/js/q1_motion_data.js` 与各动作时间线文件。
- AI 可调用的动作、姿态、视角和表情白名单位于 `assistant/capabilities.json`。
- 新增 AI 动作时，需要同步更新前端动作数据与能力清单。
- 右栏 Shortcuts 页支持自定义指令：编辑页用开始、动作、表情、等待 x 秒、
  循环 x 次五类积木拼一段流程，保存为一张卡片，点卡片或拖到机器人身上即按顺序执行。
  积木里的动作与表情复用已有的动作库和表情屏，脚本在 `frontend/js/shortcuts.js`。

## 设计边界

- 首页机器人是浏览器端实时的 3D 动画展示，不连接 ROS 2 或真实机器人设备。
- 顶栏的 Simulation 入口打开官方模型验收页，可在 Q1 与 T1 间切换。Q1 使用 22 个活动关节和 15 个兼容动作；T1 默认四足站姿，使用 14 个活动关节，动作验收暂未开发。
- 验收页左键拖动机器人部位调整对应关节，右键拖动旋转视角；左栏滑杆只修改临时手动姿态，不写回动作定义。Q1 和 T1 当前统一使用官方限位、自碰撞和地面检测；准静态稳定性检查保留代码但不参与交互，后续重新接入。切换模型会恢复对应模型的默认姿态。
- Simulation 页可连接 Linux 上的只读 Q1 遥测桥接。真机在线时仅支持 Q1，所有本地关节和动作编辑入口锁定；断开或遥测超时后恢复默认姿态和本地验收模式。
- 后端默认只监听 `127.0.0.1`；公网部署需要 HTTPS、反向代理和部署侧安全配置。
- AI 只返回文本和本地白名单中的动作 ID，动作最终由浏览器校验并播放。
- 对话最多依次执行四个动作，并支持通过文字或界面停止。
- 自定义指令的积木保存在浏览器本地并随账号状态同步，一条流程最多 40 块、循环最多嵌套两层。
- API Key 不进入账号状态，也不会通过配置读取接口返回。
- 当前不提供密码找回、邮箱验证或私人动作库。

接口细节见 [后端说明](backend/README.md)。
