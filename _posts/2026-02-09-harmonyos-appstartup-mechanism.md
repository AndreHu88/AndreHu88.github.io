---
layout:         post
title:          HarmonyOS AppStartup 启动框架：任务图、线程语义与初始化治理
date:           2026-02-09 10:09:00 +0800
tags:           [HarmonyOS]
categories:
comments: false
---

应用的启动初始化往往以一种看似简单、实际上最难治理的形式开始：把日志、配置、数据库、SDK、缓存和预加载全部塞进 `UIAbility.onCreate`。任务少时只是代码变长；任务增多后，它会同时产生三个问题：所有工作默认挤在主线程，依赖关系散落在调用顺序中，失败后没有统一的完成语义。

HarmonyOS Stage 模型的 AppStartup 不是“让启动自动变快”的开关，而是一套**声明任务、表达依赖、选择执行时机并观察结果**的启动编排机制；公开入口与配置关系以 [HarmonyOS AppStartup 指南](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/app-startup) 为准。本文讨论它如何工作，以及如何把它用成可审查的初始化治理工具，而不是另一处集中堆放的 `init()`。

## 把初始化看成 DAG，而不是一条长队列

一个启动任务是图中的节点；“B 必须在 A 成功完成后才能开始”是一条从 A 到 B 的有向边。若图中不存在环，它就是有向无环图（DAG）。框架可以按依赖关系安排就绪任务：前置任务完成后，其后继才变为可执行；彼此独立的任务才有并行的可能。

```text
                 ┌── FeatureFlags（taskPool） ─┐
基础配置 ────────┤                              ├── 首页依赖服务
                 └── 日志上下文（mainThread） ──┘

埋点预热（手动启动）  不在首屏关键路径上
```

这张图先于任何线程选择。把一个有依赖的任务强行放进线程池，不能消除依赖；反过来，把无依赖任务全部放在主线程，只会把本可以并行的空隙串行化。循环依赖则没有“正确运行顺序”：A 等 B、B 又等 A，必须在配置审查阶段拆掉，而不是在线上靠超时掩盖。

## 四类配置如何协作

AppStartup 的配置分散在不同职责的位置，但它们共同定义一份执行计划：

| 位置或类型 | 负责什么 | 不该负责什么 |
| --- | --- | --- |
| `module.json5` 的 `appStartup` | 让 entry 模块引用启动框架配置 | 编写业务初始化逻辑 |
| `startup_config.json` | 声明任务名称、入口、依赖、线程与自动/手动模式 | 持有运行时状态 |
| [`StartupConfigEntry` / `StartupConfig`](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-app-appstartup-startupconfigentry) | 设置整体超时与完成监听 | 偷偷执行一组业务任务 |
| [`StartupTask`](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-app-appstartup-startuptask) | 实现一个可单独命名、验证和失败的初始化单元 | 承担所有 SDK 的总入口 |

下面的配置用抽象任务演示关键字段。真实项目应按当前 SDK 的字段和 API Level 核对；名称必须全局唯一，依赖只写任务名而不是文件路径。

```json
{
  "startupTasks": [
    {
      "name": "BootstrapConfig",
      "srcEntry": "./ets/startup/BootstrapConfigTask.ets",
      "runOnThread": "mainThread",
      "waitOnMainThread": true
    },
    {
      "name": "WarmCache",
      "srcEntry": "./ets/startup/WarmCacheTask.ets",
      "dependencies": ["BootstrapConfig"],
      "runOnThread": "taskPool",
      "waitOnMainThread": false
    },
    {
      "name": "PrepareDiagnostics",
      "srcEntry": "./ets/startup/PrepareDiagnosticsTask.ets",
      "dependencies": ["BootstrapConfig"],
      "excludeFromAutoStart": true
    }
  ],
  "configEntry": "./ets/startup/AppStartupConfig.ets"
}
```

`module.json5` 中的引用保持很小：

```json
{
  "module": {
    "name": "entry",
    "type": "entry",
    "appStartup": "$profile:startup_config"
  }
}
```

这种“配置描述图、任务文件实现节点”的分离很重要。它让代码审查者无需进入每个 SDK，就能先看出首屏依赖了什么、哪些任务能并行、哪些任务被故意延后。

## 自动与手动模式不是快慢开关

默认自动模式在 AbilityStage 组件容器构建期间加载配置并运行自动任务；自动与手动任务的配置边界由 [AppStartup 指南](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/app-startup) 定义。它适合页面真正依赖的前置能力，例如决定区域、协议版本或安全上下文的轻量配置。把所有任务放进自动模式，即使其中一部分在任务池执行，也可能因为等待策略延长首屏关键路径。

设置 `excludeFromAutoStart` 的任务由手动模式执行。页面已经建立、用户尚未触发相关能力时，再调用 `startupManager.run` 启动它。适合低频功能的索引预热、可选诊断或非首屏 SDK，但不要把“必须成功才能展示首页”的任务伪装成手动任务；那只会把启动错误挪到首次点击。

