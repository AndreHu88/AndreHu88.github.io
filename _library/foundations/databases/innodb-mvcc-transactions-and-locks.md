---
title: "InnoDB 事务、MVCC 快照读与行锁/间隙锁实战分析"
domain: foundations
domain_title: "计算机基础"
section: databases
section_title: "数据库"
order: 4
reading_minutes: 4
---
很多线上数据库事故——如偶发死锁、长事务拖垮主库磁盘与查询延迟、或者高并发下“明明查出来有余额却扣成了负数”——根源都在于把 MySQL 当成简单的键值存储，而忽略了 InnoDB 存储引擎底层**日志系统、多版本并发控制（MVCC）与锁机制**之间的协同规则。

## 一、ACID 的底层支柱：redo log、undo log 与 binlog

InnoDB 并不是在每次 `UPDATE` 时直接把随机数据页刷到磁盘，而是依靠三套日志各司其职：

| 日志类型 | 所属层级 | 核心作用 | 对应的 ACID 保证 |
| --- | --- | --- | --- |
| `undo log` | InnoDB 引擎层 | 记录修改前的数据镜像，形成版本链 | 原子性（回滚）+ MVCC 历史快照读取 |
| `redo log` | InnoDB 引擎层 | 物理页修改的顺序循环写日志（WAL） | 持久性（崩溃恢复不丢已提交事务） |
| `binlog` | MySQL Server 层 | 逻辑操作日志（Row/Statement 格式） | 主从复制、数据归档与按时间点恢复 |

为了保证 `redo log` 与 `binlog` 在宕机时数据一致，InnoDB 采用**两阶段提交（2PC）**：先写 `redo log` 置为 `prepare` 状态 → 写 `binlog` 落盘 → 将 `redo log` 置为 `commit`。如果中间崩溃，恢复时会根据 `binlog` 中事务是否完整决定提交还是回滚。

## 二、MVCC 与 ReadView：为什么普通 `SELECT` 不加锁

在高并发读写混合场景下，如果每次读都要加锁等待写事务提交，吞吐量会断崖式下跌。InnoDB 每行记录除了业务字段，还隐含维护了两个关键隐藏列：`trx_id`（最近修改该行的事务 ID）与 `roll_pointer`（指向上一个历史版本的 `undo log` 指针）。

当执行普通快照读（`SELECT ...`）时，InnoDB 会生成一个 **ReadView**，记录当前所有活跃（未提交）事务的 ID 列表 `m_ids`、最小活跃事务 ID `min_trx_id` 以及下一个将分配的事务 ID `max_trx_id`。顺着版本链判断某条历史记录是否对当前事务可见：

1. `trx_id < min_trx_id`：该版本在 ReadView 生成前已提交，**可见**。
2. `trx_id >= max_trx_id`：该版本在 ReadView 生成后才开启，**不可见**，继续沿 `roll_pointer` 找更早版本。
3. `trx_id` 落在 `[min_trx_id, max_trx_id)` 区间：若存在于活跃列表 `m_ids` 中则说明尚未提交（**不可见**）；不在列表中则已提交（**可见**）。

**RC（读已提交）与 RR（可重复读，MySQL 默认）最本质的差异仅在于 ReadView 的创建时机**：RC 在事务内**每次普通查询**都重新生成 ReadView；RR 仅在事务内**第一次普通查询**时生成一次 ReadView 并全程复用。

## 三、当前读与行锁、间隙锁、临键锁

与快照读不同，`UPDATE`、`DELETE`、`SELECT ... FOR UPDATE`、`SELECT ... LOCK IN SHARE MODE` 属于**当前读（Current Read）**，会直接读取最新已提交数据并加锁：

- **Record Lock（记录锁）**：仅锁定单条索引记录。
- **Gap Lock（间隙锁，仅 RR 生效）**：锁定索引记录之间的开区间 `(a, b)`，防止其他事务在间隙内插入新记录（解决当前读下的幻读问题）。注意间隙锁之间本身**不互斥**，但会阻塞 `INSERT` 的插入意向锁。
- **Next-Key Lock（临键锁）**：记录锁 + 间隙锁的组合，锁定左开右闭区间 `(a, b]`，是 RR 隔离级别下默认的行级加锁单位。

关键工程陷阱：**InnoDB 的行锁是加在索引上的**。如果 `UPDATE` 或 `FOR UPDATE` 的 `WHERE` 条件未命中有效索引（例如隐式类型转换或函数导致索引失效，详见 [MySQL 索引失效 10 个场景](/library/foundations/databases/MySQL索引失效10个场景/)），InnoDB 会走全表扫描并锁住聚簇索引上的所有记录与间隙，等价于整表锁死！

## 四、线上死锁与长事务治理

最典型的线上死锁发生在 RR 级别下的“先查是否存在，不存在则插入”或两个事务以相反顺序更新多条记录：事务 A 与 B 同时持有同一区间的间隙锁，随后各自尝试向该间隙执行 `INSERT`，互相等待对方的间隙锁释放，触发死锁检测回滚。

常见治理抓手：

- 批量更新多行数据时，强制在应用层按**主键升序排序**后再逐行或批量更新，消除加锁顺序反转。
- 用“先 `INSERT ... ON DUPLICATE KEY UPDATE`”或业务唯一幂等键替代“先 `SELECT FOR UPDATE` 再 `INSERT`”。
- 严控事务粒度：绝对不要在数据库事务内调用外部 HTTP/RPC 接口，避免长事务既占住行锁又阻止 `undo log` Purge 线程回收导致表空间暴涨。

## Checklist：数据库事务与并发上线核查

- [ ] 事务代码块内是否剥离了所有外部网络调用、文件 IO 与耗时计算，保持事务极短？
- [ ] 所有 `UPDATE`/`DELETE`/`FOR UPDATE` 语句的 `WHERE` 条件是否经 `EXPLAIN` 验证命中索引，杜绝无索引锁全表？
- [ ] 资金扣减、库存扣减等写操作是否采用条件更新（`WHERE stock >= ?`）或乐观锁版本号，而非先快照读再应用层算完写回？
- [ ] 是否已开启死锁日志监控与长事务告警（如超过 10 秒未提交的活跃事务）？

