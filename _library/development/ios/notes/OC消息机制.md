---
title: "Objective-C 消息机制"
domain: development
domain_title: "应用开发"
section: ios
section_title: "iOS"
order: 3
reading_minutes: 4
---
Objective-C 是一门基于 C 语言的动态面向对象语言。与 C++ 在编译期就将大部分函数调用绑定为固定地址不同，Objective-C 将方法调用转译为运行时的消息发送函数 `objc_msgSend`。理解消息查找、缓存命中与三级转发机制，既能解释动态特性的底层代价，也是排查线上 `unrecognized selector sent to instance` 崩溃的根本前提。

## 一、编译期转译与 `objc_msgSend` 入口

在源代码中写下的 `[receiver doSomething:arg]`，经 Clang 编译后会改写为 C 函数调用：

```objc
// 源码调用
[person sayHello:@"world"];

// 编译后底层等价调用（含两个隐藏参数：self 与 _cmd）
((void (*)(id, SEL, NSString *))objc_msgSend)(person, @selector(sayHello:), @"world");
```

如果接收者为 `nil`，`objc_msgSend` 在汇编入口处会直接清空返回寄存器并返回，不会触发空指针解引用。这也是 Objective-C 中向 `nil` 发消息“安全静默”的真实来源。若目标方法返回值是较大结构体或浮点型，早期架构还会区分 `objc_msgSend_stret` 与 `objc_msgSend_fpret`；在现代 `arm64` 架构下，常规调用已统一收敛至 `objc_msgSend`，仅父类调用走 `objc_msgSendSuper`。

## 二、快速查找：汇编级 `cache_t` 哈希命中

因为几乎每一次对象交互都要经过消息发送，Runtime 把最高频的查找路径直接用汇编实现，目标是在几纳秒内命中方法缓存 `cache_t`：

1. 检查 `receiver` 是否为 `nil`（或 Tagged Pointer，需先映射到对应的类表）。
2. 通过对象的 `isa` 指针按位掩码取出类对象地址 `Class`（详见 [OC 的类和对象](/library/development/ios/notes/OC的类和对象/)）。
3. 定位类结构中的 `cache_t`，取出散列桶数组 `buckets` 和掩码 `mask`。
4. 计算 `index = sel & mask`，线性探测比较 `bucket.sel == _cmd`。
5. 命中后直接解码 `IMP`（在 arm64e 下配合指针认证 PAC），跳转执行目标函数；未命中则跳出汇编，进入 C/C++ 实现的慢速查找 `lookUpImpOrForward`。

## 三、慢速查找：方法列表与继承链回溯

进入 `lookUpImpOrForward` 后，Runtime 会加锁并沿继承链逐级搜索：

| 阶段 | 查找范围 | 查找策略与结果处理 |
| --- | --- | --- |
| 本类方法表 | 当前类的 `class_rw_t -> methods()` | 排序列表走二分查找，未排序列表线性扫描；命中后回填到本类 `cache_t` |
| 父类缓存 | `superclass -> cache_t` | 沿 `superclass` 逐级向上先查父类缓存，命中后同样写入**当前接收者类**的 `cache_t` |
| 父类方法表 | `superclass -> class_rw_t` | 遍历父类方法列表，直至根类 `NSObject`（类方法则沿元类链最终回到 `NSObject` 实例方法表） |
| 全部未命中 | 进入消息补救流程 | 触发动态方法解析与消息转发，仍无处理则抛出异常崩溃 |

需要注意：当一个类包含多个 Category 且声明了同名方法时，后编译进二进制的 Category 方法会被插入到 `method_list` 更靠前的位置，因此慢速查找会优先命中最后参与编译的 Category 实现（详见 [Category 和 Extension](/library/development/ios/notes/Category和Extension/)）。

## 四、三级动态补救：解析、快速转发与完整转发

当本类及继承链都找不到对应 `IMP` 时，Runtime 并不会立即崩溃，而是依次给出三次补救机会：

```objc
// 第一级：动态方法解析（最轻量，直接补一个 IMP）
+ (BOOL)resolveInstanceMethod:(SEL)sel {
    if (sel == @selector(dynamicAction)) {
        class_addMethod(self, sel, (IMP)dynamicActionIMP, "v@:");
        return YES;
    }
    return [super resolveInstanceMethod:sel];
}

// 第二级：备用接收者（快速转发，把消息交给另一个对象处理）
- (id)forwardingTargetForSelector:(SEL)aSelector {
    if (aSelector == @selector(proxyAction)) {
        return self.backupHandler;
    }
    return [super forwardingTargetForSelector:aSelector];
}

// 第三级：完整消息转发（开销最高，可修改参数、目标或批量分发）
- (NSMethodSignature *)methodSignatureForSelector:(SEL)aSelector {
    if (aSelector == @selector(customAction:)) {
        return [NSMethodSignature signatureWithObjCTypes:"v@:@"];
    }
    return [super methodSignatureForSelector:aSelector];
}

- (void)forwardInvocation:(NSInvocation *)anInvocation {
    [anInvocation invokeWithTarget:self.fallbackTarget];
}
```

三级机制的工程取舍非常明确：

- **第一级 `resolveInstanceMethod:` / `resolveClassMethod:`**：适合 `@dynamic` 属性（如 CoreData 托管对象）或延迟按需绑定实现，添加成功后会重新走一次缓存写入，后续调用几乎无额外开销。
- **第二级 `forwardingTargetForSelector:`**：适合轻量代理与多继承模拟（如弱引用 Proxy 打破定时器循环引用），不构造 `NSInvocation`，性能远优于完整转发。
- **第三级 `forwardInvocation:`**：只有当需要拦截参数、记录上下文或将一条消息分发给多个目标时才使用。若 `methodSignatureForSelector:` 返回 `nil`，Runtime 会调用 `doesNotRecognizeSelector:` 并抛出 `NSInvalidArgumentException`。

## 五、失效边界与常见误区

- **滥用全局防崩溃转发会掩盖真实缺陷**：在 `NSObject` 分类里盲目拦截所有未知消息虽然能压低表面崩溃率，但会让返回值变成脏数据或 `nil`，把显性崩溃转化为难以追踪的业务数据错乱。若必须做兜底，应只针对白名单场景并强制上报带调用栈的非致命异常。
- **忽略 `cache_t` 扩容清零代价**：当缓存占用率达到阈值（如 3/4 或 7/8）时，Runtime 会扩容并直接清空旧桶重新热身；不要在极端高频循环中反复动态新增方法导致缓存频繁刷新（延伸见 [runtime 性能优化](/library/development/ios/notes/runtime性能优化/)）。
- **混淆 `[self class]` 与 `[super class]`**：`[super class]` 调用的是 `objc_msgSendSuper`，只是搜索起点改为父类，但消息接收者 `self` 依然是当前子类实例；因为 `class` 方法定义在 `NSObject` 中，返回结果仍是子类本身。

## Checklist：消息机制排查与工程自检

- [ ] 遇到 `unrecognized selector` 时，先核对接收者真实运行时类型（是否被错误反序列化为 `NSNull` 或 `NSNumber`）及符号链接标记（静态库 Category 是否遗漏 `-ObjC`）。
- [ ] 需要做消息代理或解耦转发时，优先使用 `forwardingTargetForSelector:`，避免无谓进入 `NSInvocation` 完整转发。
- [ ] 对 `@dynamic` 或运行时挂载的方法，明确给出正确的 Type Encoding（如 `"v@:@"`），防止参数栈对齐异常。
- [ ] 任何线上消息兜底方案都必须附带可观测告警与堆栈上报，确保问题在灰度期即可暴露修复。

