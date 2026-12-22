---
title: RabbitMQ
description: 从中间件概念讲起，梳理 RabbitMQ 的作用、核心模型与使用方式。
pubDate: 2026-12-22
category: 技术栈
tags: [RabbitMQ, 消息队列, 中间件]
draft: false
---

# RabbitMQ

## 1. 概述

### 1.1 什么是中间件

​	中间件是处于操作系统和应用程序之间的软件，也有人认为它应该属于操作系统中的一部分，人民在使用中间件时，往往是一组中间件集成在一起，构成一个平台（包括开发平台和运行平台），但在这组中间件中必须要有一个通信中间件，即中间件=平台+通信，这个定义也限定了只有用于分布式系统中才能称为中间件，同时还可以把它与支撑软件和实用软件区分开来。

### 1.2 中间件的作用

- 屏蔽底层操作系统的复杂性
- 减少程序设计的复杂性
- 减少了系统的维护、运行和管理的工作量
- 减少了计算机总体费用的投入

### 1.3 什么是MQ

MQ（Message Queue）消息队列，遵循先入先出原则；是一种用于上下游传递消息的跨进程的通信机制；是一种常见的上下游“逻辑解耦+物理解耦”的消息通信服务；

### 1.4 MQ的作用

- 流量削峰
- 应用解耦
- 异步处理

### 1.5 MQ分类

- ActiveMQ
  - 优点：单机吞吐量万级，时效性ms级，可用性高，基于主从架构实现高可用性，消息可靠性高；
  - 缺点：官方社区对ActiveMQ5.x的维护越来越少，高吞吐量场景较少使用；
- Kafka
  - 优点：性能卓越，单机写入TPS百万条/秒，吞吐量高。时效性ms级，可用性高；分布式存储，消费者采用Pull方式获取消息，消息有序，通过控制能够保证所有消息被消费且仅被消费一次；有优秀的第三方Kafka Web管理界面Kafka-Manager；在日志领域比较成熟；功能简单且强大；
  - 缺点：Kafka单机超过64个队列/分区，Load会发生明显的飙高现象，队列越多，Load越多，发送消息响应时间越长；使用短轮询方式，实时性取决于轮询间隔时间，消费失败不支持重试；支持消息顺序，但是一台代理宕机后，就会产生消息乱序，社区更新较慢；
  - 选择：适合产生大量数据的互联网服务的数据收集业务；支持日志采集功能；
- RecketMQ
  - 优点：单机吞吐量十万级，可用性非常高，分布式架构，消息可以做到0丢失，MQ功能较为完善，扩展性高，支持10亿级别的消息堆积，不会因为堆积导致性能下降，源码是Java，可读性强，可以定制；
  - 缺点：支持的客户端语言不多，目前仅支持java和C++，且C++不成熟；社区活跃度较低，没有在核心中去实现JMS等接口，有些系统要迁移需要修改大量代码；
  - 选择：对于可靠性要求很高的场景，尤其是电商中的订单扣款，以及业务削峰，在大量交易涌入时，后端可能无法及时处理的情况。RocketMQ在稳定性上更值得信赖；
- RabbitMQ
  - 优点：由于erlang语言的高并发特性，性能较高；吞吐量到万级，MQ功能比较完备，健壮、稳定、易用、跨平台、支持Python、Ruby、.NET、Java、JMS、C、PHP、ActionScript、XMPP、STOMP等多种语言，支持ajax文档；社区活跃度高，更新频率高；
  - 缺点：商业版收费，学习成本高
  - 选择：基于erlang语言本身的优势，时效性可以达到微秒级，社区活跃度比较高；对于数据量小，对时效性要求高的项目可以选择；

### 1.6 RabbitMQ工作原理

![image-20210927195849681](/api/v1/resources/res_f65f4292c4104418a952b12724a89ab4/blob)

## 2. 简单模式

![image-20210928200259968](/api/v1/resources/res_1815e9499e374e5a82be6fc374f678e9/blob)

- 生产者
  - 发送消息
- 队列
  - 缓存消息
- 消费者
  - 接收消息

代码实例：

