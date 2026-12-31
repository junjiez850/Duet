# 测试说明

请在仓库根目录使用 PowerShell 运行 `./test.ps1`。首次执行会从 NuGet 下载依赖，需要 Node.js 运行前端测试。

- `Backend.cs`、`ImportTests.cs` 和 `ProjectTests.cs` 验证本机存储、文件读取、项目导入及模型接口响应处理。
- `core.test.cjs` 和 `files.test.cjs` 检查发言顺序、定稿确认、批次切换及重启恢复。
- 构建完成后，可运行 `node test/ui-fixture.cjs` 打开模拟界面。请使用测试数据，不要输入真实密钥。

运行 `./test-projects.ps1` 可扩展归档格式测试，需要 Windows tar.exe 和 WinRAR。只有显式添加 `-Live` 参数的连接测试会请求真实模型。
