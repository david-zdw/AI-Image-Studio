# 窗边花瓶 · 虚拟镜头示意素材

原创程序化静物，专为 Image Studio 制作；本项目可随应用再分发。画面由 `mobile/tools/bake-lens-preview.py` 本地生成，无输入媒体、第三方图片、用户图、私密历史或付费生图服务。最终 JPEG 不依赖字体；拼图的英文字仅用于验证，不进应用。

固定场景和焦点，构图由同一机位视野裁切模拟：焦距数字对应项目内十一种取景提示，并非实机视场换算、透视变化或微距倍率。景深近似为五档：独立柔化远景与桌面饰物层，始终保留花与花瓶层；光圈间不模拟曝光变化。不是实际生成结果。

重建（本机已用 Python 3、NumPy 2.3.5、Pillow 12.3.0）：

```sh
python mobile/tools/bake-lens-preview.py
```

该命令输出 `mobile/src/assets/lens-preview/window_*.jpg`、Metro 静态索引 `mobile/src/assets/lens-preview/frames.js` 和测试拼图 `mobile/tools/lens-preview/contact-sheet.jpg`。

像素回归：`python mobile/tools/lens-preview/test-optics.py`。组件挂载测试：按[构建说明](../../../docs/BUILD.md#测试)设置外部守护器，在 `mobile/` 下运行 `python tools/run-guarded-tests.py --evidence ../out/lens-first lens-preview09.test.mjs`。
