# 游戏服务

每份资料只运行一个进程。服务监听 `127.0.0.1`，从原站的 `/api/auth/state` 核对登录和两步验证状态。游戏资料属于原站的单账号，登录设备共用。

在 `new_frontend/service` 目录用 Python 3.11 或更高版本运行。先在 `new_frontend` 构建 Vite 页面，再启动服务。以下示例里的原站地址要换成实际地址。

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m unittest -v
CAMPUS_OFFICIAL_ORIGIN=https://manager.example python server.py
```

| 环境变量 | 用途和默认值 |
| --- | --- |
| `CAMPUS_OFFICIAL_ORIGIN` | 必填，原站的公开来源，含协议，不带路径 |
| `CAMPUS_ORIGIN` | 游戏页面的公开来源，默认使用 `http://127.0.0.1` 加上 `CAMPUS_PORT` 指定的端口 |
| `CAMPUS_GATEWAY` | 可信的原站网关，接收原站登录凭据，默认 `http://127.0.0.1:18573` |
| `CAMPUS_PORT` | 本地监听端口，默认 `18579` |
| `CAMPUS_DIST` | 仅放公开构建产物，默认服务目录旁的 `../dist` |
| `CAMPUS_PROFILE` | 资料文件，必须放在构建目录外，默认 `~/.local/state/riesz-campus/profile-v2.json` |
| `DEEPSEEK_API_KEY` | 可选，未配置时关闭问答 |

使用 `riesz-campus.service` 时，按实际仓库路径修改 `WorkingDirectory` 和 `ExecStart`。将环境变量逐行写入权限为 `0600` 的 `~/.config/riesz-campus/env`，每行写作 `名称=值`。把模板安装到 `~/.config/systemd/user/` 后，用 `systemctl --user daemon-reload` 和 `systemctl --user enable --now riesz-campus.service` 启用。

## 从旧版升级

新版独立使用 `profile-v2.json`，不会读取、迁移或覆盖旧版 `profile.json`。如果旧配置显式指定了 `CAMPUS_PROFILE`，请移除该变量或改用新的私有文件路径。首次登录新版需要重新制作工牌。误指向旧版资料时，服务会拒绝读写并返回 500，改正路径即可。

同时更新游戏的 `dist/`、服务代码、虚拟环境依赖和用户服务单元。启动入口已从 `campus.py` 改为 `server.py`。已运行的游戏服务需要执行 `systemctl --user daemon-reload` 和 `systemctl --user restart riesz-campus.service` 才能切换版本。原站无需重启。

## 公开部署

使用独立的 HTTPS 域名并设置 `CAMPUS_ORIGIN`。游戏和原站分别登录。游戏入口可访问原站管理功能，入口访问控制应与原站一致。入口代理须保留浏览器的 Host 和 Origin，支持 WebSocket 升级。服务校验来源后才将原站请求的 Origin 改写为原站地址，原站继续验证 CSRF 和会话。游戏的两个 POST 接口接收 JSON，要求同源 Origin 和与 `riesz_csrf` Cookie 一致的 `X-CSRFToken`。

游戏服务不透传客户端提供的 IP 地址头，原站登录记录可能显示代理地址。浏览器 WebSocket 通过游戏域名连接。本地电脑客户端使用原站安装脚本提供的原站地址，游戏入口不接受缺少浏览器 Origin 的 `/ws/node` 连接。

只有主动提交问答时，服务才向 DeepSeek 发送本次问题、名字、标题、状态和摘录。单进程每 60 秒最多发出 6 次请求，超时设为 20 秒。测试只访问本地模拟服务，资料写入项目的临时目录。
