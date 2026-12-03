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

目标地址为 [鳄鱼派股市学习站](https://neko9527-byte.github.io/note/)。章节和资源均使用相对路径，可从仓库子路径加载。[GitHub Pages 发布源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。

## 启用个人笔记同步

1. 在 Supabase 项目中打开 SQL Editor 并执行 `supabase/schema.sql`。建立所有者之前，笔记同步权限默认关闭。
2. 在 Authentication 保留邮箱加密码登录，关闭公开注册和匿名登录。打开 Authentication → Users，由项目管理员创建一个已确认邮箱的个人账号。在后台设置此账号的密码。
3. 复制该个人账号在 Authentication → Users 中的 User UID。在 Supabase 私有 SQL Editor 执行以下语句，将占位内容换成复制的 User UID。

   ```sql
   insert into gator_private.note_owner (user_id)
   values ('<个人账号的 User UID>'::uuid);
   ```

4. 将 Project URL 与 publishable key 填入 `sync-config.js` 并发布。此文件由公开网页加载，只填写可以公开的配置值。
5. 在手机和电脑的学习站通过「登录笔记」进入同一个个人账号。已登录时可划线和写笔记，恢复联网后会补同步。访客可以阅读文章。
6. 旧笔记仍保存在原来的浏览器和网址。要导入，在原浏览器打开原网址并登录，再通过「导入本机记录」确认。如果笔记来自本机预览，请在该浏览器打开原来的本机预览地址并导入。

配置留空时，划线和笔记仅保存在当前浏览器。

[Supabase 登录设置](https://supabase.com/docs/guides/auth/general-configuration) · [公开密钥说明](https://supabase.com/docs/guides/getting-started/api-keys)

## 内容维护

`data/course.json` 管理文章顺序。`data/article-*.json` 的 `sections` 包含正文和插图引用，`assets/figures/` 存放裁出的原稿插图。校订正文时请保留已有文章和段落的 ID，便于原有划线重新定位。

个别截图边缘的内容不完整，文字转录也可能有识别误差。文章中的行情、数据与观点按原稿时点阅读。