```ts
import { startupManager, UIAbility, Want, AbilityConstant } from '@kit.AbilityKit'

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    // 自动任务由框架处理；这里只启动配置中明确排除的非关键任务组。
    startupManager.run().catch((error: Error) => {
      // 记录可诊断错误，不能因可选能力失败阻断页面。
      console.error(`Manual startup failed: ${error.message}`)
    })
  }
}
```

手动启动不意味着可以绕过依赖关系。若任务依赖自动任务，应保证自动任务的完成语义已被框架满足；若一组任务只在某功能进入时才需要，最好让它们构成独立子图，而不是从首屏图中拉出一条跨越很远的边。

## 线程与等待：两个维度，不能混为一谈

`runOnThread` 决定任务在哪类线程执行，`waitOnMainThread` 则决定主线程是否等待任务完成。它们回答的是不同问题：前者是“谁做”，后者是“首屏是否被这个结果卡住”。

| 组合 | 合理用途 | 常见误用 |
| --- | --- | --- |
| mainThread + wait | 极小、首屏必须且触碰 UI/主线程能力的前置步骤 | 在主线程读取大文件或初始化重 SDK |
| taskPool + wait | 结果确实是首屏依赖的计算，且有严格时间预算 | 以为后台线程就不会影响首帧 |
| taskPool + 不等待 | 可延期 I/O、缓存预热、可失败的优化 | 任务完成后直接跨线程更新 UI |
| 手动执行 | 低频或用户触发前才需的能力 | 把真正关键的安全/配置逻辑延后 |

“异步”只说明调用方没有同步占用线程，不代表页面得到的数据已经一致。任何异步任务向 UI 或共享状态发布结果时，都应明确版本和线程边界：后台任务产出不可变结果；主线程或状态拥有者检查当前页面/配置版本后再应用；较晚返回的旧结果不能覆盖新的选择。

## 任务实现要把幂等与失败写进接口

一个任务应只做一类初始化，并能安全面对两种现实：框架重建或业务重试导致它被再次请求，以及依赖服务短暂失败。不要用“静态布尔值已经初始化”草率解决：若第一次只完成了一半，布尔值会把坏状态永久标为成功。

下面是示意任务。它把“已发布的配置快照”作为成功条件，将解析和发布分开；真实 I/O、错误类型和配置模型应由项目替换。

```ts
import { StartupTask, common } from '@kit.AbilityKit'

@Sendable
export default class BootstrapConfigTask extends StartupTask {
  async init(context: common.AbilityStageContext): Promise<void> {
    const rawConfig = await readBootstrapConfig(context)
    const nextSnapshot = validateConfig(rawConfig)

    // publish 需要是原子替换；不要一边解析一边暴露半成品状态。
    AppConfigurationStore.publish(nextSnapshot)
  }

  onDependencyCompleted(dependence: string, result: Object): void {
    console.info(`dependency ${dependence} completed: ${JSON.stringify(result)}`)
  }
}
```

示例故意不在 `init` 中吞掉错误。一个首屏必须的任务若失败，应让启动框架监听器获得失败，随后由应用选择受控降级、重试界面或停止进入依赖该能力的路径；一个可选任务则可以记录失败并允许功能按需重试。错误策略属于任务图设计的一部分，不能统一写成 `catch {}`。

## 给启动任务建立治理，而不是只建立目录

每个任务至少应有：唯一名称、责任说明、直接依赖、执行线程、是否阻塞首屏、最大耗时、失败影响和可观测事件。把这些字段写入团队的启动任务清单后，新增 SDK 时就能回答“它为什么必须在首帧前完成”。

建议按关键路径测量，而非只记录总启动时间。为配置加载、依赖图完成、首屏可用分别打点；结合 `StartupListener` 记录任务名、耗时、线程、错误码与应用版本。若一个依赖图重构后总任务更多但关键路径更短，它通常仍是正确优化。

验证应至少覆盖：配置引用失效；任务名重复；循环依赖；前置任务失败；任务超时；可选任务失败后重试；页面离开后晚到结果不污染新状态；以及冷启动与进程复用下的幂等性。这样 AppStartup 才不是“启动时跑一堆代码”，而是一份能解释、测量和演进的系统初始化合同。

## 从配置到执行：框架到底做了什么

AppStartup 解决的是应用初始化的**编排**，不是替应用决定业务优先级。它在 Stage 模型的 AbilityStage 构建过程中读取配置：自动模式任务在 AbilityStage 的创建流程中被调度，手动模式任务则等待应用显式调用 `startupManager.run()`。因此，`UIAbility.onCreate` 不是再塞一组自动任务的地方；它更适合承接已经完成的前置合同、加载页面，或在明确时机触发被排除的手动任务。

这段时序需要和“页面已经可见”分开理解：

