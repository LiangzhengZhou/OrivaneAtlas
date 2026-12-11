# Markdown 阅读目录

桌面阅读器在正文右侧提供可收起的目录。紧凑布局（视口宽度 ≤ 900 CSS px）使用底部面板，选章即收起并将焦点移到原文标题。同一文档标签保留选中的标题和已展开的分支。

## 浏览器验收

| 设备视口 | 编辑前 | 浅色 | 深色 |
| --- | --- | --- | --- |
| Windows 桌面浏览器 | [原目录](evidence/session439/desktop-before.png) | [右侧栏](evidence/session439/desktop-light.png) | [右侧栏](evidence/session439/desktop-dark.png) |
| Pixel 7 浏览器模拟 | [原目录](evidence/session439/mobile-before.png) | [底部面板](evidence/session439/mobile-light.png) | [底部面板](evidence/session439/mobile-dark.png) |

本地构建通过。桌面中英文、手机中文三种 Chromium 配置各通过四个场景（12/12），覆盖四层目录、长文位置恢复、修订与导出、HTML 笔记导入。长文用例含 120159 字符、18 章和 37 个标题，包含跳级、重复子标题和代码块内的伪标题。短笔记沿用无目录入口的阅读布局。

本地 `pnpm check` 成功结束。Vitest 1607 通过，1 项可选原生传输测试因未指定测试程序而跳过。最终修改亦通过 lint、类型和依赖边界检查。

```powershell
pnpm build
pnpm test:e2e --grep 'long Markdown contents|reading outline fits|notes, safe reading|HTML note imports directly'
```

本次改动属于阅读界面和标签页临时状态，无持久化迁移。原生安装版和 Android 真机验证待发布候选阶段执行。
