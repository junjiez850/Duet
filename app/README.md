# 应用源码

从仓库根目录运行 `./build.ps1`，生成 `build/Duet.exe`。

- `Window.cs` 承载 WebView2，连接界面与 Windows 本机功能。
- `Models.cs` 处理模型请求，`Storage.cs` 管理本机加密存储。
- `Files.cs`、`ReadOffice.cs`、`ReadPages.cs` 和 `Projects.cs` 读取参考资料和项目快照。
- `core.js` 管理讨论顺序、资料分批和定稿确认。`run.js` 调度模型调用。

构建时会把界面、图标和依赖嵌入程序。请在仓库根目录运行测试。
