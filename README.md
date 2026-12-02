# 鳄鱼派股市学习站

站内文章默认按手机截图的先后顺序排列，目录沿用原文标题。正文转录为可搜索、可划线的文字，随文图表从截图中裁出并放回相应位置。整张手机截图、压缩包和识别中间文件留在本地资料目录。

## 阅读、划线与笔记

打开站点后，从目录选文章，或全文搜索原文。用鼠标拖选文字，手机上可长按后拖动选区手柄。选中文字后点「划线」或「写笔记」，再从笔记面板回到对应段落。点插图可以放大查看。仅本机模式把划线和笔记保存在当前浏览器中。早期版本的笔记可以在笔记面板的「全部」里查看和编辑。

## 编辑三级目录

在文章目录点「编辑目录」，先建一级章，再在其中建二级章。拖动条目左侧的手柄，放到两项之间可排序，放到章节上可移入。要移出一篇文章，可拖到「移回未归类」。点击手柄也能选择目标和插入位置。目录保存在当前浏览器，上一篇和下一篇按调整后的顺序显示。

## 本地预览

在项目目录运行下面的命令。

```sh
python -m http.server 4875 --bind 127.0.0.1
```

打开 [本地预览](http://127.0.0.1:4875/)。通过 HTTP 提供静态文件后，浏览器才能载入章节数据和 JavaScript 模块。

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

`data/course.json` 管理文章顺序。`data/article-*.json` 的 `sections` 包含正文和插图引用，`assets/figures/` 存放裁出的原稿插图。校订正文时请保留已有文章和段落的 ID，便于原有划线重新定位。

个别截图边缘的内容不完整，文字转录也可能有识别误差。文章中的行情、数据与观点按原稿时点阅读。
