# 鳄鱼派股市学习站

课程围绕公司研究、市场生态、 ETF、交易策略、风险与复盘编排。内容根据提供的手机截图重新撰写，历史案例按原稿时点理解。每节标题下方的截图编号用于对照原始资料。原始图片、压缩包和识别中间文件留在本地资料目录。

## 阅读、划线与笔记

打开站点后，从目录选章，或全文搜索知识点。用鼠标拖选文字，手机上可长按后拖动选区手柄。选中文字后点「划线」或「写笔记」，再从笔记面板回到对应段落。仅本机模式把划线和笔记保存在当前浏览器的站点存储中。

## 本地预览

在项目目录运行：

```sh
python -m http.server 8765 --bind 127.0.0.1
```

打开 [本地预览](http://127.0.0.1:8765/)。通过 HTTP 提供静态文件后，浏览器才能载入章节数据和 JavaScript 模块。

## GitHub Pages

站点无需构建。在仓库的 Settings → Pages，将 Source 设为 Deploy from a branch，选择 main 及 /(root)。仓库根目录中的 .nojekyll 让 Pages 直接发布静态文件。更新 main 即可重新发布。

目标地址为 [鳄鱼派股市学习站](https://neko9527-byte.github.io/eyunote/)。章节和资源均使用相对路径，可从仓库子路径加载。[GitHub Pages 发布源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。

## 启用 Supabase 同步

1. 创建 Supabase 免费项目，在 SQL Editor 执行 `supabase/schema.sql`。笔记表的行级访问控制按登录用户隔离。
2. 在 Authentication 启用 Email 与 Password。将 Site URL 和允许的回跳地址设为最终站点地址，例如 `https://neko9527-byte.github.io/eyunote/`。
3. 将 Project URL 与 publishable key 填入 `sync-config.js`，旧项目的 anon key 也可用。保密用的 secret key 与 service_role key 要留在服务端。
4. 提交更新后，在两台设备上用同一邮箱注册或登录。在当前浏览器首次登录后，已有的本机笔记会合并到该账户。断网时可继续记录，恢复连接后会补同步。
5. 如果启用了邮件确认，Supabase 默认发信服务只支持项目团队的邮箱。面向其他读者开放注册时，需要配置自己的 SMTP 服务。

[Supabase 回跳地址](https://supabase.com/docs/guides/auth/redirect-urls) · [Supabase 发信配置](https://supabase.com/docs/guides/auth/auth-smtp)

## 内容维护

`data/course.json` 管理章节顺序，各章 JSON 中的 `sections` 包含正文、表格与示意图。新增或调整正文时，保留已有章节、段落元素的稳定 ID，便于原有划线重新定位。

资料目录共 572 张 PNG 文件，其中 `IMG_6758 2.PNG` 与 `IMG_6758.PNG` 完全相同，`IMG_6759` 缺失。本版覆盖 571 张不同截图。内容作学习与历史复盘使用。
