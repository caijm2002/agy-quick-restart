# 开发与同步

在 Git 仓库中打开项目。Codex 和 Gemini 共用 [AGENTS.md](./AGENTS.md)。每次开始前先检查 `git status -sb` 和 [未发布改动](./CHANGELOG.md)，确认当前分支以及其他协作者留下的工作。

## 检查改动

需要 Node.js 22 或更高版本及 Git。项目没有第三方 npm 依赖。以下命令在仓库根目录运行。

```sh
node scripts/sync.mjs
```

这会检查清单版本和 JavaScript 语法，再运行测试。同步测试在临时目录里创建本地 Git 仓库和模拟安装目录，不会接触 GitHub 或正在使用的客户端。

Windows 可用 `.\sync.ps1` 代替 `node scripts/sync.mjs`。启动器优先查找 PATH 上的 Node，找不到合适版本时再尝试 Codex 附带的 Node。

## 提交、推送和安装

在有推送权限的维护者仓库中使用。开始前确认 `origin` 的目标正确，本地 `main` 与远端一致。暂存本次任务的文件并检查差异。下例只演示文档修改，实际操作时替换文件名和说明。

```sh
git add -- README.md README.en.md
git diff --cached
node scripts/sync.mjs --publish "补充中英文安装说明"
```

1. 脚本检查本地分支、远端提交和已安装的文件。如果工作区还有未暂存或未跟踪的文件，请先分别处理，以免把其他人的草稿带入测试。
2. 检查和测试通过后，脚本把这一行说明追加到更新日志的未发布部分，与已暂存的文件一起提交。它只对 `origin/main` 执行普通推送，随后核实远端提交号。
3. 脚本从刚验证的 Git 提交读取插件文件，备份即将改写的本地文件并逐个替换、校验。只同步 `sidecars/`、`assets/`、插件及包清单、许可证、更新日志和中英文 README。市场安装记录、个人文件和其他插件保持原样。
4. 安装位置为 `~/.gemini/config/plugins/agy-quick-restart`。备份保存在 Git 公共目录的 `agy-sync/backups/` 下，终端会显示具体路径。入口脚本最后写入，减少热重载时读取到不完整文件的机会。

不会在保存文件时自动推送，也不会创建标签、发布 GitHub Release 或重启客户端。维护者可在自己的仓库用 `git config --local agy.syncAfterChanges true` 记录已约定的交付偏好。该设置供协作助手读取，本身不会触发任何程序。

## 失败后继续

- 如果错误出现在提交前，请修复问题、检查暂存区后重新运行原命令。
- 如果本地提交已经生成，先检查 `git log -1` 与 `git status -sb`，再运行 `node scripts/sync.mjs --resume`。脚本重新测试，只有本地比远端多一个由该脚本生成的提交时才补推。两边已一致时只核验并补装。
- 如果远端有新提交，先协调合并。如安装副本有独立改动，请保留这些改动，与源码比较后再决定如何接纳。
- 安装遇到写入错误时，脚本会尝试回滚本次已替换的文件。备份目录里的 `changes.json` 记录哪些文件原先就存在。GitHub 上已推送的提交会保留。
- 强制中断后若留下 `agy-sync/sync.lock`，先检查其中记录的进程号。确认同步进程已退出后再清理这一个锁文件。
