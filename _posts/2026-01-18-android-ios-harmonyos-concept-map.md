---
layout:         post
title:          Android、iOS 与 HarmonyOS 概念对照：从工程 Target 到页面与 UI 的迁移地图
date:           2026-01-18 09:18:00 +0800
tags:           [移动开发]
categories:
comments: false
---

跨平台学习最容易走错的路，是先背一张「Activity 等于 UIViewController」的表。名称可以相近，谁创建它、谁保存它、进程被系统回收后谁负责恢复它，却可能完全不同。真正可迁移的不是类名，而是**一个运行中的产品把构建、入口、状态、导航和 UI 分别交给谁负责**。

本文以 Android、iOS 与 HarmonyOS Stage 模型为范围，面向已有一端经验、希望建立三端共同坐标系的开发者。它不试图判定某个平台“更先进”，也不把旧式 View 与声明式 UI 混为一谈；目标是让读者在拿到一个需求时，能先找到正确的责任边界。

## 先建立一组不随平台变化的抽象

先不要问「某个类在哪里」。任何客户端应用都要回答八个问题：构建产物是什么、系统从哪里进入进程、谁承载可见页面、谁拥有 UI、状态在进程死亡后如何恢复、导航栈由谁维护、后台工作何时允许执行，以及组件如何跨边界通信。

| 共同抽象 | Android | iOS | HarmonyOS Stage |
| --- | --- | --- | --- |
| 构建边界 | Gradle module / app | Target、framework、Swift Package | 模块（如 entry、feature）与 HAP/HAR/HSP |
| 系统入口 | Application 与组件声明 | App/Scene 配置、AppDelegate/SceneDelegate | AbilityStage、UIAbility |
| 可见页面宿主 | Activity，常配合 Fragment | UIWindowScene 下的 UIViewController | UIAbility 的 WindowStage 与页面 |
| UI 描述 | View 树或 Compose | UIKit View 树或 SwiftUI | ArkUI |
| 页面状态 | ViewModel、SavedStateHandle | 控制器/状态对象、状态恢复 | 组件状态与应用级状态机制 |
| 导航 | NavController / back stack | UINavigationController、present 链 | Navigation、路由或 Want |
| 跨组件调用 | Intent、Binder、Provider | URL scheme、delegate、服务接口 | Want、Ability/系统服务接口 |

这张表的价值不在于记忆，而在于发现“同一列中的东西不一定处于同一层”。例如 iOS Target 是构建单元，不是页面；Activity 是系统组件和 UI 宿主，UIViewController 是 UI 协调者，UIAbility 又同时带有系统调度入口的属性。把它们硬画成等号，往往会把启动、路由和数据恢复写到错误的位置。

## Target、Module 与模块：先分清构建边界，再谈架构

iOS 的 Target 定义一个产物及其编译设置、资源和签名边界。一个 App Target 可以依赖 framework 或 Swift Package；把业务拆成多个 Target 会带来编译隔离和发布复杂度，并不自动获得运行时隔离。

Android 的 Gradle module 更接近可组合的构建与依赖单元。`app` 模块通常产出安装包，library module 提供代码与资源；动态特性模块还会改变交付方式。HarmonyOS 的 entry 模块通常是应用主入口，feature 模块按产品结构拆分，HAR/HSP 则决定代码与资源如何复用或共享。

因此，三端都应先用依赖方向约束架构：页面层依赖领域接口，基础设施实现接口，不能让 feature 反向依赖 app 的具体页面。不要把“能够 import”误认为“应该直接调用”。构建系统允许的依赖图通常比维护得住的依赖图大得多。

## 页面不是一个类，而是一份所有权合同