- 连接类
  ```java
  public class ConnectionUtils {
  
      // 队列名
      private final String QUEUE_NAME;
      // 是否持久化
      private Boolean durable;
      // 是否进行消息共享，排他性
      private Boolean exclusive;
      // 是否自动删除
      private Boolean autoDelete;
      // 其他参数
      private Map<String, Object> arguments;
  
      private String host;
  
      private String username;
  
      private String password;
  
      private static ConnectionUtils instance = null;
  
      private Channel channel = null;
  
      private Connection connection = null;
  
      ConnectionUtils(String channelName) {
          this.QUEUE_NAME = channelName;
      }
  
      public static ConnectionUtils getInstance(String channelName) {
          if (null == instance) {
              synchronized (ConnectionUtils.class) {
                  if (null == instance) {
                      instance = new ConnectionUtils(channelName);
                  }
              }
          }
          return instance;
      }
  
      public Channel createConnection() {
          ConnectionFactory connectionFactory = new ConnectionFactory();
          if (null == host && "".equals(host)) {
              System.out.println("host未配置");
          }
          connectionFactory.setHost(this.host);
          if (null == username && "".equals(username)) {
              System.out.println("username未配置");
          }
          connectionFactory.setUsername(this.username);
          if (null == password && "".equals(password)) {
              System.out.println("password未配置");
          }
          connectionFactory.setPassword(this.password);
  
          try {
              connection = connectionFactory.newConnection();
              channel = connection.createChannel();
              /**
               * param1   队列名
               * param2   是否持久化
               * param3   是否进行消息共享
               * param4   是否自动删除
               * param5   其他参数
               */
              channel.queueDeclare(QUEUE_NAME, durable, exclusive, autoDelete, null);
          } catch (IOException e) {
              e.printStackTrace();
          } catch (TimeoutException e) {
              e.printStackTrace();
          }
          return channel;
      }
  
      public void closeConnection() {
          try {
              this.channel.close();
              this.connection.close();
          } catch (IOException e) {
              e.printStackTrace();
          } catch (TimeoutException e) {
              e.printStackTrace();
          }
  
      }
  
      public String getQueueName() {
          return QUEUE_NAME;
      }
  
      public Boolean getDurable() {
          return durable;
      }
  
      public void setDurable(Boolean durable) {
          this.durable = durable;
      }
  
      public Boolean getExclusive() {
          return exclusive;
      }
  
      public void setExclusive(Boolean exclusive) {
          this.exclusive = exclusive;
      }
  
      public Boolean getAutoDelete() {
          return autoDelete;
      }
  
      public void setAutoDelete(Boolean autoDelete) {
          this.autoDelete = autoDelete;
      }
  
      public Map<String, Object> getArguments() {
          return arguments;
      }
  
      public void setArguments(Map<String, Object> arguments) {
          this.arguments = arguments;
      }
  
      public String getHost() {
          return host;
      }
  
      public void setHost(String host) {
          this.host = host;
      }
  
      public String getUsername() {
          return username;
      }
  
      public void setUsername(String username) {
          this.username = username;
      }
  
      public String getPassword() {
          return password;
      }
  
      public void setPassword(String password) {
          this.password = password;
      }
  
      public static void setInstance(ConnectionUtils instance) {
          ConnectionUtils.instance = instance;
      }
  }
  ```
- 生产者
  ```java
  public class Producer {
  
      public void sendMessage(String message) {
          ConnectionUtils instance = ConnectionUtils.getInstance("TestQueue");
          instance.setHost("127.0.0.1");
          instance.setUsername("admin");
          instance.setPassword("admin");
          instance.setDurable(false);
          instance.setExclusive(false);
          instance.setAutoDelete(false);
          Channel channel = instance.createConnection();
  
          try {
              /**
               * param1   交换机
               * param2   路由key值（队列名）
               * param3   其他参数信息
               * param4   发送的消息体
               */
              channel.basicPublish("", "TestQueue", null, message.getBytes(StandardCharsets.UTF_8));
              System.out.println("INFO : 消息发送成功");
              instance.closeConnection();
          } catch (IOException e) {
              e.printStackTrace();
          }
  
      }
  
  }
  ```