```text
进程创建
  ↓
读取 entry 的 appStartup 配置与 StartupConfigEntry
  ↓
构造 AbilityStage，调度自动任务图
  ├─ 依赖完成 → 调用后继任务的 onDependencyCompleted
  └─ 所有依赖满足 → 调用该任务 init(context)
  ↓
AbilityStage.onCreate / UIAbility 创建 / 页面加载
  ↓
首屏可见后，按需 startupManager.run() 执行手动任务图
```

图中的“依赖完成”不是口头约定，而是任务 API 的调用顺序：框架先对当前任务的每个依赖调用 `onDependencyCompleted(dependence, result)`，依赖全部处理完，才会调用该任务的 `init`。这意味着 `onDependencyCompleted` 适合收集依赖结果或做轻量校验，不适合启动新的网络请求或在其中偷偷初始化另一套 SDK；否则依赖图之外又出现了一条不可见的时序边。

任务图可以用入度推导，而不是凭直觉排列。设 `Config` 耗时 10ms，`Storage` 耗时 180ms，`Session` 耗时 90ms，`SearchIndex` 耗时 400ms；其中 Storage 与 Session 都依赖 Config，SearchIndex 依赖 Storage。

```text
串行写法：Config → Storage → Session → SearchIndex = 680ms

依赖图：      Config (10ms)
              /           \
   Storage (180ms)      Session (90ms)
         |
   SearchIndex (400ms)

首屏只依赖 Config + Session：关键路径约 100ms
后台预热还要走完 Config + Storage + SearchIndex：约 590ms
```

只要首页不真正依赖 SearchIndex，就不该让它成为主线程等待的前置条件。相反，如果首页渲染前必须确认 Session，就算它运行在任务池，`waitOnMainThread: false` 也只是把问题从白屏变成首次交互的竞态。关键路径是业务依赖路径，不是“写了多少 async”。

## 用一张任务图替代初始化大杂烩

下面的四个任务没有绑定具体业务，但它们代表常见的分类。`BootstrapConfig` 产出基础环境；`PrepareSession` 使用该环境产生首页必需的轻量结果；`WarmLocalCache` 做可延迟 I/O；`PrepareDiagnostics` 只有在页面稳定后或用户进入相关功能时才需要。

```json
{
  "startupTasks": [
    {
      "name": "BootstrapConfig",
      "srcEntry": "./ets/startup/BootstrapConfigTask.ets",
      "runOnThread": "mainThread"
    },
    {
      "name": "PrepareSession",
      "srcEntry": "./ets/startup/PrepareSessionTask.ets",
      "dependencies": ["BootstrapConfig"],
      "runOnThread": "taskPool",
      "waitOnMainThread": true
    },
    {
      "name": "WarmLocalCache",
      "srcEntry": "./ets/startup/WarmLocalCacheTask.ets",
      "dependencies": ["BootstrapConfig"],
      "runOnThread": "taskPool",
      "waitOnMainThread": false
    },
    {
      "name": "PrepareDiagnostics",
      "srcEntry": "./ets/startup/PrepareDiagnosticsTask.ets",
      "dependencies": ["BootstrapConfig"],
      "excludeFromAutoStart": true
    }
  ],
  "configEntry": "./ets/startup/AppStartupConfig.ets"
}
```

`waitOnMainThread` 只有在 `runOnThread` 为 `taskPool` 时才表达“主线程是否等待”的差异；把它填在主线程任务上不会让主线程任务变成非阻塞。默认值同样是设计的一部分：未明确线程的任务默认在主线程，未明确等待策略的任务会让主线程等待。一个大型项目不能靠省略字段“恰好更快”，应显式写出关键路径的每项选择。

还要注意任务名是图的节点 ID，不是展示标题。重命名一个节点时，所有 `dependencies` 都必须一起更新；复制任务文件却保留同名节点，会让配置失去唯一性。任务文件路径只负责加载实现，不能拿来表达依赖。将“某文件 import 了另一个文件”当作依赖关系，会造成配置图和真实执行图不一致。

## StartupConfigEntry 是全局结果边界，不是又一个任务容器

`StartupConfigEntry.onConfig()` 在框架启动时返回公共配置。这里适合放总超时和总体完成监听，不适合执行网络、磁盘或 SDK 初始化；后者会绕过任务图、线程策略和依赖可观测性。

```ts
import { StartupConfig, StartupConfigEntry, StartupListener } from '@kit.AbilityKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { hilog } from '@kit.PerformanceAnalysisKit'

export default class AppStartupConfig extends StartupConfigEntry {
  onConfig(): StartupConfig {
    const onCompleted = (error: BusinessError<void>) => {
      if (error) {
        hilog.error(0x0000, 'AppStartup',
          'startup completed with error: %{public}d %{public}s', error.code, error.message)
        StartupMetrics.recordFrameworkFailure(error.code)
        return
      }
      StartupMetrics.recordFrameworkCompleted()
    }

    const listener: StartupListener = { onCompleted }
    return { timeoutMs: 8_000, startupListener: listener }
  }
}
```

