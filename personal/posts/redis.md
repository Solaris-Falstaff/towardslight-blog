---
title: Redis
description: 从 NoSQL 的背景出发，整理 Redis 的核心概念与常用知识。
pubDate: 2026-12-22
category: 技术栈
tags: [Redis, 缓存, 数据库]
draft: false
---

# Redis

## 1. NoSQL数据库简介

### 1.1 技术的发展

- 解决功能性的问题：Java、Jsp、RDBMS、Tomcat、HTML、Linux、JDBC、SVN
- 解决扩展性的问题：Structs、Spring、SpringMVC、Hibernate、Mybatis
- 解决性能的问题：NoSQL、Java线程、Hadoop、Nginx、MQ、ElasticSearch

### 1.2 NoSQL的起源

- 早期WEB1.0时代，数据访问量有限，高性能的单点服务器还可以解决大部分问题；
- 到了WEB2.0时代，智能移动设备的普及，导致用户访问量大幅度提升，所有的互联网平台都面临了巨大的性能挑战；
- 为了解决CPU性能压力，提出了使用多台服务器进行负载均衡；

### 1.3 NoSQL的作用

- 解决CPU即内存压力
- 解决session共享问题
  - 存储到客户端cookie
    - 安全性极差
    - 网络负担效率低
  - 存储到文件服务器或者数据库
    - 大量的IO导致的效率问题
  - session复制
    - session数据冗余
    - 节点越多浪费越大
  - NoSQL（缓存）数据库
    - 完全存储在内存中，速度快，数据结构简单
- 减小IO压力
  - 通过水平、垂直、读写分离的方式
    - 通过破坏一定的业务逻辑来换取性能
  - 缓存数据
    - 减少IO的读操作
  - 文档数据库
  - 列式数据库
- 提高读取速度

### 1.4 NoSQL数据库

#### 1.4.1 NoSQL数据库概述

NoSQL（NoSQL = Not Only Sql），意思是不仅仅是SQL。泛指非关系型的数据库。

NoSQL不依赖业务逻辑方式存储，而以简单的key-value键值对模式存储；因此大大的增加了数据库的扩展能力；

**特点**：

- 不遵循SQL标准
- 不支持ACID
- 远超于SQL的性能

#### 1.4.2 NoSQL应用场景

- 对数据高并发的读写
- 海量数据的读写
- 对数据高可扩展性

#### 1.4.3 NoSQL不适用场景

- 需要事务支持
- 基于SQL的结构化查询存储，处理复杂的关系，需要及时查询
- （用不着SQL的和用了SQL也不行的，可以考虑NoSQL）

#### 1.4.4 常见的NoSQL数据库

- Redis
  - 支持持久化
  - 支持多种数据结构
  - 作为缓存数据库辅助持久化的数据库
- Memcache
  - 不能持久化
  - 支持类型单一
  - 作为缓存数据库辅助持久化的数据库
- MongoDB
  - 文档型数据库
  - 类Json存储模式（还是键值对）
  - 支持二进制数据及大型对象
  - 替代RDBMS，称为独立的数据库

### 1.5 大数据存储数据库

#### 1.5.1 行式数据库

- 把数据按照行作为单元进行存储

#### 1.5.2 列式数据库

- 把数据按照列作为单元进行存储

#### 1.5.3 图关系型数据库

- 把数据按照图谱网络的方式进行存储

## 2. Redis6概述

### 2.1 Redis的特点

- redis是一个开源的键值对存储系统
- 和Memcached类似，redis支持String、List、Set、Zset（sorted-set有序集合）和hash类型；
- 所有数据类型都支持push/pop、add/remove及取交集、并集和差集及更丰富的操作，而且这些操作都是原子性的；
- Redis支持各种不同方式的排序；
- 数据缓存在内存中；
- Redis会周期性的把更新的数据写入磁盘或者把修改操作写入追加的记录文件；
- 实现了master-slave（主从）同步；

### 2.2 Redis的应用

- 配合关系型数据库做高速缓存
- 多样的数据结构存储持久化数据
  - 通过List实现按自然时间排序
  - 利用zset排序
  - 通过Expire实现数据的时效性（验证码）
  - 通过原子性、自增方法INCR、DECR实现计数器、秒杀
  - 利用Set集合对数据去重
  - 利用List构建队列
  - 通过pub/sub模式实现发布订阅消息系统

### 2.3 Redis与Memcached的区别