- 消费者
  ```java
  public class Consumer {
  
      public void receiveMessage() {
          ConnectionUtils instance = ConnectionUtils.getInstance("TestQueue");
          instance.setHost("127.0.0.1");
          instance.setUsername("admin");
          instance.setPassword("admin");
          instance.setDurable(false);
          instance.setExclusive(false);
          instance.setAutoDelete(false);
          Channel channel = instance.createConnection();
  
          // 声明接收消息的接口
          DeliverCallback deliverCallback = (consumerTag, message) -> {
              System.out.println(new String(message.getBody()));
          };
  
          // 声明接收失败的接口
          CancelCallback cancelCallback = (consumerTag) -> {
              System.out.println("Message consumption failed");
          };
  
          /**
           * param1   队列名
           * param2   是否开启自动应答
           * param3   未成功消费的回调
           * param4   取消消费的回调
           */
          try {
              channel.basicConsume("TestQueue", true, deliverCallback, cancelCallback);
              instance.closeConnection();
          } catch (IOException e) {
              e.printStackTrace();
          }
      }
  
  }
  ```

## 3. 工作模式

​	工作队列：又称为任务队列；主要思想是避免立即执行资源密集型任务，而不得不等待它完成。相反我们安排任务在之后执行。我们把任务封装为消息并将其发送到队列。在后台运行的工作进程将弹出任务并最终执行作业。当有多个工作线程时，这些工作线程将一起处理这些任务；（注：一个消息只能被处理一次，不可出现重复消费）

![image-20210928200548262](/api/v1/resources/res_8f0eb000e5fd49abbe0c881e1b6dacb1/blob)

### 3.1 轮询分发消息

- 生产者
  ```java
  public class WorkProducer implements Producer {
  
      private final String QUEUE_NAME = "HelloWork";
  
      @Override
      public void sendMessage(String message) {
          ConnectionUtils instance = ConnectionUtils.getInstance(QUEUE_NAME);
          Channel channel = instance.createConnection();
          try {
              channel.basicPublish("", QUEUE_NAME, null, message.getBytes(StandardCharsets.UTF_8));
              System.out.println("INFO : PROCESS " + ManagementFactory.getRuntimeMXBean().getName() + " (pruducer) : Send message success.");
          } catch (IOException e) {
              e.printStackTrace();
          } finally {
              instance.closeConnection();
          }
      }
  }
  
  // 生产者调用
  public class ProducerMain {
  
      public static void main(String[] args) {
          WorkProducer workProducer = new WorkProducer();
          Scanner scanner = new Scanner(System.in);
          String message = null;
  
          while (scanner.hasNext()) {
              message = scanner.next();
              workProducer.sendMessage(message);
          }
  
      }
  
  }
  ```
- 消费者
  ```java
  public class WorkConsumer implements Consumer {
  
      private final String QUEUE_NAME = "HelloWork";
  
      @Override
      public void receiveMessage() {
  
  
          ConnectionUtils instance = ConnectionUtils.getInstance(QUEUE_NAME);
          Channel channel = instance.createConnection();
  
          DeliverCallback deliverCallback = (consumerFlag, message) -> {
              System.out.println("INFO : PROCESS " + ManagementFactory.getRuntimeMXBean().getName() + " : GetMessage : "  + consumerFlag + " : " + new String(message.getBody()));
          };
  
          CancelCallback cancelCallback = (consumerFlag) -> {
              System.out.println("ERROR : PROCESS " + ManagementFactory.getRuntimeMXBean().getName() + consumerFlag + " : " + " : GetMessage failed. ");
          };
  
          try {
              System.out.println("INFO : PROCESS " + ManagementFactory.getRuntimeMXBean().getName() + " : Waiting...");
              channel.basicConsume(QUEUE_NAME, true, deliverCallback, cancelCallback);
          } catch (IOException e) {
              e.printStackTrace();
          } finally {
  //            instance.closeConnection();
          }
      }
  }
  
  // 消费者调用
  public class ConsumerMain {
  
      public static void main(String[] args) {
          WorkConsumer workConsumer = new WorkConsumer();
          workConsumer.receiveMessage();
      }
  
  }
  ```

### 3.2 消息应答

#### 3.2.1 概述

- 消费者完成一个任务需要一段时间，如果其中一个消费者处理一个长的任务并且仅只完成了部分突然它挂掉了；而RabbitMQ一旦向消费者传递了一条消息，便立即将该消息标记为删除。此时，消费者将丢失正在处理的消息以及后续发送给该消费者的消息。
- 为了保证消息在发送过程中不丢失，RabbitMQ引入了消息应答机制；
- 消息应答机制：消费者在收到消息并且处理该消息后，会发送确认消息给RabbitMQ，之后RabbitMQ再删除消息；