`onCompleted` 表示这次启动框架所调度的任务已经完成、超时或出错，不是“首页的每项业务都完全可用”的万能信号。首页是否可交互，应由页面自己的状态合同决定；例如配置可用而缓存预热仍在进行时，页面可以展示网络数据，缓存只是在后台改善下一次访问。把首屏埋点完全挂在监听器上，会把可选任务的慢速误计为用户可见启动慢。

超时也不是重试机制。它是阻止一组初始化无限拖住启动流程的上界。超时后应该记录任务图、设备条件和错误码，并由业务决定降级、显示可恢复错误还是稍后重试；不能把超时时间从 10 秒改成 60 秒来“解决”死锁、DNS 卡住或 SDK 未返回的问题。

## 任务结果、幂等与跨线程发布

`StartupTask` 采用 Sendable 约束，任务类需要显式标注 `@Sendable`。这不是样板装饰：当任务可能在 `taskPool` 运行时，任务自身以及跨线程传递的数据必须符合并发边界。不要将 UI 对象、可变页面状态或非线程安全单例直接捕获到任务里；后台任务应产出普通值或不可变快照，再由合适的状态拥有者在主线程应用。

下面的任务把“解析完成且发布完整配置快照”定义为成功条件。它不在解析过程中暴露半成品，也不以一个静态布尔值替代真实状态：

```ts
interface BootstrapSnapshot {
  readonly environment: string
  readonly featureVersion: number
  readonly fetchedAt: number
}

@Sendable
export default class PrepareSessionTask extends StartupTask {
  private bootstrap?: BootstrapSnapshot

  onDependencyCompleted(dependence: string, result: Object): void {
    if (dependence === 'BootstrapConfig') {
      this.bootstrap = result as BootstrapSnapshot
    }
  }

  async init(context: common.AbilityStageContext): Promise<Object> {
    if (!this.bootstrap) {
      throw new Error('BootstrapConfig result is unavailable')
    }
    const session = await SessionFactory.create(this.bootstrap, context)
    AppServices.publishSession(session)
    return { sessionVersion: session.version }
  }
}
```

生产代码还需要处理“首次只完成一半”的情况。若任务在创建缓存目录后、写入索引前失败，下一次启动不能只看 `initialized = true`；应检查完整结果是否存在、版本是否匹配、是否需要清理不完整产物。对于不具备幂等语义的第三方 SDK，应将真正的一次性初始化封在单一任务中，并明确失败后的进程内策略：禁止重试、可安全重试，或只能在下一次冷启动重试。

异步任务的晚到结果也是版本问题。用户切换环境、账号或语言后，旧任务可能在新状态就绪后才返回；后台任务发布前应比较其输入版本，过期就丢弃结果。AppStartup 负责依赖顺序，不知道“当前账号是否已经换了”，所以这部分不能外包给框架。

## 自动模式与手动模式应形成两张独立的子图

自动模式适合“没有它，后续系统组件或首页合同不成立”的小而确定的任务。手动模式适合用户尚未进入相关能力时不必准备的任务。将任务标记为 `excludeFromAutoStart: true` 后，应用在恰当时机调用 `startupManager.run()`；框架会执行配置中的手动任务，而不是按调用者名称随意挑选一个任务。

```ts
import { startupManager, UIAbility, Want, AbilityConstant } from '@kit.AbilityKit'

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    // 自动任务已由框架调度；手动任务应放在明确的产品时机执行。
    this.startOptionalPreparation()
  }

  private async startOptionalPreparation(): Promise<void> {
    try {
      await startupManager.run()
    } catch (error) {
      StartupMetrics.recordManualFailure(`${error}`)
      // 可选能力失败只影响对应功能，不阻塞首页。
    }
  }
}
```

不要把“手动”理解成“随时执行都一样”。若 `PrepareDiagnostics` 依赖基础配置，它应保留这条显式边；若某个能力只在登录后才有意义，就不要让它依赖尚未建立的用户会话。自动图和手动图最好只共享少量稳定根节点，避免一个手动任务穿过大量自动任务后又反向影响首屏。

## 失败路径比成功路径更能检验任务图

循环依赖没有可用的补丁。假设 A 需要 B 的结果、B 又需要 A 的结果，应该重新划分责任：提取一个只提供共同基础输入的 C，令 A 与 B 并列依赖 C；或者把真正不可分割的初始化收敛为一个任务。不要通过在 `onDependencyCompleted` 中直接调用对方来绕开循环，那只会把静态循环变成运行时死锁或重复初始化。

