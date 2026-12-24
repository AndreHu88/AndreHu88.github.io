---
title: "Objective-C Runtime 性能优化要点"
domain: development
domain_title: "应用开发"
section: ios
section_title: "iOS"
order: 999
reading_minutes: 2
---
Objective-C 的动态派发为工程带来了极高的灵活性，但在主线程 60/120Hz 渲染窗口（每帧仅 8.3–16.6ms）或大批量数据循环中，不当使用 Runtime 特性会累积出可观的 CPU 耗时。性能优化的原则不是“全面抛弃动态性”，而是**识别热路径并消除不必要的动态查找与锁竞争**。

## 一、常见 Runtime 开销来源对比

| 操作类型 | 相对耗时量级 | 根因说明 |
| --- | --- | --- |
| 直接 C 函数 / 缓存 `IMP` 调用 | 最低（~1–2 ns） | 静态跳转或直接函数指针调用，无查找开销 |
| `objc_msgSend`（命中 `cache_t`） | 极低（~3–5 ns） | 汇编级哈希桶命中，常规业务完全无需担心 |
| `objc_msgSend`（缓存未命中 / 慢速查找） | 中等（几十~数百 ns） | 加锁遍历类与父类方法列表并回填缓存 |
| 关联对象读写 / `weak` 高频读写 | 中等（含锁开销） | 触发全局分桶锁与哈希查找 |
| 完整消息转发（`NSInvocation`） | 高（微秒级） | 需构造签名与参数栈帧，热点路径严禁出现 |

## 二、四项高性价比优化实践

1. **极端热点循环中缓存 `IMP` 函数指针**：当需要在单帧内对同一个对象的同一方法调用数万次（如音频采样、像素批处理、高频解析）时，可先用 `methodForSelector:` 取出 `IMP`，转为 C 函数指针直接调用，彻底跳过循环内的 `objc_msgSend`：
   ```objc
   void (*setter)(id, SEL, NSInteger) =
       (void (*)(id, SEL, NSInteger))[target methodForSelector:@selector(processValue:)];
   for (NSInteger i = 0; i < count; i++) {
       setter(target, @selector(processValue:), buffer[i]);
   }
   ```
2. **避免在渲染与滚动路径触发消息转发**：`forwardingTargetForSelector:` 尚可接受，但 `forwardInvocation:` 开销显著。代理转发、AOP 拦截或安全兜底应尽量避免落入 `cellForRowAtIndexPath:`、`layoutSubviews`、`scrollViewDidScroll:` 等帧级回调。
3. **反射元数据做好类级别缓存**：字典转模型或序列化框架调用 `class_copyPropertyList`、`property_getAttributes` 属于重操作，必须在首次解析该 `Class` 时将属性描述缓存到静态字典中，后续实例化直接复用元数据。
4. **收紧 `+load` 方法与类数量膨胀**：每一个实现 `+load` 的类和分类都会强制触发类加载与冷启动主线程串行执行（详见 [iOS 冷启动性能优化](/library/development/ios/practices/20260406-ios-startup-performance/)）。非必要不写 `+load`，优先迁移至 `+initialize` 或延迟懒注册。

## 失效边界与测量纪律

- **严禁凭直觉做微优化**：99% 的业务界面卡顿来自主线程 IO、大图解码、AutoLayout 约束重算或离屏渲染（详见 [iOS 卡顿治理体系](/library/engineering/stability/20260420-ios-jank-governance/)），而非普通 `objc_msgSend`。
- **先 Profile 再动手**：所有 Runtime 级优化必须以 Instruments Time Profiler 的真实热点占比为依据，避免为了节省 0.1% CPU 牺牲代码可读性与安全性。

