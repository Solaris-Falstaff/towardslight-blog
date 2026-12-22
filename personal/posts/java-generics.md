---
title: Java 泛型
description: 总结 Java 泛型的概念、意义、好处与常见用法。
pubDate: 2026-12-22
category: 技术栈
tags: [Java, 泛型]
draft: false
---

# 1. 概述

## 1.1 什么是泛型？

- 泛型是一种把明确类型的工作推迟到创建对象或者调用方法的时候才去明确的特殊的类型。
- 也就是说，在泛型使用过程中，操作的数据类型被指定为一个参数，而这种参数类型可以用在类、方法和接口中，其分别成为泛型类、泛型方法、泛型接口；
- 注意：一般在创建对象时，将未知的类型确定为具体的类型，当没有指定泛型时，默认类型为Object类型；

## 1.2 为什么使用泛型？

- 早起的Object可以接收任意的对象类型，比如一个ArrayList可以同时存放String、Integer、Double等；但是在使用的过程中，会出现类型转换的问题；
- 为了解决这个安全隐患，Java在1.5版本引入了泛型；

## 1.3 使用泛型的好处？

- 避免了强转的麻烦；
- 提供了编译期的类型安全，确保了在泛型类型（通常为泛型集合）上只能使用正确的对象；避免了在运行时抛出ClassCastException异常；

# 2. 泛型的使用

## 2.1 泛型类

泛型类型用于类的定义中，被称为泛型类。通过泛型可以完成对一组类的操作对外开放相同的接口。最典型的就是各种集合框架容器类，如：List、Set、Map。

```java
// 泛型类的定义格式
// 修饰符 class 类名<代表泛型的变量> {}
// 示例：
/**
 * @param <T> 这里解释下<T>中的T:
 *           此处的T可以随便写为任意标识，常见的有T、E等形式的参数表示泛型
 *           泛型在定义的时候不具体，使用的时候才变得具体。
 *           在使用的时候确定泛型的具体数据类型。即在创建对象的时候确定泛型。
 */
public class GenericsClassDemo<T> {
 //t这个成员变量的类型为T,T的类型由外部指定
 private T t;
​
 //泛型构造方法形参t的类型也为T，T的类型由外部指定
 public GenericsClassDemo(T t) {
 this.t = t;
    }
​
 //泛型方法getT的返回值类型为T，T的类型由外部指定
 public T getT() {
 return t;
    }
}
// 泛型在定义的时候并不具体，使用的时候才变得具体。
// 例如：
GenericsClassDemo<String> genericsString = new GenericsClassDemo<String>("这是一个泛型示例");
GenericsClassDemo<Integer> genericsString = new GenericsClassDemo<Integer>(1021);
// 泛型类在使用的时候并不一定要传入泛型实参，在传入是会按照传入的实参对泛型做类型约束；不传入实参则可以使用类型，但是也会面对强转的问题；
```

## 2.2 泛型方法

泛型方法是指在调用方法的时候指明泛型的具体类型；

```java
// 定义格式
// 修饰符 <代表泛型的变量> 返回值类型 方法名(参数) {}
// 示例：
/**
 *
 * @param t 传入泛型的参数
 * @param <T> 泛型的类型
 * @return T 返回值为T类型
 * 说明：
 *   1）public 与 返回值中间<T>非常重要，可以理解为声明此方法为泛型方法。
 *   2）只有声明了<T>的方法才是泛型方法，泛型类中的使用了泛型的成员方法并不是泛型方法。
 *   3）<T>表明该方法将使用泛型类型T，此时才可以在方法中使用泛型类型T。
 *   4）与泛型类的定义一样，此处T可以随便写为任意标识，常见的如T、E等形式的参数常用于表示泛型。
 */
 public <T> T genercMethod(T t){
	 /**
	 * business code...
	 */
	 return t;
}
```

## 2.3 泛型接口

泛型接口与泛型类的定义与使用基本相同，泛型接口常被用在各种类的生产器中；

```java
// 定义格式
// 修饰符 interface 接口名称<代表泛型的变量> {}
// 示例：
/**
 * 定义一个泛型接口
 */
public interface GenericsInteface<T> {
 public abstract void add(T t); 
}
```

# 3. 泛型通配符

当使用泛型类或者接口时，传递的数据中，泛型类型不确定，可以通过通配符`<?>`表示。但是一旦使用泛型通配符后，只能使用Object类中的共性方法，集合中元素自身方法无法使用。

## 3.1 通配符基本使用

- 泛型的通配符：不知道使用什么类型来接收的时候，可以使用?，?表示未知通配符；
- 泛型不存在继承、多态关系，泛型左右两边要一致，jdk1.7以后可以省略右边；
示例：

```java
// ？代表可以接收任意类型
// 泛型不存在继承、多态关系,泛型左右两边要一样
//ArrayList<Object> list = new ArrayList<String>();这种是错误的
​
//泛型通配符?:左边写<?> 右边的泛型可以是任意类型
ArrayList<?> list1 = new ArrayList<Object>();
ArrayList<?> list2 = new ArrayList<String>();
ArrayList<?> list3 = new ArrayList<Integer>();
```

## 3.2 通配符的高级使用

泛型在Java中可以执行一个上限和下限；

- 泛型的上限：
  - 格式：`类型名称 <? extends 类> 对象名称`
  - 意义：只能接收该类型及其子类
- 泛型的下限：
  - 格式：`类型名称 <? super 类> 对象名称`
  - 意义：只能接收该类型及其父类

# 4. 泛型的实现原理

泛型的本质是将数据类型参数化，通过擦除的方式，在编译期间通过擦除泛型语法来做出一些相应的类型转换；

- 在没有定义泛型上下限的时候，泛型会被Object类型替换，当规定了上下限之后，则是替换为阈值；
示例：

```java
// 我们定义一个泛型类
public interface Calculate<T> {
	/**
	 * 做加法的接口
	 */
	T add(T t1, T t2);
}

public class Calculate<T> {
	/**
	 * 做加法的方法实现
	 */
	<T> T add(T t1, T t2) {
		return t1 + t2;
	}
}
// 然后定义一个泛型的使用
public class Main {
	public static final main(String[] arg) {
		Calculate<Integer> calculate = new Calculate<>();
		calculate.add(1, 1);
	}
}
// 编译器在编译的过程中首先进行类型擦除，如示例
public class Calculate<Object> {
	// 编译器将泛型擦除，替换为了Object类型
	Object add(Object t1, Object t2);
}
// 然后自动生成桥接方法（synthetic bridge)
public class Calculate<Object> {
	// 编译器将泛型擦除，替换为了Object类型
	Object add(Object t1, Object t2) {
		return add((Integer t1), (Integer) t2);
	}

	Integer add(Integer t1, Integer t2) {
		return t1 + t2;
	}
}
```

关于桥接方法的定义：
**Bridge Method:** These are methods that create an intermediate layerbetween the source and the target functions. It is usually used as part of thetype erasure process. It means that the bridge method is required as a typesafe interface.