| 现象 | 根因 | 正确处理 |
| --- | --- | --- |
| 首页慢但 CPU 不高 | `taskPool` 任务仍被主线程等待 | 重新确认它是否真的属于首屏关键路径 |
| 首页偶现空数据 | 不等待的任务结果被当作同步前提 | 页面建模 loading/ready/failed，而不是假设已完成 |
| 重启后偶发异常 | 第一次失败留下半成品 | 用版本化完整产物判断成功并清理中间状态 |
| 配置修改无效 | 任务名或依赖名不一致 | 对配置做唯一性和依赖存在性静态检查 |
| 某 SDK 初始化两次 | UIAbility 与 StartupTask 都调用 init | 让任务成为唯一入口，页面只读取结果 |
| 旧结果覆盖新选择 | 后台任务不知道输入已变 | 在发布时校验环境/账号/配置版本 |

## 把关键路径变成团队可审查的数据

启动任务治理不应只记录“总启动多少毫秒”。任务登记表至少包含：任务名、直接依赖、触发模式、执行线程、是否等待、输入版本、最大预算、失败等级、重试规则、完成事件和负责人。每次新增 SDK 时，评审者必须能指出它为何在首屏前不可缺少；回答不出来，就默认移出关键路径。

埋点也应分层。框架监听器记录一次任务图总结果；每个 `StartupTask` 自己记录开始、依赖完成、`init` 完成、结果版本和错误码；页面记录首帧与首次可交互。三条时间线合起来才能区分“框架图很慢”“首屏根本未等待该任务”“任务完成了但 UI 仍在解析大数据”这三种不同问题。

建议在 CI 或预发环境以静态和动态两类测试保护这份图：静态检查任务名唯一、依赖存在、图无环、手动任务不会被首屏任务依赖；动态注入慢 I/O、前置失败、超时和重复调用，验证监听器、降级状态和重试入口。再分别测冷启动、进程复用、网络不可用与配置切换，AppStartup 才会成为长期可演进的初始化合同，而不是一次性能优化。

## 任务粒度决定图是否还可维护

把每一行代码都做成任务，会得到一张节点很多但没有业务意义的图；把十个 SDK 和三次 I/O 塞进一个任务，又会退化成无法并行、无法定位的黑盒。一个合理任务应该同时满足四个条件：它有单一可命名结果；该结果可以被一个或多个后继使用；它的线程和等待策略可以独立决定；它失败后能给出清楚的影响范围。

“初始化日志系统”通常可以是一个任务，因为后继只需要“日志上下文可用”这一结果。“读取用户配置、解析远端实验、建立数据库、预热首屏图片”通常不该都放进 `InitializeEverything`，因为它们的依赖、失败等级与关键路径不同。反过来，“创建目录、打开文件、校验文件头”若永远一起使用，也不应为了追求图的漂亮被硬拆成三次跨线程调度。

可以用以下问题决定是否拆分：后继是否只需要其中一部分结果？两个步骤的线程归属是否不同？其中一个能否延后而另一个必须等待？错误是否需要不同降级？任一答案为“是”时，它们值得成为不同节点。四个答案都为“否”时，一个小任务往往更清楚。任务名应以结果命名，例如 `LoadBootstrapConfig`、`OpenLocalStore`，而不是以技术动作或无语义序号命名，如 `Task001`、`InitHelper`。

## 关键路径不是任务总和，而是带等待边的最长路径

启动图中的任务即使都放在 `taskPool`，也不一定会缩短首屏。决定首屏的是从框架开始到“页面取得其必需输入”为止，所有需要等待的边中的最长时间路径。只有同时满足“没有数据依赖”和“页面不等待结果”的任务，才真正离开关键路径。

设每个节点的运行时间为 `d(v)`，每条依赖边为 `u → v`。当 `v` 必须等待 `u` 时，`finish(v) = d(v) + max(finish(u))`；无依赖、可并行任务的总耗时不是相加，而是取最大值。若 `WarmLocalCache` 的 400ms 不被首屏等待，它可以与页面创建重叠，但仍占用任务池资源和 I/O 带宽。过多的“非关键后台任务”同时启动，仍可能间接拖慢真正的关键任务。

因此，任务图的性能审查应该写出两条路径：首屏关键路径与后台完成路径。前者有严格预算，后者有资源预算和取消/过期策略。把二者混成一个“AppStartup 总耗时”指标，会诱导团队把所有任务都移出等待，最后得到一个更快出现、但首次操作频繁失败的页面。

```text
                 ┌── LoadLocalTheme (30ms, wait) ──┐
ReadBootstrap ───┤                                  ├── 页面初始状态可用
   (12ms, wait)  └── RestoreSession (75ms, wait) ────┘
       |
       └── BuildSearchIndex (450ms, no wait) ───────→ 后台能力就绪

首屏关键路径：12 + max(30, 75) = 87ms
所有任务完成：12 + 450 = 462ms
```

这不是要求所有页面都等 Session。匿名首页若只需 theme，可以把恢复会话设计成页面状态中的可选增强；需要用户身份的页面则应明确等待或显示受控 loading。关键是让等待语义在任务图和 UI 状态模型中都可见，而不是由某个 `if (session != null)` 的时序碰巧决定。

