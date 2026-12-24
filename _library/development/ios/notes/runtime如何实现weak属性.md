---
title: "Runtime 如何实现 weak 属性"
domain: development
domain_title: "应用开发"
section: ios
section_title: "iOS"
order: 999
reading_minutes: 3
---
在 ARC 内存管理中，`__weak` 修饰的弱引用既不增加对象引用计数，又能在目标对象释放的瞬间自动将指针清零（置为 `nil`），彻底消除了野指针崩溃。这一“自动置空”能力完全由 Objective-C Runtime 在底层通过**弱引用哈希表**协同完成（整体内存模型见 [OC 内存管理](/library/development/ios/notes/OC内存管理/)）。

## 一、底层核心数据结构：`SideTables` 与 `weak_table_t`

Runtime 维护了一个全局静态数组 `SideTables()`（在真机上通常为 8 或 64 个分桶，用于通过对象地址哈希分散多线程锁竞争）。每个 `SideTable` 包含三个核心成员：

- **`spinlock_t slock`**：保护当前分桶并发读写的互斥锁（现代版本底层为 `os_unfair_lock`）。
- **`RefcountMap refcnts`**：溢出引用计数表。
- **`weak_table_t weak_table`**：弱引用哈希表，以**被引用对象的内存地址**为 Key，以 `weak_entry_t`（存放所有指向该对象的 `__weak` 指针地址的动态数组）为 Value。

## 二、注册、读取与销毁置空的完整时序

1. **初始化与赋值（`objc_initWeak` / `objc_storeWeak`）**：
   - 当执行 `__weak id w = obj;` 时，编译器生成 `objc_initWeak(&w, obj)`。
   - 若旧值存在，先从旧对象对应的 `weak_table` 中注销 `&w`；若新值非空，按新对象地址找到对应的 `SideTable` 并加锁，把弱引用变量自身的地址 `&w` 插入 `weak_entry_t` 中，同时把对象 `isa` 的 `weakly_referenced` 标志位置 1。
2. **安全读取（`objc_loadWeakRetained`）**：
   - 每次读取弱引用变量时，Runtime 会加锁检查目标对象是否正在释放（`isDeallocating`）；若尚未释放，则临时执行一次 `retain` 返回（随后由调用方释放或进自动释放池），避免读取瞬间对象在另一线程被销毁导致悬垂访问。
3. **对象销毁自动置空（`dealloc` → `weak_clear_no_lock`）**：
   - 当对象引用计数归零进入 `dealloc` → `_objc_rootDealloc` → `objc_destructInstance` 时，Runtime 检查 `isa.weakly_referenced` 标志位。
   - 若为 1，立即调用 `weak_clear_no_lock(&table.weak_table, obj)`，以对象地址为 Key 查出所有登记过的 `__weak` 指针地址数组，遍历将每一个 `*referrer = nil`，最后从哈希表中移除该条目。

## 三、工程注意事项与性能边界

- **弱引用并非零成本**：虽然 `SideTables` 做了分桶，但在极高频多线程循环中反复创建和读取大量 `__weak` 变量仍会触发 `os_unfair_lock` 锁竞争与临时 `retain/autorelease` 开销。
- **循环体内不要重复解包 `weakSelf`**：在 Block 内部先做一次 `__strong typeof(weakSelf) strongSelf = weakSelf;` 既能防止中途变 `nil` 的半执行状态，也避免了每次访问属性都触发 `objc_loadWeakRetained`。
- **与 `assign` / `unsafe_unretained` 的区别**：后两者完全不注册 `weak_table_t`，对象释放后指针仍指向废弃内存地址，再次发送消息会立即 `EXC_BAD_ACCESS`。