#### 3.2.2 自动应答

- 消息发送后立即被认为已经传送成功，这种模式需要在高吞吐量和数据传输安全性方面做权衡；
- 因为没有对传递的消息数量进行限制，导致消费者可以传递过载的消息，使得消费者接受太多来不及处理，导致消息的积压，最终使得内存耗尽，最终这些消费者线程被操作系统杀死，所以这种模式仅适用在消费者可以高效并以某种速率能够处理这些消息的情况下使用。

#### 3.2.3 手动应答

- 肯定确认
  - Channel.basicAck()
- 否定确认
  - Channel.basicNack()
- 拒绝确认
  - Channel.basicReject()

##### 3.2.3.1 批量应答

手动应答的好处是可以批量应答并且减少网络拥堵，批量应答表示应答当前消息之前发送的消息；

- multiple
  - true：批量应答
- false
  - 不批量应答

### 3.3 消息自动重新入队

- 如果消费者由于某些原因失去连接（其通道已经关闭，连接已关闭或TCP连接丢失），导致消息未发送ACK确认，RabbitMQ将了解到消息未完全处理，并对其重新排队并进行分发；

### 3.4 RabbitMQ持久化

#### 3.4.1 队列持久化

- 在不进行持久化声明时，当RabbitMQ重启，队列就会被删除；在实现持久化之后，队列则可以不受RabbitMQ重启的影响而一直存在。
- 在队列声明的时候第二个参数设为true
  ```java
  channel.queueDeclare(QUEUE_NAME, durable, exclusive, autoDelete, null);
  ```
- 需要注意的是，已经声明完成的未进行持久化的队列不能改变成持久化，需要把队列删除后重新声明；否则会报错；
- 持久化的队列会在管理面板中的Feature字段中标记 `D` 表示持久化；

#### 3.4.2 消息持久化

- 和队列持久化一样，没有进行持久化的消息会在RabbitMQ重启后消失，但是持久化的消息并不能完全保证不会丢失，只是通知MQ将消息保存到磁盘；但是对于简单队列来说已经够用；
- 消息持久化在生产者发送消息的时候设置第三个参数为MessageProperties.PERSISTENT\_TEXT\_PLAIN
  ```java
  channel.basicPublish("", QUEUE_NAME, MessageProperties.PERSISTENT_TEXT_PLAIN, message.getBytes(StandardCharsets.UTF_8));
  ```

### 3.5 不公平分发

- 在默认模式下，RabbitMQ采用轮询分发的方式处理消息，但是在大多数场景中由于每个队列的处理能力不同，而出现一些队列消息堆积而不能及时处理，另外一些队列长时间收不到消息；而不公平分发则可以缓解这个问题；
- 设置不公平分发只需要在消费方设置通道
  ```java
  channel.basicQos(1);
  ```
- 设置不公平分发后在管理面板可以看到消费者中Prefetch count字段的值为1；

### 3.6 预取值

- 预取值是提前设定每个消费者可以堆积的消息数量，当堆积的数量达到预取值时，将不再给其分配消息，直到其完成至少一条消息的处理；
- 设置预取值的方式和不公平分发相同
  ```java
  // 预取值
  int prefetchCount = 2;
  channel.basicQos(prefetchCount);
  ```
- 设置预取值后在管理面板可以看到消费者中Prefetch字段的值为设置的预取值；

## 4. 发布确认模式

### 4.1.1 发布确认原理

- 在前面的工作模式中，我们采用队列持久化和消息持久化的方式来保证消息不丢失，但是实际上还是无法完全保证消息不丢失，消息持久化也只是尽量将消息保存在磁盘当中；
- 因此引入了一个发布确认的概念——发布确认；生产者将信道设置为发布订阅（comfirm）模式后，所有在该信道上发布消息都将会被指派一个唯一的ID（从1开始），一旦消息被投递到所有匹配的队列之后，broker就会发送一个确认给生产者（包含消息的唯一ID），这就使得生产者知道消息已经正确到达目的队列了，如果消息队列是可持久化的，那么确认消息会在将消息写入磁盘后发出，broker回传给生产者的确认消息中delivery-tag域包含了该确认消息的序列号，此外broker也可以设置basic.ack的multiple域，表示到这个序列号之前的所有消息都已经得到了处理。