## 用结果对象表达依赖，而不是使用全局可变开关

任务之间的依赖有两种常被混淆的形式。第一种是执行顺序依赖：B 必须在 A 完成后才能调用外部资源。第二种是数据依赖：B 需要 A 的具体结果。只配置任务名只能表达前者；数据仍应以清晰、不可变的结果对象或专门服务接口传递。

例如配置任务返回 `BootstrapSnapshot`，后继任务能通过 `onDependencyCompleted` 接收并校验它。若任务只向一个全局 `AppConfig.current` 写入可变字段，后继读取时就必须猜测是否已经完整发布、是否被另一个环境覆盖、是否来自当前启动会话。将结果构造成不可变快照并一次性替换，才能让“依赖完成”同时意味着“可读取完整结果”。

```text
错误方式：Task A 修改 AppConfig.host，再修改 locale，再修改 flags
          Task B 恰好在中间读取，得到一个不存在的组合

正确方式：Task A 解析 → 校验 → 创建 BootstrapSnapshot
          Task A 原子发布快照 → Task B 读取同一版本的完整输入
```

任务返回结果也不应承载大对象、页面对象或可变容器。TaskPool 中的任务会受到 Sendable 约束，跨线程传递的数据应该是普通值、不可变数据或经过明确转换的对象。需要更新 UI 时，任务只发布状态变化或结果版本；UIAbility/页面状态拥有者在自己的线程和生命周期范围内读取它。这样可以避免“任务池初始化成功，但因为后台直接操作 UI 而随机崩溃”的问题。

## 完成、失败与重试需要三套不同的语义

`StartupListener.onCompleted` 的 `error` 是启动框架整体执行结果的入口。它适合记录一次框架级成功、异常或超时，但不适合替代每个任务自己的业务结果。比如缓存预热失败不必让首页不可用，却应产生任务级错误指标；安全配置缺失可能必须阻止特定功能，却不一定要求立即终止整个应用进程。任务结果、框架结果和页面可用性是三条不同的状态线。

可以把失败按影响分为三档：

| 等级 | 例子 | 页面策略 | 是否放在关键路径 |
| --- | --- | --- | --- |
| 必需 | 解析本地合规配置、打开不可替代的核心数据 | 显示阻断性错误或受限模式 | 是，且预算严格 |
| 可降级 | 恢复可选会话、读取非关键缓存 | 使用默认值或在页面内重试 | 视页面而定 |
| 优化 | 预热索引、预取图片、可选诊断 | 静默记录，下一次再试 | 否，通常手动或不等待 |

不要在所有 `init` 外层用 `try/catch` 后返回一个“失败也算完成”的空对象。这样后继会把失败误解为可用结果，最终在更远的位置崩溃。相反，任务要么发布满足合同的结果，要么让失败保留为失败；确实可降级时，发布的应该是明确带来源和有效期的默认快照，例如 `source = fallback`，让后继能决定是否允许继续。

重试同样不能由“再次调用初始化”代替。首先定义重试的作用域：是重新拉取远端配置、重建本地索引，还是重新运行整张手动任务图？然后定义幂等键、退避、最大次数与用户可见状态。对依赖认证、磁盘空间或权限的任务，立即重试往往只会制造重复失败；对短暂网络错误，延迟重试才可能有价值。AppStartup 提供任务调度，不会替业务自动判断这些条件。

## 从 UIAbility.onCreate 迁移的安全步骤

已有项目不应该一次性把几十个初始化调用搬进 JSON。先在现有 `onCreate` 中记录每个初始化的开始、结束、线程、输入、输出和失败影响；这一步往往会发现所谓“初始化”其实是一次页面请求、全局 UI 操作或登录后才有意义的工作。只有真正的应用/模块初始化才进入候选清单。

第二步为每项候选写结果合同并标记必需、可降级或优化。第三步先迁移无依赖、可安全失败的后台任务，验证框架配置、监听与线程边界；再迁移少量首屏必需任务。最后删除 `UIAbility.onCreate` 中的旧入口，确保同一 SDK 只由一个 `StartupTask` 初始化。迁移期间保留双入口会造成重复执行，且很难分辨慢启动来自框架还是旧代码。

每次迁移只改变一条依赖边，并观察关键路径是否变短、首次交互是否更稳定。若一个任务无法写出清楚的结果与失败策略，说明它尚不适合放入 AppStartup；先拆解其业务边界，比继续增加配置字段更重要。

## 静态审查和动态演练应互相补足

任务图的静态检查可以在构建前读取 `startup_config.json`，建立 `name → task` 映射，验证名称唯一、所有依赖存在，并用 DFS 或 Kahn 算法检测环。它还应检查：首屏等待任务不依赖手动任务；`taskPool` 任务才设置等待策略；任务入口文件存在；没有两个任务初始化同一服务标识。静态检查不能证明耗时，却能消灭最便宜的配置错误。

