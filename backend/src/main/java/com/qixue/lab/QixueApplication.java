package com.qixue.lab;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * 启学三维 · 后端入口
 * 运行前提：本机 MySQL 5.7 已启动（root/Qixue@2026），会自动建库建表与写入种子账号。
 * 启动后同时托管前端静态站点（index.html / courses / covers），访问 http://127.0.0.1:8080/
 */
@SpringBootApplication
public class QixueApplication {
    public static void main(String[] args) {
        SpringApplication.run(QixueApplication.class, args);
    }
}