- Memcached仅支持单一的数据类型，Redis支持多种数据类型
- Memcached不支持持久化，Redis支持持久化
- Memcached采用多线程+锁的形式，Redis采用单线程+多路IO复用的形式（性能更高）

## 3. 常用五大数据类型

### 3.1 Redis键操作


| 命令                      | 描述                                                        |
| ----------------------- | --------------------------------------------------------- |
| keys \*                 | 查看当前库中所有key                                               |
| exists \[key\]          | 判断\[key\]是否存在                                             |
| type \[key\]            | 查看\[key\]值类型                                              |
| del \[key\]             | 删除指定的\[key\]数据                                            |
| unlink \[key\]          | 根据\[value\]选择非阻塞删除，仅将\[key\]从keyspace元数据中删除，真正的删除会在后续异步操作 |
| expire \[key\] \[time\] | 为给定的\[key\]设置指定的过期时间time                                  |
| ttl \[key\]             | 查看过期时间，-2表示已经过期；-2表示永不过期                                  |
| select \[number\]       | 切换到\[number\]号库                                           |
| dbsize                  | 查看当前数据库的key的数量                                            |
| flushdb                 | 清空当前库                                                     |
| flushall                | 清空所有库                                                     |


### 3.2 Redis字符串（String）

#### 3.2.1 概述

- String是Redis最基本的类型
- String是二进制安全（意味着Redis的String可以包含任何数据，例如jpg图片或者序列化对象）；
- String类型value最多可以存512M；

#### 3.2.2 String操作常用命令


| 命令                                                    | 描述                                            |
| ----------------------------------------------------- | --------------------------------------------- |
| set \[key\] \[value\]                                 | 添加键值对                                         |
| get \[key\]                                           | 查询对应键值                                        |
| append \[key\] \[value\]                              | 将给定的\[value\]追加到原\[key\]值的末尾                  |
| strlen \[key\]                                        | 获取值的长度                                        |
| setnx \[key\] \[value\]                               | 只有在\[key\]不存在时，设置\[key\]的值                    |
| incr \[key\]                                          | 将\[key\]中存储的数字值+1（只能对数字值操作，如果为空，新增值为1）（原子性操作） |
| decr \[key\]                                          | 将\[key\]中存储的数字值-1（只能对数字值操作）（原子性操作）            |
| incrby \[key\] \[value\]                              | 将\[key\]中存储的值增加\[value\]（原子性操作）               |
| decrby \[key\] \[value\]                              | 将\[key\]中存储的值减少\[value\]（原子性操作）               |
| mset \[key1\] \[value1\] \[key2\] \[value2\] ......   | 同时设置一个或多个\[key\]-\[value\]对                   |
| mget \[key1\] \[key2\] \[key3\] ......                | 同时获取一个或多个\[value\]                            |
| msetnx \[key1\] \[value1\] \[key2\] \[value2\] ...... | 同时设置一个或多个key-value对，当且仅当所有给定key都不存在（原子性）      |
| getrange \[key\] \[start\] \[end\]                    | 获取值的范围，类似java中的substring                      |
| setrange \[key\] \[start\] \[value\]                  | 用value覆写\[key\]所存储的字符串值，从\[start\]处开始（索引从0开始） |
| setex \[key\] \[time\] \[value\]                      | 设置键值的同时，设置过期时间，单位s                            |
| getset \[key\] \[value\]                              | 以新换旧，设置了新值同时获得旧值                              |


- 原子性操作：不会被线程调度机制打断的操作；这种操作一旦开始，就一直运行到结束，中间不会有任何context switch（切换到另一个线程）
  - 在单线程中，能够在单挑指令中完成的操作都可以认为是”原子操作“，因为中断只能发生于指令之间；
  - 在多线程中，不能被其他进程（线程）打断的操作叫原子操作；Redis是单线程的；

#### 3.2.3 数据结构

​	String的数据结构为简单动态字符串（Simple Dynamic String，简称SDS）。是可以修改的字符串，内部结构实现上类似于Java的ArrayList，采用预分配冗余空间的方式来减少内存的频繁分配；

- 当为字符串分配空间时，实际上分配的空间capacity要大于字符串的实际长度len；
- 当字符串长度小于1M时，扩容都是加倍现有的空间；
- 当字符串长度大于1M时，扩容一次只会多扩1M的空间；
- 字符串最大长度为512M；

### 3.3 Redis列表（List）

#### 3.3.1 概述