动态测试则提供可控的 task 实现。用 fake clock 让 `LoadBootstrapConfig` 在 10ms、100ms、超时和抛错四种模式下运行，记录实际调用顺序；用线程标记断言 UI 状态不会在任务池直接改写；重复创建进程级服务验证幂等；在手动任务运行中切换账号或环境，确保旧结果不会发布。相比真机上盯着日志，这些测试能够稳定复现一次竞态。

发布后至少观察五个指标：首屏关键路径 P50/P95、框架完成结果、各任务失败率、超时率、关键任务结果版本分布。将它们按应用版本、设备档位、冷/热启动和网络状态切分，才能判断一次“优化”是否只是把耗时转移给了低端设备或首次点击。任务图一旦可量化，团队才有能力持续删减不必要的启动工作。

## 用一次完整执行轨迹理解“依赖完成”与“页面可用”

抽象的 DAG 很容易被误解为“所有任务同时跑完”。以本文的四任务配置为例，一次自动启动可能经历如下轨迹：框架读取配置，主线程先完成 `BootstrapConfig`；它的结果分别交给 `PrepareSession`、`WarmLocalCache` 和手动子图的前置处理；前两者在任务池中开始运行；因为 `PrepareSession` 被主线程等待，页面创建在它结束前不会继续，而 `WarmLocalCache` 即使晚很多结束也不应阻止页面；全部自动任务结果汇总后，监听器获得框架级结果；页面创建后，手动任务在产品选择的时机执行。

```text
t0  BootstrapConfig.init 开始（mainThread）
t12 BootstrapConfig 返回完整 snapshot
t12 PrepareSession.init 与 WarmLocalCache.init 被调度（taskPool）
t87 PrepareSession 返回；等待屏障解除，页面可以加载
t95 首帧提交；页面状态为 ready / cacheWarming
t430 WarmLocalCache 返回；缓存版本发布，但不触发重建首屏
t?  用户进入低频功能或页面稳定后，startupManager.run() 执行手动图
```

这条轨迹说明两个常被混淆的事实。第一，任务图完成不等于每个页面状态都 ready；页面需要把“服务可用”“数据正在加载”“可选预热尚未完成”表达为不同状态。第二，不等待并不意味着不用关心结果：缓存任务晚到后仍要校验输入版本、发布不可变快照、避免无意义地刷新页面。把任务和 UI 状态分成两张图，才能同时保证首屏快与后续能力一致。

为了让轨迹可复核，推荐为每个任务记录统一字段：`startupRunId`、任务名、依赖名、开始/结束单调时间、线程标签、输入版本、输出版本、结果分类、错误码、是否关键路径。`startupRunId` 应在一次应用启动期间固定，不能只用 wall clock；系统时间调整会让跨任务排序失真。对隐私敏感任务，记录版本和摘要，不记录令牌、配置正文或用户数据。

## 任务池并行不是免费资源

将耗时工作改到 `taskPool` 后，仍需考虑 CPU、磁盘、网络和内存竞争。两个无依赖的任务在图上可并行，不代表它们在资源上不冲突：一个大 JSON 解码与一个数据库迁移可能同时抢 CPU 和 I/O，反而推迟首屏必要任务。关键任务应尽量短、可取消、输入小；大计算应在页面可用后分批执行，或由专门的长期任务策略承担。

这也是为什么任务运行线程和数据线程必须分开设计。`taskPool` 的价值是把符合 Sendable 约束的耗时处理移出主线程，不是让任意 SDK 都在后台初始化。某些库需要主线程、特定 Context 生命周期或严格串行调用；将它们强行放入任务池可能比主线程阻塞更难排查。每个任务在接入前应验证三件事：依赖库是否允许此线程调用、传入对象能否安全跨线程、完成结果由谁在何处发布。

可以给任务按资源类型做一个简单标签：CPU 密集、磁盘 I/O、网络 I/O、主线程/系统调用。启动图审查不仅看依赖边，还检查同一时段是否启动过多同类重任务。若首页只需要一个小配置，就不要同时让索引、图片解码、数据库预扫描和远端全量拉取抢占资源；延后它们往往比增加更多线程更有效。

## 日期边界与 SDK 升级策略

本文以 2026-02-09 已稳定的 Stage 模型 AppStartup 基础能力为范围：entry 模块引用配置、自动/手动任务、任务依赖、`mainThread`/`taskPool`、`waitOnMainThread`、整体超时和完成监听。后续 SDK 可能增加按启动场景筛选或改变调度阶段的能力，但不能把它们倒灌进当时的文章或旧项目配置；否则读者会得到“文档能看见、目标 API 却无法编译”的错误经验。

升级 SDK 时也不应只搜索新增字段。先重新生成任务图，确认默认值和约束没有改变；在目标 API 设备上验证自动任务实际发生在预期生命周期之前或之后；再重新测关键路径与失败回调。若利用新能力缩短模块加载，应特别审查任务是否依赖 AbilityStage 模块副作用。版本升级改变的是框架调度条件，不会自动让业务任务变成线程安全或幂等。

