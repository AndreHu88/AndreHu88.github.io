---
title: "iptables防火墙"
domain: tools
domain_title: "工具与效率"
section: command-line
section_title: "命令行"
order: 5
reading_minutes: 1
---
## 1、基本操作
### 查看防火墙状态
```
service iptables status
```
### 停止防火墙
```
service iptables stop
```
### 启动防火墙
```
service iptables start
```
### 重启防火墙
```
service iptables restart
```
### 永久关闭防火墙
```
chkconfig iptables off
```
### 永久关闭后重启
```
chkconfig iptables on
```
## 2、配置端口
### 编辑配置文件
```
vim /etc/sysconfig/iptables
```
### 加入代码
```
-A INPUT -m state --state NEW -m tcp -p tcp --dport 80 -j ACCEPT
```
### 保存退出后重启防火墙
```
service iptables restart
```
