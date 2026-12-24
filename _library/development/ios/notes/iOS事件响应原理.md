---
title: "iOS 事件响应原理（响应者链）"
domain: development
domain_title: "应用开发"
section: ios
section_title: "iOS"
order: 8
reading_minutes: 3
---
在 iOS 中，只有继承自 `UIResponder` 的对象（`UIApplication`、`UIViewController`、`UIView` 及其子类）才能接收并处理触摸、按压、远程控制与运动事件。系统先通过自顶向下的 Hit-Testing 找到最佳命中视图（详见 [触摸事件传递和响应原理](/library/development/ios/notes/触摸事件传递和响应原理/)），再沿**响应者链（Responder Chain）**自底向上寻找真正处理事件的对象。

## 一、响应者链的默认向上路径

当最前端命中的 `UIView` 收到 `touchesBegan:withEvent:` 等回调时，若自身不处理或调用了 `[super touchesBegan:withEvent:]`，事件会沿着 `nextResponder` 指针逐级向上传递：

1. **普通 `UIView`**：若它是某个 `UIViewController` 的根视图（`vc.view`），则 `nextResponder` 指向该 `UIViewController`；否则指向父视图 `superview`。
2. **`UIViewController`**：若为子控制器，指向容器控制器的视图或父控制器；若为 `window.rootViewController`，则指向所在 `UIWindow`。
3. **`UIWindow`**：指向全局单例 `UIApplication`。
4. **`UIApplication`**：若 `AppDelegate` 继承自 `UIResponder` 且不是其他视图/控制器，则指向 `AppDelegate`；仍未处理则丢弃事件。

## 二、手势识别器、UIControl 与 touches 的优先级

实际开发中常遇到“为什么重写了 `touchesBegan:` 却没有生效，或者点击按钮与表格手势打架”的问题，根源在于 UIKit 的事件拦截顺序：

| 机制 | 触发时机与拦截行为 | 典型排查要点 |
| --- | --- | --- |
| `UIGestureRecognizer` | 窗口先将触摸发给命中视图及其祖先上挂载的手势识别器；识别成功后默认调用视图的 `touchesCancelled:` | 检查 `cancelsTouchesInView`（默认 `YES`）、`delaysTouchesBegan` 与手势代理 |
| `UIControl`（如 `UIButton`） | 内部通过 `sendAction:to:forEvent:` 派发 Target-Action，在自身 `touchesEnded:` 阶段触发 | 若父视图挂了 `UITapGestureRecognizer`，在 UIKit 中 `UIControl` 默认优先响应自身点击，但自定义手势仍需留意代理拦截 |
| 普通 `UIView` `touches*` | 优先级低于已识别的手势 | 若子视图需要独立处理触摸，可在手势代理 `gestureRecognizer:shouldReceiveTouch:` 中排除特定子视图 |

## 三、工程实践：基于响应者链的解耦路由

对于深层嵌套的 Cell 内部按钮，层层透传 Delegate 或 Block 会产生大量样板代码。借助响应者链可以优雅地向上冒泡自定义事件：

```objc
@implementation UIResponder (Router)
- (void)routerEventWithName:(NSString *)eventName userInfo:(NSDictionary *)userInfo {
    [[self nextResponder] routerEventWithName:eventName userInfo:userInfo];
}
@end
```

子视图只需调用 `[self routerEventWithName:@"order.pay" userInfo:@{@"id": orderId}]`，任意上层视图或 `UIViewController` 重写该方法即可拦截处理，无需逐层建立强引用回调。

## 常见误区与排查 Checklist

- [ ] 避免在自定义 `UIView` 中重写 `touchesBegan:` 时既不处理又不调 `super`，否则会静默截断响应者链导致上层收不到事件。
- [ ] 使用响应者链路由时，事件名应集中定义常量并在文档中明确消费方，防止隐式广播难以追踪。
- [ ] Cell 与 `UITableView` 点击冲突时，结合 [cell 事件和 didSelect 冲突](/library/development/ios/notes/cell事件和didSelect冲突/) 核对手势代理与 `cancelsTouchesInView` 设置。