将文章、代码和发布版本对应起来也是启动治理的一部分。示例应注明编译目标和 API 约束；团队内部任务登记表记录引入该任务时的 SDK 版本；线上指标按客户端版本分组。这样当一个升级后才出现的超时或重复初始化被发现时，排查者可以先定位调度语义是否变化，而不是从所有业务 SDK 中盲搜。

## 最小验收清单：证明图正确，也证明体验正确

一个 AppStartup 改造在合并前至少应同时通过两组验收。图正确性验收包括：配置可加载；节点名称唯一；所有依赖可解析；图无环；自动与手动任务边界符合设计；每个任务只初始化一项明确服务；同一服务不存在旧入口。体验正确性验收包括：关键页面在预算内进入可交互状态；可选任务失败不造成白屏；必需任务失败有明确降级；重复启动与进程复用不产生双初始化；任务池晚到结果不覆盖当前环境。

验收记录还应区分“框架问题”和“原有业务问题”。例如迁移后发现远端配置请求偶尔超时，如果旧 `onCreate` 代码也会超时，就不能报告为 AppStartup 回归；如果任务被错误地设置为主线程等待导致首屏增加 300ms，才是本次编排改造带来的回归。把证据按任务、线程、设备与输入条件记录，启动优化才不会变成每次上线后重新争论的经验判断。

最终，AppStartup 的价值不在于把初始化搬进一个 JSON 文件，而在于让“为什么现在执行、为什么必须等待、失败后谁负责、怎样证明没有回归”都成为可读的工程事实。任务图越早表达这些事实，后续接入 SDK、拆模块或优化首屏时越不需要依赖个人记忆；当某个任务无法解释自己的位置，它就不应悄悄进入启动路径。

## 预算、取消与版本闸门：框架不会替业务补上的三条边

任务图能给出先后关系，却不能自动判断一项初始化值不值得等待。团队应为每个关键节点写明预算：不是笼统的“尽量快”，而是冷启动 P50/P95 的目标、最大可接受失败时间，以及超出预算后的产品状态。若首屏只需要本地默认配置，远端刷新就不应占用同一等待边；若登录态决定页面能否访问，页面必须明确处于等待、匿名降级还是错误阻断，而不是依赖请求恰好先返回。预算把“是否阻塞”从开发者的临时感觉变成可评审的业务决定。

超时也不能被误解为取消。框架或调用方停止等待后，底层 I/O、任务池计算或第三方 SDK 的回调可能仍会在未来到达。每个任务都要有自己的取消边界：能够取消的请求应取消；不能取消的工作至少要让晚到结果失效。最可靠的方法是为一次启动或一次环境切换生成不可变 run ID，并让发布结果携带该 ID 与输入版本。状态拥有者只接受仍等于当前 run ID 的结果；旧任务即使完成，也只能记录诊断，不能覆盖新账号、新区域或新配置。

版本闸门尤其适用于手动任务。假设用户刚进入页面时开始预热缓存，随后切换了账号或修改了环境；如果预热任务最终把旧目录写入全局服务，就会出现看似随机的数据串扰。将输入快照、任务 run ID、输出版本一起写入结果，并在原子发布前核对当前版本，能把这类竞态从“偶现”变成一次可拒绝的过期提交。幂等也因此不只是“重复调用不崩溃”，而是相同输入只产生同一可观察结果，不同输入绝不互相覆盖。

需要注意，整体监听器的成功并不等同于所有业务都已准备。监听器应记录图执行是否完成、何处失败和耗时分布；页面状态则应根据必需服务、数据加载和授权情况独立决定可用性。把两者合成一个 `initialized` 布尔值，会让缓存预热失败、核心配置失败、用户主动取消和页面尚未加载都呈现为同一种状态，最终迫使业务回到隐式时序判断。

在团队流程中，新增启动任务应像新增公共接口一样经过一次小型设计审查：它的输入快照是什么，成功的可观察结果是什么，预算与降级策略是什么，晚到结果如何失效，谁拥有其指标，何时才允许删除或拆分。这样做并不会让每个 SDK 接入变慢；相反，它能阻止“先塞进启动、上线后再优化”把长期性能债务固化进任务图。AppStartup 管的是编排，真正让启动可靠的是这些被明确写出的业务边界。

## 参考资料

- [HarmonyOS：应用启动框架 AppStartup](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/app-startup)
- [HarmonyOS：StartupConfig API](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-app-appstartup-startupconfig)
- [HarmonyOS：StartupConfigEntry API](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-app-appstartup-startupconfigentry)
- [HarmonyOS：StartupListener API](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-app-appstartup-startuplistener)
- [HarmonyOS：StartupTask API](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-app-appstartup-startuptask)
- [HarmonyOS：startupManager API](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-app-appstartup-startupmanager)