Android 的 Activity 是系统可启动的组件，传统架构中常作为一屏交互的入口；现代 Compose 应用也常用单 Activity 承载多个 destination。其创建、可见性与销毁属于系统组件生命周期，而非普通对象生命周期，具体状态转换以 [Android 的 Activity 生命周期文档](https://developer.android.com/guide/components/activities/activity-lifecycle) 为准。Fragment 可由 FragmentManager 管理，它的生命周期与宿主及自身 View 生命周期相关，不能把持有 View 的引用当作和 Fragment 实例同寿命。

iOS 的 UIViewController 管理一棵 View 层级，根视图由父控制器或窗口决定大小。控制器可被导航控制器压栈、由容器控制器持有，或以模态方式展示；其容器关系和视图加载边界应以 [Apple 的 UIViewController 文档](https://developer.apple.com/documentation/uikit/uiviewcontroller) 为准。它并不等价于一个进程入口；iOS 13 以后，Scene 才是一个可独立前后台切换的 UI 实例。

HarmonyOS Stage 模型中，UIAbility 是系统调度的带界面应用组件，WindowStage 建立窗口上下文，ArkUI 页面在其内被加载；Stage 模型的组件回调边界可对照 [UIAbility 生命周期说明](https://gitee.com/openharmony/docs/blob/master/zh-cn/application-dev/application-models/uiability-lifecycle.md)。一个 UIAbility 不是“ArkUI 的 Controller”，它需要响应系统生命周期；页面内的展示状态则应归组件树或经过设计的状态容器所有。

迁移时先写出下面三句话，代码边界通常就清楚了：

1. 谁可以从系统外部被启动？它接收什么路由参数？
2. 谁拥有当前窗口与页面栈？当它销毁时哪些对象必须释放？
3. 谁拥有可编辑状态？该状态是否必须跨重建或跨进程恢复？

## View 树与声明式 UI：重建不等于重置

UIKit 与 Android View 系统主要命令式地维护对象树：创建 view、设置属性、布局、在合适生命周期释放。Compose、SwiftUI 与 ArkUI 则让 UI 成为状态的函数，框架在状态变化后重新执行相应描述并更新实际渲染树；Compose 对组合、离开组合和副作用的边界有明确的 [生命周期语义](https://developer.android.com/develop/ui/compose/lifecycle)。

它们的共同陷阱是把“函数重新执行”理解为“业务重新开始”。在声明式 UI 中，状态必须有稳定所有者；读取状态的 UI 可以被重组或重建，副作用却不能藏在 UI 描述过程里。网络请求、订阅、计时器和导航应绑定到显式事件或生命周期语义，而不是每次 UI 描述时顺手执行。

列表尤其能暴露这个差异。传统 View 列表强调复用单元；声明式列表仍需要稳定 identity。若使用位置作为 key，插入一项后，框架可能把原本属于 A 行的局部状态复用到 B 行。三端的具体 API 不同，但业务主键作为列表身份这一原则完全相同。

```text
稳定的数据 ID → 稳定的列表身份 → 正确的局部状态归属
索引作为 ID    → 删除/插入后身份漂移 → 编辑态、动画或订阅错位
```

## 用同一个需求检验三端映射

设想一个“列表—详情—编辑—返回刷新”的需求。列表只持有摘要；详情根据 `itemId` 加载完整数据；编辑保存成功后回到详情；返回列表时仅刷新受影响项。正确的跨端映射不是复制页面数量，而是固定下面的数据流：

```text
导航参数 itemId
    ↓
详情状态拥有者加载不可变快照
    ↓
编辑页维护草稿，显式提交变更
    ↓
领域/仓储层发布新版本
    ↓
列表根据 ID 合并或重新读取
```

Android 可由 `NavController` 传递 route，由与 destination 对齐的 ViewModel 保存状态；其 back stack 与 destination 责任可参照 [Navigation 文档](https://developer.android.com/guide/navigation)。iOS 可以在导航栈中传递标识符，控制器或状态对象订阅仓储更新；HarmonyOS 可以将业务标识通过页面路由或 Want 参数传递，再由页面状态订阅数据源。三端都不应把整条可变对象图塞进导航参数，也不该通过“返回时强制整个列表 reload”掩盖数据所有权问题。

这里也能看出两个不能直接翻译的地方。第一，Android 的 Activity/Fragment 生命周期、iOS 控制器可见性、UIAbility 与页面生命周期是不同维度，不能把任一个 `onResume`/`viewDidAppear`/页面回调都当成唯一刷新点。第二，系统回收进程后，内存中的单例不可靠；真正需要恢复的是路由标识、可序列化草稿和可重新读取的数据，而不是某个控制器对象。

## 后台、权限和恢复：最容易被迁移项目低估的约束

移动操作系统都优先保证前台交互和电量。Android Service、iOS background modes、HarmonyOS 的后台任务能力都有严格的声明与运行条件；“开一个常驻线程”不是可移植策略。将工作分成用户可见的关键操作、可延期同步和系统允许触发的后台任务，并为每一类提供可恢复的持久化状态，才是稳定方案。

权限也不是一个布尔值。它包含声明、用户授权、系统临时限制、功能是否可用和被拒后的降级体验。跨端抽象应对外暴露“能力是否可用”和“如何引导用户”，不要把各端权限枚举直接泄漏到业务层。

恢复同样应从输入重建：保存导航路径、业务 ID、筛选条件和未提交草稿；重启后重新校验权限、网络和数据版本。这样即便系统回收 Activity、断开 Scene 或终止 UIAbility，用户仍能回到可解释的状态。

## 架构选择检查清单

- 此代码是构建产物、系统组件、页面宿主、UI、状态还是基础服务？先命名层级，再选择 API。
- 页面需要的状态由谁创建、修改、销毁和恢复？是否把短期 UI 状态误放进全局单例？
- 导航参数是否只是可验证的标识与必要上下文，而非一份可变对象副本？
- 声明式 UI 的副作用是否脱离了描述过程，并在离开页面后能取消？
- 当进程被杀、权限被撤回、后台任务没有机会运行时，产品是否仍有明确的恢复路径？

## 四条生命周期：不要让一个回调承担四份责任

一个页面至少同时处于四条时间线中：安装产物的版本生命周期、应用进程生命周期、系统组件或窗口生命周期，以及 UI 节点生命周期。迁移中的大多数“某端不刷新”或“某端重复请求”，都来自把其中一条回调误当成另外三条的替身。

| 时间线 | Android | iOS | HarmonyOS Stage | 应保存的内容 |
| --- | --- | --- | --- | --- |
| 安装与版本 | APK/AAB 安装、更新、卸载 | App bundle 安装、更新、卸载 | HAP/App 安装、更新、卸载 | 数据迁移版本与兼容策略 |
| 进程 | 系统可在后台回收进程 | 系统可终止后台 App | 系统可终止应用进程 | 能从持久化事实重新构造的输入 |
| 系统 UI 容器 | Activity、Fragment、任务栈 | Scene、窗口、控制器容器 | UIAbility、WindowStage | 路由、窗口级资源订阅 |
| UI 节点 | View 或 Composable 进入/离开树 | UIView 或 SwiftUI View 可见性 | ArkUI 组件进入/离开组件树 | 焦点、动画、手势等短期状态 |

Android 旋转时，承载 UI 的 Activity 可以被重建，而与它关联的 ViewModel 通常仍能服务新实例；这不表示进程死亡后 ViewModel 仍然存在。iOS 的控制器可能还在导航栈中，但其 `view` 未必已经加载或正在窗口内；控制器存在不等于界面可见。HarmonyOS 中 UIAbility、WindowStage 和 ArkUI 页面同样不能混为一层：系统组件响应系统调度，页面负责展示，组件状态负责局部交互。

因此，设计变量前先反问四次：进程被回收后它还应存在吗？窗口关闭后它还应存在吗？页面从栈中移除后它还应存在吗？列表重排后它还应属于同一个实体吗？四个答案不一致，就不能把变量都放进单例、控制器字段或页面状态中。

## 构建边界只约束依赖，不能替你完成架构

Target、Gradle module、HAR/HSP 都是构建组织手段，不是运行时页面树。iOS Target 定义产物、资源、签名与编译设置；Android module 定义可组合的代码和资源边界；HarmonyOS 的 entry、feature、HAR/HSP 决定入口与复用方式。它们能限制“谁能 import 谁”，却不会自动决定谁创建页面、谁持有状态或谁在进程死亡后恢复数据。

一个容易失控的设计是：列表页位于 app 模块，详情页位于 feature 模块，于是详情页为了“返回刷新”直接依赖列表控制器。正确做法是让组合层知道两个页面，feature 只暴露稳定输入和输出。页面间传递 `itemId`、筛选条件或保存结果；仓储发布新版本；列表与详情分别订阅自己需要的快照。这样 Android 可以通过 navigation graph 组合 destination，iOS 可以由 composition root 组合控制器或 route，HarmonyOS 可以由入口模块协调页面路由，而 feature 不会互相保存对方的对象引用。

每个构建单元都值得有一份三行合同：对外公开的输入是什么、可以依赖的抽象是什么、禁止依赖的具体实现是什么。这个合同比“目录是否叫 common”更能抵抗项目增长。

## 生命周期回调不该被翻译成同一个业务动作

`onResume`、`viewDidAppear` 与页面可见回调都可能意味着用户再次看到内容，但它们并不是同一件事。系统对话框、分屏、覆盖层、导航返回、Scene 切换或窗口重建都可能触发其中一部分回调。把“刷新详情”无条件放进去，短期能解决返回刷新，长期会制造重复请求、订阅泄漏和旧结果覆盖新状态。

更可靠的做法是按副作用目的建模：首次加载由状态拥有者的显式 `load(itemId)` 触发；可见期间的订阅绑定到可见范围并可取消；恢复动作读取轻量输入后重新查询；每次激活只执行幂等校验。迁移时替换的是触发条件，而不是把一个回调名字替换成另一个。

例如用户从编辑页返回详情，真正需要的是“仓储中 `itemId` 对应快照的版本变了”，不是“某个控制器又出现了”。若仓储按版本发布事实，详情页会得到新快照；若保存失败或冲突，编辑页保留草稿并给出可处理的错误，而不是靠强制 reload 掩盖数据丢失。

## 声明式 UI 的核心是状态合同，不是少写 setText

在 View 树模型中，代码通常创建对象、设置属性、在合适时机释放。在 Compose、SwiftUI 与 ArkUI 中，UI 描述会随状态变化被重新执行，框架据此更新渲染树。这里的“重新执行”不是“业务重新开始”：请求、定时器、订阅、埋点和导航都必须有独立的生命周期与取消路径。

建议把状态分成四类。业务事实，例如订单、详情和权限授予结果，应由仓储或持久化层保存；可恢复的屏幕输入，例如 `itemId`、搜索词、筛选条件和最小草稿，应能轻量序列化；仅属于当前 UI 的焦点、动画进度和手势坐标，应在 UI 范围结束时自然丢弃；导航和 toast 这类一次性事件只能消费一次，不能长期存为“是否跳转”的布尔值。

| 状态 | 合理所有者 | 为什么 | 常见错误 |
| --- | --- | --- | --- |
| 实体内容与版本 | 仓储、数据库或网络快照 | 跨页面和重启仍是同一事实 | 塞入路由参数 |
| `itemId`、筛选条件 | 页面状态拥有者与恢复机制 | 可据此重新读取事实 | 放全局可变单例 |
| 编辑草稿 | 编辑页状态拥有者 | 保存和取消有明确边界 | 直接修改列表项对象 |
| 加载/错误/空态 | 单一屏幕状态模型 | 与请求和版本绑定 | 多个布尔值拼装 UI |
| 导航、提示 | 单次事件通道 | 只能被消费一次 | 在可恢复状态中反复触发 |

列表的稳定 ID 同样是状态合同。使用位置索引作为 key 时，插入一行后，第 3 行的输入焦点、动画、订阅可能会被移交给原第 4 行。无论是 RecyclerView、Compose、SwiftUI 还是 ArkUI，业务主键都应当是列表 identity；分页、排序与过滤只能改变位置，不能改变实体身份。

## 用一个完整需求校验三端的数据流

继续使用“列表—详情—编辑—返回刷新”。先定义与平台无关的合同，而不是先定义页面类：

```text
ItemRepository
  observeSummaryList(filter) -> SummarySnapshot(version, items)
  observeDetail(itemId)      -> DetailSnapshot(version, item)
  saveDraft(itemId, draft, expectedVersion)
      -> Success(newVersion) | Conflict(latest) | ValidationError(fields)
```

路由只携带 `itemId` 与必要上下文；详情状态拥有者从仓储读取不可变快照；编辑页维护独立草稿；提交时带上读取时的版本；仓储在成功后发布新版本。`expectedVersion` 的意义不是在客户端实现分布式事务，而是避免用户基于旧快照无声覆盖新数据。冲突时，页面可以显示最新值和草稿差异，而不是把用户送回一个悄悄变掉的列表。

Android 的屏幕级状态可以由 ViewModel 承担；它持有最小输入，业务事实仍来自仓储：

```kotlin
data class DetailUiState(
    val item: Item? = null,
    val loading: Boolean = true,
    val error: String? = null
)

class DetailViewModel(
    private val savedState: SavedStateHandle,
    private val repository: ItemRepository
) : ViewModel() {
    private val itemId = checkNotNull(savedState.get<String>("itemId"))
    val uiState = repository.observeDetail(itemId)
        .map { DetailUiState(item = it.item, loading = false) }
        .catch { emit(DetailUiState(loading = false, error = it.message)) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), DetailUiState())

    fun save(draft: ItemDraft, version: Long) = viewModelScope.launch {
        repository.saveDraft(itemId, draft, version)
    }
}
```

ViewModel 对配置变化有价值，却不是永久数据库。进程死亡后，应从 `SavedStateHandle` 取回小型 `itemId`，再从仓储加载当前事实；保存完整对象会增加主线程序列化成本，也会隐藏版本冲突。

iOS 中，等价边界不是必须创建一个名为 ViewModel 的类，而是让长于 SwiftUI `View` 值的状态对象管理订阅，并将 UI 修改收敛到主线程：

```swift
@MainActor
final class DetailModel: ObservableObject {
    @Published private(set) var state = DetailState.loading
    private let itemID: Item.ID
    private let repository: ItemRepository
    private var observation: AnyCancellable?

    init(itemID: Item.ID, repository: ItemRepository) {
        self.itemID = itemID
        self.repository = repository
    }

    func start() {
        guard observation == nil else { return }
        observation = repository.observeDetail(id: itemID)
            .receive(on: DispatchQueue.main)
            .sink(receiveCompletion: { [weak self] completion in
                if case let .failure(error) = completion { self?.state = .failed(error) }
            }, receiveValue: { [weak self] snapshot in
                self?.state = .loaded(snapshot)
            })
    }

    deinit { observation?.cancel() }
}
```

这里的重点是 `start()` 幂等、订阅可取消、任何快照都属于当前 `itemID`。UIKit 中同样可以由控制器协调的状态对象承担它；不能让每次 `body` 计算或每次 `viewDidAppear` 临时创建一个新的订阅者。

ArkUI 页面只拥有展示所需的状态，路由输入和仓储事实保持分离：

```ts
enum DetailPhase { Loading, Ready, Failed }

class DetailViewState {
  phase: DetailPhase = DetailPhase.Loading
  item?: Item
  version: number = 0
  message: string = ''
}

@Entry
@Component
struct DetailPage {
  @State private viewState: DetailViewState = new DetailViewState()
  private readonly itemId: string = 'from-route'

  aboutToAppear(): void { this.loadLatest() }

  private async loadLatest(): Promise<void> {
    try {
      const snapshot = await ItemRepository.shared.loadDetail(this.itemId)
      if (snapshot.version >= this.viewState.version) {
        this.viewState = { phase: DetailPhase.Ready, item: snapshot.item,
          version: snapshot.version, message: '' }
      }
    } catch (error) {
      this.viewState = { phase: DetailPhase.Failed, item: undefined,
        version: this.viewState.version, message: `${error}` }
    }
  }
}
```

示例故意不在 UI 描述中请求数据，也不保存列表页对象。编辑保存后，仓储发布新快照或详情页按版本重读；列表只合并受影响 ID。三端的页面结构不同，数据流却有相同的可验证不变量：路由输入可恢复、事实有单一来源、草稿独立、晚到结果不能覆盖更高版本。

## 恢复、后台与权限是架构的反向测试

进程死亡恢复的目标不是让内存对象复活，而是让用户回到可解释的位置。最小恢复集通常是路由、实体 ID、筛选条件、未提交字段和数据版本；完整列表、图片、网络响应、服务对象都不应作为恢复参数。恢复应分为四步：读取轻量输入；校验输入仍合法；从持久层或网络重新构造事实；对删除、无权限、离线和冲突分别渲染状态。

Android 的保存状态机制适合少量简单输入，不能替代长期存储；iOS 状态恢复需要由 Scene 与导航容器按产品需要明确设计；HarmonyOS 也应把 Want、路由与页面输入看作可重新创建页面的合同。任何一端都不能依赖“后台进程通常还在”这一偶然事实。

后台能力和权限也应从业务层抽离。业务只表达“这个上传希望在何时前完成”或“这个动作需要相机能力”；平台适配层再判断当前授权、系统限制、是否可请求以及怎样降级。这样 Android 的后台调度、iOS background modes、HarmonyOS 后台任务能力不会泄漏成业务代码中的平台枚举，权限被撤回或后台任务未获执行时也有统一的恢复路径。

## 把对照表变成迁移决策，而不是词典

跨端设计评审时，建议每个概念只允许落入三类之一。第一类是**可直接映射的职责**：例如路由输入必须可验证、领域事实必须有单一来源、后台结果不能直接越过线程边界修改 UI。这些约束独立于平台 API。第二类是**概念对应但实现不同**：Activity、UIViewController 和 UIAbility 都参与可见体验，但系统是否能直接拉起、窗口由谁拥有、何时释放都不同。第三类是**必须重建模型的能力**：从命令式 View 树迁到声明式 UI、从单窗口假设迁到 Scene/多窗口、从内存缓存迁到进程死亡恢复，都不能用批量替换完成。

| 迁移对象 | 可直接复用的设计原则 | 需要重新选择的实现 | 绝不应机械替换的部分 |
| --- | --- | --- | --- |
| 构建模块 | 依赖必须单向、公开接口最小化 | Gradle、Target、HAR/HSP 的组合方式 | 目录名或包名本身 |
| 页面路由 | 传稳定 ID，不传可变对象图 | NavController、导航控制器、路由/Want | 生命周期回调名称 |
| 屏幕状态 | 单一拥有者、事实与草稿分离 | ViewModel、状态对象、ArkUI 状态模型 | 把任一页面类当数据仓库 |
| UI 更新 | UI 从状态推导，副作用可取消 | View/Compose、UIKit/SwiftUI、ArkUI | 以为重组等于重置 |
| 后台能力 | 任务有截止时间、能恢复与降级 | 各平台系统调度和授权能力 | 常驻线程或无限后台连接 |

这个分类的收益是提前暴露“迁移实际上改变了什么”。例如团队把一个 Android Fragment 页面搬到 iOS，真正要决定的不是类改成哪个类，而是：新页面由导航容器还是 Scene 协调？其视图在内存警告后会如何重新构建？返回时由谁订阅仓储变化？这些都是第二、三类问题，必须写进设计和测试，而不是留给实现者猜测。

## 页面所有权可以用一张责任图审查

面对一个新页面，可以画出下图并给每条箭头标上创建和销毁的条件。若某个对象同时被两个箭头声称“拥有”，后续一定会出现重复释放、重复订阅或状态错乱。

```text
系统
  └─ 创建进程与系统入口组件
       └─ 创建窗口 / Activity / Scene / UIAbility 容器
            └─ 导航容器持有页面状态拥有者
                 ├─ 页面读取不可变 UI state
                 ├─ 页面发出用户 intent
                 └─ 页面离开时取消仅属于页面的副作用

状态拥有者
  └─ 订阅仓储快照、把用户 intent 变为领域调用
       └─ 仓储持有事实、缓存和持久化边界
```

其中最容易被忽略的是“导航容器持有页面状态拥有者”这一层。Android 的 ViewModel scope 可以绑定 Activity、Fragment 或 navigation destination；scope 过大，已经离开的页面仍保留请求和状态，scope 过小，切换配置或导航时又频繁重建。iOS 中，控制器、coordinator 或 SwiftUI 的状态容器要明确谁强持有谁；把状态对象在每次 view 构造时创建，会使订阅和加载不断重新开始。HarmonyOS 也要明确页面、UIAbility 与应用级状态之间的范围，避免为了跨页面传值而把所有数据提升为全局状态。

决定 scope 时不要问“哪个 API 最方便”，而应问“最后一个需要这个状态的消费者离开后，能否立即释放它”。筛选条件只属于列表时不该提升到整个应用；登录会话跨多个页面时也不该藏在任一详情页。这个问题在三端都能得到一致答案。

## 导航边界决定数据一致性的上限

很多应用在列表与详情之间传递完整模型，是因为它让首个 demo 更快。但完整模型在导航期间已经变成一份陈旧副本：列表收到刷新、后台同步或另一个窗口保存时，详情页并不知道。把对象作为参数还会诱导编辑页直接改引用，从而让“取消编辑”无法真正回滚。

稳定的导航合同应包含目标身份、可选的展示上下文和输入版本，而非对象图。身份是 `itemId`；展示上下文可以是来源页、初始 tab 或一次性高亮字段；输入版本用于发现发起导航时读取的实体是否已发生变化。到达目的地后，页面以 ID 读取事实；若实体已被删除，应显示“内容不可用”并提供返回，而不是解包一个早已无效的对象。

下面的流程可以用于审查“返回刷新”是否已经被错误地实现为页面耦合：

```text
列表 A 显示摘要 v12
  → 打开详情(itemId=7, observedVersion=12)
  → 编辑草稿，不修改 A 的内存对象
  → save(itemId=7, expectedVersion=12)
      ├─ success(v13)：仓储发布 item 7 的新快照，A 与详情各自更新
      ├─ validation error：编辑页保留草稿和字段错误
      └─ conflict(v14)：编辑页显示差异或让用户重新应用草稿
```

它的关键不是必须使用某种响应式框架，而是列表从来不依赖“详情页返回时帮我调一次刷新”。同一仓储事实变化时，当前仍活着的观察者各自做局部合并；已经不在屏幕上的页面不需要被唤醒。这个模型在多窗口、深链和系统恢复下仍成立，而手工回调链往往只在单一导航路径中正确。

## 声明式 UI 需要识别两个不同的“重建”

在 Compose、SwiftUI 和 ArkUI 中，UI 描述重新执行只是渲染树根据状态求值；它不能被当作创建资源、读写数据库或发送埋点的机会。另一方面，系统容器重建又确实会让某些状态拥有者消失。若没有区分这两件事，开发者常会走向两个极端：要么每次重组都重新请求，要么把一切都塞进全局单例来“防重建”。

正确处理需要明确副作用键和取消语义。订阅详情时，键应是 `itemId` 与数据源版本，而不是每一次 UI 刷新；离开页面、变更 `itemId` 或关闭窗口时取消旧订阅。对一次性事件，事件 ID 或消费标记必须属于当前显示范围，不能在可恢复状态里永久为 true。对用户输入草稿，保存前的验证应纯粹地从草稿计算，不通过修改 UI 对象来产生副作用。

传统 View 树也存在相同原则，只是 API 形式不同。View 被复用、控制器视图延迟加载、Fragment view 生命周期短于 Fragment 实例，都会导致“对象还在但显示范围已结束”。因此，声明式与命令式的真正差异是状态到 UI 的更新方向，而不是是否需要所有权和取消。

## 用故障注入验证跨端设计是否真实

同一套功能在三端的验收不应只检查“可以打开详情并保存”。更有效的是对每端注入同类故障，并检查共同的数据合同是否仍成立：

| 注入场景 | 应保持的结果 | 容易暴露的错误 |
| --- | --- | --- |
| 旋转、分屏或尺寸变化 | 轻量输入与当前事实仍可恢复 | 把状态放在 View/控制器局部字段 |
| 后台后进程被回收 | 通过路由和持久化重新构造页面 | 依赖内存单例和完整导航对象 |
| 保存请求晚到 | 新版本不被旧结果覆盖 | 无版本比较、无取消策略 |
| 权限被撤回 | 页面呈现明确降级，而非崩溃 | 业务层直接调用平台 API |
| 多窗口或深链直接进详情 | 页面不依赖列表已存在 | 隐式使用前页对象或静态缓存 |
| 列表插入、删除、排序 | 局部状态仍绑定正确实体 | 使用索引作为 identity |

这张测试表也能指导代码审查。若一个实现只有正常导航路径，没有进程死亡、晚到结果和直接拉起详情的测试，它的“跨端架构”还只是页面演示。真实移动平台的差异主要在这些非理想路径上显现。

## 多窗口、深链和外部入口会暴露隐藏的单页假设

把应用只当成“从首页点进详情再返回”的单一路径，会让很多设计在真实入口下失效。Android 的 Intent 可以直接启动某个组件或导航 destination；iOS 的 URL scheme、Universal Link 和 Scene 可以让一个新 UI 实例从外部进入；HarmonyOS 的 Want 同样可以直接拉起一个 UIAbility 或带参数的页面。无论来自通知、搜索结果、分享还是桌面入口，目的页都不应假设列表页已经创建、某个单例缓存已经预热、或前一页正在持有要展示的对象。

深链的正确处理与进程恢复本质相同：解析外部输入；校验身份、权限和参数；构造最小路由；从可信数据源加载事实；必要时恢复导航上下文。外部参数只能是未验证输入，不能直接作为数据库查询、文件路径或 UI 标题使用。这样不仅能防止错误路由，也能保证用户从通知进入详情后再返回时，导航行为仍由明确的栈策略决定，而不是偶然回到一个不存在的首页。

多窗口会进一步放大“全局当前页面”的问题。iOS Scene 的不同实例可以处于不同前后台状态；Android 大屏和多窗口场景也可能让同一应用同时展示不同内容；HarmonyOS 的窗口与多设备场景要求页面不能把“当前选择项”写成进程级全局变量。共享的应该是业务事实和经过同步的用户偏好，窗口私有的应该是路由、滚动位置、选中项和未提交草稿。将这两类状态混在一起，最初只表现为偶发串页，最后会演变成不可复现的数据覆盖。

这也解释了为什么跨端架构应优先定义状态 scope，而不是先定义“全局管理器”。一个应用级会话服务可以同时服务多个窗口；每个窗口则需要各自的导航和页面状态拥有者。产品确实只支持单窗口时，也应把该限制写成能力边界，而不是无意间依赖单例碰巧工作。

## 学习一端时应记录“反例”，而不只记录 API 名称

跨端学习最有价值的笔记不是“Android 的 X 对应 iOS 的 Y”，而是“为什么 X 在 Y 中不能直接复用”。例如 Fragment 的实例生命周期与 view 生命周期分离，因此不能长期保存 view 引用；UIViewController 的 view 可能延迟加载，因此不能把 view 是否存在当作业务是否已准备；UIAbility 是系统应用组件而非普通页面类，因此不应让 ArkUI 局部状态承担进程级职责。这些反例能在代码审查时阻止错误迁移。

每次实现一个新功能，可用同一组问题复盘：它的构建依赖在哪里？外部入口是什么？状态被谁创建和销毁？进程被杀后凭哪些输入恢复？副作用由什么键启动和取消？数据版本变化后谁会收到更新？在三端分别给出答案后，平台差异会自然浮现，团队也能保留一份可持续演进的概念地图。

跨端能力的分水岭不在于能否把同一个页面写三遍，而在于能否看见每个平台把“系统调度、页面容器、UI 描述、状态恢复”切在了哪里。先用共同抽象定位职责，再在各端选择惯用实现，学习曲线会比背诵 API 短得多。

当这套地图真正落地后，代码库会出现一个很直观的变化：页面类不再承担“启动所有服务、保存所有数据、处理所有返回”的责任，构建模块也不再靠跨模块回调维持一致性。平台 API 仍然各不相同，但每个 API 都能被放回到构建、系统调度、状态、导航或 UI 的明确位置。对新成员而言，这比一张越来越长的名词表更容易学习；对迁移项目而言，这也让每个差异都有可验证的设计结论。

## 迁移评审要先回答：进程消失后还剩下什么

跨端方案真正的分界线，往往不是页面能否被重新绘制，而是内存完全消失后，系统和产品还保留了哪些事实。业务实体、用户已经提交的操作、可恢复的路由输入与安全授权的持久化结果，可以成为恢复的依据；控制器实例、导航回调、内存缓存、正在执行的协程或订阅句柄都只能被视为随时会消失的实现细节。把后者当作事实保存，是很多“Android 正常、iOS 偶现”或“单窗口正常、多窗口错乱”问题的共同根源。

因此，迁移评审应该先列一份恢复清单：外部入口能提供什么；本地能读取什么；哪些网络数据需要重新验证；页面拿不到实体时显示什么；草稿是否能安全恢复；用户身份或权限变化后哪些状态必须作废。这个清单不属于测试末尾的兼容项，而是路由、仓储和状态容器的输入合同。若某个页面只能依赖前页在内存中留下的对象才能打开，它就不是一个可以被深链、恢复或多窗口复用的页面。

跨端共享层也应只共享这个稳定合同，而不是共享一个试图抹平三端生命周期的“万能页面管理器”。共享领域层可以定义查询、提交、冲突和版本语义；各端组合层负责把它放进本平台的窗口、导航和状态 scope；平台适配层处理权限、生命周期和后台约束。这样 Android 的 destination、iOS 的 Scene/导航容器和 HarmonyOS 的 UIAbility/WindowStage 可以各自遵循系统模型，却仍对业务层给出相同的输入输出。反过来，若共享层开始暴露 `onResume`、`viewDidAppear` 或 Ability 回调，平台差异已经泄漏到错误的层级。

实现时可以把每条跨边界通信都按四项审查：发送者是否拥有这份事实；接收者是否能独立校验它；它在进程重启后是否仍有含义；失败、取消或重复投递时谁负责收敛。一个只传 `itemId` 的导航通常四项都清楚；一个传递可变控制器、闭包或完整对象图的导航，至少会在恢复和重复投递时失去定义。这个判断比“该用哪一个路由 API”更早，也更能避免后期返工。

最后，把故障注入放到每一次迁移验收中：从通知直接打开详情、编辑中切换窗口、保存完成前杀死进程、权限刚被撤回、旧请求晚于新请求返回。若三端都能依据相同事实给出可解释的页面状态，才说明迁移完成的是模型而不是表面。页面代码可以不同，恢复合同与数据一致性标准不应不同。

## 参考资料

- [Android：应用组件基础](https://developer.android.com/guide/components/fundamentals)
- [Android：Activity 生命周期](https://developer.android.com/guide/components/activities/activity-lifecycle)
- [Android：Composable 生命周期](https://developer.android.com/develop/ui/compose/lifecycle)
- [Android：保存 UI 状态与进程死亡恢复](https://developer.android.com/topic/libraries/architecture/saving-states)
- [Android：Navigation 概念](https://developer.android.com/guide/navigation)
- [Apple：UIViewController](https://developer.apple.com/documentation/uikit/uiviewcontroller)
- [Apple：管理应用生命周期](https://developer.apple.com/documentation/uikit/managing-your-app-s-life-cycle)
- [Apple：UINavigationController 状态恢复](https://developer.apple.com/documentation/uikit/uinavigationcontroller)
- [OpenHarmony：Stage 模型应用组件生命周期](https://gitee.com/openharmony/docs/blob/master/zh-cn/application-dev/application-models/uiability-lifecycle.md)