### 4.2 发布确认的策略

#### 4.2.1 开启发布确认的方法

- 发布确认默认不开启，开启时需要调用confirmSelect方法；

#### 4.2.2 单个确认发布

- 是一种简单的确认发布方式；
- 在发布一条消息后，只有该消息被确认后才会继续发布后续消息；
- 缺点：
  - 发布的速度特别慢，当存在未被确认的消息时，后续消息会被阻塞发布；
  - 每秒钟仅能处理百条左右数据；

#### 4.2.3 批量确认发布

- 由于单个确认发布效率过于低下，便提出了先发布一批消息，然后一起确认的方法来大幅度的提高吞吐量；
- 缺点：
  - 当发生故障导致发布出现问题时，难以定位具体发生故障的源消息；因此必须将整个批处理保存在内存中，以记录重要的信息而后重新发布消息；
  - 和单个确认发布一样，也会阻塞消息；

#### 4.2.4 异步确认发布

- 利用回调函数来达到消息可靠性传递，通过函数回调来确保消息传递成功；
- 性价比最高，可靠性和效率都很高；
- 编程逻辑较为复杂；

#### 4.2.5 如何处理异步未确认消息

- 常用的方法是把未确认的消息放到一个基于内存的能被发布线程访问的消息队列里，ConcurrentLinkedQueue这个队列在confirm Callbacks与发布线程之间进行消息的传递；

#### 4.2.6 三种发布确认速度对比

- 单个确认发布
  - 编码简单但吞吐量有限
- 批量确认发布
  - 编码简单，吞吐量较高；但是出现未确认消息是难以排查问题
- 异步确认发布
  - 最佳的性能和资源的使用，再出现错误是可以很好的控制排查，但是编码难度较高

## 5. 发布订阅模式

### 5.1 交换机

#### 5.1.1 来源

- RabbitMQ消息传递模型的核心思想是：生产者生产的消息从不会直接发送到队列，实际上，通常生产者甚至都不知道这些消息传递到了哪些队列中。
- 生产者只能将消息发送到交换机（exchange），交换机一方面接收来自生产者的消息，另一方面将他们推入队列。交换机必须确切知道如何处理收到的消息。
- 交换机的工作原理：消息能路由发送到队列中其实是由routingKey（bindingKey）绑定key指定的；

#### 5.1.2 交换机的类别

- 直接类型（direct）
- 主题类型（topic）
- 标题类型（header）
- 扇出类型（fanout）
- 默认类型（default）

#### 5.1.3 默认类型

- 也叫无名类型；在配置交换机的参数传入空字符串时，即为默认类型；

```java
channel.basicPublish("", "helloqueue", null, message.getBytes());
```

### 5.2 临时队列

- 临时队列对应的是持久化队列，不进行持久化的队列，一旦断开了消费者连接，队列将被自动删除；即是临时队列；

```java
// 创建的队列名随机产生，不用传入队列名
String queueName = channel.queueDeclare().getQueue();
```

### 5.3 绑定（Binding）

- 绑定是交换机和队列之间的桥梁；

### 5.4 扇出（Fanout）

- 发布订阅模式：交换机将接收到的消息广播给所有队列；
- 扇出交换机是以广播的形式发送，只要完成绑定即可，不关心routing key；

## 6. 路由模式

### 6.1 直接（Direct）

- 直接模式和扇出模式不同，直接模式保证了队列只对它绑定的交换机的消息感兴趣；通过参数routing key来啊绑定队列和交换机；

```java
channel.queueBind(queueName, EXCHANGE_NAME, "routingKey");
```

- 直接交换机的应用场景：不同类型的日志消息按照严重程度区分接收

## 7. 主题模式

### 7.1 主题（Topic）

- 通过模糊匹配来匹配对应的队列；
- 匹配规则：
  - \*：匹配一个词
  - #：匹配零个或多个词

### 7.2 标题（header）

- 标题模式是在给队列附加条件；在发送消息（publish）的时候指定入参，则会进行参数匹配队列条件，满足条件则接收；
