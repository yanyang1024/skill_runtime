# 星轮外挂观察台：参考代码

这是一个**只读、合成数据、非生产**的参考工程，演示：

- 会话观察快照与 JSON Schema；
- 信号精确率、召回率、覆盖率、提升度和阈值回放；
- 证据绑定、允许拒判的 LLM 分类契约；
- 可筛选、下钻、标注和导出的本地看板。

不会访问或修改任何真实平台数据。默认分类器是确定性的 mock，远程模型适配器不会被默认构建调用。

## 运行

```bash
python build_observations.py
python -m unittest discover -s tests -v
npm install
npm test
npm run build
npm run dev -- --host 127.0.0.1 --port 7100
```

打开终端显示的本地地址。开发服务器支持 Vite 的 `--host`、`--port` 参数。

## 结构

- `src/observatory/`：Python 观察数据、信号评估、分类和报告模块。
- `src/main.js`：看板页面和交互。
- `src/metrics.js`：浏览器端实时回放计算。
- `config/`：信号与分类体系。
- `schemas/`：数据契约。
- `tests/`、`tests_js/`：单元测试。
- `public/data/dashboard_data.json`：生成的合成看板快照。

## 本地状态

“保存视图”和“观察标注”只使用当前浏览器的 `localStorage`。清除浏览器数据会丢失这些演示状态。生产化时应改用独立、可审计的标注存储。

## 远程分类适配器

`OpenAICompatibleClassifier` 仅作接口参考。只有显式实例化并配置 `STARWHEEL_LLM_API_KEY` 后才会发送请求；默认运行不需要也不会读取密钥。真实接入前必须补充脱敏、权限、预算、限流、重试和审计。

完整设计假设与限制见随附的《星轮外挂观察台_启发性参考方案.md》。