- Reids列表适用于单键多值
- Redis列表是简单的字符串列表，按照插入顺序排序；
- 可以选择插入一个元素到列表的头部或尾部；
- 底层实现实际上是一个双向链表，对两端的操作性能很高，通过索引下标的操作中间的节点性能会较差；

#### 3.3.2 常用命令


| 指令                                                          | 描述                                 |
| ----------------------------------------------------------- | ---------------------------------- |
| lpush/rpush \[key\] \[value1\] \[value2\] \[value3\] ...... | 从左侧/右侧插入一个或多个值                     |
| Ipop/rpop \[key\]                                           | 从左侧/右侧取出一个值；取出后即从键中删除；当取出最后一个值后键消失 |
| rpoplpush \[key1\] \[key2\]                                 | 从\[key1\]列表右边取出一个值插入\[key2\]左边     |
| lrange \[key\] \[start\] \[stop\]                           | 按照索引下表从左到右获得元素                     |
| lindex \[key\] \[index\]                                    | 按照索引下标获得元素（从左到右）                   |
| llen \[key\]                                                | 获得列表长度                             |
| linsert \[key\] &lt;before/after&gt; \[value\] \[newvalue\] | 在\[value\]的后面/前面插入\[newvalue\]值    |
| lrem \[key\] \[n\] \[value\]                                | 从左边删除n个\[value\]（从左到右）             |
| lset \[key\] \[index\] \[value\]                            | 将列表key下标为index的值替换成value           |


#### 3.3.3 数据结构

- List的数据结构为快速链表quickList
- 在列表元素较少的情况下会使用一个连续的内存存储，这个结构是ziplist，也即是压缩列表；将所有的元素紧挨着一起存储，分配的是一块连续的内存；
- 当数据量比较多的时候才会改成quicklist，普通的链表需要的附加指针空间太大，会比较浪费空间；这个列表里存的只是int类型的数据，结构上还需要两个额外的指针prev喝next；
- redis将链表喝ziplist结合起来组成了quicklist，也就是将多个ziplist使用双向指针串起来使用；既满足了快速的插入删除性能，也不会出现太大的空间冗余；

### 3.4 Redis集合（Set）

#### 3.4.1 概述

- Redis Set对外提供的功能与List类似，区别在于Set可以自动排重，当你需要存储一个列表数据，又不希望出现重复数据时，Set是一个很好的选择；
- Set提供了判断某个成员是否在一个Set集合内的重要接口，这个也是List所没有的；
- Set是String类型的无序集合，底层通过一个value为null的hash表实现，因此添加、删除、查找的复杂度都是O(1)

#### 3.4.2 常用命令


| 命令                                        | 描述                                                  |
| ----------------------------------------- | --------------------------------------------------- |
| sadd \[key\] \[value1\] \[value2\] ...... | 将一个或多个\[value\]元素加入到集合\[key\]中，已经存在的\[value\]元素将被忽略 |
| smembers \[key\]                          | 取出该集合的所有值                                           |
| sismember \[key\] \[value\]               | 判断集合\[key\]是否为含有该\[value\]，存在为1，否则为0                |
| scard \[key\]                             | 返回该集合的元素个数                                          |
| srem \[key\] \[value1\] \[value2\] ...... | 删除集合中的某个元素                                          |
| spop \[key\]                              | 随机从该集合中取出一个值                                        |
| srandmember \[key\] \[n\]                 | 随机从该集合中取出n个值，不会从集合中删除                               |
| smove \[key1\] \[key2\] value             | 把\[key1\]中的一个值移动到\[key2\]                           |
| sinter \[key1\] \[key2\]                  | 返回两个集合的交集                                           |
| sunion \[key1\] \[key2\]                  | 返回两个集合的并集                                           |
| sdiff \[key1\] \[key2\]                   | 返回两个集合的差集（key1中含有，key2中不含）                          |


#### 3.4.3 数据结构

- Set数据结构是dict字典，字典是用hash实现；
- Java中HashSet的内部实现使用的是HashMap，只不过所有的value都指向同一个对象，Redis的Set结构也是一样，他们的内部也使用hash结构，所有的value都指向同一个内部值；

### 3.5 Redis哈希（Hash）

#### 3.5.1 概述

