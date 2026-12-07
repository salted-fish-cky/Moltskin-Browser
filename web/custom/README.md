# web/custom — Fork 定制前端资源

这个目录属于 fork 定制区，通过 `/custom/assets/<path>` 对外提供，例如：

```text
web/custom/bootstrap.js  ->  GET /custom/assets/bootstrap.js
web/custom/theme.css     ->  GET /custom/assets/theme.css
```

规则：

1. **不要**往 `web/js/`、`web/styles/` 里加定制文件。那两个目录由上游
   `main.py` 的 `JS_FILES` / `STYLE_FILES` 白名单控制，每加一个文件都要改上游代码。
2. **不要**把密钥、token、用户数据放在这里：前缀 `/custom/assets/` 是无鉴权静态资源，
   与 `/js/`、`/styles/` 同级。
3. 需要在面板里加载定制脚本时，在 `web/index.html` 里加**唯一一行**注入：

   ```html
   <script src="/custom/assets/bootstrap.js" defer></script>
   ```

   这行是 fork 唯一需要修改的上游 UI 文件，合并上游时按「保留双方」处理即可。
4. 文件路径会被 `resolve()` 校验，`..` 与符号链接逃逸一律 404；不要依赖目录列表。
