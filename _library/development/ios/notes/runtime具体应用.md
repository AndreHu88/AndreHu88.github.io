---
title: "Objective-C Runtime 具体应用与治理边界"
domain: development
domain_title: "应用开发"
section: ios
section_title: "iOS"
order: 999
reading_minutes: 3
---
Objective-C Runtime 将类结构、方法列表、属性元数据与消息分发全部暴露为可查询、可修改的 C 接口（`<objc/runtime.h>`）。合理使用 Runtime 可以优雅解决横切关注点与框架扩展问题；但如果缺少边界约束，也会引入难以排查的隐式行为冲突。

## 一、四大高频实战应用场景

### 1. Method Swizzling（方法交换 / AOP 无侵入埋点）

用于页面曝光统计、统一导航栏样式、网络监控或系统版本兼容兜底。标准工业级写法必须满足三个条件：放在 `+load` 中执行、用 `dispatch_once` 保证仅交换一次、先 `class_addMethod` 防止子类未重写方法时误改父类实现：

```objc
+ (void)load {
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        Class cls = [self class];
        SEL origSel = @selector(viewDidAppear:);
        SEL swizSel = @selector(kb_viewDidAppear:);
        Method origMethod = class_getInstanceMethod(cls, origSel);
        Method swizMethod = class_getInstanceMethod(cls, swizSel);
        BOOL added = class_addMethod(cls, origSel, method_getImplementation(swizMethod),
                                     method_getTypeEncoding(swizMethod));
        if (added) {
            class_replaceMethod(cls, swizSel, method_getImplementation(origMethod),
                                method_getTypeEncoding(origMethod));
        } else {
            method_exchangeImplementations(origMethod, swizMethod);
        }
    });
}
```

### 2. Associated Objects（关联对象为 Category 扩展存储属性）

Category 默认不能直接生成成员变量（`ivar`），通过 `objc_setAssociatedObject` / `objc_getAssociatedObject` 可按需外挂存储属性，常用于为 `UIControl` 绑定回调 Block 或为视图附加业务标识。底层由全局 `AssociationsHashMap` 维护，对象 `dealloc` 时自动按内存策略释放（注意：`OBJC_ASSOCIATION_ASSIGN` 不会自动置 `nil`，若需弱引用应通过弱引用包装对象实现）。

### 3. 反射与序列化（字典转模型 / 自动化归档）

通过 `class_copyPropertyList` / `class_copyIvarList` 读取类的属性名与类型编码，配合缓存映射表，可以自动完成 JSON ↔ Model 解析（如 YYModel、MJExtension）以及 `NSCoding` / `NSSecureCoding` 的通用编解码，大幅减少手写样板代码。

### 4. KVO 底层动态子类（`NSKVONotifying_XXX`）

Foundation 的 KVO 本质上是在运行时调用 `objc_allocateClassPair` 动态派生子类，重写被观察属性的 Setter 并在前后插入 `willChangeValueForKey:` / `didChangeValueForKey:`，随后通过 `object_setClass` 修改对象的 `isa` 指针。

## 二、失效边界与治理红线

| 风险点 | 具体后果 | 工程防线 |
| --- | --- | --- |
| 多方 SDK 重复 Swizzle 同一系统方法 | 交换链顺序不可控、递归死循环或原始参数丢失 | 禁止在业务模块随意新增 Swizzle；统一收口至基础治理层并登记清单 |
| 在 `+load` 中做重逻辑 | 直接拖慢应用 `pre-main` 冷启动耗时 | `+load` 只做极轻量的钩子注册，或延后到首屏后按需初始化（详见 [iOS 冷启动性能优化](/library/development/ios/practices/20260406-ios-startup-performance/)） |
| 滥用关联对象存大对象 | 脱离标准属性内存视图，排查泄漏成本高 | 能用组合/继承解决的绝不靠关联对象硬塞状态 |

## Checklist：引入 Runtime 技巧前的评审核对

- [ ] 确认常规面向对象手段（组合、协议、代理）确实无法优雅覆盖需求，再引入 Runtime。
- [ ] Swizzling 代码严格包含 `dispatch_once`、`class_addMethod` 检查以及命名空间前缀（如 `kb_`）。
- [ ] 关联对象未误用 `OBJC_ASSOCIATION_ASSIGN` 指向可能提前释放的 OC 对象。