- Redis hash是一个键值对集合；
- Redis hash是一个String类型的field和value的映射表，hash特别适用于存储对象。
- 类似Java里面的Map&lt;String, Object&gt;.
  - 例：用户ID为查找的key，存储的value为用户对象，包括姓名，年龄，生日等信息，如果用普通的key/value结构来存储，则有如下三种方式：
    - ```java
    user:{id=1,name=zhangsan,age=20}
    ```
    - ```java
    user:id    1
    user:name  zahngsan
    user:age   20
    ```
    - ```java
         id        1
    user name    zhangsan
         age    20
    ```

#### 3.5.2 常用命令


| 命令                                                                | 描述                                      |
| ----------------------------------------------------------------- | --------------------------------------- |
| hset \[key\] \[field\] \[value\]                                  | 给\[key\]集合中的\[field\]键赋值\[value\]       |
| hget \[key1\] \[field\]                                           | 从\[key1\]集合\[field\]中取出value            |
| hmset \[key1\] \[field1\] \[value1\] \[field2\] \[value2\] ...... | 批量设置hash的值                              |
| hexists \[key1\] \[field\]                                        | 查看哈希表\[key1\]中给定域\[field\]是否存在          |
| hkeys \[key\]                                                     | 列出该hash集合的所有field                       |
| hvals \[key\]                                                     | 列出该hash集合的所有value                       |
| hincrby \[key\] \[field\] \[increment\]                           | 为哈希表key中的域field的值加上增量1                  |
| hsetnx \[key\] \[field\] \[value\]                                | 将哈希表key中的域field的值设置为value，当且仅当域field不存在 |


#### 3.5.3 数据结构

- Hash类型的数据结构是两种，ziplist（压缩列表），hashtable（哈希表）。dangfield-value长度较短且个数较少时，使用ziplist，否则使用hashtable。

### 3.6 Redis有序集合（Zset）

#### 3.6.1 概述

- Redis有序集合Zset（sorted set），是一个没有重复元素的字符串集合；
- Zset的每个成员都关联一个评分（score），这个评分被用来按照从最低分到最高分的方式排序集合中的成员；
- 集合中的成员是唯一的，但是评分可以重复；
- 因为元素是有序的，所以可以很快的根据评分或者次序来获取一个范围的元素
- 访问有序集合的中间元素也非常的快，因此可以使用一个Zset作为一个没有重复元素的智能列表；

#### 3.6.2 常用命令


| 命令                                                                | 描述                                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| zadd \[key\] \[score1\] \[value1\] \[score2\] \[va;ue2\] ......   | 将一个或多个value元素及其score值加入到有序集key中                                    |
| zrange \[key\] \[start\] \[stop\] \[WITHSCORES\]                  | 返回有序集key中\[start\]到\[stop\]之间的元素，\[WITHSCORES\]可以让分数一起和值返回到结果集     |
| zrangebyscore key minmax \[WITHSCORES\] \[LIMIT OFFSET COUNT\]    | 返回有序集key中所有score值介于min和max之间包括等于min和max的value；有序集按score值递增（从小到大）排列 |
| zrevrangebyscore key maxmin \[WITHSCORES\] \[LIMIT OFFSET COUNT\] | 同上，改为从大到小排列                                                        |
| zincrby \[key\] \[increment\] \[value\]                           | 为元素的score加上增量\[increment\]                                         |
| zrem \[key\] \[value\]                                            | 删除该集合下指定\[value\]的元素                                               |
| zount \[key\] \[min\] \[max\]                                     | 统计该集合，分数区间内的元素个数                                                   |
| zrank \[key\] \[value\]                                           | 返回该值在集合中的排名，从0开始                                                   |


#### 3.6.3 数据结构

- Zset是Redis提供的一个非常特别的数据结构，一方面它等价于Java的数据机构Map&lt;String, Double&gt;，可以给每一个元素value赋予一个权重score，另一方面他又类似TreeSet，内部的元素会按照权重score进行排序，可以得到每个元素的名词，还可以通过score的范围来获取元素的列表；
- zset底层数据结构：
  - hash：关联value和权重score，保障元素value的唯一性，可以通过元素value找到相应的score值；
  - 跳跃表：给元素value排序，根据score 的范围获取元素列表；

## 4. Redis6配置文件详解

## 5. Redis6的发布和订阅

## 6. Redis6新数据类型

## 7. Jedis操作Redis6

## 8. Redis6与SpringBoot整合

## 9. Redis6的事务操作

## 10. Redis6持久化之RDB

## 11. Redis6持久化之AOF

## 12. Redis6的主从复制

## 13. Redis6集群

## 14. Redis6应用问题解决

## 15. Redis6新功能
