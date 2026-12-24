# agy-quick-restart 协作约定

本文件供 Codex、Gemini 和其他协作者共用。以当前 Git 仓库为源码目录。Antigravity 的全局插件目录只保存安装副本。若从安装目录接手，请先回到维护者的源码仓库。

## 开始修改

- 先看 `git status -sb`、最近几条提交和 `CHANGELOG.md` 的未发布部分。核对分支和远端进度。工作区干净且只需快进时才使用 `git pull --ff-only`。
- 保留其他人的改动。两位助手同时工作时分别用分支和工作树，约定由一位负责合并、推送和本机同步。
- 保持 Node.js 22+、零运行时第三方依赖。修改重启行为时补充回归测试。测试用替身进程，避免操作维护者正在使用的客户端。

## 完成交接

1. 更新受影响的中英文文档。用 `node scripts/sync.mjs` 检查语法、清单版本和测试。Windows 也可用 `.\sync.ps1`。
2. 只暂存本次任务的文件，检查 `git diff --cached`。维护者在本机用 `git config --local --get agy.syncAfterChanges` 标记自己的工作流。值为 `true` 且用户已授权同步时，实现请求默认包含交付流程。只读审查、讨论和用户限定为本地的任务不推送。
3. 需要交付时，在 `main` 执行 `node scripts/sync.mjs --publish "一句话说明本次改动"`。脚本把说明写入未发布日志，验证后提交、推送，再把同一提交安装到本机。
4. 如果推送或安装中断，先核对本地提交和远端进度，再运行 `node scripts/sync.mjs --resume`。避免重复提交、强推、覆盖本机独立修改或自动发布 Release。
5. 交接时说明改了什么、测试结果、提交号、安装状态及仍需验证的内容。具体命令和恢复办法见 [开发指南](CONTRIBUTING.md)。
