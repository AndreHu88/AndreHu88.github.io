---
layout:         post
title:          Objective-C 定制 BLE 高频数据链路：协议帧、背压与实时渲染架构
date:           2026-03-04 11:04:00 +0800
tags:           [iOS]
categories:
comments: false
---

蓝牙设备每秒推来几十到数百个采样点时，最危险的写法通常只有一行：在 `didUpdateValueForCharacteristic` 中解析数据，然后立刻刷新曲线。它在实验设备、短时连接和少量数据下看似正常；一旦通知被拆分、App 进入后台、界面缩放，或者设备推送速度超过屏幕刷新速度，问题会以丢帧、内存增长、错帧和偶发崩溃的形式出现。

本文不定义真实硬件协议，也不讨论任何医疗诊断。它以“连续传感器数据流”为抽象样例，讨论 iOS Objective-C 客户端如何把 BLE 通知变成可校验的数据流，再以稳定的节奏渲染成大量实时数据。

## BLE 通知不是一条完整业务消息

GATT 的基本组织是 service 与 characteristic；iOS 中中央设备通过 `CBCentralManager` 扫描、连接并发现外设，再订阅具有通知能力的 characteristic，基本中央端顺序可对照 [Apple 的 Central Role 指南](https://developer.apple.com/library/archive/documentation/NetworkingInternetWeb/Conceptual/CoreBluetooth_concepts/PerformingCommonCentralRoleTasks/PerformingCommonCentralRoleTasks.html)。通知回调拿到的是一次特征值更新，而不是“协议层保证完整的一帧”。可用 MTU、链路调度、外设实现、分包策略与 OS 调度都会影响一次回调携带多少字节、何时到达。

所以协议设计的第一条规则是：**把字节流和业务帧分开**。接收器必须允许帧头被拆在两次通知中，允许一次通知包含多帧，也必须把不完整尾部留给下一次回调。不要假设“一个回调 = 一个采样批次”。

中央端的职责也不只是连接成功：扫描、选择目标、连接、发现 service、发现 characteristic、订阅通知、恢复订阅和断连处理构成一个状态机。任何异步回调都只能推动合法的下一状态，不能因为外设重复回调而重复创建订阅或解析器。

```text
Idle → Scanning → Connecting → Discovering
                          ↓
                    Subscribing → Streaming
                          ↑             ↓
                       Reconnecting ← Disconnected
```

## 一份可演进的二进制帧合同

应用层帧应为接收端提供足够的边界与诊断信息。下面是一种示意布局，字段大小和字节序必须由设备与 App 在协议文档中固定，不能在两端各自猜测：

| 字段 | 用途 |
| --- | --- |
| magic / version | 找到帧边界并支持向后演进 |
| type / flags | 区分数据、控制、确认与压缩方式 |
| sequence | 发现重复、缺包与重连后的跳变 |
| time base | 将批内采样映射到设备或会话时间线 |
| payload length | 确认载荷边界，防止无限等待或越界读取 |
| payload | 多个定长采样或明确编码的变长数据 |
| checksum | 识别传输或实现错误，触发丢弃与重新同步 |

长度和校验是防御性边界，不是装饰。解析器看到超出上限的长度、未知的版本或校验失败时，应丢弃到下一个可信帧头并记录原因；绝不能按攻击者或故障设备声明的长度无限扩容。序号连续性也不是为了“必须无丢包”：它让业务知道某段时间线不连续，从而能画出缺口、请求重传或只做统计降级，而不是把相邻点错误连接。

写命令同样需要协议级语义。`withResponse` 只说明 GATT 层会回调写完成，不等于设备业务已处理；`withoutResponse` 更需要应用层窗口、序号或确认机制来限制发送端。把控制命令和高频数据通知放在独立 characteristic，通常比让单一通道同时承担流控和数据更容易诊断。

## 串行解析，把外设回调从 UI 隔离出去

CoreBluetooth 回调应尽快复制 `NSData` 并投递到会话控制器的私有串行队列。这个队列拥有“连接状态 + 累积字节 + 帧解析器 + 序号检查”四类可变状态，因此不需要额外锁；UI 和业务层只接收解析完成的不可变批次。

```objective-c
@interface SOHStreamDecoder : NSObject
@property (nonatomic, strong) NSMutableData *pendingBytes;
@property (nonatomic, assign) uint32_t expectedSequence;
- (NSArray<SOHSampleBatch *> *)appendPacket:(NSData *)packet;
@end

- (void)peripheral:(CBPeripheral *)peripheral
didUpdateValueForCharacteristic:(CBCharacteristic *)characteristic
             error:(NSError *)error {
    if (error != nil || characteristic.value.length == 0) {
        [self recordTransportError:error];
        return;
    }

    NSData *packet = [characteristic.value copy];
    dispatch_async(self.sessionQueue, ^{
        NSArray<SOHSampleBatch *> *batches = [self.decoder appendPacket:packet];
        [self publishBatches:batches];
    });
}
```

`appendPacket:` 的循环应是“缓冲区长度不足帧头则返回；帧头不合法则丢一个或重同步到 magic；长度非法则记录并重同步；完整帧校验失败则丢弃；成功则产出批次”。它不能在解析时直接修改图表，也不能把 `NSMutableData` 暴露给其他队列。

```objective-c
- (NSArray<SOHSampleBatch *> *)appendPacket:(NSData *)packet {
    [self.pendingBytes appendData:packet];
    NSMutableArray<SOHSampleBatch *> *result = [NSMutableArray array];

    while (self.pendingBytes.length >= SOHFrameHeaderSize) {
        SOHFrameHeader header = SOHReadHeader(self.pendingBytes.bytes);
        if (!SOHHeaderIsValid(header)) {
            SOHDiscardUntilPossibleMagic(self.pendingBytes);
            continue;
        }
        if (header.payloadLength > SOHMaximumPayloadLength) {
            SOHDiscardInvalidFramePrefix(self.pendingBytes);
            continue;
        }
        NSUInteger frameLength = SOHFrameHeaderSize + header.payloadLength + SOHChecksumSize;
        if (self.pendingBytes.length < frameLength) break;

        NSData *frame = [self.pendingBytes subdataWithRange:NSMakeRange(0, frameLength)];
        [self.pendingBytes replaceBytesInRange:NSMakeRange(0, frameLength) withBytes:NULL length:0];
        SOHSampleBatch *batch = SOHDecodeVerifiedFrame(frame, &header);
        if (batch != nil) [result addObject:batch];
    }
    return result;
}
```

示例省略了具体字段编码，但保留了更关键的结构：不完整数据不丢弃；非法长度受上限保护；解析成功后才发布；失败数据不会进入渲染链路。生产实现还应累计 `checksumFailure`、`sequenceGap`、`resyncBytes` 等计数，它们比“蓝牙已连接”更能解释真实质量。

## 背压：数据速率和显示速率必须脱钩

显示屏通常在 60 或 120 Hz 刷新；设备通知可以更快、更抖动，且一次通知可包含多个采样。若每批数据都 `dispatch_async` 到主线程并 `setNeedsDisplay`，主线程队列会堆积，结果是 UI 显示的不是最新数据，而是一串迟到的历史刷新。

解决办法不是盲目丢数据，而是建立两个速率域：接收域保证尽可能完整、可诊断地保存样本；显示域按显示帧节奏读取一个一致快照。两者之间使用有上限的环形缓冲区：写端在解析队列追加，读端在渲染时取得最新可见窗口。达到容量上限时必须有明确策略——保留最新窗口并增加“溢出”指标，或先做聚合；不能无限增长。

```text
BLE notifications → serial decoder → verified immutable batches
                                      ↓
                              bounded ring buffer
                                      ↓
CADisplayLink → visible-window snapshot → drawing layers
```

缓冲区保存原始采样还是聚合点，取决于产品需要的最大回看窗口和精度。一个常用折中是保留有限时长原始点，同时为更长历史生成 min/max 桶。缩小到每像素对应多个点时，画每个点既浪费 CPU 又会丢失峰值；每像素桶保留最小和最大值，反而能更忠实表达波形范围。

## 渲染只跟随显示帧，不跟随通知

[`CADisplayLink`](https://developer.apple.com/documentation/quartzcore/cadisplaylink) 让渲染器在屏幕即将刷新的节奏读取最新快照。接收数据只标记“数据版本变化”，不直接画图。渲染器比较上次绘制版本与当前版本，未变化时不做工作；变化时仅计算可见区间，静态网格和坐标保留在低频图层，高频游标或最新点使用独立图层更新。

```objective-c
- (void)displayLinkDidFire:(CADisplayLink *)link {
    SOHWaveformSnapshot *snapshot = [self.buffer snapshotForVisibleRange:self.visibleRange];
    if (snapshot.version == self.renderedVersion) return;

    self.renderedVersion = snapshot.version;
    [self.waveformLayer updateWithPoints:[self decimatedPointsForSnapshot:snapshot]];
    [self.cursorLayer updateWithLatestPoint:snapshot.latestPoint];
}
```

这里的 `snapshot` 必须是不可变对象，或在内部使用复制后的连续存储；主线程不能一边遍历数组一边让解析队列修改同一个可变数组。缩放、平移和尺寸变化只修改 `visibleRange` 与采样级别，不应该触发对所有历史点的重算。耗时的聚合或路径计算可在后台生成结果，再以版本号校验后回主线程提交。

性能优化的顺序应是：限制工作集到可见窗口；减少每帧对象分配；按像素宽度做降采样；拆分静态与动态层；最后才考虑复杂缓存。使用 [Instruments 的性能分析能力](https://developer.apple.com/documentation/xcode/analyzing-your-app-s-performance) 中的 Time Profiler、Core Animation 与 Allocations 观察主线程耗时、掉帧和内存曲线，而不是只凭“感觉很卡”增加线程。

## 连接恢复、前后台与隐私边界

断连是正常状态。状态机应取消旧的超时任务、清空未完成的协议帧（不要把上一次连接尾部拼到新连接）、保留会话诊断信息，并按退避策略重新扫描或等待用户操作。重连后，设备应通过会话标识、序号重置或显式同步帧让 App 重新建立时间线。

iOS 使用 Core Bluetooth 需要在 `Info.plist` 提供相应蓝牙用途说明；后台通信也必须依据系统允许的模式设计，不能假设 App 不在前台仍会无限期收到高频通知。对于连续传感器数据，应明确本地保存时长、上传条件、用户删除路径和日志脱敏规则。本文的波形示例只用于解释数据管线，不可据此输出健康结论。

## 先把链路边界说准确：GATT 更新不是 TCP 字节流

“拆包/粘包”是一个方便的工程比喻，但 BLE GATT 并不直接给应用一条 TCP 风格的无边界流。外设每次更新特征值，CoreBluetooth 以一次 `didUpdateValueForCharacteristic` 回调交付该特征值；通知与 indication 的确认语义也不同。问题在于自定义应用协议可能把一帧拆成多个特征值更新，也可能把多帧合并在一个更新中。因此解析器要把**连续到达的应用层块**累积起来，但不能假定系统会把底层分片、连接事件或重连前后的数据无条件拼接。

订阅本身也有完成状态。调用 [`setNotifyValue:forCharacteristic:`](https://developer.apple.com/documentation/corebluetooth/cbperipheral/setnotifyvalue%28_%3Afor%3A%29) 只是发出请求，应在 `didUpdateNotificationStateForCharacteristic:error:` 确认成功后才进入 Streaming；`characteristic.isNotifying` 是当前订阅状态的观察值，不是替代回调的时序保证。若同时发现多个 service 或 characteristic，必须用 UUID 和会话状态确认“这正是数据 characteristic”，不能把任意 `value` 都交给同一个解码器。

```text
中央端                                      外设
scanForPeripherals ── 广播过滤 ───────────→ advertising
connectPeripheral  ───────────────────────→ connected
discoverServices / discoverCharacteristics → GATT ready
setNotifyValue:YES ───────────────────────→ CCCD configured
didUpdateNotificationState(error == nil)   → 可以接收数据块
didUpdateValue(value) ←─────────────────── 应用层 chunk 0..N
```

这条状态链也解释了一个常见 bug：连接回调到达后立刻开始解析“上一次 characteristic.value”，或者在通知启用失败时仍显示“正在采集”。状态机应只在合法转换时运行副作用；重复收到发现回调时复用已有订阅，不重复创建计时器、环形缓冲或显示链路。

## 把二进制协议写成可互测的线格式

“有 magic、序号和 CRC”还不算协议，双方必须对偏移、大小、字节序、覆盖范围和上限完全一致。以下定义只是一种通用示例，不指向任何硬件业务；它用小端整数，固定 24 字节头部，CRC-16 覆盖从 `version` 到 payload 的全部字节，不包含 magic 与 CRC 自身。

| 偏移 | 长度 | 字段 | 规则 |
| --- | ---: | --- | --- |
| 0 | 2 | `magic` | 固定 `0xA55A`，仅用于重新同步，不代表可信身份 |
| 2 | 1 | `version` | 当前为 1；未知主版本丢弃整帧 |
| 3 | 1 | `type` | `data`、`control`、`ack`、`reset` 等消息类别 |
| 4 | 1 | `flags` | 压缩、批量、末帧等可组合标志；未知必需位拒绝 |
| 5 | 1 | `headerLength` | 允许未来增加可跳过的可选头字段 |
| 6 | 4 | `sessionID` | 每次连接或显式同步建立的新会话标识 |
| 10 | 4 | `sequence` | 同一会话中单调递增的应用帧序号 |
| 14 | 8 | `timeBaseUs` | 批内第一个采样的设备单调时间，微秒 |
| 22 | 2 | `payloadLength` | 0 到协议约定的最大值，例如 2048 字节 |
| 24 | N | `payload` | `type` 决定的编码；批量样本必须声明步长或样本数 |
| 24+N | 2 | `crc16` | 校验完整帧，失败后不发布任何样本 |

这里 `headerLength` 不能只是“留给未来”的摆设。版本 1 的接收端应接受 `headerLength == 24`；如果未来版本允许更长头部，旧端只能在明确兼容规则下跳过未知可选字段。`payloadLength` 也必须先检查再加到帧长，防止整数溢出和无限累积。建议规定 `frameLength = headerLength + payloadLength + 2` 小于固定上限，且一条通知中再大也不能绕开该上限。

序号、会话和时间基准解决的是三个不同问题。序号识别重复与缺口；会话防止重连后把新设备的 `sequence=0` 当作大量回退；时间基准把一个批内样本放回设备时间线。不要以手机收到回调的时间代替设备采样时间：蓝牙调度、后台唤醒和主线程繁忙都会让到达时间抖动。若协议没有可靠设备时钟，应诚实地标注时间为“到达时间近似值”，不要在上层算法中伪装成等间隔采样。

## 解析器要有明确的恢复算法和复杂度上界

当前示例中的 `NSMutableData` 前删写法适合解释流程，但在大量小帧下反复移动剩余字节，最坏会退化为 `O(n²)`。生产实现应维护一个只增不减的读偏移：解析成功后推进偏移；当偏移超过阈值再一次性 compact。这样每个字节最多被追加、读取和搬移有限次数。

同时，永远不要把 `data.bytes` 直接强转为 `SOHFrameHeader *` 后读取多字节字段。数据地址可能未对齐，C 结构体还会受填充和宿主字节序影响。显式读取字节并转换字节序，协议才会在不同编译器、架构和固件实现下保持一致。

```objective-c
static uint16_t SOHReadU16LE(const uint8_t *bytes) {
    return (uint16_t)bytes[0] | ((uint16_t)bytes[1] << 8);
}

static uint32_t SOHReadU32LE(const uint8_t *bytes) {
    return (uint32_t)bytes[0] |
        ((uint32_t)bytes[1] << 8) |
        ((uint32_t)bytes[2] << 16) |
        ((uint32_t)bytes[3] << 24);
}

- (void)appendChunk:(NSData *)chunk publish:(void (^)(SOHSampleBatch *))publish {
    [self.storage appendData:chunk];
    while (self.storage.length - self.readOffset >= SOHMinimumHeaderLength) {
        const uint8_t *bytes = self.storage.bytes + self.readOffset;
        if (SOHReadU16LE(bytes) != SOHMagic) {
            self.readOffset += [self offsetToNextPossibleMagicFrom:bytes
                                                               length:self.storage.length - self.readOffset];
            continue;
        }

        SOHHeader header = SOHParseHeader(bytes);
        if (![self isSupportedHeader:header]) {
            self.readOffset += 1; // 保留可能落在下一字节的 magic。
            continue;
        }

        NSUInteger frameLength = header.headerLength + header.payloadLength + SOHCRCSize;
        if (self.storage.length - self.readOffset < frameLength) break;

        const uint8_t *frame = self.storage.bytes + self.readOffset;
        self.readOffset += frameLength;
        if (!SOHVerifyCRC(frame, frameLength)) {
            self.metrics.crcFailures += 1;
            continue;
        }
        SOHSampleBatch *batch = [self decodeFrame:frame header:header];
        if (batch != nil) publish(batch);
    }
    [self compactStorageIfNeeded];
}
```

`offsetToNextPossibleMagicFrom:length:` 不能在每个错误字节上从头扫描整个 buffer；实现时可保留最后一个可能是 magic 前缀的字节，或对两字节 magic 做线性扫描。坏 CRC 后也不该盲目“清空全部缓存”：帧长已经经过上限检查时，消费这一帧可避免把后续合法帧一起抛弃；若帧头本身非法，才做重新同步。不同错误采用不同恢复策略，才能避免一台故障外设让 CPU 长期停在扫描循环中。

## 序号窗口、缺口和重连不是同一种异常

接收端应该把 `lastSessionID`、`lastSequence` 和会话质量指标保存在解码器的串行队列中。收到新会话 ID 时，清空未完成帧、重置序号基线和时间映射；收到同会话的相同序号时去重；收到更大序号时记录缺口；收到回退序号时标记乱序或协议错误。是否允许小窗口乱序取决于外设协议：若外设保证帧有序，回退就应被拒绝；若明确允许多通道汇聚，则需要窗口缓存和超时，不能只用一个 `expectedSequence`。

```objective-c
- (SOHSequenceDecision)acceptHeader:(SOHHeader)header {
    if (header.sessionID != self.sessionID) {
        [self resetForSession:header.sessionID];
        self.lastSequence = header.sequence;
        return SOHSequenceDecisionNewSession;
    }
    if (header.sequence == self.lastSequence) return SOHSequenceDecisionDuplicate;
    if (header.sequence == self.lastSequence + 1) {
        self.lastSequence = header.sequence;
        return SOHSequenceDecisionInOrder;
    }
    if (header.sequence > self.lastSequence + 1) {
        self.metrics.missingFrames += header.sequence - self.lastSequence - 1;
        self.lastSequence = header.sequence;
        return SOHSequenceDecisionGap;
    }
    return SOHSequenceDecisionOutOfOrder;
}
```

缺口后的渲染策略必须在协议层之外决定：时间序列图通常画出断线或缺失区间；统计模块可以排除该窗口；只有设备协议明确支持重传时才请求重传。绝不能把两个不连续批次直接连线，进而让上层误以为信号平稳。

## 控制面与数据面都需要背压

对数据通知，背压体现为 App 不让 UI 刷新速度决定解析速度。对 App 写给外设的控制命令，背压体现为不在 `writeWithoutResponse` 的容量耗尽后继续发送。中央端发送无响应写入前应检查 `canSendWriteWithoutResponse`，单个包不得超过 `maximumWriteValueLengthForType:` 返回的上限；容量恢复后由 `peripheralIsReadyToSendWriteWithoutResponse:` 再继续 drain 队列。

```objective-c
- (void)drainCommandQueue {
    while (self.pendingCommands.count > 0 && self.peripheral.canSendWriteWithoutResponse) {
        NSData *command = self.pendingCommands.firstObject;
        NSUInteger limit = [self.peripheral maximumWriteValueLengthForType:
            CBCharacteristicWriteWithoutResponse];
        if (command.length > limit) {
            [self failCommand:command reason:@"protocol command exceeds current MTU budget"];
            [self.pendingCommands removeObjectAtIndex:0];
            continue;
        }
        [self.peripheral writeValue:command forCharacteristic:self.controlCharacteristic
                               type:CBCharacteristicWriteWithoutResponse];
        [self.pendingCommands removeObjectAtIndex:0];
    }
}

- (void)peripheralIsReadyToSendWriteWithoutResponse:(CBPeripheral *)peripheral {
    dispatch_async(self.sessionQueue, ^{ [self drainCommandQueue]; });
}
```

`withResponse` 的 `didWriteValueForCharacteristic:error:` 表示 GATT 写请求的结果，不自动证明硬件业务已经应用命令。若命令需要“设备已处理”的语义，协议还要定义 `ack` 帧、命令 ID、超时与幂等键。控制 characteristic 与数据 characteristic 分离，可以让确认、重试和采集流互不阻塞，也更容易在抓包和日志中定位问题。

## 环形缓冲要定义容量、快照和丢弃语义

环形缓冲不是一个无界 `NSMutableArray`。先由最大保留时长和最高采样率确定容量：例如只需要展示最近 60 秒、最大 250 samples/s，原始窗口约 15,000 点；加上安全余量后固定分配。写端只在解析队列写入，渲染端只能读取不可变快照，不能持有可变数组。

```text
写入序号:  14996 14997 14998 14999 15000 15001
物理槽位:      0     1     2     3     0     1

逻辑窗口: [max(firstSequence, latest - capacity + 1), latest]
容量满:    覆盖最旧原始点 + overflowSamples 指标递增
```

`overflowSamples` 不是“可忽略的日志”。它说明输入速率、解析性能或保留策略与实际负载不匹配。缓冲区满时保留最新窗口适合实时监控；如果产品要求完整记录，应在接收域批量落盘或上传，而不是希望图表数组无限增长。两种目标必须分别建模。

缩放后的图形不该遍历所有原始点。若可见宽度为 `W` 像素、窗口内有 `N` 点，`N <= 2W` 时可直接连线；`N > 2W` 时，按 x 像素桶聚合最小值和最大值。每桶画 min/max 竖向包络而非平均值，才能保留尖峰；平均值会让高频波形看似平滑却丢掉极值。渲染复杂度从 `O(N)` 收敛到 `O(W)`，而 W 受屏幕宽度约束。

## 把延迟预算拆到每一个队列

“实时”不是绝对时间，而是用户可接受的端到端延迟上界。将它拆成通知到达、解码排队、协议解析、缓冲发布、等待下一显示帧、生成路径和 GPU 提交，就能知道优化应该落在哪一段。假设目标是 P95 小于 100ms，设备批量 20ms、解析队列 5ms、等待显示帧最多约 17ms、绘制 8ms，仍有余量处理抖动；若每个通知都排一个主线程绘制任务，队列积压后延迟会无限增长，任何单次绘制优化都无济于事。

`CADisplayLink` 回调应只做三件事：取得当前可见范围的快照、根据像素预算选择降采样级别、提交本帧所需的图层更新。网格、坐标标签和背景只在尺寸、主题或缩放级别变化时重画；最新点游标可用独立 `CAShapeLayer` 或轻量图层移动。不要每帧创建数千个 `NSNumber`、`UIBezierPath` 或 `UIColor`，也不要在主线程将原始样本重新排序。

后台计算生成路径时，提交前必须检查版本：用户拖动到历史区间、切换缩放级别或新样本覆盖了窗口后，旧任务的路径已经过期。可以用 `snapshot.version + visibleRange + scaleLevel` 组成渲染请求 ID；完成时与当前请求比对，不相等就丢弃。这样后台优化不会变成偶发的“曲线跳回旧位置”。

## 验证要用可重复回放，而不只靠真机观察

真实设备联调只能证明某一时刻的组合正常，不能覆盖协议边界。应把帧构造器和解码器做成无 UI、无 CoreBluetooth 依赖的模块，用固定二进制向量测试完整帧、头部跨两次 chunk、一个 chunk 多帧、CRC 错误、未知版本、超长长度、magic 落在 chunk 尾部、连续错误帧和缓冲 compact。再以属性测试或模糊输入验证“任意字节都不会导致越界、无限内存增长或无限循环”。

连接状态机需要模拟重复连接回调、订阅失败、发现到错误 UUID、断连发生在发现途中、重连后会话 ID 改变、无响应写入暂不可发送、确认晚到等顺序。渲染层则用高于屏幕刷新率的记录数据回放，测量每秒解析点数、ring buffer 水位、P50/P95 端到端延迟、主线程占用、帧率和 Allocations。只有把解析、链路与显示分别可测，才可能定位“设备发得快”“协议解析慢”“渲染工作集过大”这三种完全不同的问题。

## 扫描和连接的选择策略也属于协议的一部分

高频链路在开始收数据前就可能选错设备。设备本地名可变、广播包可能不完整、同型号外设可能同时出现；仅按名称匹配并在首次发现后连接，实验环境很方便，量产环境却会连接到邻近设备。更可靠的选择策略应按产品可用的稳定标识、已绑定关系、广告 service UUID、信号质量与用户显式确认逐层过滤，并把“发现到候选”和“允许连接”分开。

`CBPeripheral` 也必须被连接会话强引用。若控制器只把它保存在临时局部变量，异步发现服务时对象可能被释放；若多个页面各自强持有并设置 delegate，又会出现回调交给过期会话。建议让一个 `BLESessionController` 拥有当前 peripheral、数据 characteristic、控制 characteristic、解码器、订阅状态和重连计时器。UI 只订阅它发布的不可变会话状态，不能直接调用 `CBPeripheral` 改变连接。

```text
BLESessionController
  owns: central manager, current peripheral, state, timers, decoder
  serializes: all CoreBluetooth transition decisions
  publishes: ConnectionSnapshot and SampleBatch

UI / renderer
  owns: visible range, presentation options, display link
  never owns: CBPeripheral, decoder pending bytes, reconnect timer
```

这个边界使“页面消失”与“设备断连”成为两种不同事件。页面消失可以停止 `CADisplayLink`、降低历史缓存或解除显示订阅；设备连接是否继续，则由产品的会话策略和系统允许的后台能力决定。不能因为一个图表控制器被释放就意外取消设备连接，也不能因为连接仍在就让不可见页面继续每帧绘制。

## 有限状态机要拒绝非法回调，而不是只记录日志

CoreBluetooth 是回调驱动的，回调相对于用户点击和断连的顺序可能交错。状态机应将每种回调视为“在当前状态下是否合法”的事件：发现外设只在 Scanning 接受；连接成功只在 Connecting 接受；服务发现只有在 Connected/Discovering 接受；通知状态成功后才允许进入 Streaming。其他回调可能来自已取消会话、旧 peripheral 或系统迟到事件，应记录诊断后忽略，绝不能重新打开一条已关闭的数据管线。

```objective-c
typedef NS_ENUM(NSUInteger, SOHLinkState) {
    SOHLinkStateIdle, SOHLinkStateScanning, SOHLinkStateConnecting,
    SOHLinkStateDiscovering, SOHLinkStateSubscribing, SOHLinkStateStreaming,
    SOHLinkStateDisconnecting, SOHLinkStateBackoff
};

- (BOOL)transitionFrom:(SOHLinkState)expected to:(SOHLinkState)next {
    if (self.state != expected) {
        [self.metrics recordIgnoredTransitionFrom:self.state to:next];
        return NO;
    }
    [self cancelTimeoutForState:self.state];
    self.state = next;
    [self armTimeoutForState:next];
    [self publishConnectionSnapshot];
    return YES;
}
```

真实实现不必为每个状态创建复杂类，但必须保证状态切换与副作用在同一串行执行上下文中完成。一个很实用的规则是：进入 Discovering 时创建本次会话 token；每个 delegate 回调先比较 peripheral 与 token，再执行后续工作。用户点了断开、随后旧连接成功回调迟到时，token 不匹配，旧回调便无法把状态机重新推回 Streaming。

每个异步阶段还要有独立超时：扫描超时意味着未发现候选；连接超时意味着取消连接并退避；服务/特征发现超时意味着协议不兼容或设备异常；订阅超时意味着不能开始数据流。把它们都压成一个“蓝牙超时”，会让重连策略无法区分环境不可用、目标设备不可用和固件协议错误。

## notification、indication、MTU 与应用吞吐的关系

notification 与 indication 的选择不能只看“哪个更快”。通知不需要每个更新由对端确认，适合频繁数据；indication 有确认语义，适合少量必须可靠到达的状态变化，但吞吐更低。即使使用 indication，它保证的也是 GATT 更新层面的确认，不等于应用的业务帧已被正确解析和持久化。需要端到端业务可靠性时，仍要有应用层序号、确认和恢复点。

MTU 也不是一个可以写死为 20 的常量。实际一次可承载的应用数据受协商能力、系统和当前链路影响；中央端的无响应写入上限应通过 `maximumWriteValueLengthForType:` 查询，外设向中央发送通知也应依据其订阅中央的 `maximumUpdateValueLength` 决定 chunk 大小。协议层因此要同时支持“小 chunk”和“多个 frame 合并”，而不是假设某款测试机的包长。

从吞吐预算反推更有用。假设每个原始样本 4 字节、采样率 250Hz、每个帧携带 25 个样本，则纯载荷约 1KB/s；再加帧头、CRC、重传和控制命令，链路仍可能轻松容纳。但如果每个样本都独立发送，固定头和调度开销会占主导；如果一个帧装得过大，端到端延迟又会由“等待凑满一帧”决定。批量大小应由采样率、目标延迟、可用 payload 上限和能耗共同决定，协议文档里应写出公式与上限，而不是只给一个经验值。

```text
frameIntervalMs <= 用户可接受延迟 - 解析预算 - 显示等待预算
payloadBytes     = sampleBytes × samplesPerFrame + protocolOverhead
samplesPerFrame  = ceil(sampleRate × frameIntervalMs / 1000)
```

例如目标端到端延迟为 100ms、显示与解析预算合计 30ms，帧聚合时间不能无限增大到 100ms；否则设备即使传输零延迟，首个样本也已经在设备侧等待太久。反过来，帧间隔过短会把通知频率和 CPU 唤醒推高。这个取舍应由测量决定。

## 把协议错误转成可定位的诊断事件

一份成熟协议不仅有“成功数据”，还要约定可观测的错误。至少区分：未知版本、未知必需 flag、帧长非法、CRC 失败、样本数与 payload 长度不匹配、会话重置、重复序号、序号缺口、乱序、设备拒绝命令、命令确认超时。每个事件都记录会话 ID、序号、接收字节数、状态机状态和固件版本，但不要把原始传感器载荷无差别写入生产日志。

对于 CRC 失败，应该记录“发现错误”的帧序号和重新同步消耗的字节数；对于缺包，记录缺失数量与时间范围；对于命令失败，记录命令 ID 和设备错误码。这样一条“曲线断了”的报告可以被追到“某固件在 RSSI 下降后连续产生 CRC 错误”或“App 在切后台时没有恢复订阅”，而不是只看到笼统的蓝牙断开。

建议保留一组与语言无关的十六进制测试向量。每个向量同时给出字段表、原始字节、期望解析结果与期望错误；固件、iOS、Android 或桌面诊断工具都用同一组输入。协议升级时先新增版本向量，再修改双方实现。这样“字节序写反”“CRC 覆盖范围不同”能在联调前被发现。

## 渲染层要按坐标变换和像素预算设计

实时曲线的本质是把时间或样本序号映射到 x，把数值映射到 y。设可见逻辑区间为 `[first, last]`，绘图区宽高为 `W`、`H`，则第 `i` 个样本可用以下形式映射：

```text
x(i) = left + (i - first) / max(1, last - first) × W
y(v) = top  + (maxValue - v) / max(epsilon, maxValue - minValue) × H
```

`maxValue == minValue` 时不能除零；应在中线绘制或给范围一个明确的最小 span。范围也不应每帧用全量历史重扫：可见窗口变化不大时可以增量维护，缩放/跳转才重新计算；对大范围历史使用预聚合桶。时间轴若以设备单调时间为准，断连与序号缺口应在 x 轴留下空隙或断线，不能用数组索引悄悄压缩掉缺失时间。

静态层、波形层和交互层需要分别更新。静态层包括背景、网格、刻度文字，只随尺寸、主题、scale 变化；波形层随新快照或可见范围改变；十字线和最新点游标随手势或少量最新数据变化。将三者都塞进一次 `drawRect:`，会让移动游标也触发全窗口重画。`CAShapeLayer` 适合少量可替换路径，Core Graphics 适合批量一次性绘制；选择的依据是更新粒度和 Instruments 结果，不是“哪个 API 更新”。

大数据量下，使用 min/max 聚合要避免在缩放时反复从原始数组计算。可以预先为 2、4、8、16… 个样本的桶构建层级，每桶保存时间范围、最小值、最大值和首尾值；渲染时选择刚好让每像素约 1 到 2 桶的级别。首尾值保留趋势，min/max 保留尖峰。用户放大后再切回原始点，而不是让一张图在每次 pinch 中扫描十万条历史数据。

## 内存、线程与显示帧需要一起测量

高频应用的内存问题经常不是环形缓冲容量本身，而是临时对象放大：每个样本创建一个 `NSNumber`、每帧创建新的 `UIBezierPath`、大量 `dispatch_async` block 在主队列积压，或者 autorelease 对象只在很晚才释放。解析队列可以以批为单位创建对象，渲染层只处理当前快照；热循环中使用连续数值存储和复用的路径/图层，避免对象数量与样本数量线性绑定。

线程安全也不能通过“所有东西都 dispatch 到主线程”解决。CoreBluetooth delegate 所在队列、解码器队列、存储写队列和 UI 主线程需要各自只有一个可变状态拥有者。跨队列只传不可变 batch、版本号或命令；若需要同步读取，则用快照复制或受控串行化，而不是让渲染器直接遍历正在写入的数组。这样 Time Profiler 中的热点、Allocations 中的增长和 Core Animation 中的掉帧才可以被归因到具体层，而不是全部混在主线程。

## 前后台和恢复必须以会话不连续为默认

即使配置了允许的后台蓝牙能力，系统也可能延迟交付事件、挂起应用或在资源紧张时终止进程。进入后台时不要假设高频显示仍有意义：可以暂停 `CADisplayLink`，保留必要的协议会话和少量诊断，按产品授权决定是否继续采集或保存。回到前台时先检查 central 状态、连接状态、特征订阅状态和会话 ID，再恢复绘制；不要把后台前半帧的 `pendingBytes` 与重连后的新会话直接拼接。

若应用需要状态恢复，应在设计时明确恢复的是“已绑定设备身份、用户授权、最后一个已确认会话检查点”，而不是一个过期的 `CBPeripheral` 对象。重新连接后应重新发现或确认所需 characteristic，重新订阅通知，并等待设备同步帧建立新的序号与时间基准。用户隐私设置、蓝牙权限和设备绑定变化也必须在恢复路径中再次验证。

## CRC 解决误码，不解决身份与授权

CRC 只能帮助发现偶发传输或实现错误；它不是加密、签名或设备身份验证。若设备控制命令会改变具有风险的行为，协议必须另外定义可信配对、会话认证、命令授权和重放防护。最少也应把会话 ID、命令序号和确认结果绑定，避免旧连接中捕获的控制帧在新会话被当作有效命令。具体采用系统蓝牙安全能力、应用层挑战响应还是受保护密钥，取决于硬件能力与威胁模型，不能用“有 CRC”替代安全设计。

同样，日志与回放文件也属于协议资产。原始数据块、设备标识符和长期时间线可能构成敏感信息；测试向量可以保存结构化模拟数据，生产诊断默认只保存摘要、错误计数和经脱敏的会话标识。需要导出原始流时，应把用户同意、加密存储、保留期限和删除路径写入产品合同。可靠性、性能与隐私不是三段独立的实现，它们在“到底保存哪些字节”这个问题上相交。

最后，用模拟器和真实设备以外的“可重复输入”验证链路：随机切分同一帧、合并多帧、注入错误校验、跳过序号、乱序、连续重连、以高于显示刷新率的速率回放数据。协议解析、环形缓冲和图层渲染分别可测后，高频 BLE 才会从一次演示变成可维护的工程能力。

这套设计的终点不是追求“永不丢一个字节”的口号，而是让每一次缺包、延迟、断连和降采样都有明确语义：数据层知道事实是否连续，显示层不会因积压而显示陈旧历史，业务层可以按能力选择重试、标记缺口或降级。只有这三层各自诚实，高频通信才不会把底层偶然性伪装成上层确定性。

## 用端到端延迟预算检验背压是否真的生效

高频链路不能只报“每秒收到多少包”，还要测量一个样本从设备采集到屏幕提交经过了多久。至少应区分设备时间、特征值更新到达时间、解析完成时间、进入环形缓冲时间、渲染器取到快照时间和本帧提交时间。若设备没有可靠时钟，前两项不能伪装成精确采样延迟，但后四项仍足以定位 App 内的排队。把这些时间戳按会话 ID 和数据版本关联起来，才能知道卡顿来自链路、解析、主线程，还是图形提交。

端到端预算应先分配再测量。例如目标是让最新样本在一百毫秒内可见，就必须给设备聚合、无线传输、等待下一显示帧、解码、缓冲和绘制分别留出上限。某一段吃掉预算，不该靠压缩其他段“碰巧补回”：设备端为了省电把一帧攒八十毫秒，再快的渲染也无法让首个样本提前；主线程已经积压五帧时继续增加通知频率，只会让可见数据更旧。预算使协议参数、批量大小和显示节奏能够被同一套指标讨论。

环形缓冲的水位需要成为明确的状态，而不是一个数组长度。低水位说明显示可以读取完整原始点；高水位说明消费端开始落后，应切换到更粗的 min/max 桶或限制历史回看；达到硬上限时，必须按合同保留最新窗口并记录丢弃范围。这个范围要能显示在时间轴或诊断中，不能悄悄把缺失点连成直线。若产品要求原始数据绝不丢失，就不能把 UI 内存当作存储介质，而应把有界接收、持久化队列、磁盘预算和恢复策略作为独立设计。

背压也不只发生在接收端。应用向外设发送无响应控制写入时，应以可发送状态和应用层窗口限制队列；应用需要设备降速时，必须定义协商命令、确认时限和设备不支持时的降级路径。否则 App 即使把本地缓冲做得再好，也只是更晚地面对同一个过载。控制面应有优先级：停止、重置、会话同步等恢复命令不能被大量普通参数写入淹没，必要时要清理已经过期的可合并命令。

压力回放应覆盖“平均吞吐正常、瞬间突发异常”的组合。用同一组记录先以正常速率播放，再在几秒内倍增、随机插入暂停、模拟屏幕掉到低刷新率、切到后台后恢复。每次回放检查最新可见样本的年龄、缓冲水位、丢弃段数量、主线程最长帧和内存峰值，而不只检查最终曲线有没有画出来。若突发结束后年龄能回落、水位能回归、旧命令不会继续发送，才说明背压形成了闭环。

这种测量还有一个重要价值：它把性能问题和业务语义分开。连续传感器流可以允许显示层做抽样或聚合，但不能把丢失伪装为精确结果；更不能把演示波形的平滑程度解释为任何健康结论。对用户和上层算法来说，最可靠的信息是数据是否连续、时间是否可信、当前是否降级。把这三个事实随批次和会话明确传递，系统才有资格在高频、断连和资源紧张的真实条件下工作。

## 参考资料

- [Apple：Core Bluetooth](https://developer.apple.com/documentation/corebluetooth/)
- [Apple：Core Bluetooth Programming Guide — Central Role Tasks](https://developer.apple.com/library/archive/documentation/NetworkingInternetWeb/Conceptual/CoreBluetooth_concepts/PerformingCommonCentralRoleTasks/PerformingCommonCentralRoleTasks.html)
- [Apple：订阅特征值通知](https://developer.apple.com/documentation/corebluetooth/cbperipheral/setnotifyvalue%28_%3Afor%3A%29)
- [Apple：无响应写入容量](https://developer.apple.com/documentation/corebluetooth/cbperipheral/cansendwritewithoutresponse)
- [Apple：CADisplayLink](https://developer.apple.com/documentation/quartzcore/cadisplaylink)
- [Apple：Instruments 性能分析](https://developer.apple.com/documentation/xcode/analyzing-your-app-s-performance)
