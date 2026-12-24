---
title: "Objective-C 内存管理"
domain: development
domain_title: "应用开发"
section: ios
section_title: "iOS"
order: 4
reading_minutes: 4
---
Objective-C 的内存管理建立在引用计数模型之上，由早期手动管理（MRC）演进为编译器自动插桩的 ARC（Automatic Reference Counting）。ARC 并不是类似 Java 的后台追踪式垃圾回收器，而是**编译期静态分析 + 运行时引用计数与弱引用表协同**的确定性释放机制。

## 一、对象引用计数存在哪里

在 64 位 `arm64` 架构下，Runtime 并不会为所有对象一开始就分配哈希表，而是按成本从低到高分三层存放：

| 存储层次 | 适用对象 | 实现机制与特征 |
| --- | --- | --- |
| Tagged Pointer | 短 `NSNumber`、`NSDate`、短 `NSString` | 值直接编码在指针位中，不走堆分配，不参与引用计数 |
| 非指针 `isa`（`nonpointer`） | 绝大多数常规堆对象 | `isa` 高位中的 `extra_rc` 直接存引用计数减 1，零锁原子递增/递减 |
| `SideTable` 哈希表 | 引用计数溢出 `extra_rc` 上限时 | 将一半计数转存至 `SideTable::refcnts`，并将 `isa.has_sidetable_rc` 置 1 |

这种分层设计大幅降低了热路径上的锁竞争：绝大多数生命周期短、引用数少的对象，全程只需对自身 `isa` 做原子 CAS 操作即可完成 `retain` 与 `release`。

## 二、ARC 的所有权修饰符与编译期规则

开启 ARC 后，Clang 会根据方法命名约定（`alloc` / `new` / `copy` / `mutableCopy` 返回对象归调用方持有，其余默认自动释放）以及变量修饰符自动插入 `objc_retain`、`objc_release` 与 `objc_autoreleaseReturnValue`：

- **`__strong`**（默认）：强持有对象，超出作用域或重新赋值时自动释放旧值。
- **`__weak`**：弱引用，不增加引用计数；对象销毁时 Runtime 通过弱引用表将其自动置 `nil`（底层细节见 [runtime 如何实现 weak 属性](/library/development/ios/notes/runtime如何实现weak属性/)）。
- **`__unsafe_unretained`**：不增加引用计数，但对象销毁后**不会**自动置 `nil`，访问即触发野指针崩溃（`EXC_BAD_ACCESS`），仅在明确生命周期约束且对性能极其敏感的底层代码中使用。
- **`__autoreleasing`**：常用于 `NSError * __autoreleasing *` 等出参，把对象注册到最近的自动释放池中延迟释放。

此外，ARC 针对返回值做了著名的 **TLS（Thread Local Storage）优化**：被调函数通过 `objc_autoreleaseReturnValue` 检查调用方紧随其后是否调用了 `objc_retainAutoreleasedReturnValue`，若是则直接交接对象所有权，完全跳过入池与出池开销。

## 三、AutoreleasePool 与 RunLoop 的协作时机

`AutoreleasePool` 底层由多个 `AutoreleasePoolPage` 组成的双向链表实现，每页 4096 字节，采用栈式结构压入对象指针，并用 `POOL_BOUNDARY`（哨兵对象）标记嵌套边界。

在主线程中，系统默认向 `RunLoop` 注册了两个 Observer（详见 [RunLoop 与线程](/library/development/ios/notes/Runloop与线程/)）：

1. **`kCFRunLoopEntry`（最高优先级）**：进入 RunLoop 时调用 `_objc_autoreleasePoolPush()` 创建外层池。
2. **`kCFRunLoopBeforeWaiting` / `kCFRunLoopExit`**：线程即将休眠前先 `Pop` 释放本轮临时对象再 `Push` 新池；线程退出时执行最终 `Pop`。

因此，在主线程普通交互回调里创建的临时对象无需手动建池；但如果在一个循环里瞬间生成大量临时对象（如批量图片解码、大 JSON 解析），就必须显式包裹 `@autoreleasepool` 防止内存峰值触发 Jetsam 强杀：

```objc
for (NSString *path in imagePaths) {
    @autoreleasepool {
        UIImage *image = [UIImage imageWithContentsOfFile:path];
        [self processAndSaveThumbnail:image];
    }
}
```

## 四、高频循环引用与泄漏场景

确定性引用计数最大的结构性缺陷是**无法自动回收循环引用环**。工程中 90% 以上的内存泄漏集中在四类模式：

| 泄漏模式 | 强引用环路径 | 规范解法 |
| --- | --- | --- |
| Block 捕获 `self` | `self -> block -> self` | 外部 `__weak typeof(self) weakSelf = self;`，内部按需 `__strong` 保证单次执行完整性（详见 [Block 总结](/library/development/ios/notes/Block总结/)） |
| Delegate 误用 `strong` | `Controller -> SubView -> delegate(Controller)` | 协议属性一律声明为 `weak` |
| `NSTimer` / `CADisplayLink` | `RunLoop -> Timer -> target(self) -> Timer` | 使用 `NSProxy` 中间转发层、iOS 10+ Block 构造器（配合 `weakSelf`），或在退出前显式 `invalidate` |
| CoreFoundation 桥接泄漏 | `CFCreate...` / `CGImageRef` 未配对 `CFRelease` | ARC 不管理 C/CF 对象，必须成对调用 `CFRelease` 或使用 `__bridge_transfer` 移交所有权 |

## 五、失效边界与常见误区

- **“用了 `weakSelf` 就绝对安全”**：在异步回调中若直接多次使用 `weakSelf`，可能前半段非空、后半段变成 `nil` 导致状态半更新；必须在 Block 顶部用 `__strong typeof(weakSelf) strongSelf = weakSelf; if (!strongSelf) return;` 锁住本次执行生命周期。
- **误以为子线程自带 RunLoop 自动释放池**：默认创建的 `NSThread` 或裸 POSIX 线程若不手动创建 `@autoreleasepool`，触发 autorelease 的对象将延迟到线程销毁才释放，长生命周期后台线程会因此持续涨内存。
- **只看总内存不区分脏内存（Dirty Memory）**：iOS Jetsam 重点考核应用物理脏内存（详见 [客户端与前端内存及资源治理实战](/library/engineering/performance/20260525-memory-resource-governance/)），大图解码、未压缩缓存与离屏渲染往往比小对象循环引用更早触发 OOM。

## Checklist：iOS 内存管理与排雷自检

- [ ] 所有长生命周期回调 Block（网络、通知、动画、定时器）均检查是否存在 `self` 强引用环，且正确配合 `weak-strong dance`。
- [ ] `delegate`、`dataSource` 属性全部使用 `weak` 修饰；`NSTimer` 绝不直接强持有 `UIViewController`。
- [ ] 大批量文件/图片/数据循环处理显式包裹 `@autoreleasepool`，控制单轮内存峰值。
- [ ] 涉及 `CFTypeRef`、`CGImageRef`、`malloc` 等底层资源时，使用 Instruments Leaks / Allocations 与 Memory Graph Debugger 核验页面退出后实例计数归零。

